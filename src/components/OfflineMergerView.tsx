import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BookmarkCheck,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Download,
  FileArchive,
  FileJson,
  HardDrive,
  Layers,
  Loader2,
  RotateCcw,
  Tag,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import {
  readFilesIntoRawEntries,
  serializeCqOrganizedJson,
  serializeMergedJson,
  type LoadedFileSummary,
  type MergeResultSummary,
  type RawExtractedEntry,
  type TopicOverride,
} from '../utils/offlineMerger';
import type { ProgressCheckpoint } from '../utils/progressCheckpoint';
import { R27_SYLLABUS_SUBJECTS } from '../utils/syllabusData';
import { buildR27ZipFromJson, type R27BuildReport } from '../utils/r27ZipBuilder';

interface OfflineMergerViewProps {
  fileSummaries: LoadedFileSummary[];
  overrides: Record<string, TopicOverride>;
  result: MergeResultSummary | null;
  checkpoint: ProgressCheckpoint | null;
  serverTotalCount: number;
  serverMcqCount: number;
  serverCqCount: number;
  vaultBusy: boolean;
  vaultStatus: string;
  onAddLoaded: (entries: RawExtractedEntry[], summaries: LoadedFileSummary[]) => Promise<{
    addedUnique: number;
    addedMcq: number;
    addedCq: number;
    duplicatesInEntry: number;
    uniqueTotal: number;
  }>;
  onMergeServerCollected: () => Promise<{
    addedRaw: number;
    addedUnique: number;
    addedMcq: number;
    addedCq: number;
    duplicatesInEntry: number;
    uniqueTotal: number;
    mcq: number;
    cq: number;
  }>;
  onSetOverrides: (next: Record<string, TopicOverride>) => void;
  onClearAll: () => void;
  onClearCheckpoint: () => void;
  onImportCheckpoint: (cp: ProgressCheckpoint) => void;
  onOpenBank: () => void;
}

