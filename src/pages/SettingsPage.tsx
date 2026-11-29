import React, { useState } from 'react';
import { Check, Download, Monitor, Moon, Sun, Trash2 } from 'lucide-react';
import { DownloadHistoryItem, VidoraSettings } from '../types/vidora';

interface SettingsPageProps {
  settings: VidoraSettings;
  historyCount: number;
  history: DownloadHistoryItem[];
  onUpdateSettings: (next: VidoraSettings) => void;
  onClearHistory: () => void;
}

export function SettingsPage({
  settings,
  historyCount,
  history,
  onUpdateSettings,
  onClearHistory,
}: SettingsPageProps) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const update = (patch: Partial<VidoraSettings>) => {
    onUpdateSettings({ ...settings, ...patch });
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  };

  const handleExportHistoryJson = () => {
    const blob = new Blob([JSON.stringify(history, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vidora-history-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 md:py-12 space-y-8">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-white">
            Settings
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Configure your preferred download formats, appearance, and AI watermark defaults.
          </p>
        </div>

        {savedNotice && (
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            <Check className="w-4 h-4" />
            <span>Saved</span>
          </div>
        )}
      </div>

      {/* Appearance */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Appearance
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Switch between crisp light mode, low-glare dark mode, or your device preference.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-3">
          {[
            { id: 'light' as const, label: 'Light Mode', Icon: Sun },
            { id: 'dark' as const, label: 'Dark Mode', Icon: Moon },
            { id: 'system' as const, label: 'System', Icon: Monitor },
          ].map(({ id, label, Icon }) => {
            const active = settings.theme === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => update({ theme: id })}
                className={`min-h-[52px] px-4 py-3 rounded-xl border text-sm font-medium flex items-center justify-center gap-2 transition-colors ${
                  active
                    ? 'border-blue-600 dark:border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="whitespace-nowrap">{label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Download Preferences */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Download Defaults
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Automatically pre-select your preferred quality and file container when fetching videos.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="space-y-2 block">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Preferred Download Quality
            </span>
            <select
              value={settings.preferredQuality}
              onChange={(e) =>
                update({
                  preferredQuality: e.target.value as VidoraSettings['preferredQuality'],
                })
              }
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
            >
              <option value="Original">Original / Highest Available</option>
              <option value="1080p">1080p Full HD</option>
              <option value="720p">720p HD</option>
              <option value="480p">480p SD</option>
              <option value="360p">360p</option>
              <option value="192kbps">192 kbps Audio Only</option>
            </select>
          </label>

          <label className="space-y-2 block">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Default File Format
            </span>
            <select
              value={settings.defaultFormat}
              onChange={(e) =>
                update({ defaultFormat: e.target.value as VidoraSettings['defaultFormat'] })
              }
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
            >
              <option value="mp4">MP4 (Video + Audio)</option>
              <option value="mp3">MP3 (Audio Extraction)</option>
            </select>
          </label>
        </div>
      </section>

      {/* AI Watermark Removal Preferences */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Watermark Remover Defaults
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Configure how Vidora initializes watermark detection and video exports.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="space-y-2 block">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Detection Mode on Video Load
            </span>
            <select
              value={settings.watermarkMode}
              onChange={(e) =>
                update({ watermarkMode: e.target.value as VidoraSettings['watermarkMode'] })
              }
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
            >
              <option value="ai-auto">Automatic AI Detection + Manual Review</option>
              <option value="manual">Manual Selection Only</option>
            </select>
          </label>

          <label className="space-y-2 block">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Default Export Format
            </span>
            <select
              value={settings.watermarkExportFormat}
              onChange={(e) =>
                update({
                  watermarkExportFormat: e.target
                    .value as VidoraSettings['watermarkExportFormat'],
                })
              }
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
            >
              <option value="mp4">MP4 (H.264 + AAC)</option>
              <option value="mov">MOV (QuickTime H.264 + AAC)</option>
              <option value="webm">WEBM (VP9 + Opus)</option>
            </select>
          </label>
        </div>
      </section>

      {/* Download History Management */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Download History Management
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            History is stored locally in your browser. Currently storing {historyCount} record
            {historyCount === 1 ? '' : 's'}.
          </p>
        </div>

        <label className="flex items-center justify-between gap-4 py-2 cursor-pointer">
          <div>
            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Save completed downloads to history
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Automatically log video titles, formats, and timestamps after download.
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.autoSaveHistory}
            onChange={(e) => update({ autoSaveHistory: e.target.checked })}
            className="w-5 h-5 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
          />
        </label>

        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            disabled={historyCount === 0}
            onClick={handleExportHistoryJson}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 disabled:opacity-50 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-2"
          >
            <Download className="w-4 h-4" />
            <span>Export History (JSON)</span>
          </button>

          {confirmClear ? (
            <div className="flex items-center gap-2 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 px-3 py-2 rounded-xl">
              <span className="text-xs font-medium text-red-800 dark:text-red-200">
                Delete all history?
              </span>
              <button
                type="button"
                onClick={() => {
                  onClearHistory();
                  setConfirmClear(false);
                }}
                className="px-3 py-1 rounded-lg bg-red-600 text-white text-xs font-semibold"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-2 py-1 text-xs font-medium text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={historyCount === 0}
              onClick={() => setConfirmClear(true)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 disabled:opacity-50 text-sm font-medium text-red-600 dark:text-red-400 hover:border-red-300 dark:hover:border-red-800 inline-flex items-center gap-2"
            >
              <Trash2 className="w-4 h-4" />
              <span>Clear All History</span>
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
