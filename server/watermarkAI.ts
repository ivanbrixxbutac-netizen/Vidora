import { GoogleGenAI, Type } from '@google/genai';
import { execFile, spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { getFfmpegPath, getFfprobePath } from './mediaTools.ts';
import {
  FRAMES_DIR,
  PROCESSED_DIR,
  UPLOADS_DIR,
  ensureStorageDirs,
  generateResourceId,
  safeJoin,
} from './storage.ts';
import { sanitizeFilename } from './validation.ts';

const execFileAsync = promisify(execFile);

export interface VideoProbeInfo {
  fileId: string;
  fileName: string;
  format: 'mp4' | 'mov' | 'webm';
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  hasAudio: boolean;
  fileSizeBytes: number;
  filePath: string;
}

export interface WatermarkKeyframe {
  timeSec: number;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  width: number; // normalized 0..1
  height: number; // normalized 0..1
}

export interface WatermarkRegion {
  id: string;
  label: string;
  type: 'text' | 'logo';
  motion: 'static' | 'moving';
  confidence: number;
  source: 'ai' | 'manual';
  keyframes: WatermarkKeyframe[];
}

export interface WatermarkProcessJob {
  jobId: string;
  fileId: string;
  outputFormat: 'mp4' | 'mov' | 'webm';
  status: 'queued' | 'processing' | 'completed' | 'failed';
  progress: number;
  statusMessage: string;
  outputPath: string | null;
  outputFileName: string | null;
  outputSizeBytes: number | null;
  error: string | null;
  createdAt: number;
}

const uploadedVideos = new Map<string, VideoProbeInfo>();
const watermarkJobs = new Map<string, WatermarkProcessJob>();

setInterval(() => {
  const cutoff = Date.now() - 45 * 60 * 1000;
  for (const [id, job] of watermarkJobs.entries()) {
    if (job.createdAt < cutoff) watermarkJobs.delete(id);
  }
}, 10 * 60 * 1000).unref();

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('AI watermark detection requires a configured GEMINI_API_KEY on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function parseFps(rateStr: string | undefined): number {
  if (!rateStr) return 30;
  const parts = rateStr.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (den > 0 && num > 0) return Math.round((num / den) * 100) / 100;
  }
  const val = Number(rateStr);
  return val > 0 ? val : 30;
}

export async function inspectAndRegisterUploadedVideo(
  filePath: string,
  originalName: string,
  existingFileId?: string
): Promise<VideoProbeInfo> {
  ensureStorageDirs();
  const ffprobePath = await getFfprobePath();

  const { stdout } = await execFileAsync(
    ffprobePath,
    ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
    { timeout: 15000 }
  );

  const parsed = JSON.parse(stdout) as {
    streams?: Array<{
      codec_type?: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
      avg_frame_rate?: string;
    }>;
    format?: {
      duration?: string;
      size?: string;
    };
  };

  const videoStream = parsed.streams?.find((s) => s.codec_type === 'video');
  if (!videoStream || !videoStream.width || !videoStream.height) {
    throw new Error('The uploaded file does not contain a valid video stream.');
  }

  const audioStream = parsed.streams?.find((s) => s.codec_type === 'audio');
  const durationSec = Number(parsed.format?.duration || 0);
  const stats = fs.statSync(filePath);
  const extLower = path.extname(originalName).toLowerCase().replace('.', '');
  const format: 'mp4' | 'mov' | 'webm' =
    extLower === 'mov' ? 'mov' : extLower === 'webm' ? 'webm' : 'mp4';

  const fileId = existingFileId || generateResourceId();
  const info: VideoProbeInfo = {
    fileId,
    fileName: sanitizeFilename(path.basename(originalName, path.extname(originalName))) + `.${format}`,
    format,
    width: videoStream.width,
    height: videoStream.height,
    fps: parseFps(videoStream.avg_frame_rate || videoStream.r_frame_rate),
    durationSec: durationSec > 0 ? Math.round(durationSec * 100) / 100 : 1,
    hasAudio: Boolean(audioStream),
    fileSizeBytes: stats.size,
    filePath,
  };

  uploadedVideos.set(fileId, info);
  return info;
}

