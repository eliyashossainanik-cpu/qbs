import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { OfflineMergerView } from './components/OfflineMergerView';
import {
  convertMergedRecordsToQuestionItemsAndStats,
  mergeIncrementalEntries,
  reapplyOverridesToRecords,
  summarizeMergedRecords,
  type LoadedFileSummary,
  type MergeResultSummary,
  type RawExtractedEntry,
  type TopicOverride,
} from './utils/offlineMerger';
import {
  clearMergedVault,
  loadMergedVault,
  saveMergedVault,
} from './utils/mergedVault';
import {
  buildProgressCheckpoint,
  clearCheckpoint,
  loadCheckpoint,
  saveCheckpoint,
  type ProgressCheckpoint,
} from './utils/progressCheckpoint';
import { exportQuestionsDownload } from './utils/exportClient';
import {
  deleteQuestionFromVault,
  getAllVaultQuestions,
  getVaultCount,
  replaceVaultWithItems,
  saveQuestionsToVault,
} from './utils/localVault';
import {
  extractParentChapterNumber,
  resolveQuestionSyllabus,
} from './utils/chapterGroups';
import { getCandidateSubjectIds } from './utils/syllabusMatcher';

type AppView = 'collector' | 'sources' | 'records' | 'merge' | 'export';

export default function App() {
  const [view, setView] = useState<AppView>('collector');
  const [scraperPreset, setScraperPreset] = useState<ExamCategory | undefined>(undefined);
  const [launchIntent, setLaunchIntent] = useState<ScraperLaunchIntent | null>(null);
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [stats, setStats] = useState<QuestionStats | null>(() => {
    try {
      const cached = localStorage.getItem('boardbank_last_stats_v1');
      if (!cached) return null;
      const parsed = JSON.parse(cached) as QuestionStats;
      return parsed && typeof parsed.total === 'number' && parsed.total > 0 ? parsed : null;
    } catch {
      return null;
    }
  });
  const [coverageMatrix, setCoverageMatrix] = useState<CoverageMatrix | null>(null);
  const [vaultCount, setVaultCount] = useState<number>(0);
  const [vaultNote, setVaultNote] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const initialVaultSyncDoneRef = useRef(false);
  const vaultSyncBusyRef = useRef(false);
  const lastSyncedServerTotalRef = useRef<number>(-1);
  const [sessionBaseline, setSessionBaseline] = useState<{ total: number; mcq: number; cq: number } | null>(null);
  const prevStatsRef = useRef<{ total: number; mcq: number; cq: number } | null>(null);
  const [collectionEntries, setCollectionEntries] = useState<
    Array<{
      id: string;
      time: string;
      addedTotal: number;
      addedMcq: number;
      addedCq: number;
      totalAfter: number;
      label: string;
    }>
  >(() => {
    try {
      const saved = localStorage.getItem('boardbank_collection_entries_v1');
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  // Persisted Merged Bank state (stored in chunked IndexedDB — survives page refreshes & server resets!)
  const [mergedResult, setMergedResult] = useState<MergeResultSummary | null>(null);
  const [mergedVaultBusy, setMergedVaultBusy] = useState(false);
  const [mergedVaultStatus, setMergedVaultStatus] = useState<string>('');
  const [mergedOverrides, setMergedOverrides] = useState<Record<string, TopicOverride>>(() => {
    try {
      const saved = localStorage.getItem('boardbank_manual_topic_overrides_v1');
      return saved ? (JSON.parse(saved) as Record<string, TopicOverride>) : {};
    } catch {
      return {};
    }
  });
  const [checkpoint, setCheckpoint] = useState<ProgressCheckpoint | null>(() => loadCheckpoint());

  useEffect(() => {
    try {
      localStorage.setItem('boardbank_manual_topic_overrides_v1', JSON.stringify(mergedOverrides));
    } catch {
      // ignore storage quota errors
    }
  }, [mergedOverrides]);

  // Restore saved merged bank from IndexedDB automatically on startup
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setMergedVaultBusy(true);
      setMergedVaultStatus('Restoring saved merged bank from browser storage...');
      try {
        const saved = await loadMergedVault();
        if (!cancelled && saved && saved.records.length > 0) {
          const rebuilt = summarizeMergedRecords(
            saved.records,
            saved.meta.files,
            saved.meta.rawTotal,
            saved.meta.duplicatesRemoved,
            saved.meta.upgradedOnMerge,
            saved.meta.invalidSkipped
          );
          setMergedResult(rebuilt);
          setMergedVaultStatus(
            `Restored ${rebuilt.uniqueTotal.toLocaleString()} saved Qs (MCQ ${rebuilt.mcqCount.toLocaleString()} · CQ ${(rebuilt.cqCount + rebuilt.writtenCount).toLocaleString()})`
          );
        } else if (!cancelled) {
          setMergedVaultStatus('');
        }
      } catch {
        if (!cancelled) setMergedVaultStatus('');
      } finally {
        if (!cancelled) setMergedVaultBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const persistMergedResult = useCallback(async (next: MergeResultSummary) => {
    setMergedResult(next);
    const cp = buildProgressCheckpoint(next);
    saveCheckpoint(cp);
    setCheckpoint(cp);
    setMergedVaultBusy(true);
    setMergedVaultStatus(`Saving ${next.uniqueTotal.toLocaleString()} Qs to browser storage...`);
    try {
      await saveMergedVault(next.records, {
        files: next.files,
        rawTotal: next.rawTotal,
        uniqueTotal: next.uniqueTotal,
        mcqCount: next.mcqCount,
        cqCount: next.cqCount,
        writtenCount: next.writtenCount,
        duplicatesRemoved: next.duplicatesRemoved,
        upgradedOnMerge: next.upgradedOnMerge,
        invalidSkipped: next.invalidSkipped,
      });
      setMergedVaultStatus(
        `Saved in browser storage (${next.uniqueTotal.toLocaleString()} Qs · রিলোড করলেও হারাবে না)`
      );
    } catch {
      setMergedVaultStatus(
        `Loaded in memory (${next.uniqueTotal.toLocaleString()} Qs) — browser storage quota full, download JSON backup!`
      );
    } finally {
      setMergedVaultBusy(false);
    }
  }, []);

  const handleAddMergedEntries = useCallback(
    async (entries: RawExtractedEntry[], summaries: LoadedFileSummary[]) => {
      const next = mergeIncrementalEntries(
        mergedResult?.records ?? [],
        entries,
        mergedResult,
        summaries,
        mergedOverrides
      );
      await persistMergedResult(next);
      const addedList = next.files.slice(-summaries.length);
      return {
        addedUnique: addedList.reduce((acc, f) => acc + (f.addedUnique ?? 0), 0),
        addedMcq: addedList.reduce((acc, f) => acc + (f.addedMcq ?? 0), 0),
        addedCq: addedList.reduce((acc, f) => acc + (f.addedCq ?? 0), 0),
        duplicatesInEntry: addedList.reduce((acc, f) => acc + (f.duplicatesInEntry ?? 0), 0),
        uniqueTotal: next.uniqueTotal,
      };
    },
    [mergedResult, mergedOverrides, persistMergedResult]
  );

  const handleMergeServerCollected = useCallback(async () => {
    setMergedVaultBusy(true);
    setMergedVaultStatus('Loading newly collected questions from server bank (chunked)...');
    try {
      const CHUNK = 2500;
      let offset = 0;
      let total = Infinity;
      const arr: Record<string, unknown>[] = [];
      while (offset < total) {
        const res = await fetch(`/api/questions/chunk?offset=${offset}&limit=${CHUNK}`);
        if (!res.ok) throw new Error('Failed to load server bank chunk');
        const page = await res.json();
        const items = Array.isArray(page?.questions) ? page.questions : [];
        total = typeof page?.total === 'number' ? page.total : offset + items.length;
        for (const item of items) {
          if (item && typeof item === 'object') arr.push(item as Record<string, unknown>);
        }
        offset += items.length;
        setMergedVaultStatus(
          `Loaded ${arr.length.toLocaleString()} / ${total.toLocaleString()} from server bank...`
        );
        if (items.length < CHUNK) break;
      }
      let sMcq = 0;
      let sCq = 0;
      const entryFileName = `server-collected-${new Date().toISOString().slice(0, 10)}.json`;
      const entries: RawExtractedEntry[] = arr.map((item) => {
        const t = String(item.type ?? '').trim().toUpperCase();
        if (t === 'CQ' || t === 'WRITTEN') sCq++;
        else sMcq++;
        return {
          raw: item,
          origin: 'json' as const,
          fileName: entryFileName,
        };
      });
      const summary: LoadedFileSummary = {
        name: `Server Collected (${new Date().toISOString().slice(0, 10)})`,
        kind: 'json',
        sizeBytes: 0,
        extractedCount: entries.length,
        mcqCount: sMcq,
        cqCount: sCq,
        chunksRead: 1,
      };
      const next = mergeIncrementalEntries(
        mergedResult?.records ?? [],
        entries,
        mergedResult,
        [summary],
        mergedOverrides
      );
      await persistMergedResult(next);
      const lastEntry = next.files[next.files.length - 1];
      return {
        addedRaw: entries.length,
        addedUnique: lastEntry?.addedUnique ?? 0,
        addedMcq: lastEntry?.addedMcq ?? 0,
        addedCq: lastEntry?.addedCq ?? 0,
        duplicatesInEntry: lastEntry?.duplicatesInEntry ?? 0,
        uniqueTotal: next.uniqueTotal,
        mcq: next.mcqCount,
        cq: next.cqCount + next.writtenCount,
      };
    } finally {
      setMergedVaultBusy(false);
    }
  }, [mergedResult, mergedOverrides, persistMergedResult]);

  const handleUpdateOverrides = useCallback(
    async (nextOverrides: Record<string, TopicOverride>) => {
      setMergedOverrides(nextOverrides);
      if (mergedResult) {
        const updatedRecords = reapplyOverridesToRecords(mergedResult.records, nextOverrides);
        const next = summarizeMergedRecords(
          updatedRecords,
          mergedResult.files,
          mergedResult.rawTotal,
          mergedResult.duplicatesRemoved,
          mergedResult.upgradedOnMerge,
          mergedResult.invalidSkipped
        );
        await persistMergedResult(next);
      }
    },
    [mergedResult, persistMergedResult]
  );

  const handleClearMergedBank = useCallback(async () => {
    setMergedResult(null);
    setMergedVaultStatus('');
    try {
      await clearMergedVault();
    } catch {
      // ignore
    }
  }, []);

  const mergedBankView = useMemo(() => {
    if (!mergedResult || mergedResult.records.length === 0) return null;
    return convertMergedRecordsToQuestionItemsAndStats(mergedResult.records);
  }, [mergedResult]);

  useEffect(() => {
    if (!stats || stats.total <= 0) return;
    const currentMcq = stats.mcqCount ?? 0;
    const currentCq = (stats.cqCount ?? 0) + (stats.writtenCount ?? 0);

    setSessionBaseline((prev) => {
      if (!prev) {
        return {
          total: stats.total,
          mcq: currentMcq,
          cq: currentCq,
        };
      }
      return prev;
    });

    const prev = prevStatsRef.current;
    if (prev && stats.total > prev.total) {
      const addedTotal = stats.total - prev.total;
      const addedMcq = Math.max(0, currentMcq - prev.mcq);
      const addedCq = Math.max(0, currentCq - prev.cq);
      const now = new Date();
      const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const newEntry = {
        id: `${now.getTime()}-${stats.total}`,
        time: timeStr,
        addedTotal,
        addedMcq,
        addedCq,
        totalAfter: stats.total,
        label: 'Server Collection',
      };
      setCollectionEntries((old) => {
        const updated = [newEntry, ...old].slice(0, 15);
        try {
          localStorage.setItem('boardbank_collection_entries_v1', JSON.stringify(updated));
        } catch {
          // ignore storage quota errors
        }
        return updated;
      });
    }
    prevStatsRef.current = { total: stats.total, mcq: currentMcq, cq: currentCq };
  }, [stats]);

  const sessionNewCounts = useMemo(() => {
    if (!stats || !sessionBaseline) return { total: 0, mcq: 0, cq: 0 };
    const currentCq = (stats.cqCount ?? 0) + (stats.writtenCount ?? 0);
    return {
      total: Math.max(0, stats.total - sessionBaseline.total),
      mcq: Math.max(0, (stats.mcqCount ?? 0) - sessionBaseline.mcq),
      cq: Math.max(0, currentCq - sessionBaseline.cq),
    };
  }, [stats, sessionBaseline]);

  const mergedSummary = useMemo(() => {
    if (!mergedResult || mergedResult.uniqueTotal === 0) return null;
    return {
      total: mergedResult.uniqueTotal,
      mcq: mergedResult.mcqCount,
      cq: mergedResult.cqCount + mergedResult.writtenCount,
      markedPct:
        mergedResult.uniqueTotal > 0
          ? Math.round((mergedResult.markedTotal / mergedResult.uniqueTotal) * 100)
          : 0,
    };
  }, [mergedResult]);

  const backupServerToVaultChunked = useCallback(async (expectedTotal: number) => {
    const CHUNK = 2000;
    let offset = 0;
    let total = expectedTotal > 0 ? expectedTotal : Infinity;
    while (offset < total) {
      setVaultNote(`Saving ${Math.min(offset + CHUNK, total).toLocaleString()} / ${total === Infinity ? '...' : total.toLocaleString()}...`);
      const res = await fetch(`/api/questions/chunk?offset=${offset}&limit=${CHUNK}`);
      if (!res.ok) break;
      const page = await res.json();
      const slice = Array.isArray(page?.questions) ? (page.questions as QuestionItem[]) : [];
      if (typeof page?.total === 'number' && page.total > 0) total = page.total;
      if (slice.length === 0) break;
      const newCount = await saveQuestionsToVault(slice, { throwOnError: true });
      setVaultCount(newCount);
      offset += slice.length;
      if (slice.length < CHUNK) break;
    }
    setVaultNote('');
  }, []);

  const persistLastStats = useCallback((sData: QuestionStats) => {
    if (sData && typeof sData.total === 'number' && sData.total > 0) {
      setStats(sData);
      try {
        localStorage.setItem('boardbank_last_stats_v1', JSON.stringify(sData));
      } catch {
        // ignore quota errors
      }
    }
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [qRes, sRes, cRes] = await Promise.all([
        fetch('/api/questions?sort=newest&limit=2500'),
        fetch('/api/stats'),
        fetch('/api/coverage-matrix'),
      ]);
      let fetchedQuestions: QuestionItem[] = [];
      let serverTotal = -1;

      if (qRes.ok) {
        const qData = await qRes.json();
        fetchedQuestions = Array.isArray(qData.questions) ? qData.questions : [];
        setQuestions(fetchedQuestions);
      }
      if (sRes.ok) {
        const sData = (await sRes.json()) as QuestionStats;
        serverTotal = typeof sData?.total === 'number' ? sData.total : fetchedQuestions.length;
        if (serverTotal > 0) {
          persistLastStats(sData);
        }
      }
      if (cRes.ok) {
        const cData = await cRes.json();
        setCoverageMatrix(cData);
      }

      if (!vaultSyncBusyRef.current && serverTotal >= 0) {
        vaultSyncBusyRef.current = true;
        try {
          const isFirstSync = !initialVaultSyncDoneRef.current;
          initialVaultSyncDoneRef.current = true;
          const currentVaultCount = await getVaultCount();
          setVaultCount(currentVaultCount);

          if (currentVaultCount > serverTotal + 50 && currentVaultCount > 0) {
            setVaultNote(`Browser Saved: ${currentVaultCount.toLocaleString()} Qs (safe locally)`);
          } else if (
            serverTotal > currentVaultCount &&
            (isFirstSync || serverTotal > lastSyncedServerTotalRef.current)
          ) {
            const diff = serverTotal - currentVaultCount;
            if (serverTotal <= fetchedQuestions.length) {
              await saveQuestionsToVault(fetchedQuestions, { throwOnError: true });
            } else if (diff > 1500) {
              await backupServerToVaultChunked(serverTotal);
            } else {
              const fetchLimit = Math.min(Math.max(diff + 50, 200), 1500);
              await saveQuestionsToVault(fetchedQuestions.slice(0, fetchLimit), { throwOnError: true });
            }
            lastSyncedServerTotalRef.current = serverTotal;
          }
          setVaultCount(await getVaultCount());
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Storage quota full';
          setVaultNote(`Backup paused (${msg.includes('Quota') ? 'browser quota full' : 'retrying'})`);
        } finally {
          vaultSyncBusyRef.current = false;
        }
      }
    } finally {
      setLoading(false);
    }
  }, [backupServerToVaultChunked, persistLastStats]);

  const syncVaultSilently = useCallback(async () => {
    if (vaultSyncBusyRef.current) return;
    vaultSyncBusyRef.current = true;
    try {
      const sRes = await fetch('/api/stats');
      if (!sRes.ok) return;
      const sData = (await sRes.json()) as QuestionStats;
      const serverTotal = typeof sData?.total === 'number' ? sData.total : -1;
      if (serverTotal < 0) return;
      if (serverTotal > 0) persistLastStats(sData);

      const currentVaultCount = await getVaultCount();
      setVaultCount(currentVaultCount);

      if (currentVaultCount > serverTotal + 50 && currentVaultCount > 0) {
        setVaultNote(`Browser Saved: ${currentVaultCount.toLocaleString()} Qs (safe locally)`);
      } else if (
        serverTotal > currentVaultCount &&
        serverTotal > lastSyncedServerTotalRef.current
      ) {
        const diff = serverTotal - currentVaultCount;
        const cRes = await fetch('/api/coverage-matrix');
        if (diff > 1500) {
          await backupServerToVaultChunked(serverTotal);
        } else {
          const deltaLimit = Math.min(Math.max(diff + 50, 120), 1500);
          const deltaRes = await fetch(`/api/questions?sort=newest&limit=${deltaLimit}`);
          if (deltaRes.ok) {
            const deltaData = await deltaRes.json();
            if (Array.isArray(deltaData.questions) && deltaData.questions.length > 0) {
              await saveQuestionsToVault(deltaData.questions, { throwOnError: true });
            }
          }
        }
        if (cRes.ok) setCoverageMatrix(await cRes.json());
        lastSyncedServerTotalRef.current = serverTotal;
      }
      setVaultCount(await getVaultCount());
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('Quota')) {
        setVaultNote('Browser storage quota full — download JSON backup');
      }
    } finally {
      vaultSyncBusyRef.current = false;
    }
  }, [backupServerToVaultChunked, persistLastStats]);

  useEffect(() => {
    loadData();
    const timer = setInterval(() => {
      void syncVaultSilently();
    }, 30000);
    return () => clearInterval(timer);
  }, [loadData, syncVaultSilently]);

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
    const currentVault = await getVaultCount();
    if (stats && stats.total > currentVault) {
      await exportQuestionsDownload('json', {
        useServer: true,
        filenameBase: `boardbank-full-${stats.total}`,
      });
      return;
    }
    const items = await getAllVaultQuestions();
    const rawList = items.length > 0 ? items : questions;
    const list = rawList.map((q) => {
      const syllabusLevel = q.level === 'SSC' ? 'ssc' : 'hsc';
      const cleanChapter = /^(chorcha(\s+question|\s+cq)?\s+archive)$/i.test((q.chapter ?? '').trim())
        ? ''
        : (q.chapter ?? '');
      const cleanBoard = /^(chorcha(\s+question|\s+cq)?\s+archive)$/i.test((q.board ?? '').trim())
        ? ''
        : (q.board ?? '');
      const match = resolveQuestionSyllabus(
        q.questionText ?? q.stem ?? q.writtenPrompt ?? '',
        q.options,
        cleanChapter,
        q.subject,
        syllabusLevel
      );
      const explicitNum = extractParentChapterNumber(cleanChapter, q.subject, syllabusLevel);
      const candidates = getCandidateSubjectIds(q.subject, syllabusLevel);
      const r27SubjectId =
        match && (!match.crossSubject || candidates.length === 0)
          ? match.subjectId
          : candidates[0] ?? match?.subjectId ?? 'gk';
      const chapterNumber = explicitNum > 0 ? explicitNum : (match?.chapterNum ?? 0);
      return {
        ...q,
        questionText: q.questionText ?? q.stem ?? q.writtenPrompt ?? '',
        options: q.options ?? [],
        correctOptionIndex: typeof q.correctOptionIndex === 'number' ? q.correctOptionIndex : -1,
        explanation: q.explanation ?? '',
        subject: q.subject ?? '',
        r27SubjectId,
        chapter: cleanChapter,
        chapterNumber,
        r27ChapterName: match?.chapterName ?? '',
        board: cleanBoard,
        year: q.year ?? 0,
        sourceUrl: q.sourceUrl ?? '',
      };
    });
    const blob = new Blob([JSON.stringify(list, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `boardbank-vault-${list.length}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [questions, stats]);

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
              Practice &amp; Bank (
              {(mergedBankView?.stats.total ?? stats?.total ?? questions.length).toLocaleString()})
            </button>
            <button
              type="button"
              onClick={() => setView('merge')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                view === 'merge'
                  ? 'border-emerald-700 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              Merge &amp; Mark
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
              Coverage &amp; Export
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
            vaultNote={vaultNote}
            checkpoint={checkpoint}
            sessionNewCounts={sessionNewCounts}
            collectionEntries={collectionEntries}
            mergedSummary={mergedSummary}
            onQuestionsSaved={loadData}
            onResetVaultFromServer={handleResetVaultFromServer}
            onDownloadVaultJson={handleDownloadVaultJson}
            onViewRecords={() => setView('records')}
            onOpenSources={() => setView('sources')}
            onOpenMerge={() => setView('merge')}
            onMergeUploadedFiles={handleAddMergedEntries}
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
            mergedQuestions={mergedBankView?.items ?? null}
            mergedStats={mergedBankView?.stats ?? null}
            onDelete={handleDelete}
            onToggleVerify={handleToggleVerify}
            onGoToScraper={goToCollector}
            onGoToMerge={() => setView('merge')}
          />
        )}

        {view === 'merge' && (
          <OfflineMergerView
            fileSummaries={mergedResult?.files ?? []}
            overrides={mergedOverrides}
            result={mergedResult}
            checkpoint={checkpoint}
            serverTotalCount={stats?.total ?? 0}
            serverMcqCount={stats?.mcqCount ?? 0}
            serverCqCount={(stats?.cqCount ?? 0) + (stats?.writtenCount ?? 0)}
            vaultBusy={mergedVaultBusy}
            vaultStatus={mergedVaultStatus}
            onAddLoaded={handleAddMergedEntries}
            onMergeServerCollected={handleMergeServerCollected}
            onSetOverrides={(next) => void handleUpdateOverrides(next)}
            onClearAll={() => void handleClearMergedBank()}
            onClearCheckpoint={() => {
              clearCheckpoint();
              setCheckpoint(null);
            }}
            onImportCheckpoint={(cp) => {
              saveCheckpoint(cp);
              setCheckpoint(cp);
            }}
            onOpenBank={() => setView('records')}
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
