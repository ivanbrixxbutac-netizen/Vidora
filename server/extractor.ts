import { execFile, spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { getFfmpegPath, getYtDlpPath } from './mediaTools.ts';
import { DOWNLOADS_DIR, ensureStorageDirs, generateResourceId, safeJoin } from './storage.ts';
import { SupportedPlatform, detectAndValidateVideoUrl, sanitizeFilename } from './validation.ts';

const execFileAsync = promisify(execFile);

export interface VideoFormatOption {
  id: string;
  label: string;
  quality: string;
  format: 'mp4' | 'mp3';
  height: number | null;
  ext: string;
  fileSizeBytes: number | null;
  hasVideo: boolean;
  hasAudio: boolean;
  selector: string;
}

export interface VideoMetadataResult {
  url: string;
  platform: SupportedPlatform;
  id: string;
  title: string;
  author: string;
  durationSec: number | null;
  thumbnailUrl: string | null;
  previewStreamUrl: string | null;
  embedUrl: string | null;
  formats: VideoFormatOption[];
  downloadSupported: boolean;
  restrictionNotice: string | null;
  authorizedAlternatives: string[];
}

export interface DownloadJob {
  jobId: string;
  url: string;
  platform: SupportedPlatform;
  title: string;
  quality: string;
  format: 'mp4' | 'mp3';
  status: 'queued' | 'downloading' | 'processing' | 'completed' | 'failed';
  progress: number;
  statusMessage: string;
  filePath: string | null;
  fileName: string | null;
  fileSizeBytes: number | null;
  error: string | null;
  createdAt: number;
}

const downloadJobs = new Map<string, DownloadJob>();

// Periodically purge stale job records (> 45 min)
setInterval(() => {
  const cutoff = Date.now() - 45 * 60 * 1000;
  for (const [id, job] of downloadJobs.entries()) {
    if (job.createdAt < cutoff) {
      downloadJobs.delete(id);
    }
  }
}, 10 * 60 * 1000).unref();

interface YtDlpFormat {
  format_id?: string;
  ext?: string;
  height?: number | null;
  width?: number | null;
  vcodec?: string;
  acodec?: string;
  filesize?: number | null;
  filesize_approx?: number | null;
  tbr?: number | null;
  abr?: number | null;
  vbr?: number | null;
  url?: string;
  protocol?: string;
}

interface YtDlpInfo {
  id?: string;
  title?: string;
  uploader?: string;
  channel?: string;
  creator?: string;
  duration?: number;
  thumbnail?: string;
  formats?: YtDlpFormat[];
  webpage_url?: string;
}

function estimateFormatSize(
  fmt: YtDlpFormat | undefined,
  audioFmt: YtDlpFormat | undefined,
  durationSec: number | null
): number | null {
  if (!fmt) return null;
  const vSize = fmt.filesize ?? fmt.filesize_approx ?? (fmt.tbr && durationSec ? Math.round((fmt.tbr * 1000 * durationSec) / 8) : null);
  if (!vSize) return null;
  if (fmt.acodec && fmt.acodec !== 'none') return vSize;
  const aSize = audioFmt
    ? audioFmt.filesize ?? audioFmt.filesize_approx ?? (audioFmt.abr && durationSec ? Math.round((audioFmt.abr * 1000 * durationSec) / 8) : 0)
    : 0;
  return vSize + (aSize || 0);
}

function buildAvailableFormats(info: YtDlpInfo): {
  formats: VideoFormatOption[];
  previewStreamUrl: string | null;
} {
  const rawFormats = Array.isArray(info.formats) ? info.formats : [];
  const durationSec = typeof info.duration === 'number' && info.duration > 0 ? info.duration : null;

  const videoFormats = rawFormats.filter(
    (f) => f.vcodec && f.vcodec !== 'none' && typeof f.height === 'number' && f.height > 0
  );
  const audioFormats = rawFormats
    .filter((f) => f.acodec && f.acodec !== 'none' && (!f.vcodec || f.vcodec === 'none'))
    .sort((a, b) => (b.abr || b.tbr || 0) - (a.abr || a.tbr || 0));

  const bestAudio = audioFormats[0];

  // Pick progressive MP4 preview stream if available directly over HTTPS
  const progressiveMp4 = rawFormats
    .filter(
      (f) =>
        f.ext === 'mp4' &&
        f.vcodec &&
        f.vcodec !== 'none' &&
        f.acodec &&
        f.acodec !== 'none' &&
        f.url &&
        f.protocol !== 'm3u8_native' &&
        f.protocol !== 'm3u8'
    )
    .sort((a, b) => (b.height || 0) - (a.height || 0));

  const previewStreamUrl = progressiveMp4[0]?.url || null;

  const targetBuckets = [
    { label: '2160p (4K)', quality: '2160p', minH: 1800, maxH: 4320 },
    { label: '1440p (2K)', quality: '1440p', minH: 1200, maxH: 1799 },
    { label: '1080p Full HD', quality: '1080p', minH: 900, maxH: 1199 },
    { label: '720p HD', quality: '720p', minH: 600, maxH: 899 },
    { label: '480p SD', quality: '480p', minH: 420, maxH: 599 },
    { label: '360p', quality: '360p', minH: 144, maxH: 419 },
  ];

  const options: VideoFormatOption[] = [];

  // Always offer Original / Best Available first if video formats exist
  const highestVideo = [...videoFormats].sort((a, b) => (b.height || 0) - (a.height || 0))[0];
  if (highestVideo) {
    options.push({
      id: 'mp4-original',
      label: `Original (${highestVideo.height}p)`,
      quality: `${highestVideo.height}p`,
      format: 'mp4',
      height: highestVideo.height || null,
      ext: 'mp4',
      fileSizeBytes: estimateFormatSize(highestVideo, bestAudio, durationSec),
      hasVideo: true,
      hasAudio: true,
      selector: 'bestvideo+bestaudio/best',
    });
  }

  for (const bucket of targetBuckets) {
    const candidates = videoFormats
      .filter((f) => (f.height || 0) >= bucket.minH && (f.height || 0) <= bucket.maxH)
      .sort((a, b) => {
        const mp4ScoreA = a.ext === 'mp4' ? 1 : 0;
        const mp4ScoreB = b.ext === 'mp4' ? 1 : 0;
        if (mp4ScoreA !== mp4ScoreB) return mp4ScoreB - mp4ScoreA;
        return (b.tbr || 0) - (a.tbr || 0);
      });

    if (candidates.length > 0) {
      const chosen = candidates[0];
      // Avoid duplicating if identical height to Original and only 1 resolution exists
      if (highestVideo && chosen.height === highestVideo.height && options.some((o) => o.height === chosen.height)) {
        continue;
      }
      options.push({
        id: `mp4-${bucket.quality}`,
        label: bucket.label,
        quality: bucket.quality,
        format: 'mp4',
        height: chosen.height || null,
        ext: 'mp4',
        fileSizeBytes: estimateFormatSize(chosen, bestAudio, durationSec),
        hasVideo: true,
        hasAudio: true,
        selector: `bestvideo[height<=${bucket.maxH}]+bestaudio/best[height<=${bucket.maxH}]/best`,
      });
    }
  }

  // Fallback if extractor returned a single format without height metadata
  if (options.length === 0 && rawFormats.length > 0) {
    const best = rawFormats[rawFormats.length - 1];
    options.push({
      id: 'mp4-original',
      label: 'Original Quality',
      quality: best.height ? `${best.height}p` : 'Original',
      format: 'mp4',
      height: best.height || null,
      ext: 'mp4',
      fileSizeBytes: estimateFormatSize(best, bestAudio, durationSec),
      hasVideo: true,
      hasAudio: true,
      selector: 'bestvideo+bestaudio/best',
    });
  }

  // Offer MP3 audio extraction when audio track is present
  const hasAnyAudio =
    bestAudio ||
    rawFormats.some((f) => f.acodec && f.acodec !== 'none');
  if (hasAnyAudio) {
    const mp3EstimatedBytes = durationSec ? Math.round((192 * 1000 * durationSec) / 8) : null;
    options.push({
      id: 'mp3-192',
      label: 'MP3 Audio (192 kbps)',
      quality: '192kbps',
      format: 'mp3',
      height: null,
      ext: 'mp3',
      fileSizeBytes: mp3EstimatedBytes,
      hasVideo: false,
      hasAudio: true,
      selector: 'bestaudio/best',
    });
  }

  return { formats: options, previewStreamUrl };
}

function extractSafeEmbedUrl(html: string | undefined): string | null {
  if (!html) return null;
  const match = html.match(/src=["'](https:\/\/[^"']+)["']/i);
  if (!match) return null;
  try {
    const parsed = new URL(match[1]);
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'www.youtube.com' ||
      host === 'youtube.com' ||
      host === 'www.youtube-nocookie.com' ||
      host === 'www.tiktok.com'
    ) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchAuthorizedOEmbedFallback(
  url: string,
  platform: SupportedPlatform,
  rawError: string
): Promise<VideoMetadataResult> {
  let title = '';
  let author = '';
  let thumbnailUrl: string | null = null;
  let embedUrl: string | null = null;
  let durationSec: number | null = null;

  if (platform === 'youtube') {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`;
    const res = await fetch(oembedUrl, { signal: AbortSignal.timeout(6000) });
    if (res.ok) {
      const data = (await res.json()) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
        html?: string;
      };
      title = data.title || '';
      author = data.author_name || '';
      thumbnailUrl = data.thumbnail_url || null;
      embedUrl = extractSafeEmbedUrl(data.html);
    }

    // Attempt to read public watch page metadata for duration if available
    try {
      const pageRes = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; VidoraBot/1.0)' },
        signal: AbortSignal.timeout(6000),
      });
      if (pageRes.ok) {
        const html = await pageRes.text();
        const durMatch = html.match(/"lengthSeconds":"(\d+)"/);
        if (durMatch) {
          durationSec = Number(durMatch[1]);
        }
        if (!title) {
          const titleMatch = html.match(/<meta name="title" content="([^"]+)"/);
          if (titleMatch) title = titleMatch[1];
        }
      }
    } catch {
      // Ignore optional duration lookup failure
    }
  } else if (platform === 'tiktok') {
    const oembedUrl = `https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`;
    const res = await fetch(oembedUrl, { signal: AbortSignal.timeout(6000) });
    if (res.ok) {
      const data = (await res.json()) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
        html?: string;
      };
      title = data.title || '';
      author = data.author_name || '';
      thumbnailUrl = data.thumbnail_url || null;
      embedUrl = extractSafeEmbedUrl(data.html);
    }
  }

  if (!title && !thumbnailUrl) {
    throw new Error(formatPlatformError(platform, rawError));
  }

  return {
    url,
    platform,
    id: generateResourceId(),
    title: title || 'Video Preview',
    author: author || platform.toUpperCase(),
    durationSec,
    thumbnailUrl,
    previewStreamUrl: null,
    embedUrl,
    formats: [],
    downloadSupported: false,
    restrictionNotice: formatPlatformError(platform, rawError),
    authorizedAlternatives: getAuthorizedAlternatives(platform),
  };
}

function formatPlatformError(platform: SupportedPlatform, rawError: string): string {
  const lower = rawError.toLowerCase();
  if (lower.includes('sign in to confirm') || lower.includes('not a bot')) {
    return `${capitalize(platform)} blocked automated media stream extraction from this cloud server IP (anti-bot verification). Official metadata and embed preview remain available.`;
  }
  if (lower.includes('login') || lower.includes('cookies') || lower.includes('private') || lower.includes('restricted')) {
    return `${capitalize(platform)} requires account login or creator authorization to access this media stream. Public non-restricted links or creator exports are required.`;
  }
  if (lower.includes('unavailable') || lower.includes('removed') || lower.includes('not found') || lower.includes('404')) {
    return 'This video is unavailable, private, or has been removed by the creator.';
  }
  return `Unable to extract downloadable streams from ${capitalize(platform)}: ${rawError.split('\n')[0].slice(0, 180)}`;
}

function getAuthorizedAlternatives(platform: SupportedPlatform): string[] {
  if (platform === 'youtube') {
    return [
      'Watch directly via the official embedded player preview above.',
      'If you are the creator, download your original MP4 from YouTube Studio and upload it to Vidora Watermark Remover to edit or convert it.',
      'Try a public Creative Commons or non-restricted video URL from TikTok or direct creator exports.',
    ];
  }
  if (platform === 'instagram' || platform === 'facebook') {
    return [
      'Ensure the post is set to Public visibility (private or age-gated Reels/Videos cannot be accessed without account authorization).',
      'Export your own creator video from Meta Business Suite or Instagram Archive and upload it to Vidora Watermark Remover.',
    ];
  }
  return [
    'Verify the video link is public and not region-locked or deleted.',
    'Upload your local video file directly into Vidora Watermark Remover for AI processing and format conversion.',
  ];
}

function capitalize(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

export async function fetchVideoMetadata(rawUrl: string): Promise<VideoMetadataResult> {
  const validated = detectAndValidateVideoUrl(rawUrl);
  const ytDlpPath = await getYtDlpPath();

  try {
    const { stdout } = await execFileAsync(
      ytDlpPath,
      [
        '--dump-single-json',
        '--no-warnings',
        '--no-playlist',
        '--skip-download',
        '--socket-timeout',
        '15',
        validated.url,
      ],
      { maxBuffer: 10 * 1024 * 1024, timeout: 25000 }
    );

    const info = JSON.parse(stdout) as YtDlpInfo;
    const { formats, previewStreamUrl } = buildAvailableFormats(info);

    return {
      url: validated.url,
      platform: validated.platform,
      id: info.id || generateResourceId(),
      title: info.title || 'Untitled Video',
      author: info.uploader || info.channel || info.creator || capitalize(validated.platform),
      durationSec: typeof info.duration === 'number' ? Math.round(info.duration) : null,
      thumbnailUrl: info.thumbnail || null,
      previewStreamUrl,
      embedUrl: null,
      formats,
      downloadSupported: formats.length > 0,
      restrictionNotice: formats.length === 0 ? 'No downloadable media streams were returned for this URL.' : null,
      authorizedAlternatives: formats.length === 0 ? getAuthorizedAlternatives(validated.platform) : [],
    };
  } catch (err) {
    const errMsg =
      err && typeof err === 'object' && 'stderr' in err && typeof (err as { stderr: unknown }).stderr === 'string'
        ? (err as { stderr: string }).stderr
        : err instanceof Error
          ? err.message
          : 'Failed to inspect video URL.';

    // Try authorized oEmbed fallback so real title, thumbnail & embed still appear with clear explanation
    return await fetchAuthorizedOEmbedFallback(validated.url, validated.platform, errMsg);
  }
}

export async function startDownloadJob(params: {
  url: string;
  title: string;
  formatId: string;
  quality: string;
  format: 'mp4' | 'mp3';
  selector: string;
}): Promise<DownloadJob> {
  const validated = detectAndValidateVideoUrl(params.url);
  ensureStorageDirs();

  const ytDlpPath = await getYtDlpPath();
  const ffmpegPath = await getFfmpegPath();

  const jobId = generateResourceId();
  const safeBase = sanitizeFilename(params.title || 'vidora-video');
  const ext = params.format === 'mp3' ? 'mp3' : 'mp4';
  const fileName = `${safeBase}-${params.quality}.${ext}`;
  const tempPrefix = safeJoin(DOWNLOADS_DIR, jobId);
  const outputTemplate = `${tempPrefix}.%(ext)s`;
  const expectedOutputPath = `${tempPrefix}.${ext}`;

  const job: DownloadJob = {
    jobId,
    url: validated.url,
    platform: validated.platform,
    title: params.title || 'Untitled Video',
    quality: params.quality,
    format: params.format,
    status: 'queued',
    progress: 0,
    statusMessage: 'Initializing authorized stream download...',
    filePath: null,
    fileName,
    fileSizeBytes: null,
    error: null,
    createdAt: Date.now(),
  };

  downloadJobs.set(jobId, job);

  const args: string[] = [
    '--no-warnings',
    '--no-playlist',
    '--newline',
    '--progress',
    '--ffmpeg-location',
    path.dirname(ffmpegPath),
  ];

  if (params.format === 'mp3') {
    args.push(
      '-f',
      'bestaudio/best',
      '-x',
      '--audio-format',
      'mp3',
      '--audio-quality',
      '192K',
      '-o',
      outputTemplate,
      validated.url
    );
  } else {
    const safeSelector = /^[a-zA-Z0-9_\[\]<>=+\/]+$/.test(params.selector)
      ? params.selector
      : 'bestvideo+bestaudio/best';
    args.push(
      '-f',
      safeSelector,
      '--merge-output-format',
      'mp4',
      '-o',
      outputTemplate,
      validated.url
    );
  }

  const child = spawn(ytDlpPath, args, { shell: false });
  job.status = 'downloading';
  job.statusMessage = 'Downloading media stream...';

  let stderrBuf = '';

  child.stdout.on('data', (chunk: Buffer) => {
    const text = chunk.toString('utf8');
    const pctMatch = text.match(/\[download\]\s+(\d+(?:\.\d+)?)%/);
    if (pctMatch) {
      const pct = Math.min(92, Math.round(Number(pctMatch[1]) * 0.92));
      job.progress = Math.max(job.progress, pct);
      job.statusMessage = `Downloading stream (${Math.round(Number(pctMatch[1]))}%)...`;
    }
    if (text.includes('[ExtractAudio]') || text.includes('[Merger]')) {
      job.status = 'processing';
      job.progress = 95;
      job.statusMessage =
        params.format === 'mp3' ? 'Extracting MP3 audio track...' : 'Muxing video and audio into MP4...';
    }
  });

  child.stderr.on('data', (chunk: Buffer) => {
    stderrBuf += chunk.toString('utf8');
  });

  child.on('error', (err) => {
    job.status = 'failed';
    job.error = err.message;
    job.statusMessage = 'Download process failed.';
  });

  child.on('close', (code) => {
    if (code === 0 && fs.existsSync(expectedOutputPath)) {
      const stats = fs.statSync(expectedOutputPath);
      job.status = 'completed';
      job.progress = 100;
      job.filePath = expectedOutputPath;
      job.fileSizeBytes = stats.size;
      job.statusMessage = 'Ready to save';
      return;
    }

    // Check if yt-dlp wrote a file with slightly different extension before failing
    const files = fs.readdirSync(DOWNLOADS_DIR).filter((f) => f.startsWith(jobId + '.'));
    if (code === 0 && files.length > 0) {
      const actualPath = safeJoin(DOWNLOADS_DIR, files[0]);
      const stats = fs.statSync(actualPath);
      job.status = 'completed';
      job.progress = 100;
      job.filePath = actualPath;
      job.fileSizeBytes = stats.size;
      job.statusMessage = 'Ready to save';
      return;
    }

    job.status = 'failed';
    job.error = formatPlatformError(validated.platform, stderrBuf || `Exited with code ${code}`);
    job.statusMessage = 'Download unavailable for this source.';
  });

  return job;
}

export function getDownloadJob(jobId: string): DownloadJob | null {
  return downloadJobs.get(jobId) || null;
}