export function getUploadedVideo(fileId: string): VideoProbeInfo | null {
  const existing = uploadedVideos.get(fileId);
  if (existing && fs.existsSync(existing.filePath)) {
    return existing;
  }
  return null;
}

export async function detectWatermarksWithAI(fileId: string): Promise<WatermarkRegion[]> {
  const video = getUploadedVideo(fileId);
  if (!video) {
    throw new Error('Video file not found or expired. Please upload the video again.');
  }

  const ffmpegPath = await getFfmpegPath();
  const sampleCount = Math.min(5, Math.max(2, Math.ceil(video.durationSec / 4)));
  const jobFrameDir = safeJoin(FRAMES_DIR, `${fileId}-${generateResourceId()}`);
  fs.mkdirSync(jobFrameDir, { recursive: true });

  const frameTimestamps: number[] = [];
  for (let i = 0; i < sampleCount; i++) {
    const t =
      sampleCount === 1
        ? 0
        : Math.min(
            Math.max(0.1, video.durationSec - 0.1),
            (video.durationSec * i) / (sampleCount - 1)
          );
    frameTimestamps.push(Math.round(t * 100) / 100);
  }

  const imageParts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [];

  try {
    for (let i = 0; i < frameTimestamps.length; i++) {
      const ts = frameTimestamps[i];
      const framePath = safeJoin(jobFrameDir, `frame_${i}.jpg`);
      await execFileAsync(
        ffmpegPath,
        ['-ss', String(ts), '-i', video.filePath, '-frames:v', '1', '-q:v', '3', '-y', framePath],
        { timeout: 15000 }
      );
      if (fs.existsSync(framePath)) {
        const b64 = fs.readFileSync(framePath).toString('base64');
        imageParts.push({ text: `Frame ${i + 1} at timestamp ${ts}s (resolution ${video.width}x${video.height}):` });
        imageParts.push({ inlineData: { mimeType: 'image/jpeg', data: b64 } });
      }
    }

    if (imageParts.length === 0) {
      throw new Error('Could not extract video frames for watermark analysis.');
    }

    const ai = getGeminiClient();
    const prompt = `Analyze these sequential video frames (from ${video.durationSec}s total duration) to detect ALL visible watermarks, creator handles, platform logos (such as TikTok/Reels/Shorts logos), corner stamps, or overlaid brand text.
For each distinct watermark you see:
1. Classify type as "text" or "logo".
2. Classify motion as "static" (stays in one spot across frames) or "moving" (shifts position between frames, e.g., bouncing TikTok handle).
3. Provide accurate normalized bounding boxes (x, y, width, height all between 0.0 and 1.0 relative to the full frame width/height, where (0,0) is top-left) for each timestamp where it appears. Add a small 1-2% safety margin around the watermark so nothing is clipped.
4. Provide a confidence score from 0 to 100.
If no watermarks are visible in the frames, return an empty array.`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [...imageParts, { text: prompt }],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              label: { type: Type.STRING, description: 'Short descriptive name of the watermark.' },
              type: { type: Type.STRING, description: 'Either "text" or "logo".' },
              motion: { type: Type.STRING, description: 'Either "static" or "moving".' },
              confidence: { type: Type.NUMBER, description: 'Detection confidence from 0 to 100.' },
              keyframes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    timeSec: { type: Type.NUMBER },
                    x: { type: Type.NUMBER },
                    y: { type: Type.NUMBER },
                    width: { type: Type.NUMBER },
                    height: { type: Type.NUMBER },
                  },
                  required: ['timeSec', 'x', 'y', 'width', 'height'],
                },
              },
            },
            required: ['label', 'type', 'motion', 'confidence', 'keyframes'],
          },
        },
      },
    });

    const rawText = (response.text ?? '[]').trim();
    const parsed = JSON.parse(rawText) as Array<{
      label?: string;
      type?: string;
      motion?: string;
      confidence?: number;
      keyframes?: Array<{
        timeSec?: number;
        x?: number;
        y?: number;
        width?: number;
        height?: number;
      }>;
    }>;

    return parsed
      .filter((item) => Array.isArray(item.keyframes) && item.keyframes.length > 0)
      .map((item, idx) => ({
        id: `wm-ai-${idx + 1}-${Date.now().toString(36)}`,
        label: item.label || `Watermark ${idx + 1}`,
        type: item.type === 'logo' ? 'logo' : 'text',
        motion: item.motion === 'moving' ? 'moving' : 'static',
        confidence: Math.max(1, Math.min(100, Math.round(item.confidence ?? 85))),
        source: 'ai',
        keyframes: (item.keyframes || []).map((kf) => ({
          timeSec: Math.max(0, Math.min(video.durationSec, Number(kf.timeSec ?? 0))),
          x: Math.max(0, Math.min(0.95, Number(kf.x ?? 0))),
          y: Math.max(0, Math.min(0.95, Number(kf.y ?? 0))),
          width: Math.max(0.02, Math.min(0.9, Number(kf.width ?? 0.15))),
          height: Math.max(0.02, Math.min(0.9, Number(kf.height ?? 0.08))),
        })),
      }));
  } finally {
    fs.rmSync(jobFrameDir, { recursive: true, force: true });
  }
}