export function OfflineMergerView({
  fileSummaries,
  overrides,
  result,
  checkpoint,
  serverTotalCount,
  serverMcqCount,
  serverCqCount,
  vaultBusy,
  vaultStatus,
  onAddLoaded,
  onMergeServerCollected,
  onSetOverrides,
  onClearAll,
  onClearCheckpoint,
  onImportCheckpoint,
  onOpenBank,
}: OfflineMergerViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const checkpointInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mergingServer, setMergingServer] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [allowedPrefixes, setAllowedPrefixes] = useState<string[]>(['own:']);
  const [zipReport, setZipReport] = useState<R27BuildReport | null>(null);
  const [buildingZip, setBuildingZip] = useState(false);

  const [showManualOverride, setShowManualOverride] = useState(false);
  const [draftSubject, setDraftSubject] = useState<Record<string, string>>({});
  const [draftChapter, setDraftChapter] = useState<Record<string, number>>({});

  useEffect(() => {
    fetch('/api/r27/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (Array.isArray(data?.allowedSourcePrefixes) && data.allowedSourcePrefixes.length > 0) {
          setAllowedPrefixes(data.allowedSourcePrefixes);
        }
      })
      .catch(() => {
        // default remains ['own:']
      });
  }, []);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setZipReport(null);
    setBusy(true);
    try {
      const files = Array.from(fileList).filter((f) => {
        const l = f.name.toLowerCase();
        return l.endsWith('.json') || l.endsWith('.zip');
      });
      if (files.length === 0) {
        setErrorMsg('শুধু .json অথবা .zip ফাইল দাও।');
        return;
      }
      const { entries, summaries } = await readFilesIntoRawEntries(files, (msg) =>
        setProgressMsg(msg)
      );
      setProgressMsg('আগের সেভ করা ব্যাংকের সাথে মার্জ ও ব্রাউজারে সেভ হচ্ছে...');
      const out = await onAddLoaded(entries, summaries);
      setStatusMsg(
        `${files.length}টি ফাইল এন্ট্রি: নতুন যোগ হয়েছে +${out.addedUnique.toLocaleString()} (MCQ +${out.addedMcq.toLocaleString()} · CQ +${out.addedCq.toLocaleString()}), ডুপ্লিকেট বাদ ${out.duplicatesInEntry.toLocaleString()}। মোট ইউনিক: ${out.uniqueTotal.toLocaleString()} (ব্রাউজারে সেভ হয়েছে)`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ফাইল পড়তে সমস্যা হয়েছে।');
    } finally {
      setBusy(false);
      setProgressMsg('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleMergeServer = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setMergingServer(true);
    try {
      const out = await onMergeServerCollected();
      setStatusMsg(
        `সার্ভার এন্ট্রি (${out.addedRaw.toLocaleString()} চেক): নতুন যোগ হয়েছে +${out.addedUnique.toLocaleString()} (MCQ +${out.addedMcq.toLocaleString()} · CQ +${out.addedCq.toLocaleString()}), ডুপ্লিকেট বাদ ${out.duplicatesInEntry.toLocaleString()}। এখন মোট ${out.uniqueTotal.toLocaleString()} (MCQ ${out.mcq.toLocaleString()} · CQ ${out.cq.toLocaleString()})`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'সার্ভার ব্যাংক মার্জ করতে সমস্যা হয়েছে।');
    } finally {
      setMergingServer(false);
    }
  };

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadMergedJson = (mode: 'all' | 'mcq' | 'unmarked' = 'all') => {
    if (!result) return;
    const blob = serializeMergedJson(result.records, mode);
    const count =
      mode === 'unmarked'
        ? result.unmarkedTotal
        : mode === 'mcq'
          ? result.mcqCount
          : result.uniqueTotal;
    const filename =
      mode === 'unmarked'
        ? `boardbank-unmarked-${count}.json`
        : mode === 'mcq'
          ? `boardbank-mcq-only-${count}.json`
          : `boardbank-combined-mcq${result.mcqCount}-cq${result.cqCount + result.writtenCount}.json`;
    triggerDownload(blob, filename);
    setStatusMsg(`${filename} ডাউনলোড শুরু হয়েছে।`);
  };

  const handleDownloadCqOrganized = () => {
    if (!result) return;
    const blob = serializeCqOrganizedJson(result.records);
    const totalCq = result.cqCount + result.writtenCount;
    const filename = `boardbank-cq-chapterwise-${totalCq}.json`;
    triggerDownload(blob, filename);
    setStatusMsg(`${filename} ডাউনলোড শুরু হয়েছে (Subject → Chapter অনুযায়ী গোছানো)।`);
  };

  const handleBuildPermittedZip = async () => {
    if (!result) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setZipReport(null);
    setBuildingZip(true);
    try {
      const { blob, report } = await buildR27ZipFromJson(result.records, allowedPrefixes);
      setZipReport(report);
      if (!blob) {
        setErrorMsg(
          `অনুমোদিত সোর্স (${report.allowedPrefixes.join(', ')}) অনুযায়ী 0টি MCQ পাওয়া গেছে। ${report.skippedUnpermitted.toLocaleString()}টি অননুমোদিত প্রশ্ন স্কিপ করা হয়েছে।`
        );
        return;
      }
      triggerDownload(blob, report.filename);
      setStatusMsg(
        `${report.filename} তৈরি হয়েছে (${report.accepted.toLocaleString()}টি অনুমোদিত MCQ)।`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ZIP তৈরি করতে সমস্যা হয়েছে।');
    } finally {
      setBuildingZip(false);
    }
  };

  const applyOverride = (topicKey: string) => {
    const subjectId = draftSubject[topicKey];
    const chapterNum = draftChapter[topicKey] ?? 1;
    if (!subjectId || chapterNum < 1) return;
    onSetOverrides({
      ...overrides,
      [topicKey]: { subjectId, chapterNum },
    });
  };

  const handleClear = () => {
    onClearAll();
    setZipReport(null);
    setErrorMsg(null);
    setStatusMsg(null);
  };

  const handleDownloadCheckpoint = () => {
    if (!checkpoint) return;
    const blob = new Blob([JSON.stringify(checkpoint, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    triggerDownload(blob, `boardbank-checkpoint-${checkpoint.totalUnique}.json`);
    setStatusMsg('চেকপয়েন্ট ফাইল ডাউনলোড হয়েছে।');
  };

  const handleLoadCheckpointFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as ProgressCheckpoint;
      if (!parsed || parsed.version !== 1 || typeof parsed.totalUnique !== 'number') {
        setErrorMsg('এটা বৈধ checkpoint JSON ফাইল নয়।');
        return;
      }
      onImportCheckpoint(parsed);
      setStatusMsg(`চেকপয়েন্ট লোড হয়েছে (${parsed.totalUnique.toLocaleString()} টি প্রশ্নের রেকর্ড)।`);
    } catch {
      setErrorMsg('চেকপয়েন্ট ফাইল পড়তে সমস্যা হয়েছে।');
    } finally {
      if (checkpointInputRef.current) checkpointInputRef.current.value = '';
    }
  };

  const markedPct =
    result && result.uniqueTotal > 0
      ? ((result.markedTotal * 100) / result.uniqueTotal).toFixed(1)
      : '0.0';
  const totalCqWritten = result ? result.cqCount + result.writtenCount : 0;

  return (
    <div className="space-y-6">
      {/* Persistent Smart Checkpoint Banner */}
      {checkpoint && (
        <div className="bg-slate-900 text-slate-100 rounded-xl p-4 sm:p-5 space-y-3">
          <input
            ref={checkpointInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => void handleLoadCheckpointFile(e.target.files)}
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center shrink-0">
                <BookmarkCheck className="w-4 h-4 text-emerald-300" />
              </div>
              <div>
                <div className="text-sm font-bold text-white">
                  Auto-Saved Checkpoint:{' '}
                  <span className="font-mono tabular-nums text-emerald-300">
                    MCQ {checkpoint.mcqCount.toLocaleString()}
                  </span>{' '}
                  <span className="text-slate-500">|</span>{' '}
                  <span className="font-mono tabular-nums text-indigo-300">
                    CQ {(checkpoint.cqCount + checkpoint.writtenCount).toLocaleString()}
                  </span>{' '}
                  <span className="text-xs font-normal text-slate-400">
                    (Total {checkpoint.totalUnique.toLocaleString()} · Marked {checkpoint.markedPct}%)
                  </span>
                </div>
                <div className="text-[11px] text-slate-400">
                  শেষ আপডেট: {new Date(checkpoint.savedAt).toLocaleString('bn-BD')} · সাল:{' '}
                  {checkpoint.oldestYear > 0
                    ? `${checkpoint.oldestYear}–${checkpoint.latestYear}`
                    : 'N/A'}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadCheckpoint}
                className="px-2.5 py-1.5 text-[11px] font-semibold bg-white/10 hover:bg-white/20 text-white rounded-md cursor-pointer"
              >
                Save Checkpoint
              </button>
              <button
                type="button"
                onClick={() => checkpointInputRef.current?.click()}
                className="px-2.5 py-1.5 text-[11px] font-semibold bg-white/10 hover:bg-white/20 text-white rounded-md cursor-pointer"
              >
                Load
              </button>
              <button
                type="button"
                onClick={onClearCheckpoint}
                className="px-2.5 py-1.5 text-[11px] font-medium text-slate-400 hover:text-white cursor-pointer"
              >
                Reset
              </button>
            </div>
          </div>
          {checkpoint.gapSubjects.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-white/10">
              <span className="text-[11px] text-amber-300 font-semibold mr-1">
                কম প্রশ্ন আছে (পরের বার আগে নাও):
              </span>
              {checkpoint.gapSubjects.slice(0, 6).map((g) => (
                <span
                  key={g.subjectId}
                  className="text-[11px] px-2 py-0.5 rounded bg-white/10 text-slate-200 font-mono"
                >
                  {g.subjectId}: {g.total.toLocaleString()}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Header & Drop Zone */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-xl font-bold text-slate-900">
              Persistent Auto Merge, Mark &amp; Organize (JSON + ZIP)
            </h2>
            <p className="text-sm text-slate-600">
              এখানে আপলোড করা সব ফাইল এখন <strong>ব্রাউজারের IndexedDB-তে অটো সেভ থাকে</strong> —
              রিলোড করলেও গায়েব হবে না! নতুন <strong>.json / .zip</strong> বা সার্ভারের নতুন কালেক্ট করা
              প্রশ্ন এক ক্লিকেই আগের ফাইলের সাথে জুড়ে নতুন কম্বাইন্ড JSON নামিয়ে নিতে পারবে।
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {serverTotalCount > 0 && (
              <button
                type="button"
                disabled={mergingServer || busy || vaultBusy}
                onClick={() => void handleMergeServer()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded-lg disabled:opacity-50 transition-colors cursor-pointer"
              >
                {mergingServer ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Database className="w-3.5 h-3.5" />
                )}
                <span>
                  + Merge Server Bank (MCQ {serverMcqCount.toLocaleString()} · CQ{' '}
                  {serverCqCount.toLocaleString()})
                </span>
              </button>
            )}
            {result && (
              <button
                type="button"
                onClick={handleClear}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Saved Bank</span>
              </button>
            )}
          </div>
        </div>

        {/* Browser Persistence Status Strip */}
        {(vaultBusy || vaultStatus) && (
          <div className="flex items-center gap-2 text-xs px-3.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-700">
            {vaultBusy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-700 shrink-0" />
            ) : (
              <HardDrive className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            )}
            <span className="font-medium">{vaultStatus || 'Syncing browser storage...'}</span>
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.zip,application/json,application/zip"
          multiple
          className="hidden"
          onChange={(e) => void handleFiles(e.target.files)}
        />

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void handleFiles(e.dataTransfer.files);
          }}
          onClick={() => !busy && !mergingServer && fileInputRef.current?.click()}
          className={`rounded-2xl border-2 border-dashed p-8 text-center transition-colors cursor-pointer ${
            dragging
              ? 'border-emerald-600 bg-emerald-50/70'
              : 'border-slate-300 bg-slate-50/60 hover:border-emerald-500 hover:bg-emerald-50/30'
          }`}
        >
          {busy ? (
            <div className="flex flex-col items-center gap-2 text-emerald-800">
              <Loader2 className="w-8 h-8 animate-spin" />
              <div className="text-sm font-semibold">{progressMsg || 'অটো-প্রসেস ও সেভ হচ্ছে...'}</div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2.5">
              <div className="w-12 h-12 rounded-xl bg-white border border-slate-200 flex items-center justify-center shadow-xs">
                <UploadCloud className="w-6 h-6 text-emerald-700" />
              </div>
              <div className="text-sm font-semibold text-slate-900">
                {result
                  ? 'নতুন .json / .zip ফাইল এখানে ছাড়ো — আগের সেভ করা ফাইলের সাথে জুড়ে যাবে'
                  : 'এখানে ক্লিক করো বা .json / .zip ফাইল ড্র্যাগ করে ছাড়ো'}
              </div>
              <p className="text-xs text-slate-500 max-w-xl">
                আগের ফাইল মুছবে না — নতুন ফাইল দিলে ডুপ্লিকেট বাদ দিয়ে অটো-মার্জ ও অধ্যায় মার্ক করে ব্রাউজারে
                পার্মানেন্টলি সেভ রাখবে।
              </p>
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl px-4 py-3 text-xs font-medium">
            {errorMsg}
          </div>
        )}
        {statusMsg && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl px-4 py-3 text-xs font-medium flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{statusMsg}</span>
            </div>
            {result && (
              <button
                type="button"
                onClick={onOpenBank}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer shrink-0"
              >
                <span>Open in Practice &amp; Bank</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Loaded File Chips with Separate MCQ & CQ Counts */}
        {fileSummaries.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {fileSummaries.map((f, idx) => (
              <div
                key={`${f.name}-${idx}`}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-xs text-slate-800"
              >
                {f.kind === 'zip' ? (
                  <FileArchive className="w-3.5 h-3.5 text-indigo-700" />
                ) : (
                  <FileJson className="w-3.5 h-3.5 text-emerald-700" />
                )}
                <span className="font-medium max-w-[200px] truncate">{f.name}</span>
                <span className="font-mono tabular-nums text-slate-600">
                  {typeof f.mcqCount === 'number' || typeof f.cqCount === 'number'
                    ? `MCQ ${(f.mcqCount ?? 0).toLocaleString()} · CQ ${(f.cqCount ?? 0).toLocaleString()}`
                    : `${f.extractedCount.toLocaleString()} Qs`}
                  {f.kind === 'zip' ? ` · ${f.chunksRead} chunks` : ''}
                </span>
                {typeof f.addedUnique === 'number' && (
                  <span className="font-mono tabular-nums font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5 text-[11px]">
                    +{f.addedUnique.toLocaleString()} new
                    {typeof f.addedMcq === 'number' || typeof f.addedCq === 'number'
                      ? ` (M+${(f.addedMcq ?? 0).toLocaleString()} · C+${(f.addedCq ?? 0).toLocaleString()})`
                      : ''}
                    {f.duplicatesInEntry ? ` · ${f.duplicatesInEntry.toLocaleString()} dup` : ''}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Results Summary & Exports (MCQ & CQ Strictly Separated!) */}
      {result && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4">
              <div className="text-xs font-semibold text-emerald-800">MCQ (আলাদা কাউন্ট)</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-emerald-900 mt-1">
                {result.mcqCount.toLocaleString()}
              </div>
            </div>
            <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4">
              <div className="text-xs font-semibold text-indigo-800">CQ / Written (আলাদা কাউন্ট)</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-indigo-900 mt-1">
                {totalCqWritten.toLocaleString()}
              </div>
              <div className="text-[11px] font-mono text-indigo-700">
                CQ {result.cqCount.toLocaleString()} · Written {result.writtenCount.toLocaleString()}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Total Unique Combined</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                {result.uniqueTotal.toLocaleString()}
              </div>
              <div className="text-[11px] font-mono text-slate-500">
                loaded {result.rawTotal.toLocaleString()}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Duplicates Removed</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-indigo-700 mt-1">
                {result.duplicatesRemoved.toLocaleString()}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Auto-Marked</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
                {markedPct}%
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-500">
                {result.markedTotal.toLocaleString()} marked
              </div>
            </div>
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
              <div className="text-xs text-amber-800">Unmarked</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-amber-900 mt-1">
                {result.unmarkedTotal.toLocaleString()}
              </div>
            </div>
          </div>

          {/* Export Action Bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Layers className="w-4 h-4 text-emerald-700" />
                  <span>Combined &amp; Organized Exports Ready</span>
                </div>
                <p className="text-xs text-slate-500 font-mono tabular-nums">
                  Explicit: {result.byMarkedBy.explicit.toLocaleString()} · Syllabus/LaTeX:{' '}
                  {result.byMarkedBy.syllabus.toLocaleString()} · GK Auto:{' '}
                  {result.byMarkedBy.gk_auto.toLocaleString()} · ZIP Tag:{' '}
                  {result.byMarkedBy.zip.toLocaleString()} · Upgraded:{' '}
                  {result.upgradedOnMerge.toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenBank}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors cursor-pointer"
              >
                <span>Open in Practice &amp; Bank</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => handleDownloadMergedJson('all')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  Combined JSON (MCQ {result.mcqCount.toLocaleString()} + CQ{' '}
                  {totalCqWritten.toLocaleString()})
                </span>
              </button>
              <button
                type="button"
                onClick={() => handleDownloadMergedJson('mcq')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>MCQ Only ({result.mcqCount.toLocaleString()})</span>
              </button>
              {totalCqWritten > 0 && (
                <button
                  type="button"
                  onClick={handleDownloadCqOrganized}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-indigo-900 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-lg transition-colors cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>CQ Chapter-wise JSON ({totalCqWritten.toLocaleString()})</span>
                </button>
              )}
              <button
                type="button"
                disabled={buildingZip}
                onClick={() => void handleBuildPermittedZip()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg disabled:opacity-60 transition-colors cursor-pointer"
                title={`Strictly packages only MCQ sources matching ${allowedPrefixes.join(', ')}`}
              >
                {buildingZip ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileArchive className="w-3.5 h-3.5 text-emerald-700" />
                )}
                <span>Build R27 ZIP ({allowedPrefixes.join(', ')} only)</span>
              </button>
            </div>
          </div>

          {zipReport && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-700 font-mono tabular-nums flex flex-wrap gap-x-5 gap-y-1">
              <span>Input: {zipReport.totalInFile.toLocaleString()}</span>
              <span className="text-emerald-700 font-semibold">
                Packaged: {zipReport.accepted.toLocaleString()}
              </span>
              <span>Skipped unpermitted: {zipReport.skippedUnpermitted.toLocaleString()}</span>
              <span>Duplicates: {zipReport.skippedDuplicate.toLocaleString()}</span>
              <span>Non-MCQ: {zipReport.skippedNonMcq.toLocaleString()}</span>
            </div>
          )}

          {/* Subject Coverage (with separate MCQ/CQ counts!) + CQ Chapter-wise Organizer */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">
                  Subject-wise Coverage (MCQ ও CQ আলাদা)
                </h3>
                <span className="text-xs font-mono text-slate-500">
                  {result.bySubject.length} subjects
                </span>
              </div>
              <div className="divide-y divide-slate-100 max-h-[460px] overflow-y-auto">
                {result.bySubject.map((sub) => {
                  const pct = sub.total > 0 ? Math.round((sub.marked * 100) / sub.total) : 0;
                  return (
                    <div key={sub.subjectId} className="px-5 py-2.5 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-slate-900 truncate">{sub.label}</span>
                        <span className="font-mono tabular-nums shrink-0 text-slate-700">
                          <span className="text-emerald-800">
                            MCQ {sub.mcqCount.toLocaleString()}
                          </span>
                          {' · '}
                          <span className="text-indigo-700">
                            CQ {sub.cqCount.toLocaleString()}
                          </span>
                          {' · '}
                          <span
                            className={
                              pct >= 90
                                ? 'text-emerald-700 font-bold'
                                : pct >= 60
                                  ? 'text-amber-700 font-bold'
                                  : 'text-red-700 font-bold'
                            }
                          >
                            {pct}% marked
                          </span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            pct >= 90
                              ? 'bg-emerald-600'
                              : pct >= 60
                                ? 'bg-amber-500'
                                : 'bg-red-500'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Dedicated CQ Chapter-wise Organizer */}
            <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
              <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <BookOpen className="w-4 h-4 text-indigo-700" />
                    <span>CQ Organizer (বিষয় → অধ্যায়)</span>
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    সব CQ মূল JSON-এও থাকবে, এখানে আলাদা করে অধ্যায় ধরে সাজানো।
                  </p>
                </div>
                {totalCqWritten > 0 && (
                  <button
                    type="button"
                    onClick={handleDownloadCqOrganized}
                    className="px-2.5 py-1.5 text-[11px] font-semibold text-indigo-800 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-md shrink-0 cursor-pointer"
                  >
                    Download CQ
                  </button>
                )}
              </div>
              {result.cqBySubject.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  এই ফাইলগুলোতে কোনো CQ / Written প্রশ্ন পাওয়া যায়নি।
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-[460px] overflow-y-auto">
                  {result.cqBySubject.map((cs) => (
                    <div key={cs.subjectId} className="px-5 py-3 space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-semibold text-slate-900">
                        <span className="truncate">{cs.label}</span>
                        <span className="font-mono tabular-nums text-indigo-700 shrink-0">
                          {cs.total.toLocaleString()} CQ
                        </span>
                      </div>
                      <div className="space-y-1">
                        {cs.chapters.slice(0, 12).map((ch) => (
                          <div
                            key={`${cs.subjectId}-${ch.chapterNum}`}
                            className="flex items-center justify-between gap-2 text-[11px] px-2 py-1 rounded bg-indigo-50/70 text-indigo-900 border border-indigo-100"
                          >
                            <span className="truncate">
                              {ch.chapterNum > 0
                                ? `অধ্যায় ${ch.chapterNum} — ${ch.name}`
                                : 'সাধারণ / Mixed'}
                            </span>
                            <span className="font-mono font-semibold shrink-0">{ch.total}</span>
                          </div>
                        ))}
                        {cs.chapters.length > 12 && (
                          <div className="text-[11px] px-2 py-0.5 text-slate-500">
                            +{cs.chapters.length - 12} more chapters (সবগুলো CQ JSON-এ আছে)
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Optional Collapsed Manual Override */}
          {result.unmarkedGroups.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <button
                type="button"
                onClick={() => setShowManualOverride((p) => !p)}
                className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <Tag className="w-4 h-4 text-slate-500" />
                  <span className="text-xs font-semibold text-slate-700">
                    Advanced: Manual Topic Override (অপশনাল · {result.unmarkedTotal.toLocaleString()}{' '}
                    unmarked)
                  </span>
                </div>
                {showManualOverride ? (
                  <ChevronUp className="w-4 h-4 text-slate-500" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-500" />
                )}
              </button>

              {showManualOverride && (
                <div className="border-t border-slate-100">
                  {Object.keys(overrides).length > 0 && (
                    <div className="px-5 py-2 bg-slate-50 border-b border-slate-100 flex justify-end">
                      <button
                        type="button"
                        onClick={() => onSetOverrides({})}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset Manual Overrides ({Object.keys(overrides).length})</span>
                      </button>
                    </div>
                  )}
                  <div className="divide-y divide-slate-100 max-h-[380px] overflow-y-auto">
                    {result.unmarkedGroups.slice(0, 40).map((grp) => {
                      const selSubId = draftSubject[grp.topicKey] ?? '';
                      const selSub = R27_SYLLABUS_SUBJECTS.find((s) => s.id === selSubId);
                      const selCh = draftChapter[grp.topicKey] ?? 1;
                      return (
                        <div key={grp.topicKey} className="px-5 py-3 space-y-2">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-900">
                                {grp.rawChapter}
                              </div>
                              <div className="text-[11px] text-slate-500 truncate">
                                {grp.rawSubject} · উদাহরণ: {grp.sampleQuestion}
                              </div>
                            </div>
                            <span className="font-mono tabular-nums text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded shrink-0">
                              {grp.count.toLocaleString()}
                            </span>
                          </div>
                          {grp.rawChapter !== '(খালি / Empty Chapter)' && (
                            <div className="flex flex-wrap items-center gap-2">
                              <select
                                value={selSubId}
                                onChange={(e) => {
                                  setDraftSubject((p) => ({
                                    ...p,
                                    [grp.topicKey]: e.target.value,
                                  }));
                                  setDraftChapter((p) => ({ ...p, [grp.topicKey]: 1 }));
                                }}
                                className="text-xs px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-md min-w-[180px]"
                              >
                                <option value="">বিষয় বেছে নাও...</option>
                                {R27_SYLLABUS_SUBJECTS.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.level.toUpperCase()} · {s.name}
                                    {s.paper ? ` (${s.paper})` : ''} [{s.id}]
                                  </option>
                                ))}
                              </select>
                              {selSub && (
                                <select
                                  value={selCh}
                                  onChange={(e) =>
                                    setDraftChapter((p) => ({
                                      ...p,
                                      [grp.topicKey]: Number(e.target.value),
                                    }))
                                  }
                                  className="text-xs px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-md max-w-[260px]"
                                >
                                  {selSub.ch.map((ch, idx) => (
                                    <option key={`${selSub.id}-${idx + 1}`} value={idx + 1}>
                                      অধ্যায় {idx + 1} — {ch.name}
                                    </option>
                                  ))}
                                </select>
                              )}
                              <button
                                type="button"
                                disabled={!selSub}
                                onClick={() => applyOverride(grp.topicKey)}
                                className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md disabled:opacity-40 cursor-pointer"
                              >
                                Apply ({grp.count})
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
