import React, { useEffect, useState } from 'react';
import { Footer } from './components/Footer';
import { Navbar } from './components/Navbar';
import { AboutPage } from './pages/AboutPage';
import { HelpCenterPage } from './pages/HelpCenterPage';
import { HistoryPage } from './pages/HistoryPage';
import { HomePage } from './pages/HomePage';
import { SettingsPage } from './pages/SettingsPage';
import { WatermarkRemoverPage } from './pages/WatermarkRemoverPage';
import { DownloadHistoryItem, PageRoute, VidoraSettings } from './types/vidora';
import {
  applyThemeToDocument,
  loadHistory,
  loadSettings,
  saveHistory,
  saveSettings,
} from './utils/storage';

export default function App() {
  const [currentPage, setCurrentPage] = useState<PageRoute>('home');
  const [settings, setSettings] = useState<VidoraSettings>(() => loadSettings());
  const [history, setHistory] = useState<DownloadHistoryItem[]>(() => loadHistory());
  const [initialUrlToFetch, setInitialUrlToFetch] = useState<string | null>(null);
  const [pendingWatermarkJobId, setPendingWatermarkJobId] = useState<string | null>(null);

  useEffect(() => {
    applyThemeToDocument(settings.theme);
    saveSettings(settings);

    if (settings.theme === 'system' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const handler = () => applyThemeToDocument('system');
      mq.addEventListener('change', handler);
      return () => mq.removeEventListener('change', handler);
    }
  }, [settings]);

  const handleNavigate = (page: PageRoute) => {
    setCurrentPage(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAddHistory = (item: DownloadHistoryItem) => {
    setHistory((prev) => {
      const next = [item, ...prev.filter((p) => p.id !== item.id)];
      saveHistory(next);
      return next;
    });
  };

  const handleDeleteHistoryItem = (id: string) => {
    setHistory((prev) => {
      const next = prev.filter((item) => item.id !== id);
      saveHistory(next);
      return next;
    });
  };

  const handleClearHistory = () => {
    setHistory([]);
    saveHistory([]);
  };

  const handleDownloadAgain = (url: string) => {
    setInitialUrlToFetch(url);
    handleNavigate('home');
  };

  const handleSendJobToWatermark = (jobId: string) => {
    setPendingWatermarkJobId(jobId);
    handleNavigate('watermark');
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors duration-150">
      <Navbar currentPage={currentPage} onNavigate={handleNavigate} />

      <main className="flex-1">
        {currentPage === 'home' && (
          <HomePage
            settings={settings}
            history={history}
            initialUrlToFetch={initialUrlToFetch}
            onClearInitialUrl={() => setInitialUrlToFetch(null)}
            onAddHistory={handleAddHistory}
            onNavigate={handleNavigate}
            onSendJobToWatermark={handleSendJobToWatermark}
          />
        )}

        {currentPage === 'history' && (
          <HistoryPage
            history={history}
            onDeleteItem={handleDeleteHistoryItem}
            onClearAll={handleClearHistory}
            onDownloadAgain={handleDownloadAgain}
            onNavigate={handleNavigate}
          />
        )}

        {currentPage === 'watermark' && (
          <WatermarkRemoverPage
            settings={settings}
            history={history}
            pendingImportJobId={pendingWatermarkJobId}
            onClearPendingImport={() => setPendingWatermarkJobId(null)}
          />
        )}

        {currentPage === 'settings' && (
          <SettingsPage
            settings={settings}
            historyCount={history.length}
            history={history}
            onUpdateSettings={setSettings}
            onClearHistory={handleClearHistory}
          />
        )}

        {currentPage === 'about' && <AboutPage onNavigate={handleNavigate} />}

        {currentPage === 'help' && <HelpCenterPage onNavigate={handleNavigate} />}
      </main>

      <Footer onNavigate={handleNavigate} />
    </div>
  );
}
