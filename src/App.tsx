import { useCallback, useEffect, useRef, useState } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import type {
  CoverageMatrix,
  ExamCategory,
  QuestionItem,
  QuestionStats,
} from './types/question';
import { QuestionBankView } from './components/QuestionBankView';
import { ScraperView } from './components/ScraperView';
import { DatasetView } from './components/DatasetView';
import { SourceDirectoryView, type ScraperLaunchIntent } from './components/SourceDirectoryView';
import { exportQuestionsDownload } from './utils/exportClient';
import {
  deleteQuestionFromVault,
  getAllVaultQuestions,
  getVaultCount,
  replaceVaultWithItems,
  saveQuestionsToVault,
} from './utils/localVault';

type AppView = 'collector' | 'sources' | 'records' | 'export';

export default function App() {
  const [view, setView] = useState<AppView>('collector');
  const [scraperPreset, setScraperPreset] = useState<ExamCategory | undefined>(undefined);
  const [launchIntent, setLaunchIntent] = useState<ScraperLaunchIntent | null>(null);
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [stats, setStats] = useState<QuestionStats | null>(null);
  const [coverageMatrix, setCoverageMatrix] = useState<CoverageMatrix | null>(null);
  const [vaultCount, setVaultCount] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const initialVaultSyncDoneRef = useRef(false);
  const vaultSyncBusyRef = useRef(false);
  const lastRestoredKeyRef = useRef<string>('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [qRes, sRes, cRes] = await Promise.all([
        fetch('/api/questions?sort=newest&limit=2500'),
        fetch('/api/stats'),
        fetch('/api/coverage-matrix'),
      ]);
      let fetchedQuestions: QuestionItem[] = [];
      let serverTotal = 0;

      if (qRes.ok) {
        const qData = await qRes.json();
        fetchedQuestions = Array.isArray(qData.questions) ? qData.questions : [];
        setQuestions(fetchedQuestions);
      }
      if (sRes.ok) {
        const sData = await sRes.json();
        serverTotal = typeof sData?.total === 'number' ? sData.total : fetchedQuestions.length;
        setStats(sData);
      }
      if (cRes.ok) {
        const cData = await cRes.json();
        setCoverageMatrix(cData);
      }

      if (!vaultSyncBusyRef.current) {
        vaultSyncBusyRef.current = true;
        try {
          const isFirstSync = !initialVaultSyncDoneRef.current;
          initialVaultSyncDoneRef.current = true;
          const currentVaultCount = await getVaultCount();
          const restoreKey = `${currentVaultCount}:${serverTotal}`;

          if (
            currentVaultCount > serverTotal &&
            currentVaultCount > 0 &&
            lastRestoredKeyRef.current !== restoreKey
          ) {
            const vaultItems = await getAllVaultQuestions();
            const CHUNK = 500;
            for (let i = 0; i < vaultItems.length; i += CHUNK) {
              const slice = vaultItems.slice(i, i + CHUNK).map(
                ({ id: _id, createdAt: _c, ...draft }) => draft
              );
              await fetch('/api/questions/save', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ questions: slice }),
              });
            }
            const [q2, s2, c2] = await Promise.all([
              fetch('/api/questions?sort=newest&limit=2500'),
              fetch('/api/stats'),
              fetch('/api/coverage-matrix'),
            ]);
            let restoredTotal = serverTotal;
            if (q2.ok) {
              const qd = await q2.json();
              if (Array.isArray(qd.questions)) setQuestions(qd.questions);
            }
            if (s2.ok) {
              const sd = await s2.json();
              restoredTotal = typeof sd?.total === 'number' ? sd.total : restoredTotal;
              setStats(sd);
            }
            if (c2.ok) setCoverageMatrix(await c2.json());
            lastRestoredKeyRef.current = `${currentVaultCount}:${restoredTotal}`;
          } else if (serverTotal > currentVaultCount && (isFirstSync || serverTotal - currentVaultCount > 250)) {
            if (serverTotal <= fetchedQuestions.length) {
              await saveQuestionsToVault(fetchedQuestions);
            } else {
              const fullRes = await fetch(
                `/api/questions?sort=newest&limit=${Math.min(serverTotal, 50000)}`
              );
              if (fullRes.ok) {
                const fullData = await fullRes.json();
                if (Array.isArray(fullData.questions)) {
                  await saveQuestionsToVault(fullData.questions);
                }
              }
            }
            lastRestoredKeyRef.current = '';
          } else if (fetchedQuestions.length > 0 && serverTotal > currentVaultCount) {
            await saveQuestionsToVault(fetchedQuestions.slice(0, 300));
            lastRestoredKeyRef.current = '';
          }
          setVaultCount(await getVaultCount());
        } finally {
          vaultSyncBusyRef.current = false;
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleResetVaultFromServer = useCallback(async () => {
    const res = await fetch('/api/questions?sort=newest&limit=50000');
    if (res.ok) {
      const data = await res.json();
      const items = Array.isArray(data.questions) ? data.questions : [];
      const count = await replaceVaultWithItems(items);
      setVaultCount(count);
    }
    await loadData();
  }, [loadData]);

  const handleDownloadVaultJson = useCallback(async () => {
    const items = await getAllVaultQuestions();
    const rawList = items.length > 0 ? items : questions;
    const list = rawList.map((q) => ({
      ...q,
      questionText: q.questionText ?? q.stem ?? q.writtenPrompt ?? '',
      options: q.options ?? [],
      correctOptionIndex: typeof q.correctOptionIndex === 'number' ? q.correctOptionIndex : -1,
      explanation: q.explanation ?? '',
      subject: q.subject ?? '',
      chapter: q.chapter ?? '',
      board: q.board ?? '',
      year: q.year ?? 0,
      sourceUrl: q.sourceUrl ?? '',
    }));
    const blob = new Blob([JSON.stringify(list, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chorcha-vault-${list.length}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [questions]);

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/questions/${id}`, { method: 'DELETE' });
    if (res.ok) {
      await deleteQuestionFromVault(id);
      setVaultCount(await getVaultCount());
      await loadData();
    }
  };

  const handleToggleVerify = async (id: string, verified: boolean) => {
    const res = await fetch(`/api/questions/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ verified }),
    });
    if (res.ok) {
      await loadData();
    }
  };

  const goToCollector = (preset?: ExamCategory) => {
    setScraperPreset(preset);
    setView('collector');
  };

  const handleLaunchFromDirectory = (intent: Omit<ScraperLaunchIntent, 'nonce'>) => {
    setLaunchIntent({ ...intent, nonce: Date.now() });
    setView('collector');
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* 3-Zone Top Bar Contract */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-element Brand Wordmark */}
          <button
            type="button"
            onClick={() => setView('collector')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            BoardBank BD
          </button>

          {/* Zone 2: Concise Single-Line Navigation Links */}
          <nav className="flex items-center gap-6 overflow-x-auto text-sm font-medium">
            <button
              type="button"
              onClick={() => setView('collector')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                view === 'collector'
                  ? 'border-emerald-700 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              Scraper Engine
            </button>
            <button
              type="button"
              onClick={() => setView('sources')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                view === 'sources'
                  ? 'border-emerald-700 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              All Source Links
            </button>
            <button
              type="button"
              onClick={() => setView('records')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                view === 'records'
                  ? 'border-emerald-700 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              Spreadsheet ({stats?.total ?? questions.length})
            </button>
            <button
              type="button"
              onClick={() => setView('export')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                view === 'export'
                  ? 'border-emerald-700 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              Coverage & Export
            </button>
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="shrink-0 hidden sm:block">
            <button
              type="button"
              onClick={() => void exportQuestionsDownload('xlsx', { useServer: true })}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Download .xlsx</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Viewport */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {view === 'collector' && (
          <ScraperView
            initialCategory={scraperPreset}
            launchIntent={launchIntent}
            stats={stats}
            questions={questions}
            vaultCount={vaultCount}
            onQuestionsSaved={loadData}
            onResetVaultFromServer={handleResetVaultFromServer}
            onDownloadVaultJson={handleDownloadVaultJson}
            onViewRecords={() => setView('records')}
            onOpenSources={() => setView('sources')}
          />
        )}

        {view === 'sources' && (
          <SourceDirectoryView onLaunchScrape={handleLaunchFromDirectory} />
        )}

        {view === 'records' && (
          <QuestionBankView
            questions={questions}
            stats={stats}
            loading={loading}
            onDelete={handleDelete}
            onToggleVerify={handleToggleVerify}
            onGoToScraper={goToCollector}
          />
        )}

        {view === 'export' && (
          <DatasetView
            stats={stats}
            coverageMatrix={coverageMatrix}
            questions={questions}
            onGoToScraper={goToCollector}
          />
        )}
      </main>
    </div>
  );
}
