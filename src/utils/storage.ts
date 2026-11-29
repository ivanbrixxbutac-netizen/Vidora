import { DownloadHistoryItem, VidoraSettings } from '../types/vidora';

const HISTORY_KEY = 'vidora_download_history_v1';
const SETTINGS_KEY = 'vidora_settings_v1';

export const DEFAULT_SETTINGS: VidoraSettings = {
  preferredQuality: '1080p',
  defaultFormat: 'mp4',
  theme: 'light',
  autoSaveHistory: true,
  watermarkMode: 'ai-auto',
  watermarkExportFormat: 'mp4',
};

export function loadSettings(): VidoraSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<VidoraSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: VidoraSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export function applyThemeToDocument(theme: VidoraSettings['theme']): void {
  const root = document.documentElement;
  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = theme === 'dark' || (theme === 'system' && prefersDark);
  root.classList.toggle('dark', isDark);
}

export function loadHistory(): DownloadHistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DownloadHistoryItem[]) : [];
  } catch {
    return [];
  }
}

export function saveHistory(items: DownloadHistoryItem[]): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, 100)));
  } catch {
    // Ignore storage quota errors
  }
}