function clampDelogoBox(
  kf: WatermarkKeyframe,
  videoW: number,
  videoH: number
): { x: number; y: number; w: number; h: number } {
  // FFmpeg delogo requires x >= 1, y >= 1, x + w <= videoW - 1, y + h <= videoH - 1, w >= 4, h >= 4
  const rawX = Math.round(kf.x * videoW);
  const rawY = Math.round(kf.y * videoH);
  const rawW = Math.round(kf.width * videoW);
  const rawH = Math.round(kf.height * videoH);

  const x = Math.max(1, Math.min(videoW - 6, rawX));
  const y = Math.max(1, Math.min(videoH - 6, rawY));
  const w = Math.max(4, Math.min(videoW - x - 1, rawW));
  const h = Math.max(4, Math.min(videoH - y - 1, rawH));

  return { x, y, w, h };
}

function interpolateKeyframe(keyframes: WatermarkKeyframe[], timeSec: number): WatermarkKeyframe {
  const sorted = [...keyframes].sort((a, b) => a.timeSec - b.timeSec);
  if (sorted.length === 1 || timeSec <= sorted[0].timeSec) return sorted[0];
  if (timeSec >= sorted[sorted.length - 1].timeSec) return sorted[sorted.length - 1];

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (timeSec >= a.timeSec && timeSec <= b.timeSec) {
      const span = Math.max(0.001, b.timeSec - a.timeSec);
      const t = (timeSec - a.timeSec) / span;
      return {
        timeSec,
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        width: a.width + (b.width - a.width) * t,
        height: a.height + (b.height - a.height) * t,
      };
    }
  }
  return sorted[0];
}

function buildDelogoFilterChain(regions: WatermarkRegion[], video: VideoProbeInfo): string {
  const filters: string[] = [];

  for (const region of regions) {
    if (!region.keyframes || region.keyframes.length === 0) continue;

    if (region.motion === 'static' || region.keyframes.length === 1) {
      const box = clampDelogoBox(region.keyframes[0], video.width, video.height);
      filters.push(`delogo=x=${box.x}:y=${box.y}:w=${box.w}:h=${box.h}:show=0`);
    } else {
      // Track moving watermarks across 0.25s interpolated segments
      const step = Math.max(0.25, video.durationSec / 60);
      const sorted = [...region.keyframes].sort((a, b) => a.timeSec - b.timeSec);
      const tStart = 0;
      const tEnd = Math.max(step, video.durationSec);

      for (let t = tStart; t < tEnd; t += step) {
        const tNext = Math.min(tEnd + 0.05, t + step);
        const mid = (t + tNext) / 2;
        const kf = interpolateKeyframe(sorted, mid);
        const box = clampDelogoBox(kf, video.width, video.height);
        filters.push(
          `delogo=x=${box.x}:y=${box.y}:w=${box.w}:h=${box.h}:show=0:enable='between(t,${t.toFixed(2)},${tNext.toFixed(2)})'`
        );
      }
    }
  }

  return filters.join(',');
}

