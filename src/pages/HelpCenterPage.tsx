import React, { useMemo, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { PageRoute } from '../types/vidora';

interface HelpCenterPageProps {
  onNavigate: (page: PageRoute) => void;
}

interface FaqItem {
  id: string;
  category: string;
  question: string;
  answer: string;
}

const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'supported-links',
    category: 'Downloader',
    question: 'Which video URLs and short links does Vidora support?',
    answer:
      'Vidora automatically detects links from TikTok (tiktok.com, vm.tiktok.com, vt.tiktok.com), Facebook (facebook.com, fb.watch), Instagram (instagram.com/reel, instagram.com/p, instagr.am), and YouTube (youtube.com/watch, youtube.com/shorts, youtu.be). Always include https:// when pasting manually.',
  },
  {
    id: 'platform-restrictions',
    category: 'Downloader',
    question: 'Why do some YouTube, Instagram, or Facebook links show a restriction notice?',
    answer:
      'Platforms occasionally restrict automated extraction from cloud server IPs (such as anti-bot checks on YouTube or login walls on private Instagram/Facebook posts). Vidora never fakes downloads: when a stream is restricted, it shows official metadata and preview options alongside authorized alternatives like uploading your creator export directly into Vidora.',
  },
  {
    id: 'mp3-audio',
    category: 'Formats',
    question: 'How does MP3 audio extraction work?',
    answer:
      'When an audio stream is available for a fetched video, Vidora offers an MP3 Audio (192 kbps) option. Selecting it instructs the backend to extract and transcode the audio track using FFmpeg into a clean .mp3 file ready for immediate download.',
  },
  {
    id: 'watermark-moving',
    category: 'Watermark Remover',
    question: 'How do I remove a moving or bouncing watermark across video frames?',
    answer:
      'Upload your MP4, MOV, or WEBM video and click Auto-Detect Watermarks. For moving watermarks, switch the region motion to "Moving (Tracked)", scrub the video timeline to timestamps where the watermark moves, drag the box onto the watermark, and click "Track at Xs" to record keyframes. Vidora smoothly interpolates the mask position frame-by-frame during export.',
  },
  {
    id: 'watermark-quality',
    category: 'Watermark Remover',
    question: 'Does Watermark Remover reduce resolution or add a new Vidora watermark?',
    answer:
      'No. Vidora preserves your video’s original resolution, frame rate, and synchronized audio track, and never stamps any logo or watermark onto exported files.',
  },
  {
    id: 'mobile-saving',
    category: 'Mobile',
    question: 'How do downloads save on iOS Safari and Android Chrome?',
    answer:
      'On Android Chrome, downloaded MP4 and MP3 files save directly to your Downloads folder. On iOS Safari, tapping Download opens the native iOS download prompt—tap the downward arrow in Safari’s address bar and choose "Save to Files" or "Save Video" in Photos.',
  },
  {
    id: 'privacy-expiry',
    category: 'Security',
    question: 'How long are uploaded and processed videos kept on the server?',
    answer:
      'All temporary uploads, extracted analysis frames, and exported videos are isolated in temporary storage and automatically deleted after 30 minutes. Your Download History list is saved locally in your own browser.',
  },
];

export function HelpCenterPage({ onNavigate }: HelpCenterPageProps) {
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>('supported-links');

  const filteredFaqs = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return FAQ_ITEMS;
    return FAQ_ITEMS.filter(
      (item) =>
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
    );
  }, [query]);

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 md:py-12 space-y-8">
      <div className="space-y-3">
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-slate-900 dark:text-white">
          Help Center
        </h1>
        <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300">
          Step-by-step guides for multi-platform downloading, AI watermark tracking, and mobile saving.
        </p>

        <div className="relative max-w-lg pt-2">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 translate-y-[-10%]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search help articles (e.g. MP3, moving watermark, iOS)..."
            aria-label="Search help center"
            className="w-full min-h-[46px] pl-10 pr-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
          />
        </div>
      </div>

      {/* Quick Workflow Cards */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
            Downloader Workflow
          </div>
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            Paste Link → Fetch Video → Preview → Select Quality → Download
          </p>
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
          >
            Go to Video Downloader
          </button>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
            Watermark Studio Workflow
          </div>
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            Upload or Select Video → Detect Watermark → Remove → Preview → Export
          </p>
          <button
            type="button"
            onClick={() => onNavigate('watermark')}
            className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
          >
            Open Watermark Remover
          </button>
        </div>
      </section>

      {/* Accordion FAQs */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
        {filteredFaqs.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No help topics matched &ldquo;{query}&rdquo;.
          </div>
        ) : (
          filteredFaqs.map((faq) => {
            const isOpen = openId === faq.id;
            return (
              <div key={faq.id}>
                <button
                  type="button"
                  onClick={() => setOpenId(isOpen ? null : faq.id)}
                  aria-expanded={isOpen}
                  className="w-full min-h-[56px] px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="space-y-0.5">
                    <span className="text-[11px] font-medium text-blue-600 dark:text-blue-400">
                      {faq.category}
                    </span>
                    <div className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">
                      {faq.question}
                    </div>
                  </div>
                  <ChevronDown
                    className={`w-5 h-5 text-slate-400 shrink-0 transition-transform duration-150 ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-5 pb-5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {faq.answer}
                  </div>
                )}
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}
