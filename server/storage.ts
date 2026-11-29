import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { resolveSafeStoragePath } from './validation.ts';

export const STORAGE_ROOT = path.resolve('/tmp/vidora-storage');
export const UPLOADS_DIR = path.join(STORAGE_ROOT, 'uploads');
export const PROCESSED_DIR = path.join(STORAGE_ROOT, 'processed');
export const DOWNLOADS_DIR = path.join(STORAGE_ROOT, 'downloads');
export const FRAMES_DIR = path.join(STORAGE_ROOT, 'frames');
export const BIN_DIR = path.join(STORAGE_ROOT, 'bin');

// Temporary files expire after 30 minutes
export const FILE_TTL_MS = 30 * 60 * 1000;

export function ensureStorageDirs(): void {
  for (const dir of [STORAGE_ROOT, UPLOADS_DIR, PROCESSED_DIR, DOWNLOADS_DIR, FRAMES_DIR, BIN_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
  }
}

export function generateResourceId(): string {
  return crypto.randomBytes(12).toString('hex');
}

export function safeJoin(dir: string, filename: string): string {
  return resolveSafeStoragePath(dir, filename);
}

export function cleanupExpiredFiles(): void {
  const now = Date.now();
  const targetDirs = [UPLOADS_DIR, PROCESSED_DIR, DOWNLOADS_DIR, FRAMES_DIR];

  for (const dir of targetDirs) {
    if (!fs.existsSync(dir)) continue;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      try {
        const stats = fs.statSync(fullPath);
        if (now - stats.mtimeMs > FILE_TTL_MS) {
          if (entry.isDirectory()) {
            fs.rmSync(fullPath, { recursive: true, force: true });
          } else {
            fs.unlinkSync(fullPath);
          }
        }
      } catch {
        // Ignore race conditions on cleanup
      }
    }
  }
}

let cleanupTimer: NodeJS.Timeout | null = null;

export function startStorageCleanupScheduler(): void {
  ensureStorageDirs();
  cleanupExpiredFiles();
  if (cleanupTimer) return;
  cleanupTimer = setInterval(cleanupExpiredFiles, 5 * 60 * 1000);
  cleanupTimer.unref();
}
