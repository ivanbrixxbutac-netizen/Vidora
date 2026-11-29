import React from 'react';
import { ArrowRight, Eraser, Film, Lock, ShieldCheck } from 'lucide-react';
import { PlatformIcon, VidoraLogoMark } from '../components/BrandIcons';
import { PageRoute } from '../types/vidora';

interface AboutPageProps {
  onNavigate: (page: PageRoute) => void;
}

export function AboutPage({ onNavigate }: AboutPageProps) {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 md:py-12 space-y-10">
      <section className="space-y-4">
        <div className="inline-flex items-center gap-2.5 text-sm font-medium text-blue-600 dark:text-blue-400">
          <VidoraLogoMark className="w-6 h-6" />
          <span>About Vidora</span>
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-slate-900 dark:text-white text-balance">
          Download Videos. Enjoy Without Limits.
        </h1>
        <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
          Vidora is a modern, privacy-conscious video downloading and creator cleanup studio built
          for fast mobile and desktop workflows across TikTok, Facebook, Instagram, and YouTube.
        </p>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3">
          <Film className="w-6 h-6 text-blue-600 dark:text-blue-400" />
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Multi-Platform Stream Extraction
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Automatically detects links from TikTok, Facebook, Instagram, and YouTube, validates
            allowed hostnames, inspects real available resolutions (360p through 4K / Original),
            and performs server-side MP4 muxing or 192 kbps MP3 audio extraction.
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3">
          <Eraser className="w-6 h-6 text-blue-600 dark:text-blue-400" />
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            AI Multimodal Watermark Studio
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Samples video frames to detect static and moving text or logo watermarks automatically,
            pairs AI boxes with manual keyframe tracking, reconstructs masked regions cleanly, and
            exports MP4, MOV, or WEBM with original audio synchronization intact.
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3">
          <Lock className="w-6 h-6 text-blue-600 dark:text-blue-400" />
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Ephemeral Temporary Storage
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Uploaded videos, extracted keyframes, and processed exports are stored in confined
            temporary server storage and automatically purged after 30 minutes. API keys remain
            strictly server-side.
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3">
          <ShieldCheck className="w-6 h-6 text-blue-600 dark:text-blue-400" />
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Authorized Access &amp; Creator Rights
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Vidora respects platform protections and creator copyright. When a platform restricts
            automated extraction, Vidora transparently reports the limitation and provides
            authorized playback or creator upload workflows instead of simulated results.
          </p>
        </div>
      </section>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
        <div className="space-y-2">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Supported Platforms
          </h2>
          <div className="flex items-center gap-4 text-slate-700 dark:text-slate-300">
            <span className="inline-flex items-center gap-1.5 text-sm font-medium">
              <PlatformIcon platform="tiktok" className="w-4 h-4" /> TikTok
            </span>
            <span className="inline-flex items-center gap-1.5 text-sm font-medium">
              <PlatformIcon platform="facebook" className="w-4 h-4" /> Facebook
            </span>
            <span className="inline-flex items-center gap-1.5 text-sm font-medium">
              <PlatformIcon platform="instagram" className="w-4 h-4" /> Instagram
            </span>
            <span className="inline-flex items-center gap-1.5 text-sm font-medium">
              <PlatformIcon platform="youtube" className="w-4 h-4" /> YouTube
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap"
        >
          <span>Start Downloading</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </section>
    </div>
  );
}
