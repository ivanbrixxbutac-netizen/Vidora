import path from 'path';

export type SupportedPlatform = 'tiktok' | 'facebook' | 'instagram' | 'youtube';

const PLATFORM_HOST_ALLOWLIST: Record<SupportedPlatform, string[]> = {
  tiktok: [
    'tiktok.com',
    'www.tiktok.com',
    'm.tiktok.com',
    'vm.tiktok.com',
    'vt.tiktok.com',
  ],
  facebook: [
    'facebook.com',
    'www.facebook.com',
    'm.facebook.com',
    'web.facebook.com',
    'fb.watch',
    'fb.com',
    'www.fb.com',
  ],
  instagram: [
    'instagram.com',
    'www.instagram.com',
    'm.instagram.com',
    'instagr.am',
  ],
  youtube: [
    'youtube.com',
    'www.youtube.com',
    'm.youtube.com',
    'music.youtube.com',
    'youtu.be',
    'youtube-nocookie.com',
    'www.youtube-nocookie.com',
  ],
};

const THUMBNAIL_HOST_SUFFIXES = [
  'ytimg.com',
  'ggpht.com',
  'youtube.com',
  'tiktokcdn.com',
  'tiktokcdn-us.com',
  'tiktokcdn-eu.com',
  'muscdn.com',
  'tiktokv.com',
  'fbcdn.net',
  'cdninstagram.com',
  'fbsbx.com',
];

const PRIVATE_IP_REGEX =
  /^(127\.|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|169\.254\.|0\.|::1$|fc00:|fe80:|fd)/i;

export interface ValidatedVideoUrl {
  url: string;
  platform: SupportedPlatform;
  hostname: string;
}

export function detectAndValidateVideoUrl(rawInput: unknown): ValidatedVideoUrl {
  if (typeof rawInput !== 'string') {
    throw new Error('Please provide a valid video URL.');
  }

  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 2048) {
    throw new Error('URL must be between 1 and 2048 characters.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid URL format. Please paste a complete link starting with https://');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only HTTP and HTTPS video links are supported.');
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || PRIVATE_IP_REGEX.test(host) || /^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    throw new Error('Local or IP-based URLs are not permitted.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('URLs containing embedded credentials are not permitted.');
  }

  for (const [platform, hosts] of Object.entries(PLATFORM_HOST_ALLOWLIST) as [
    SupportedPlatform,
    string[],
  ][]) {
    if (hosts.includes(host)) {
      return {
        url: parsed.toString(),
        platform,
        hostname: host,
      };
    }
  }

  throw new Error(
    'Unsupported platform. Vidora supports links from TikTok, Facebook, Instagram, and YouTube.'
  );
}

export function isAllowedThumbnailUrl(rawInput: unknown): string | null {
  if (typeof rawInput !== 'string' || rawInput.length > 2048) return null;
  let parsed: URL;
  try {
    parsed = new URL(rawInput);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || PRIVATE_IP_REGEX.test(host)) {
    return null;
  }
  const allowed = THUMBNAIL_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`)
  );
  return allowed ? parsed.toString() : null;
}

export function isValidResourceId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(id);
}

export function sanitizeFilename(name: string, fallback = 'vidora-video'): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 96);
  return cleaned || fallback;
}

export function buildContentDisposition(fileName: string, fallback = 'vidora-video.mp4'): string {
  const utf8Name = sanitizeFilename(fileName, fallback);
  const asciiName = utf8Name
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/["\\;]/g, '')
    .replace(/\s+/g, ' ')
    .trim() || fallback;
  return `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(utf8Name)}`;
}

export function resolveSafeStoragePath(baseDir: string, fileName: string): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, fileName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Access denied: invalid file path.');
  }
  return resolvedTarget;
}
