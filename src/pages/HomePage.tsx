import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ClipboardPaste,
  Download,
  Eraser,
  ExternalLink,
  FileAudio,
  Film,
  Loader2,
  Play,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { PlatformIcon, VidoraLogoMark } from '../components/BrandIcons';
import { ThumbnailImage } from '../components/ThumbnailImage';
import {
  DownloadHistoryItem,
  PageRoute,
  SupportedPlatform,
  VideoFormatOption,
  VideoMetadata,
  VidoraSettings,
} from '../types/vidora';
import {
  PLATFORM_LABELS,
  detectPlatformFromUrl,
  formatBytes,
  formatDateTime,
  formatDuration,
} from '../utils/platform';

interface HomePageProps {
  settings: VidoraSettings;
  history: DownloadHistoryItem[];
  initialUrlToFetch: string | null;
  onClearInitialUrl: () => void;
  onAddHistory: (item: DownloadHistoryItem) => void;
  onNavigate: (page: PageRoute) => void;
  onSendJobToWatermark: (jobId: string) => void;
}

const PLATFORM_TIPS: Record<SupportedPlatform, { formats: string; example: string }> = {
  tiktok: {
    formats: 'MP4 HD / Original · MP3 Audio',
    example: 'https://www.tiktok.com/@creator/video/... or vm.tiktok.com/...',
  },
  facebook: {
    formats: 'Public Videos & Reels · MP4 / MP3',
    example: 'https://www.facebook.com/watch?v=... or fb.watch/...',
  },
  instagram: {
    formats: 'Public Reels, Posts & IGTV · MP4 / MP3',
    example: 'https://www.instagram.com/reel/... or instagram.com/p/...',
  },
  youtube: {
    formats: 'Videos & Shorts · 360p–4K / MP3',
    example: 'https://www.youtube.com/watch?v=... or youtu.be/...',
  },
};