export async function startWatermarkRemovalJob(params: {
  fileId: string;
  regions: WatermarkRegion[];
  outputFormat: 'mp4' | 'mov' | 'webm';
}): Promise<WatermarkProcessJob> {
  const video = getUploadedVideo(params.fileId);
  if (!video) {
    throw new Error('Uploaded video not found or expired. Please upload again.');
  }
  if (!Array.isArray(params.regions) || params.regions.length === 0) {
    throw new Error('Please detect or select at least one watermark region to remove.');
  }

  ensureStorageDirs();
  const ffmpegPath = await getFfmpegPath();
  const jobId = generateResourceId();
  const ext = params.outputFormat;
  const baseName = sanitizeFilename(path.basename(video.fileName, path.extname(video.fileName)));
  const outputFileName = `${baseName}-clean.${ext}`;
  const outputPath = safeJoin(PROCESSED_DIR, `${jobId}.${ext}`);

  const filterChain = buildDelogoFilterChain(params.regions, video);
  if (!filterChain) {
    throw new Error('No valid watermark coordinates provided.');
  }

  const job: WatermarkProcessJob = {
    jobId,
    fileId: video.fileId,
    outputFormat: ext,
    status: 'processing',
    progress: 2,
    statusMessage: 'Reconstructing frames and removing watermarks...',
    outputPath: null,
    outputFileName,
    outputSizeBytes: null,
    error: null,
    createdAt: Date.now(),
  };

  watermarkJobs.set(jobId, job);

  const args: string[] = [
    '-i',
    video.filePath,
    '-vf',
    filterChain,
    '-progress',
    'pipe:1',
    '-nostats',
    '-y',
  ];

  if (ext === 'webm') {
    args.push('-c:v', 'libvpx-vp9', '-crf', '24', '-b:v', '0', '-deadline', 'realtime', '-cpu-used', '4');
    if (video.hasAudio) {
      args.push('-c:a', 'libopus', '-b:a', '128k');
    }
  } else {
    // MP4 / MOV: H.264 high quality, preserve resolution, frame rate, and audio sync
    args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p');
    if (video.hasAudio) {
      args.push('-c:a', 'aac', '-b:a', '192k');
    }
    if (ext === 'mp4') {
      args.push('-movflags', '+faststart');
    }
  }

  args.push(outputPath);

  const child = spawn(ffmpegPath, args, { shell: false });
  let stderrBuf = '';

  child.stdout.on('data', (chunk: Buffer) => {
    const text = chunk.toString('utf8');
    const outTimeMatch = text.match(/out_time_ms=(\d+)/);
    if (outTimeMatch && video.durationSec > 0) {
      const processedSec = Number(outTimeMatch[1]) / 1_000_000;
      const pct = Math.min(98, Math.max(5, Math.round((processedSec / video.durationSec) * 100)));
      job.progress = pct;
      job.statusMessage = `Inpainting watermark frames (${pct}%)...`;
    }
  });

  child.stderr.on('data', (chunk: Buffer) => {
    stderrBuf += chunk.toString('utf8');
  });

  child.on('error', (err) => {
    job.status = 'failed';
    job.error = err.message;
    job.statusMessage = 'Video processing failed.';
  });

  child.on('close', (code) => {
    if (code === 0 && fs.existsSync(outputPath)) {
      const stats = fs.statSync(outputPath);
      job.status = 'completed';
      job.progress = 100;
      job.outputPath = outputPath;
      job.outputSizeBytes = stats.size;
      job.statusMessage = 'Watermark removal complete. Ready to preview and export.';
    } else {
      job.status = 'failed';
      job.error = stderrBuf.slice(-400) || `FFmpeg exited with code ${code}`;
      job.statusMessage = 'Failed to export clean video.';
    }
  });

  return job;
}

export function getWatermarkJob(jobId: string): WatermarkProcessJob | null {
  return watermarkJobs.get(jobId) || null;
}

export async function importDownloadedFileToWatermarkStudio(
  downloadedFilePath: string,
  fileName: string
): Promise<VideoProbeInfo> {
  ensureStorageDirs();
  const fileId = generateResourceId();
  const ext = path.extname(fileName).toLowerCase() || '.mp4';
  const targetPath = safeJoin(UPLOADS_DIR, `${fileId}${ext}`);
  fs.copyFileSync(downloadedFilePath, targetPath);
  return await inspectAndRegisterUploadedVideo(targetPath, fileName, fileId);
}
