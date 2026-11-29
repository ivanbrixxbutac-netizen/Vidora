import React from 'react';
import { PageRoute } from '../types/vidora';
import { VidoraLogoMark } from './BrandIcons';

interface FooterProps {
  onNavigate: (page: PageRoute) => void;
}

export function Footer({ onNavigate }: FooterProps) {
  return (
    <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 mt-16 pb-20 md:pb-8">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <VidoraLogoMark className="w-5 h-5" />
            <span className="font-display font-semibold text-slate-900 dark:text-slate-100">
              Vidora
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Download Videos. Enjoy Without Limits. Intended for authorized personal &amp; creator use.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-5 text-xs font-medium text-slate-600 dark:text-slate-400">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap"
          >
            Video Downloader
          </button>
          <button
            type="button"
            onClick={() => onNavigate('watermark')}
            className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap"
          >
            Watermark Remover
          </button>
          <button
            type="button"
            onClick={() => onNavigate('history')}
            className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap"
          >
            History
          </button>
          <button
            type="button"
            onClick={() => onNavigate('about')}
            className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap"
          >
            About
          </button>
          <button
            type="button"
            onClick={() => onNavigate('help')}
            className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap"
          >
            Help Center
          </button>
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap"
          >
            Settings
          </button>
        </div>
      </div>
    </footer>
  );
}
