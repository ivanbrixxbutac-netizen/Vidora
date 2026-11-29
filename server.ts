import 'dotenv/config';
import express, { Request, Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import { fetchVideoMetadata, getDownloadJob, startDownloadJob } from './server/extractor.ts';
import { getYtDlpPath } from './server/mediaTools.ts';
import {
  UPLOADS_DIR,
  ensureStorageDirs,
  generateResourceId,
  safeJoin,
  startStorageCleanupScheduler,
} from './server/storage.ts';
import {
  buildContentDisposition,
  detectAndValidateVideoUrl,
  isAllowedThumbnailUrl,
  isValidResourceId,
} from './server/validation.ts';
import {
  WatermarkRegion,
  detectWatermarksWithAI,
  getUploadedVideo,
  getWatermarkJob,
  importDownloadedFileToWatermarkStudio,
  inspectAndRegisterUploadedVideo,
  startWatermarkRemovalJob,
} from './server/watermarkAI.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

ensureStorageDirs();
startStorageCleanupScheduler();

// Pre-warm yt-dlp binary check in background
getYtDlpPath().catch(() => {
  // Handled cleanly per request if needed
});

const ALLOWED_VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.webm']);
const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'application/octet-stream',
]);

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      ensureStorageDirs();
      cb(null, UPLOADS_DIR);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const safeExt = ALLOWED_VIDEO_EXTENSIONS.has(ext) ? ext : '.mp4';
      cb(null, `${generateResourceId()}${safeExt}`);
    },
  }),
  limits: {
    fileSize: 150 * 1024 * 1024, // 150 MB max upload limit
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const mimeOk =
      !file.mimetype ||
      file.mimetype.startsWith('video/') ||
      ALLOWED_VIDEO_MIMES.has(file.mimetype);
    if (!ALLOWED_VIDEO_EXTENSIONS.has(ext) || !mimeOk) {
      cb(new Error('Only MP4, MOV, and WEBM video files are supported.'));
      return;
    }
    cb(null, true);
  },
});

