export type SupportedPlatform = 'tiktok' | 'facebook' | 'instagram' | 'youtube';

export type PageRoute = 'home' | 'history' | 'watermark' | 'settings' | 'about' | 'help';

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

export interface VideoMetadata {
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

export interface DownloadHistoryItem {
  id: string;
  url: string;
  title: string;
  author: string;
  platform: SupportedPlatform;
  thumbnailUrl: string | null;
  downloadedAt: string;
  resolution: string;
  format: 'mp4' | 'mp3';
  fileSizeBytes: number | null;
  status: 'completed' | 'failed';
  sessionJobId?: string;
}

export interface VidoraSettings {
  preferredQuality: 'Original' | '1080p' | '720p' | '480p' | '360p' | '192kbps';
  defaultFormat: 'mp4' | 'mp3';
  theme: 'light' | 'dark' | 'system';
  autoSaveHistory: boolean;
  watermarkMode: 'ai-auto' | 'manual';
  watermarkExportFormat: 'mp4' | 'mov' | 'webm';
}

export interface UploadedVideoInfo {
  fileId: string;
  fileName: string;
  format: 'mp4' | 'mov' | 'webm';
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  hasAudio: boolean;
  fileSizeBytes: number;
}

export interface WatermarkKeyframe {
  timeSec: number;
  x: number;
  y: number;
  width: number;
  height: number;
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
