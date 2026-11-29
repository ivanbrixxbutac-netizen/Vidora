import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eraser,
  Eye,
  Film,
  Loader2,
  MousePointer2,
  Pause,
  Play,
  Plus,
  ScanSearch,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  DownloadHistoryItem,
  UploadedVideoInfo,
  VidoraSettings,
  WatermarkKeyframe,
  WatermarkRegion,
} from '../types/vidora';
import { formatBytes, formatDuration } from '../utils/platform';

interface WatermarkRemoverPageProps {
  settings: VidoraSettings;
  history: DownloadHistoryItem[];
  pendingImportJobId: string | null;
  onClearPendingImport: () => void;
}

function interpolateBoxAtTime(keyframes: WatermarkKeyframe[], timeSec: number): WatermarkKeyframe {
  const sorted = [...keyframes].sort((a, b) => a.timeSec - b.timeSec);
  if (sorted.length === 0) {
    return { timeSec: 0, x: 0.05, y: 0.05, width: 0.2, height: 0.08 };
  }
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

export function WatermarkRemoverPage({
  settings,
  history,
  pendingImportJobId,
  onClearPendingImport,
}: WatermarkRemoverPageProps) {
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [videoInfo, setVideoInfo] = useState<UploadedVideoInfo | null>(null);

  const [detecting, setDetecting] = useState(false);
  const [detectMessage, setDetectMessage] = useState<string | null>(null);
  const [regions, setRegions] = useState<WatermarkRegion[]>([]);
  const [selectedRegionId, setSelectedRegionId] = useState<string | null>(null);
  const [drawMode, setDrawMode] = useState(false);

  const [currentTime, setCurrentTime] = useState(0);
  const [outputFormat, setOutputFormat] = useState<'mp4' | 'mov' | 'webm'>(
    settings.watermarkExportFormat
  );

  const [processState, setProcessState] = useState<{
    active: boolean;
    jobId: string | null;
    progress: number;
    statusMessage: string;
    completed: boolean;
    outputFileName: string | null;
    outputSizeBytes: number | null;
    error: string | null;
  }>({
    active: false,
    jobId: null,
    progress: 0,
    statusMessage: '',
    completed: false,
    outputFileName: null,
    outputSizeBytes: null,
    error: null,
  });

  // Before / After Preview State
  const [compareMode, setCompareMode] = useState<'split' | 'clean' | 'original'>('split');
  const [splitPercent, setSplitPercent] = useState(50);
  const [comparePlaying, setComparePlaying] = useState(false);

  // Canvas drawing / dragging state
  const [draftBox, setDraftBox] = useState<{ x: number; y: number; width: number; height: number } | null>(
    null
  );
  const dragStateRef = useRef<{
    mode: 'draw' | 'move' | 'resize';
    regionId?: string;
    startX: number;
    startY: number;
    origBox?: WatermarkKeyframe;
  } | null>(null);

  const editorVideoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const beforeVideoRef = useRef<HTMLVideoElement>(null);
  const afterVideoRef = useRef<HTMLVideoElement>(null);
  const pollTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const sessionImportCandidates = useMemo(
    () =>
      history.filter(
        (h) => h.status === 'completed' && h.format === 'mp4' && Boolean(h.sessionJobId)
      ),
    [history]
  );

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (pendingImportJobId) {
      const jobId = pendingImportJobId;
      onClearPendingImport();
      void handleImportDownloadJob(jobId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingImportJobId]);

  const resetStudioForNewVideo = (info: UploadedVideoInfo) => {
    setVideoInfo(info);
    setRegions([]);
    setSelectedRegionId(null);
    setDetectMessage(null);
    setUploadError(null);
    setCurrentTime(0);
    setComparePlaying(false);
    setProcessState({
      active: false,
      jobId: null,
      progress: 0,
      statusMessage: '',
      completed: false,
      outputFileName: null,
      outputSizeBytes: null,
      error: null,
    });
  };

  const handleFileUpload = async (file: File) => {
    setUploadError(null);
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('video', file);
      const res = await fetch('/api/watermark/upload', {
        method: 'POST',
        body: formData,
      });
      const data = (await res.json()) as UploadedVideoInfo & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Video upload failed.');
      }
      resetStudioForNewVideo(data);
      if (settings.watermarkMode === 'ai-auto') {
        void handleAutoDetect(data.fileId);
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to upload video.');
    } finally {
      setUploading(false);
    }
  };

  const handleImportDownloadJob = async (jobId: string) => {
    setUploadError(null);
    setUploading(true);
    try {
      const res = await fetch(`/api/watermark/import-download/${encodeURIComponent(jobId)}`, {
        method: 'POST',
      });
      const data = (await res.json()) as UploadedVideoInfo & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Could not import downloaded video.');
      }
      resetStudioForNewVideo(data);
      if (settings.watermarkMode === 'ai-auto') {
        void handleAutoDetect(data.fileId);
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleAutoDetect = async (overrideFileId?: string) => {
    const targetId = overrideFileId || videoInfo?.fileId;
    if (!targetId) return;
    setDetecting(true);
    setDetectMessage(null);
    try {
      const res = await fetch('/api/watermark/detect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileId: targetId }),
      });
      const data = (await res.json()) as { regions?: WatermarkRegion[]; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'AI watermark detection failed.');
      }
      const detected = data.regions || [];
      setRegions((prev) => {
        const manuals = prev.filter((r) => r.source === 'manual');
        return [...detected, ...manuals];
      });
      if (detected.length > 0) {
        setSelectedRegionId(detected[0].id);
        setDetectMessage(
          `AI detected ${detected.length} watermark${detected.length > 1 ? 's' : ''}. Adjust boxes below or add manual selections if needed.`
        );
      } else {
        setDetectMessage(
          'AI did not detect any visible watermarks in sampled frames. Use "Draw Watermark Box" to mark any area manually.'
        );
      }
    } catch (err) {
      setDetectMessage(err instanceof Error ? err.message : 'AI watermark detection failed.');
    } finally {
      setDetecting(false);
    }
  };

  const getNormalizedPointerPos = (clientX: number, clientY: number) => {
    const el = overlayRef.current;
    if (!el) return { nx: 0, ny: 0 };
    const rect = el.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    return { nx, ny };
  };

  const handleOverlayPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drawMode || !overlayRef.current) return;
    e.preventDefault();
    overlayRef.current.setPointerCapture(e.pointerId);
    const { nx, ny } = getNormalizedPointerPos(e.clientX, e.clientY);
    dragStateRef.current = { mode: 'draw', startX: nx, startY: ny };
    setDraftBox({ x: nx, y: ny, width: 0.01, height: 0.01 });
  };

  const handleBoxPointerDown = (
    e: React.PointerEvent,
    region: WatermarkRegion,
    mode: 'move' | 'resize'
  ) => {
    e.stopPropagation();
    e.preventDefault();
    if (!overlayRef.current) return;
    overlayRef.current.setPointerCapture(e.pointerId);
    setSelectedRegionId(region.id);
    const { nx, ny } = getNormalizedPointerPos(e.clientX, e.clientY);
    const currentBox = interpolateBoxAtTime(region.keyframes, currentTime);
    dragStateRef.current = {
      mode,
      regionId: region.id,
      startX: nx,
      startY: ny,
      origBox: currentBox,
    };
  };

  const handleOverlayPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    const { nx, ny } = getNormalizedPointerPos(e.clientX, e.clientY);

    if (drag.mode === 'draw') {
      const x = Math.min(drag.startX, nx);
      const y = Math.min(drag.startY, ny);
      const width = Math.max(0.02, Math.abs(nx - drag.startX));
      const height = Math.max(0.02, Math.abs(ny - drag.startY));
      setDraftBox({ x, y, width, height });
      return;
    }

    if (!drag.regionId || !drag.origBox) return;
    const dx = nx - drag.startX;
    const dy = ny - drag.startY;
    const orig = drag.origBox;

    setRegions((prev) =>
      prev.map((reg) => {
        if (reg.id !== drag.regionId) return reg;
        const updatedBox: WatermarkKeyframe =
          drag.mode === 'move'
            ? {
                timeSec: reg.motion === 'static' ? 0 : Math.round(currentTime * 100) / 100,
                x: Math.max(0, Math.min(1 - orig.width, orig.x + dx)),
                y: Math.max(0, Math.min(1 - orig.height, orig.y + dy)),
                width: orig.width,
                height: orig.height,
              }
            : {
                timeSec: reg.motion === 'static' ? 0 : Math.round(currentTime * 100) / 100,
                x: orig.x,
                y: orig.y,
                width: Math.max(0.03, Math.min(1 - orig.x, orig.width + dx)),
                height: Math.max(0.03, Math.min(1 - orig.y, orig.height + dy)),
              };

        if (reg.motion === 'static') {
          return { ...reg, keyframes: [updatedBox] };
        }
        // Update nearest keyframe within 0.3s or append new keyframe
        const existingIdx = reg.keyframes.findIndex(
          (k) => Math.abs(k.timeSec - updatedBox.timeSec) < 0.3
        );
        const nextKfs = [...reg.keyframes];
        if (existingIdx >= 0) {
          nextKfs[existingIdx] = updatedBox;
        } else {
          nextKfs.push(updatedBox);
        }
        nextKfs.sort((a, b) => a.timeSec - b.timeSec);
        return { ...reg, keyframes: nextKfs };
      })
    );
  };

  const handleOverlayPointerUp = () => {
    const drag = dragStateRef.current;
    dragStateRef.current = null;

    if (drag?.mode === 'draw' && draftBox) {
      if (draftBox.width >= 0.03 && draftBox.height >= 0.025) {
        const newId = `wm-manual-${Date.now().toString(36)}`;
        const newRegion: WatermarkRegion = {
          id: newId,
          label: `Manual Area ${regions.length + 1}`,
          type: 'text',
          motion: 'static',
          confidence: 100,
          source: 'manual',
          keyframes: [
            {
              timeSec: Math.round(currentTime * 100) / 100,
              x: draftBox.x,
              y: draftBox.y,
              width: draftBox.width,
              height: draftBox.height,
            },
          ],
        };
        setRegions((prev) => [...prev, newRegion]);
        setSelectedRegionId(newId);
      }
      setDraftBox(null);
      setDrawMode(false);
    }
  };

  const addKeyframeAtCurrentTime = (regionId: string) => {
    const t = Math.round(currentTime * 100) / 100;
    setRegions((prev) =>
      prev.map((r) => {
        if (r.id !== regionId) return r;
        const currentBox = interpolateBoxAtTime(r.keyframes, t);
        const filtered = r.keyframes.filter((k) => Math.abs(k.timeSec - t) >= 0.25);
        const next = [...filtered, { ...currentBox, timeSec: t }].sort(
          (a, b) => a.timeSec - b.timeSec
        );
        return { ...r, motion: 'moving', keyframes: next };
      })
    );
  };

  const handleProcessRemoval = async () => {
    if (!videoInfo) return;
    if (!rightsConfirmed) {
      setProcessState((prev) => ({
        ...prev,
        error: 'Please confirm ownership or creator permission before processing.',
      }));
      return;
    }
    if (regions.length === 0) {
      setProcessState((prev) => ({
        ...prev,
        error: 'Run AI Detection or draw at least one watermark box first.',
      }));
      return;
    }

    if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);

    setProcessState({
      active: true,
      jobId: null,
      progress: 4,
      statusMessage: 'Preparing AI frame reconstruction...',
      completed: false,
      outputFileName: null,
      outputSizeBytes: null,
      error: null,
    });

    try {
      const res = await fetch('/api/watermark/process', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileId: videoInfo.fileId,
          regions,
          outputFormat,
          rightsConfirmed,
        }),
      });

      const startData = (await res.json()) as {
        jobId?: string;
        statusMessage?: string;
        error?: string;
      };
      if (!res.ok || !startData.jobId) {
        throw new Error(startData.error || 'Failed to start watermark removal.');
      }

      const jobId = startData.jobId;
      setProcessState((prev) => ({ ...prev, jobId }));

      pollTimerRef.current = window.setInterval(async () => {
        try {
          const stRes = await fetch(`/api/watermark/status/${encodeURIComponent(jobId)}`);
          const stData = (await stRes.json()) as {
            status: string;
            progress: number;
            statusMessage: string;
            outputFileName: string | null;
            outputSizeBytes: number | null;
            error: string | null;
          };

          if (!stRes.ok) throw new Error(stData.error || 'Status check failed.');

          if (stData.status === 'completed') {
            if (pollTimerRef.current) {
              window.clearInterval(pollTimerRef.current);
              pollTimerRef.current = null;
            }
            setProcessState({
              active: false,
              jobId,
              progress: 100,
              statusMessage: stData.statusMessage,
              completed: true,
              outputFileName: stData.outputFileName,
              outputSizeBytes: stData.outputSizeBytes,
              error: null,
            });
          } else if (stData.status === 'failed') {
            if (pollTimerRef.current) {
              window.clearInterval(pollTimerRef.current);
              pollTimerRef.current = null;
            }
            setProcessState({
              active: false,
              jobId,
              progress: 0,
              statusMessage: '',
              completed: false,
              outputFileName: null,
              outputSizeBytes: null,
              error: stData.error || 'Watermark removal failed.',
            });
          } else {
            setProcessState((prev) => ({
              ...prev,
              progress: stData.progress,
              statusMessage: stData.statusMessage,
            }));
          }
        } catch (pollErr) {
          if (pollTimerRef.current) {
            window.clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
          }
          setProcessState((prev) => ({
            ...prev,
            active: false,
            error: pollErr instanceof Error ? pollErr.message : 'Lost connection to processor.',
          }));
        }
      }, 700);
    } catch (err) {
      setProcessState({
        active: false,
        jobId: null,
        progress: 0,
        statusMessage: '',
        completed: false,
        outputFileName: null,
        outputSizeBytes: null,
        error: err instanceof Error ? err.message : 'Processing failed.',
      });
    }
  };

  const toggleComparePlay = () => {
    const before = beforeVideoRef.current;
    const after = afterVideoRef.current;
    if (!before || !after) return;

    if (comparePlaying) {
      before.pause();
      after.pause();
      setComparePlaying(false);
    } else {
      after.currentTime = before.currentTime;
      void before.play();
      void after.play();
      setComparePlaying(true);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 md:py-12 space-y-8">
      <div className="space-y-2 max-w-3xl">
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-slate-900 dark:text-white">
          AI Watermark Remover
        </h1>
        <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300">
          Automatically detect and remove static or moving text and logo watermarks on videos you
          own or have permission to edit—preserving original resolution, frame rate, and audio sync.
        </p>
      </div>

      {/* Creator Ownership Confirmation */}
      <label className="flex items-start gap-3 p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
        <input
          type="checkbox"
          checked={rightsConfirmed}
          onChange={(e) => setRightsConfirmed(e.target.checked)}
          className="mt-0.5 w-5 h-5 rounded border-slate-300 text-blue-600 focus:ring-blue-600 shrink-0"
        />
        <span className="text-sm text-slate-700 dark:text-slate-200 leading-snug">
          I confirm that I own this video or have explicit authorization from the creator/rights
          holder to modify and export it without watermarks.
        </span>
      </label>

      {/* Step 1: Upload or Select Video */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              01. Upload or Select Video
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Supports MP4, MOV, and WEBM up to 150 MB. Temporary files auto-expire after 30 minutes.
            </p>
          </div>
          {videoInfo && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Choose Another Video
            </button>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".mp4,.mov,.webm,video/mp4,video/quicktime,video/webm"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFileUpload(file);
            e.target.value = '';
          }}
        />

        {!videoInfo && (
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const file = e.dataTransfer.files?.[0];
              if (file) void handleFileUpload(file);
            }}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
            }}
            className="border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 dark:hover:border-blue-500 rounded-2xl p-8 sm:p-10 text-center cursor-pointer transition-colors space-y-3"
          >
            {uploading ? (
              <div className="flex flex-col items-center gap-2">
                <Loader2 className="w-8 h-8 text-blue-600 animate-spin" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  Uploading &amp; inspecting video streams...
                </p>
              </div>
            ) : (
              <>
                <Upload className="w-8 h-8 text-blue-600 dark:text-blue-400 mx-auto" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    Click to upload or drag &amp; drop your video
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    MP4, MOV, or WEBM · Preserves original resolution, FPS &amp; audio
                  </p>
                </div>
              </>
            )}
          </div>
        )}

        {/* Quick Select from Recent Session Downloads */}
        {!videoInfo && sessionImportCandidates.length > 0 && (
          <div className="space-y-2 pt-2">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Or select a video downloaded in this session:
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {sessionImportCandidates.slice(0, 4).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => item.sessionJobId && void handleImportDownloadJob(item.sessionJobId)}
                  className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-blue-500 text-left flex items-center gap-3 transition-colors"
                >
                  <Film className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {item.title}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-tabular">
                      MP4 {item.resolution} · {formatBytes(item.fileSizeBytes)}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {uploadError && (
          <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{uploadError}</span>
          </div>
        )}
      </section>

      {/* Step 2 & 3: Interactive Detection, Manual Selection & Removal */}
      {videoInfo && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Interactive Video + Bounding Box Canvas */}
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-600 dark:text-slate-400 font-mono-tabular">
                {videoInfo.width}×{videoInfo.height} · {videoInfo.fps} fps ·{' '}
                {formatDuration(videoInfo.durationSec)} ·{' '}
                {videoInfo.hasAudio ? 'Audio preserved' : 'No audio track'}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={detecting}
                  onClick={() => void handleAutoDetect()}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  {detecting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Detecting...</span>
                    </>
                  ) : (
                    <>
                      <ScanSearch className="w-3.5 h-3.5" />
                      <span>Auto-Detect Watermarks</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setDrawMode((prev) => !prev)}
                  className={`min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    drawMode
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <MousePointer2 className="w-3.5 h-3.5" />
                  <span>{drawMode ? 'Drawing Box (Drag Video)' : 'Draw Manual Box'}</span>
                </button>
              </div>
            </div>

            {detectMessage && (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300">
                {detectMessage}
              </div>
            )}

            {/* Video Container with Normalized Overlay */}
            <div className="relative rounded-xl overflow-hidden bg-black border border-slate-200 dark:border-slate-800 select-none">
              <video
                ref={editorVideoRef}
                src={`/api/watermark/preview/${encodeURIComponent(videoInfo.fileId)}`}
                controls={!drawMode}
                playsInline
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                className="w-full max-h-[460px] object-contain mx-auto block"
              />

              {/* Interactive Overlay Layer */}
              <div
                ref={overlayRef}
                onPointerDown={handleOverlayPointerDown}
                onPointerMove={handleOverlayPointerMove}
                onPointerUp={handleOverlayPointerUp}
                className={`absolute inset-0 ${
                  drawMode ? 'cursor-crosshair bg-blue-950/10' : 'pointer-events-none'
                }`}
              >
                {regions.map((region) => {
                  const box =
                    region.motion === 'static'
                      ? region.keyframes[0]
                      : interpolateBoxAtTime(region.keyframes, currentTime);
                  const selected = selectedRegionId === region.id;
                  return (
                    <div
                      key={region.id}
                      onPointerDown={(e) => handleBoxPointerDown(e, region, 'move')}
                      style={{
                        left: `${box.x * 100}%`,
                        top: `${box.y * 100}%`,
                        width: `${box.width * 100}%`,
                        height: `${box.height * 100}%`,
                      }}
                      className={`pointer-events-auto absolute border-2 cursor-move transition-colors ${
                        selected
                          ? 'border-blue-500 bg-blue-500/20'
                          : 'border-amber-400 bg-amber-400/15 hover:border-blue-400'
                      }`}
                    >
                      <span className="absolute -top-5 left-0 px-1.5 py-0.5 rounded bg-slate-900/90 text-white text-[10px] font-medium whitespace-nowrap">
                        {region.label}
                      </span>
                      <div
                        onPointerDown={(e) => handleBoxPointerDown(e, region, 'resize')}
                        title="Resize watermark box"
                        className="absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 rounded-sm bg-white border-2 border-blue-600 cursor-nwse-resize"
                      />
                    </div>
                  );
                })}

                {draftBox && (
                  <div
                    style={{
                      left: `${draftBox.x * 100}%`,
                      top: `${draftBox.y * 100}%`,
                      width: `${draftBox.width * 100}%`,
                      height: `${draftBox.height * 100}%`,
                    }}
                    className="absolute border-2 border-dashed border-blue-400 bg-blue-500/20"
                  />
                )}
              </div>
            </div>

            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>
                Tip: Drag boxes directly on the frame to adjust position, or scrub timeline to add
                tracking keyframes for moving watermarks.
              </span>
              <span className="font-mono-tabular shrink-0 ml-2">
                t = {currentTime.toFixed(2)}s
              </span>
            </div>
          </div>

          {/* Right Panel: Detected Regions + Export Settings */}
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                02. Watermark Regions ({regions.length})
              </h2>
              <button
                type="button"
                onClick={() => {
                  const newId = `wm-manual-${Date.now().toString(36)}`;
                  setRegions((prev) => [
                    ...prev,
                    {
                      id: newId,
                      label: `Manual Area ${prev.length + 1}`,
                      type: 'logo',
                      motion: 'static',
                      confidence: 100,
                      source: 'manual',
                      keyframes: [
                        {
                          timeSec: Math.round(currentTime * 100) / 100,
                          x: 0.72,
                          y: 0.82,
                          width: 0.22,
                          height: 0.1,
                        },
                      ],
                    },
                  ]);
                  setSelectedRegionId(newId);
                }}
                className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Box</span>
              </button>
            </div>

            {regions.length === 0 ? (
              <div className="p-5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 text-center space-y-1.5">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                  No watermark regions selected
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Click &ldquo;Auto-Detect Watermarks&rdquo; or &ldquo;Draw Manual Box&rdquo; to
                  target text or logos for removal.
                </p>
              </div>
            ) : (
              <div className="space-y-3 max-h-[320px] overflow-y-auto pr-1">
                {regions.map((region) => {
                  const selected = selectedRegionId === region.id;
                  return (
                    <div
                      key={region.id}
                      onClick={() => setSelectedRegionId(region.id)}
                      className={`p-3.5 rounded-xl border space-y-2.5 cursor-pointer transition-colors ${
                        selected
                          ? 'border-blue-600 dark:border-blue-500 bg-blue-50/40 dark:bg-blue-950/20'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <input
                          type="text"
                          value={region.label}
                          onChange={(e) =>
                            setRegions((prev) =>
                              prev.map((r) =>
                                r.id === region.id ? { ...r, label: e.target.value } : r
                              )
                            )
                          }
                          className="text-sm font-semibold text-slate-900 dark:text-slate-100 bg-transparent border-b border-transparent focus:border-blue-500 focus:outline-none min-w-0 flex-1"
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setRegions((prev) => prev.filter((r) => r.id !== region.id));
                          }}
                          aria-label={`Remove ${region.label}`}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <select
                          value={region.type}
                          onChange={(e) =>
                            setRegions((prev) =>
                              prev.map((r) =>
                                r.id === region.id
                                  ? { ...r, type: e.target.value as 'text' | 'logo' }
                                  : r
                              )
                            )
                          }
                          aria-label="Watermark type"
                          className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                        >
                          <option value="text">Text Watermark</option>
                          <option value="logo">Logo Watermark</option>
                        </select>

                        <select
                          value={region.motion}
                          onChange={(e) =>
                            setRegions((prev) =>
                              prev.map((r) =>
                                r.id === region.id
                                  ? { ...r, motion: e.target.value as 'static' | 'moving' }
                                  : r
                              )
                            )
                          }
                          aria-label="Watermark motion"
                          className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                        >
                          <option value="static">Static Position</option>
                          <option value="moving">Moving (Tracked)</option>
                        </select>

                        <span className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400 ml-auto">
                          {region.source === 'ai' ? `AI ${region.confidence}%` : 'Manual'}
                        </span>
                      </div>

                      {region.motion === 'moving' && (
                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/70 dark:border-slate-800">
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-tabular">
                            {region.keyframes.length} keyframe
                            {region.keyframes.length !== 1 ? 's' : ''}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              addKeyframeAtCurrentTime(region.id);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-800 dark:text-slate-200"
                          >
                            Track at {currentTime.toFixed(1)}s
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Output Format & Remove Button */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Export Format
                </span>
                <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                  {(['mp4', 'mov', 'webm'] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => setOutputFormat(fmt)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold uppercase transition-colors ${
                        outputFormat === fmt
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>
              </div>

              {(processState.active || processState.completed) && (
                <div className="space-y-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <div className="flex items-center justify-between text-xs font-medium">
                    <span className="text-slate-700 dark:text-slate-200">
                      {processState.statusMessage}
                    </span>
                    <span className="font-mono-tabular text-slate-900 dark:text-white">
                      {processState.progress}%
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        processState.completed ? 'bg-emerald-600' : 'bg-blue-600'
                      }`}
                      style={{ width: `${processState.progress}%` }}
                    />
                  </div>
                </div>
              )}

              {processState.error && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{processState.error}</span>
                </div>
              )}

              <button
                type="button"
                disabled={processState.active || regions.length === 0 || !rightsConfirmed}
                onClick={() => void handleProcessRemoval()}
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                {processState.active ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Removing Watermark...</span>
                  </>
                ) : (
                  <>
                    <Eraser className="w-4 h-4" />
                    <span>Remove Watermark</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Step 4: Before & After Preview + Export */}
      {videoInfo && processState.completed && processState.jobId && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 text-xs font-semibold">
                <CheckCircle2 className="w-4 h-4" />
                <span>Watermark Removed · Zero Watermarks Added</span>
              </div>
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                03. Before &amp; After Preview
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                {(
                  [
                    { id: 'split', label: 'Split Compare' },
                    { id: 'clean', label: 'Clean Only' },
                    { id: 'original', label: 'Original' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setCompareMode(m.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      compareMode === m.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <a
                href={`/api/watermark/export/${encodeURIComponent(processState.jobId)}`}
                download={processState.outputFileName || `vidora-clean.${outputFormat}`}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                <span>
                  Export {outputFormat.toUpperCase()} ({formatBytes(processState.outputSizeBytes)})
                </span>
              </a>
            </div>
          </div>

          {/* Split-Slider Synchronized Dual Video Player */}
          <div className="relative rounded-xl overflow-hidden bg-black border border-slate-200 dark:border-slate-800">
            <div className="relative w-full max-h-[500px] aspect-video mx-auto">
              {/* After (Clean) Video */}
              <video
                ref={afterVideoRef}
                src={`/api/watermark/result-preview/${encodeURIComponent(processState.jobId)}`}
                playsInline
                loop
                muted={compareMode === 'original'}
                className={`absolute inset-0 w-full h-full object-contain ${
                  compareMode === 'original' ? 'opacity-0 pointer-events-none' : 'opacity-100'
                }`}
              />

              {/* Before (Original) Video clipped by slider */}
              <div
                style={{
                  clipPath:
                    compareMode === 'split'
                      ? `inset(0 ${100 - splitPercent}% 0 0)`
                      : compareMode === 'original'
                        ? 'inset(0 0 0 0)'
                        : 'inset(0 100% 0 0)',
                }}
                className="absolute inset-0 pointer-events-none"
              >
                <video
                  ref={beforeVideoRef}
                  src={`/api/watermark/preview/${encodeURIComponent(videoInfo.fileId)}`}
                  playsInline
                  loop
                  muted
                  className="w-full h-full object-contain"
                />
              </div>

              {compareMode === 'split' && (
                <>
                  <div
                    style={{ left: `${splitPercent}%` }}
                    className="absolute top-0 bottom-0 w-0.5 bg-white shadow pointer-events-none"
                  />
                  <span className="absolute top-3 left-3 px-2 py-1 rounded bg-black/75 text-white text-[11px] font-semibold">
                    Before
                  </span>
                  <span className="absolute top-3 right-3 px-2 py-1 rounded bg-emerald-700/90 text-white text-[11px] font-semibold">
                    After (Clean)
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <button
              type="button"
              onClick={toggleComparePlay}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold inline-flex items-center justify-center gap-2"
            >
              {comparePlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              <span>{comparePlaying ? 'Pause Comparison' : 'Play Synchronized Comparison'}</span>
            </button>

            {compareMode === 'split' && (
              <label className="flex items-center gap-3 flex-1 max-w-md text-xs text-slate-600 dark:text-slate-300">
                <SlidersHorizontal className="w-4 h-4 shrink-0" />
                <span className="whitespace-nowrap">Before / After Wipe</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={splitPercent}
                  onChange={(e) => setSplitPercent(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
                <span className="font-mono-tabular w-9 text-right">{splitPercent}%</span>
              </label>
            )}

            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Eye className="w-4 h-4" />
              <span className="font-mono-tabular">
                {videoInfo.width}×{videoInfo.height} · {videoInfo.fps} fps
              </span>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