function streamVideoWithRanges(req: Request, res: Response, filePath: string, mimeType: string) {
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Video file not found or expired.' });
    return;
  }

  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;

  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;

    if (Number.isNaN(start) || start < 0 || start >= fileSize || end >= fileSize || start > end) {
      res.status(416).set('Content-Range', `bytes */${fileSize}`).end();
      return;
    }

    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': mimeType,
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Accept-Ranges': 'bytes',
      'Content-Type': mimeType,
    });
    fs.createReadStream(filePath).pipe(res);
  }
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Safe thumbnail proxy for CDN hotlink protection
  app.get('/api/thumbnail', async (req, res) => {
    const allowedUrl = isAllowedThumbnailUrl(req.query.url);
    if (!allowedUrl) {
      res.status(400).json({ error: 'Invalid or unverified thumbnail source.' });
      return;
    }

    try {
      const upstream = await fetch(allowedUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        },
        signal: AbortSignal.timeout(8000),
      });
      if (!upstream.ok) {
        res.status(upstream.status).end();
        return;
      }
      const contentType = upstream.headers.get('content-type') || 'image/jpeg';
      if (!contentType.startsWith('image/')) {
        res.status(400).end();
        return;
      }
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=1800');
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.send(buf);
    } catch {
      res.status(502).end();
    }
  });

  // Fetch video metadata and available formats
  app.post('/api/fetch-video', async (req, res) => {
    try {
      const urlInput = req.body?.url;
      detectAndValidateVideoUrl(urlInput);
      const metadata = await fetchVideoMetadata(urlInput);
      res.json(metadata);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to fetch video metadata.';
      res.status(400).json({ error: message });
    }
  });

  // Start authorized download job
  app.post('/api/download/start', async (req, res) => {
    try {
      const { url, title, formatId, quality, format, selector } = req.body || {};
      detectAndValidateVideoUrl(url);
      if (format !== 'mp4' && format !== 'mp3') {
        res.status(400).json({ error: 'Unsupported download format requested.' });
        return;
      }
      const job = await startDownloadJob({
        url,
        title: typeof title === 'string' ? title : 'Vidora Video',
        formatId: typeof formatId === 'string' ? formatId : 'mp4-original',
        quality: typeof quality === 'string' ? quality : 'Original',
        format,
        selector: typeof selector === 'string' ? selector : 'bestvideo+bestaudio/best',
      });
      res.json({
        jobId: job.jobId,
        status: job.status,
        progress: job.progress,
        statusMessage: job.statusMessage,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to start download.';
      res.status(400).json({ error: message });
    }
  });

  // Poll download job status
  app.get('/api/download/status/:jobId', (req, res) => {
    const { jobId } = req.params;
    if (!isValidResourceId(jobId)) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const job = getDownloadJob(jobId);
    if (!job) {
      res.status(404).json({ error: 'Download job not found or expired.' });
      return;
    }
    res.json({
      jobId: job.jobId,
      status: job.status,
      progress: job.progress,
      statusMessage: job.statusMessage,
      fileName: job.fileName,
      fileSizeBytes: job.fileSizeBytes,
      format: job.format,
      error: job.error,
    });
  });

  // Serve finished download file
  app.get('/api/download/file/:jobId', (req, res) => {
    const { jobId } = req.params;
    if (!isValidResourceId(jobId)) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const job = getDownloadJob(jobId);
    if (!job || job.status !== 'completed' || !job.filePath || !fs.existsSync(job.filePath)) {
      res.status(404).json({ error: 'Downloaded file is no longer available.' });
      return;
    }
    const mime = job.format === 'mp3' ? 'audio/mpeg' : 'video/mp4';
    res.setHeader('Content-Type', mime);
    res.setHeader(
      'Content-Disposition',
      buildContentDisposition(job.fileName || `vidora.${job.format}`, `vidora-video.${job.format}`)
    );
    res.sendFile(job.filePath);
  });

  // Import a completed MP4 download directly into Watermark Studio
  app.post('/api/watermark/import-download/:jobId', async (req, res) => {
    const { jobId } = req.params;
    if (!isValidResourceId(jobId)) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const job = getDownloadJob(jobId);
    if (!job || job.status !== 'completed' || !job.filePath || !fs.existsSync(job.filePath)) {
      res.status(404).json({ error: 'Downloaded file not found or expired.' });
      return;
    }
    if (job.format === 'mp3') {
      res.status(400).json({ error: 'Audio-only MP3 files cannot be processed in Watermark Remover.' });
      return;
    }
    try {
      const info = await importDownloadedFileToWatermarkStudio(
        job.filePath,
        job.fileName || 'video.mp4'
      );
      res.json({
        fileId: info.fileId,
        fileName: info.fileName,
        format: info.format,
        width: info.width,
        height: info.height,
        fps: info.fps,
        durationSec: info.durationSec,
        hasAudio: info.hasAudio,
        fileSizeBytes: info.fileSizeBytes,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to load video into Watermark Studio.',
      });
    }
  });

  // Upload user video for watermark removal
  app.post('/api/watermark/upload', (req, res) => {
    upload.single('video')(req, res, async (uploadErr) => {
      if (uploadErr) {
        const msg =
          uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE'
            ? 'Video exceeds the 150 MB maximum upload size.'
            : uploadErr.message || 'Upload failed.';
        res.status(400).json({ error: msg });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Please select an MP4, MOV, or WEBM video file.' });
        return;
      }

      try {
        const fileId = path.basename(req.file.filename, path.extname(req.file.filename));
        const info = await inspectAndRegisterUploadedVideo(
          req.file.path,
          req.file.originalname,
          fileId
        );
        res.json({
          fileId: info.fileId,
          fileName: info.fileName,
          format: info.format,
          width: info.width,
          height: info.height,
          fps: info.fps,
          durationSec: info.durationSec,
          hasAudio: info.hasAudio,
          fileSizeBytes: info.fileSizeBytes,
        });
      } catch (err) {
        if (req.file && fs.existsSync(req.file.path)) {
          fs.unlinkSync(req.file.path);
        }
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Failed to read uploaded video.',
        });
      }
    });
  });

  // Stream uploaded original video for interactive canvas & before-preview
  app.get('/api/watermark/preview/:fileId', (req, res) => {
    const { fileId } = req.params;
    if (!isValidResourceId(fileId)) {
      res.status(400).json({ error: 'Invalid file ID.' });
      return;
    }
    const video = getUploadedVideo(fileId);
    if (!video) {
      res.status(404).json({ error: 'Uploaded video not found or expired.' });
      return;
    }
    const mime =
      video.format === 'mov'
        ? 'video/quicktime'
        : video.format === 'webm'
          ? 'video/webm'
          : 'video/mp4';
    streamVideoWithRanges(req, res, video.filePath, mime);
  });

  // AI automatic watermark detection via Gemini Vision
  app.post('/api/watermark/detect', async (req, res) => {
    const fileId = req.body?.fileId;
    if (!isValidResourceId(fileId)) {
      res.status(400).json({ error: 'Invalid file ID.' });
      return;
    }
    try {
      const regions = await detectWatermarksWithAI(fileId);
      res.json({ regions });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI watermark detection failed.';
      res.status(500).json({ error: message });
    }
  });

  // Process watermark removal
  app.post('/api/watermark/process', async (req, res) => {
    const { fileId, regions, outputFormat, rightsConfirmed } = req.body || {};
    if (!rightsConfirmed) {
      res.status(400).json({
        error: 'Please confirm that you own this video or have permission from the creator to modify it.',
      });
      return;
    }
    if (!isValidResourceId(fileId)) {
      res.status(400).json({ error: 'Invalid video file ID.' });
      return;
    }
    if (outputFormat !== 'mp4' && outputFormat !== 'mov' && outputFormat !== 'webm') {
      res.status(400).json({ error: 'Output format must be MP4, MOV, or WEBM.' });
      return;
    }

    try {
      const job = await startWatermarkRemovalJob({
        fileId,
        regions: Array.isArray(regions) ? (regions as WatermarkRegion[]) : [],
        outputFormat,
      });
      res.json({
        jobId: job.jobId,
        status: job.status,
        progress: job.progress,
        statusMessage: job.statusMessage,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to start watermark removal.',
      });
    }
  });

  // Poll watermark removal progress
  app.get('/api/watermark/status/:jobId', (req, res) => {
    const { jobId } = req.params;
    if (!isValidResourceId(jobId)) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const job = getWatermarkJob(jobId);
    if (!job) {
      res.status(404).json({ error: 'Watermark job not found or expired.' });
      return;
    }
    res.json({
      jobId: job.jobId,
      status: job.status,
      progress: job.progress,
      statusMessage: job.statusMessage,
      outputFormat: job.outputFormat,
      outputFileName: job.outputFileName,
      outputSizeBytes: job.outputSizeBytes,
      error: job.error,
    });
  });

  // Stream processed video for After preview
  app.get('/api/watermark/result-preview/:jobId', (req, res) => {
    const { jobId } = req.params;
    if (!isValidResourceId(jobId)) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const job = getWatermarkJob(jobId);
    if (!job || job.status !== 'completed' || !job.outputPath) {
      res.status(404).json({ error: 'Processed video not ready or expired.' });
      return;
    }
    const mime =
      job.outputFormat === 'mov'
        ? 'video/quicktime'
        : job.outputFormat === 'webm'
          ? 'video/webm'
          : 'video/mp4';
    streamVideoWithRanges(req, res, job.outputPath, mime);
  });

  // Export/download clean watermark-free video
  app.get('/api/watermark/export/:jobId', (req, res) => {
    const { jobId } = req.params;
    if (!isValidResourceId(jobId)) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const job = getWatermarkJob(jobId);
    if (!job || job.status !== 'completed' || !job.outputPath || !fs.existsSync(job.outputPath)) {
      res.status(404).json({ error: 'Processed video is not available or expired.' });
      return;
    }
    const mime =
      job.outputFormat === 'mov'
        ? 'video/quicktime'
        : job.outputFormat === 'webm'
          ? 'video/webm'
          : 'video/mp4';
    res.setHeader('Content-Type', mime);
    res.setHeader(
      'Content-Disposition',
      buildContentDisposition(
        job.outputFileName || `vidora-clean.${job.outputFormat}`,
        `vidora-clean.${job.outputFormat}`
      )
    );
    res.sendFile(job.outputPath);
  });

  // Mount Vite middleware in dev, or serve static dist in production
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(safeJoin(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Vidora server running on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start Vidora server:', err);
  process.exit(1);
});
