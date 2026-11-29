import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { BIN_DIR, ensureStorageDirs } from './storage.ts';

const execFileAsync = promisify(execFile);

const YTDLP_RELEASE_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp';

let cachedYtDlpPath: string | null = null;
let ytDlpInitPromise: Promise<string> | null = null;

async function findExecutable(candidates: string[]): Promise<string | null> {
  for (const candidate of candidates) {
    if (candidate.includes('/')) {
      if (fs.existsSync(candidate)) {
        try {
          fs.accessSync(candidate, fs.constants.X_OK);
          return candidate;
        } catch {
          // continue
        }
      }
    } else {
      try {
        const { stdout } = await execFileAsync('which', [candidate]);
        const resolved = stdout.trim().split('\n')[0];
        if (resolved) return resolved;
      } catch {
        // continue
      }
    }
  }
  return null;
}

export async function getFfmpegPath(): Promise<string> {
  const found = await findExecutable(['ffmpeg', '/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg']);
  if (!found) {
    throw new Error('FFmpeg binary is not available on the server.');
  }
  return found;
}

export async function getFfprobePath(): Promise<string> {
  const found = await findExecutable(['ffprobe', '/usr/bin/ffprobe', '/usr/local/bin/ffprobe']);
  if (!found) {
    throw new Error('FFprobe binary is not available on the server.');
  }
  return found;
}

export async function getYtDlpPath(): Promise<string> {
  if (cachedYtDlpPath && fs.existsSync(cachedYtDlpPath)) {
    return cachedYtDlpPath;
  }
  if (ytDlpInitPromise) {
    return ytDlpInitPromise;
  }

  ytDlpInitPromise = (async () => {
    ensureStorageDirs();
    const localBin = path.join(BIN_DIR, 'yt-dlp');
    const found = await findExecutable(['yt-dlp', '/tmp/bin/yt-dlp', localBin, '/usr/local/bin/yt-dlp', '/usr/bin/yt-dlp']);
    if (found) {
      cachedYtDlpPath = found;
      return found;
    }

    const res = await fetch(YTDLP_RELEASE_URL, { redirect: 'follow' });
    if (!res.ok) {
      throw new Error(`Unable to initialize media extractor service (HTTP ${res.status}).`);
    }
    const arrayBuffer = await res.arrayBuffer();
    fs.writeFileSync(localBin, Buffer.from(arrayBuffer));
    fs.chmodSync(localBin, 0o755);
    cachedYtDlpPath = localBin;
    return localBin;
  })();

  try {
    return await ytDlpInitPromise;
  } finally {
    ytDlpInitPromise = null;
  }
}