export function HomePage({
  settings,
  history,
  initialUrlToFetch,
  onClearInitialUrl,
  onAddHistory,
  onNavigate,
  onSendJobToWatermark,
}: HomePageProps) {
  const [urlInput, setUrlInput] = useState('');
  const [selectedTipPlatform, setSelectedTipPlatform] = useState<SupportedPlatform | null>(null);
  const [clipboardMessage, setClipboardMessage] = useState<string | null>(null);

  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [metadata, setMetadata] = useState<VideoMetadata | null>(null);
  const [selectedFormatId, setSelectedFormatId] = useState<string>('');
  const [showEmbedPlayer, setShowEmbedPlayer] = useState(false);

  const [downloadState, setDownloadState] = useState<{
    active: boolean;
    jobId: string | null;
    progress: number;
    statusMessage: string;
    completed: boolean;
    completedFormat: 'mp4' | 'mp3' | null;
    error: string | null;
  }>({
    active: false,
    jobId: null,
    progress: 0,
    statusMessage: '',
    completed: false,
    completedFormat: null,
    error: null,
  });

  const inputRef = useRef<HTMLInputElement>(null);
  const pollTimerRef = useRef<number | null>(null);

  const detectedPlatform = detectPlatformFromUrl(urlInput);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (initialUrlToFetch) {
      setUrlInput(initialUrlToFetch);
      onClearInitialUrl();
      void handleFetchVideo(initialUrlToFetch);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialUrlToFetch]);

  const chooseDefaultFormat = (formats: VideoFormatOption[]): string => {
    if (formats.length === 0) return '';
    if (settings.defaultFormat === 'mp3') {
      const mp3 = formats.find((f) => f.format === 'mp3');
      if (mp3) return mp3.id;
    }
    if (settings.preferredQuality === 'Original') {
      return formats[0].id;
    }
    const exact = formats.find((f) => f.quality === settings.preferredQuality);
    if (exact) return exact.id;
    const mp4 = formats.find((f) => f.format === 'mp4');
    return mp4 ? mp4.id : formats[0].id;
  };

  const handlePasteLink = async () => {
    setClipboardMessage(null);
    try {
      if (!navigator.clipboard || !navigator.clipboard.readText) {
        setClipboardMessage('Clipboard access is unavailable in this browser. Paste manually with Ctrl+V / Cmd+V.');
        inputRef.current?.focus();
        return;
      }
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setClipboardMessage('Your clipboard is empty. Copy a video URL first.');
        return;
      }
      setUrlInput(text.trim());
      setFetchError(null);
    } catch {
      setClipboardMessage('Clipboard permission was denied. Please paste the link directly into the box.');
      inputRef.current?.focus();
    }
  };

  const handleFetchVideo = async (overrideUrl?: string) => {
    const targetUrl = (overrideUrl ?? urlInput).trim();
    setClipboardMessage(null);
    setFetchError(null);
    setShowEmbedPlayer(false);

    if (pollTimerRef.current) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    setDownloadState({
      active: false,
      jobId: null,
      progress: 0,
      statusMessage: '',
      completed: false,
      completedFormat: null,
      error: null,
    });

    if (!targetUrl) {
      setFetchError('Please paste a TikTok, Facebook, Instagram, or YouTube video link.');
      return;
    }

    const detected = detectPlatformFromUrl(targetUrl);
    if (!detected) {
      setFetchError(
        'Please enter a valid URL from TikTok, Facebook, Instagram, or YouTube (including https://).'
      );
      return;
    }

    setFetching(true);
    setMetadata(null);

    try {
      const res = await fetch('/api/fetch-video', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: targetUrl }),
      });

      const data = (await res.json()) as VideoMetadata & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Could not retrieve video information.');
      }

      setMetadata(data);
      setSelectedFormatId(chooseDefaultFormat(data.formats));
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : 'Unable to fetch video metadata.');
    } finally {
      setFetching(false);
    }
  };

  const triggerFileSave = (jobId: string, fileName: string | null) => {
    const link = document.createElement('a');
    link.href = `/api/download/file/${encodeURIComponent(jobId)}`;
    link.download = fileName || 'vidora-video.mp4';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleStartDownload = async () => {
    if (!metadata || !metadata.downloadSupported) return;
    const chosen = metadata.formats.find((f) => f.id === selectedFormatId) || metadata.formats[0];
    if (!chosen) return;

    if (pollTimerRef.current) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }

    setDownloadState({
      active: true,
      jobId: null,
      progress: 5,
      statusMessage: 'Starting authorized download...',
      completed: false,
      completedFormat: null,
      error: null,
    });

    try {
      const res = await fetch('/api/download/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: metadata.url,
          title: metadata.title,
          formatId: chosen.id,
          quality: chosen.quality,
          format: chosen.format,
          selector: chosen.selector,
        }),
      });
      const startData = (await res.json()) as {
        jobId?: string;
        statusMessage?: string;
        error?: string;
      };
      if (!res.ok || !startData.jobId) {
        throw new Error(startData.error || 'Unable to start download.');
      }

      const jobId = startData.jobId;
      setDownloadState((prev) => ({
        ...prev,
        jobId,
        statusMessage: startData.statusMessage || 'Downloading...',
      }));

      pollTimerRef.current = window.setInterval(async () => {
        try {
          const statusRes = await fetch(`/api/download/status/${encodeURIComponent(jobId)}`);
          const statusData = (await statusRes.json()) as {
            status: string;
            progress: number;
            statusMessage: string;
            fileName: string | null;
            fileSizeBytes: number | null;
            format: 'mp4' | 'mp3';
            error: string | null;
          };

          if (!statusRes.ok) {
            throw new Error(statusData.error || 'Download status unavailable.');
          }

          if (statusData.status === 'completed') {
            if (pollTimerRef.current) {
              window.clearInterval(pollTimerRef.current);
              pollTimerRef.current = null;
            }

            setDownloadState({
              active: false,
              jobId,
              progress: 100,
              statusMessage: 'Download complete',
              completed: true,
              completedFormat: statusData.format,
              error: null,
            });

            if (settings.autoSaveHistory) {
              onAddHistory({
                id: `${jobId}-${Date.now()}`,
                url: metadata.url,
                title: metadata.title,
                author: metadata.author,
                platform: metadata.platform,
                thumbnailUrl: metadata.thumbnailUrl,
                downloadedAt: new Date().toISOString(),
                resolution: chosen.quality,
                format: chosen.format,
                fileSizeBytes: statusData.fileSizeBytes ?? chosen.fileSizeBytes,
                status: 'completed',
                sessionJobId: jobId,
              });
            }

            triggerFileSave(jobId, statusData.fileName);
          } else if (statusData.status === 'failed') {
            if (pollTimerRef.current) {
              window.clearInterval(pollTimerRef.current);
              pollTimerRef.current = null;
            }
            setDownloadState({
              active: false,
              jobId,
              progress: 0,
              statusMessage: '',
              completed: false,
              completedFormat: null,
              error: statusData.error || 'Download failed.',
            });
            if (settings.autoSaveHistory) {
              onAddHistory({
                id: `${jobId}-${Date.now()}`,
                url: metadata.url,
                title: metadata.title,
                author: metadata.author,
                platform: metadata.platform,
                thumbnailUrl: metadata.thumbnailUrl,
                downloadedAt: new Date().toISOString(),
                resolution: chosen.quality,
                format: chosen.format,
                fileSizeBytes: null,
                status: 'failed',
              });
            }
          } else {
            setDownloadState((prev) => ({
              ...prev,
              progress: statusData.progress,
              statusMessage: statusData.statusMessage,
            }));
          }
        } catch (pollErr) {
          if (pollTimerRef.current) {
            window.clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
          }
          setDownloadState({
            active: false,
            jobId,
            progress: 0,
            statusMessage: '',
            completed: false,
            completedFormat: null,
            error: pollErr instanceof Error ? pollErr.message : 'Lost connection to download service.',
          });
        }
      }, 750);
    } catch (err) {
      setDownloadState({
        active: false,
        jobId: null,
        progress: 0,
        statusMessage: '',
        completed: false,
        completedFormat: null,
        error: err instanceof Error ? err.message : 'Download failed.',
      });
    }
  };

  const recentDownloads = history.slice(0, 4);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 md:py-14 space-y-12">
      {/* Hero & URL Input Section */}
      <section className="max-w-3xl mx-auto text-center space-y-6">
        <div className="inline-flex items-center gap-2.5 text-sm font-medium text-blue-600 dark:text-blue-400">
          <VidoraLogoMark className="w-6 h-6" />
          <span>Download Videos. Enjoy Without Limits.</span>
        </div>

        <div className="space-y-3">
          <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
            Video Downloader
          </h1>
          <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 max-w-xl mx-auto">
            Download videos from your favorite platforms.
          </p>
        </div>

        {/* Large URL Input Box */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleFetchVideo();
          }}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-2 sm:p-2.5 shadow-sm focus-within:border-blue-600 dark:focus-within:border-blue-500 transition-colors"
        >
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative flex-1 flex items-center">
              <div className="pl-3 pr-2 text-slate-400 dark:text-slate-500 shrink-0">
                {detectedPlatform ? (
                  <span className="text-blue-600 dark:text-blue-400" title={PLATFORM_LABELS[detectedPlatform]}>
                    <PlatformIcon platform={detectedPlatform} className="w-5 h-5" />
                  </span>
                ) : (
                  <Search className="w-5 h-5" />
                )}
              </div>
              <input
                ref={inputRef}
                type="url"
                inputMode="url"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  if (fetchError) setFetchError(null);
                }}
                placeholder="Paste a TikTok, Facebook, Instagram, or YouTube link..."
                aria-label="Video URL"
                className="w-full min-h-[48px] bg-transparent text-sm sm:text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none pr-3"
              />
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handlePasteLink()}
                className="min-h-[46px] px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
              >
                <ClipboardPaste className="w-4 h-4" />
                <span>Paste Link</span>
              </button>

              <button
                type="submit"
                disabled={fetching}
                className="flex-1 sm:flex-initial min-h-[46px] px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
              >
                {fetching ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Fetching...</span>
                  </>
                ) : (
                  <>
                    <span>Fetch Video</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </div>
        </form>

        {/* Detected Platform Inline Notice */}
        {detectedPlatform && (
          <div className="flex items-center justify-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-400">
            <PlatformIcon platform={detectedPlatform} className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>Detected platform: {PLATFORM_LABELS[detectedPlatform]}</span>
          </div>
        )}

        {clipboardMessage && (
          <p className="text-xs text-amber-700 dark:text-amber-400">{clipboardMessage}</p>
        )}

        {/* Supported Platform Icons */}
        <div className="pt-2 space-y-3">
          <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3">
            {(['tiktok', 'facebook', 'instagram', 'youtube'] as SupportedPlatform[]).map((p) => {
              const isSelected = selectedTipPlatform === p || detectedPlatform === p;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setSelectedTipPlatform(selectedTipPlatform === p ? null : p)}
                  className={`min-h-[44px] px-4 py-2 rounded-xl border text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                    isSelected
                      ? 'border-blue-600 dark:border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <PlatformIcon platform={p} className="w-4 h-4" />
                  <span>{PLATFORM_LABELS[p]}</span>
                </button>
              );
            })}
          </div>

          {selectedTipPlatform && (
            <div className="text-xs text-slate-600 dark:text-slate-400 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 max-w-xl mx-auto text-left">
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                {PLATFORM_LABELS[selectedTipPlatform]} · {PLATFORM_TIPS[selectedTipPlatform].formats}
              </div>
              <div className="mt-1 font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {PLATFORM_TIPS[selectedTipPlatform].example}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Error State */}
      {fetchError && (
        <section
          role="alert"
          className="max-w-3xl mx-auto bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 rounded-2xl p-4 sm:p-5 flex items-start gap-3"
        >
          <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-red-900 dark:text-red-200">
              Unable to Fetch Video
            </h2>
            <p className="text-sm text-red-800 dark:text-red-300">{fetchError}</p>
          </div>
        </section>
      )}

      {/* Loading Skeleton */}
      {fetching && (
        <section
          aria-label="Loading video preview"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 animate-pulse"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 aspect-video rounded-xl bg-slate-200 dark:bg-slate-800" />
            <div className="lg:col-span-7 space-y-4">
              <div className="h-6 w-3/4 bg-slate-200 dark:bg-slate-800 rounded" />
              <div className="h-4 w-1/3 bg-slate-200 dark:bg-slate-800 rounded" />
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-4">
                <div className="h-16 bg-slate-200 dark:bg-slate-800 rounded-xl" />
                <div className="h-16 bg-slate-200 dark:bg-slate-800 rounded-xl" />
                <div className="h-16 bg-slate-200 dark:bg-slate-800 rounded-xl" />
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Video Preview & Download Options */}
      {metadata && !fetching && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-7 space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Video Preview Area */}
            <div className="lg:col-span-5 space-y-3">
              <div className="relative aspect-video rounded-xl overflow-hidden bg-slate-950 border border-slate-200 dark:border-slate-800">
                {metadata.previewStreamUrl ? (
                  <video
                    src={metadata.previewStreamUrl}
                    poster={metadata.thumbnailUrl ? `/api/thumbnail?url=${encodeURIComponent(metadata.thumbnailUrl)}` : undefined}
                    controls
                    playsInline
                    preload="metadata"
                    className="w-full h-full object-contain bg-black"
                  />
                ) : showEmbedPlayer && metadata.embedUrl ? (
                  <iframe
                    src={metadata.embedUrl}
                    title={metadata.title}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    className="w-full h-full border-0"
                  />
                ) : (
                  <>
                    <ThumbnailImage src={metadata.thumbnailUrl} alt={metadata.title} />
                    {metadata.embedUrl && (
                      <button
                        type="button"
                        onClick={() => setShowEmbedPlayer(true)}
                        className="absolute inset-0 flex items-center justify-center bg-black/35 hover:bg-black/45 transition-colors"
                        aria-label="Play official embedded preview"
                      >
                        <span className="w-14 h-14 rounded-full bg-white/95 text-slate-900 flex items-center justify-center shadow-lg">
                          <Play className="w-6 h-6 ml-0.5 fill-current" />
                        </span>
                      </button>
                    )}
                  </>
                )}
              </div>

              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <div className="flex items-center gap-2">
                  <PlatformIcon platform={metadata.platform} className="w-4 h-4" />
                  <span>{PLATFORM_LABELS[metadata.platform]}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">{formatDuration(metadata.durationSec)}</span>
                </div>
                <a
                  href={metadata.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-200"
                >
                  <span>Original Link</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>

            {/* Metadata & Download Options */}
            <div className="lg:col-span-7 space-y-5">
              <div className="space-y-1.5">
                <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white leading-snug">
                  {metadata.title}
                </h2>
                <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
                  <span>{metadata.author}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">Duration {formatDuration(metadata.durationSec)}</span>
                </div>
              </div>

              {metadata.downloadSupported && metadata.formats.length > 0 ? (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Available Formats &amp; Resolutions
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {metadata.formats.map((opt) => {
                        const active = selectedFormatId === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setSelectedFormatId(opt.id)}
                            className={`min-h-[56px] p-3 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors ${
                              active
                                ? 'border-blue-600 dark:border-blue-500 bg-blue-50/70 dark:bg-blue-950/40'
                                : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              {opt.format === 'mp3' ? (
                                <FileAudio className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                              ) : (
                                <Film className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                              )}
                              <div className="min-w-0">
                                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                  {opt.label}
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                  {opt.format.toUpperCase()}
                                </div>
                              </div>
                            </div>
                            <span className="text-xs font-mono-tabular text-slate-600 dark:text-slate-300 shrink-0">
                              {formatBytes(opt.fileSizeBytes)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Download Progress Bar */}
                  {(downloadState.active || downloadState.completed) && (
                    <div className="space-y-2 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                      <div className="flex items-center justify-between text-xs font-medium">
                        <span className="text-slate-700 dark:text-slate-200">
                          {downloadState.statusMessage}
                        </span>
                        <span className="font-mono-tabular text-slate-900 dark:text-white">
                          {downloadState.progress}%
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                        <div
                          className={`h-full transition-all duration-300 ${
                            downloadState.completed ? 'bg-emerald-600' : 'bg-blue-600'
                          }`}
                          style={{ width: `${downloadState.progress}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {downloadState.error && (
                    <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{downloadState.error}</span>
                    </div>
                  )}

                  {/* Download CTA & Secondary Watermark Action */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
                    <button
                      type="button"
                      disabled={downloadState.active}
                      onClick={() => void handleStartDownload()}
                      className="min-h-[48px] px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                    >
                      {downloadState.active ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Processing Download...</span>
                        </>
                      ) : (
                        <>
                          <Download className="w-4 h-4" />
                          <span>Download File</span>
                        </>
                      )}
                    </button>

                    {downloadState.completed &&
                      downloadState.jobId &&
                      downloadState.completedFormat === 'mp4' && (
                        <button
                          type="button"
                          onClick={() => onSendJobToWatermark(downloadState.jobId!)}
                          className="min-h-[48px] px-5 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                        >
                          <Eraser className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                          <span>Remove Watermark</span>
                        </button>
                      )}
                  </div>

                  {downloadState.completed && downloadState.jobId && (
                    <div className="flex flex-wrap items-center gap-3 text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                      <span className="inline-flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>Ready and recorded in Download History.</span>
                      </span>
                      <a
                        href={`/api/download/file/${encodeURIComponent(downloadState.jobId)}`}
                        download
                        className="underline font-semibold text-blue-600 dark:text-blue-400 hover:text-blue-700"
                      >
                        Save File to Device
                      </a>
                    </div>
                  )}
                </div>
              ) : (
                /* Honest Platform Limitation & Authorized Alternatives */
                <div className="space-y-4 p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50">
                  <div className="flex items-start gap-3">
                    <ShieldAlert className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <h3 className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                        Direct Stream Extraction Restricted
                      </h3>
                      <p className="text-sm text-amber-800 dark:text-amber-300">
                        {metadata.restrictionNotice}
                      </p>
                    </div>
                  </div>

                  {metadata.authorizedAlternatives.length > 0 && (
                    <div className="space-y-2 pl-8">
                      <div className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                        Authorized Alternatives
                      </div>
                      <ul className="list-disc pl-4 space-y-1 text-xs text-amber-800 dark:text-amber-300">
                        {metadata.authorizedAlternatives.map((alt, idx) => (
                          <li key={idx}>{alt}</li>
                        ))}
                      </ul>
                      <div className="pt-2">
                        <button
                          type="button"
                          onClick={() => onNavigate('watermark')}
                          className="min-h-[40px] px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold inline-flex items-center gap-2"
                        >
                          <Eraser className="w-3.5 h-3.5" />
                          <span>Open Creator Upload &amp; Watermark Studio</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* AI Watermark Remover Quick Spotlight */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
            AI Video Studio
          </div>
          <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            AI Automatic Watermark Remover
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Automatically detect static or moving text and logo watermarks on videos you own or
            have permission to edit, adjust masks frame-by-frame, preview before &amp; after, and
            export clean MP4, MOV, or WEBM files with original audio sync intact.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('watermark')}
          className="min-h-[48px] px-5 py-3 rounded-xl bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white text-white dark:text-slate-900 text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
        >
          <Eraser className="w-4 h-4" />
          <span>Open Watermark Remover</span>
        </button>
      </section>

      {/* Recent Downloads */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Recent Downloads
          </h2>
          {history.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              View All ({history.length})
            </button>
          )}
        </div>

        {recentDownloads.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              No recent downloads yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Paste a supported TikTok, Facebook, Instagram, or YouTube URL above to fetch and save
              your first video.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {recentDownloads.map((item) => (
              <div
                key={item.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col"
              >
                <div className="aspect-video bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <ThumbnailImage src={item.thumbnailUrl} alt={item.title} />
                </div>
                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1">
                    <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                      <PlatformIcon platform={item.platform} className="w-3.5 h-3.5" />
                      <span>{PLATFORM_LABELS[item.platform]}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">
                        {item.format.toUpperCase()} {item.resolution}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 line-clamp-2">
                      {item.title}
                    </h3>
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                      {formatDateTime(item.downloadedAt)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setUrlInput(item.url);
                      void handleFetchVideo(item.url);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors"
                  >
                    Download Again
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
