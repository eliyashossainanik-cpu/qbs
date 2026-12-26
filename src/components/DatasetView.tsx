import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileArchive,
  FileSpreadsheet,
  Loader2,
  Plus,
  UploadCloud,
} from 'lucide-react';
import type {
  CoverageMatrix,
  ExamCategory,
  QuestionItem,
  QuestionStats,
} from '../types/question';
import { BATCH_LEVELS, DEPARTMENTS, EXAM_CATEGORIES } from '../types/question';
import { exportQuestionsDownload, type ExportFormat } from '../utils/exportClient';
import { buildR27ZipFromJson, type R27BuildReport } from '../utils/r27ZipBuilder';

interface DatasetViewProps {
  stats: QuestionStats | null;
  coverageMatrix: CoverageMatrix | null;
  questions: QuestionItem[];
  onGoToScraper: (category: ExamCategory) => void;
}

export function DatasetView({
  stats,
  coverageMatrix,
  questions,
  onGoToScraper,
}: DatasetViewProps) {
  const [copied, setCopied] = useState(false);
  const [exportErr, setExportErr] = useState<string | null>(null);
  const [r27Status, setR27Status] = useState<string | null>(null);
  const [r27Pushing, setR27Pushing] = useState(false);
  const [r27Building, setR27Building] = useState(false);
  const [r27BuildReport, setR27BuildReport] = useState<R27BuildReport | null>(null);
  const [allowedPrefixes, setAllowedPrefixes] = useState<string[]>(['own:']);
  const zipInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedTrackId, setSelectedTrackId] = useState<string>('BUET');

  useEffect(() => {
    fetch('/api/r27/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (Array.isArray(data?.allowedSourcePrefixes) && data.allowedSourcePrefixes.length > 0) {
          setAllowedPrefixes(data.allowedSourcePrefixes);
        }
      })
      .catch(() => {
        // default stays ['own:']
      });
  }, []);

  const handleBuildR27Zip = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setExportErr(null);
    setR27Status(null);
    setR27BuildReport(null);
    setR27Building(true);
    try {
      const merged: unknown[] = [];
      for (const file of Array.from(files)) {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed)) merged.push(...parsed);
        else if (parsed && Array.isArray(parsed.questions)) merged.push(...parsed.questions);
        else throw new Error(`${file.name} does not contain a JSON array of questions.`);
      }
      const { blob, report } = await buildR27ZipFromJson(merged, allowedPrefixes);
      setR27BuildReport(report);
      if (!blob) {
        setExportErr(
          `0 permitted MCQs matched (${report.allowedPrefixes.join(', ')}). ${report.skippedUnpermitted} unpermitted record(s) skipped per RESTART 27 Section 6.`
        );
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = report.filename;
      a.click();
      URL.revokeObjectURL(url);
      setR27Status(
        `Built ${report.filename} with ${report.accepted} unique permitted MCQs (${report.chapterFiles} chapter, ${report.boardFiles} board, ${report.instituteFiles} institute chunks).`
      );
    } catch (err) {
      setExportErr(err instanceof Error ? err.message : 'Failed to build R27 ZIP');
    } finally {
      setR27Building(false);
      if (zipInputRef.current) zipInputRef.current.value = '';
    }
  };

  const copyJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(questions.slice(0, 2500), null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const triggerServerExport = (
    fmt: ExportFormat,
    queryParams?: string,
    filenameBase?: string
  ) => {
    setExportErr(null);
    void exportQuestionsDownload(fmt, {
      useServer: true,
      queryParams,
      filenameBase,
    }).catch((err) => setExportErr(err instanceof Error ? err.message : 'Export failed'));
  };

  const activeTrack =
    coverageMatrix?.tracks.find((t) => t.trackId === selectedTrackId) ??
    coverageMatrix?.tracks[0] ??
    null;

  return (
    <div className="space-y-6">
      {exportErr && (
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl px-4 py-3 text-xs font-medium">
          {exportErr}
        </div>
      )}

      {/* Ready-to-Use Exports for Spreadsheet & App */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">
              Export Organized Question Bank & Spreadsheets
            </h2>
            <p className="text-sm text-slate-500 mt-0.5">
              Downloads full verified dataset ({stats?.total ?? questions.length} rows) directly
              as Blob streams — safe inside embedded browsers with multi-tab Batch & Dept sheets.
            </p>
          </div>

          <button
            type="button"
            onClick={copyJson}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-emerald-700" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>{copied ? 'Copied Preview JSON' : `Copy Top ${questions.length} JSON`}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <button
            type="button"
            onClick={() => triggerServerExport('xlsx')}
            className="text-left p-4 rounded-xl border-2 border-emerald-600 bg-emerald-50/40 hover:bg-emerald-50 transition-colors block w-full cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-emerald-900">Excel (.xlsx)</span>
              <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
            </div>
            <p className="text-xs text-emerald-800/80 mt-1">
              Multi-tab sheets by Batch + Dept + All Source Links
            </p>
          </button>

          <button
            type="button"
            onClick={() => triggerServerExport('csv')}
            className="text-left p-4 rounded-xl border border-slate-200 hover:border-emerald-600 bg-slate-50/50 hover:bg-emerald-50/30 transition-colors block w-full cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">CSV Sheet</span>
              <Download className="w-4 h-4 text-emerald-700" />
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Sorted by Batch · Dept · Subject · Year (20xx)
            </p>
          </button>

          <button
            type="button"
            onClick={() => triggerServerExport('json')}
            className="text-left p-4 rounded-xl border border-slate-200 hover:border-emerald-600 bg-slate-50/50 hover:bg-emerald-50/30 transition-colors block w-full cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">JSON Dataset</span>
              <Download className="w-4 h-4 text-emerald-700" />
            </div>
            <p className="text-xs text-slate-500 mt-1">
              For MongoDB, Firebase, Node.js, or React state
            </p>
          </button>

          <button
            type="button"
            onClick={() => triggerServerExport('sql')}
            className="text-left p-4 rounded-xl border border-slate-200 hover:border-emerald-600 bg-slate-50/50 hover:bg-emerald-50/30 transition-colors block w-full cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">SQL Inserts</span>
              <Download className="w-4 h-4 text-emerald-700" />
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Includes batch, department, subject & exam_year columns
            </p>
          </button>

          <button
            type="button"
            onClick={() => triggerServerExport('ts')}
            className="text-left p-4 rounded-xl border border-slate-200 hover:border-emerald-600 bg-slate-50/50 hover:bg-emerald-50/30 transition-colors block w-full cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">TypeScript</span>
              <Download className="w-4 h-4 text-emerald-700" />
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Typed export const QUESTION_BANK for Next.js / Vite
            </p>
          </button>
        </div>

        {/* RESTART 27 Incoming Format, Local ZIP Builder & GitHub Auto-Push */}
        <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              RESTART 27 Integration (<code>r27-qbank.pages.dev</code>)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Builds Cloudflare-ready static QBank ZIP (<code>manifest.json</code>,{' '}
              <code>_headers</code>, <code>c/</code>, <code>b/</code>, <code>i/</code>) or exports{' '}
              <code>incoming/*.json</code>. Strictly includes only MCQ sources matching{' '}
              <code>R27_ALLOWED_SOURCE_PREFIXES</code> ({allowedPrefixes.join(', ')}).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              ref={zipInputRef}
              type="file"
              accept=".json,application/json"
              multiple
              className="hidden"
              onChange={(e) => {
                void handleBuildR27Zip(e.target.files);
              }}
            />
            <button
              type="button"
              disabled={r27Building}
              onClick={() => zipInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
            >
              {r27Building ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-700" />
              ) : (
                <FileArchive className="w-3.5 h-3.5 text-emerald-700" />
              )}
              <span>{r27Building ? 'Building ZIP...' : 'Build R27 ZIP from JSON'}</span>
            </button>
            <button
              type="button"
              onClick={() => triggerServerExport('r27', undefined, 'r27-incoming')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-emerald-700" />
              <span>Download R27 JSON</span>
            </button>
            <button
              type="button"
              disabled={r27Pushing}
              onClick={async () => {
                setExportErr(null);
                setR27Status(null);
                setR27Pushing(true);
                try {
                  const res = await fetch('/api/r27/push', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({}),
                  });
                  const data = await res.json();
                  if (!res.ok) throw new Error(data.error || 'Push failed');
                  setR27Status(
                    `Pushed ${data.pushedCount} permitted MCQs to ${data.repo}/${data.filePath}`
                  );
                } catch (err) {
                  setExportErr(err instanceof Error ? err.message : 'GitHub push failed');
                } finally {
                  setR27Pushing(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
            >
              {r27Pushing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <UploadCloud className="w-3.5 h-3.5" />
              )}
              <span>{r27Pushing ? 'Pushing...' : 'Push Permitted MCQs to GitHub'}</span>
            </button>
          </div>
        </div>
        {r27BuildReport && (
          <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5 text-xs text-slate-700 font-mono tabular-nums flex flex-wrap gap-x-4 gap-y-1">
            <span>Input: {r27BuildReport.totalInFile}</span>
            <span className="text-emerald-700 font-semibold">
              Packaged: {r27BuildReport.accepted}
            </span>
            <span>Skipped unpermitted: {r27BuildReport.skippedUnpermitted}</span>
            <span>Duplicates: {r27BuildReport.skippedDuplicate}</span>
            <span>Non-MCQ: {r27BuildReport.skippedNonMcq}</span>
            <span>Invalid: {r27BuildReport.skippedInvalid}</span>
          </div>
        )}
        {r27Status && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg px-4 py-2.5 text-xs font-medium">
            {r27Status}
          </div>
        )}
      </div>

      {/* 2000–2026 Year x Track Coverage Audit */}
      {coverageMatrix && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  2000–2026 Past Paper Year Coverage
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Exact dated questions per year (undated academic corpus:{' '}
                  <span className="font-mono tabular-nums font-semibold text-slate-700">
                    {coverageMatrix.undatedCorpusCount}
                  </span>{' '}
                  tracked separately).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    triggerServerExport('xlsx', 'level=Engineering&board=BUET', 'boardbank-buet')
                  }
                  className="px-2.5 py-1 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-md transition-colors cursor-pointer"
                >
                  BUET .xlsx
                </button>
                <button
                  type="button"
                  onClick={() =>
                    triggerServerExport('xlsx', 'level=Medical', 'boardbank-medical')
                  }
                  className="px-2.5 py-1 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-md transition-colors cursor-pointer"
                >
                  Medical .xlsx
                </button>
                <button
                  type="button"
                  onClick={() => triggerServerExport('xlsx', 'level=HSC', 'boardbank-hsc')}
                  className="px-2.5 py-1 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-md transition-colors cursor-pointer"
                >
                  HSC .xlsx
                </button>
              </div>
            </div>

            <div className="overflow-x-auto max-h-[420px]">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-slate-100 border-b border-slate-200 text-slate-700 font-semibold">
                  <tr>
                    <th className="py-2 px-3">Year</th>
                    <th className="py-2 px-2.5 text-right">BUET</th>
                    <th className="py-2 px-2.5 text-right">Other Eng</th>
                    <th className="py-2 px-2.5 text-right">Medical</th>
                    <th className="py-2 px-2.5 text-right">HSC</th>
                    <th className="py-2 px-2.5 text-right">DU</th>
                    <th className="py-2 px-2.5 text-right">SSC</th>
                    <th className="py-2 px-3 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {coverageMatrix.years.map((row) => (
                    <tr
                      key={row.year}
                      className={row.total > 0 ? 'hover:bg-emerald-50/30' : 'text-slate-300'}
                    >
                      <td className="py-1.5 px-3 font-semibold text-slate-800">{row.year}</td>
                      <td className="py-1.5 px-2.5 text-right">
                        {row.BUET > 0 ? (
                          <span className="font-semibold text-emerald-700">{row.BUET}</span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-1.5 px-2.5 text-right">{row.OtherEng || '—'}</td>
                      <td className="py-1.5 px-2.5 text-right">
                        {row.Medical > 0 ? (
                          <span className="font-semibold text-emerald-700">{row.Medical}</span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-1.5 px-2.5 text-right">{row.HSC || '—'}</td>
                      <td className="py-1.5 px-2.5 text-right">{row.DU || '—'}</td>
                      <td className="py-1.5 px-2.5 text-right">{row.SSC || '—'}</td>
                      <td className="py-1.5 px-3 text-right font-semibold text-slate-900">
                        {row.total || '0'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="px-6 py-3 bg-slate-50 border-t border-slate-100 text-[11px] text-slate-600 leading-relaxed">
              Note: Public unauthenticated BD portals begin BUET archives around 2010 (2014–2020 was
              Written-only). Older 2000–2009 / coaching PDFs (Udvash, Chorcha) can be digitized via{' '}
              <span className="font-semibold text-slate-800">Paste / OCR</span>.
            </div>
          </div>

          <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
            <div className="px-6 py-4 border-b border-slate-100 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-base font-semibold text-slate-900">
                  Subject Breakdown by Track
                </h3>
                {activeTrack && (
                  <span className="text-xs font-mono tabular-nums text-emerald-700 font-semibold">
                    {activeTrack.total} total
                    {activeTrack.minYear && activeTrack.maxYear
                      ? ` · ${activeTrack.minYear}–${activeTrack.maxYear}`
                      : ''}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {coverageMatrix.tracks.map((t) => (
                  <button
                    key={t.trackId}
                    type="button"
                    onClick={() => setSelectedTrackId(t.trackId)}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      selectedTrackId === t.trackId
                        ? 'bg-emerald-700 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {t.trackId} ({t.total})
                  </button>
                ))}
              </div>
            </div>

            <div className="divide-y divide-slate-100 overflow-y-auto max-h-[420px] flex-1">
              {activeTrack && activeTrack.subjects.length > 0 ? (
                activeTrack.subjects.map((sub) => (
                  <div
                    key={sub.subject}
                    className="px-6 py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-slate-50/70"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate">{sub.subject}</div>
                      <div className="text-[11px] font-mono text-slate-500">
                        MCQ: {sub.mcq} · CQ: {sub.cq} · Written: {sub.written}
                        {sub.minYear && sub.maxYear ? ` · ${sub.minYear}–${sub.maxYear}` : ''}
                      </div>
                    </div>
                    <span className="font-mono tabular-nums font-bold text-slate-900 shrink-0">
                      {sub.total}
                    </span>
                  </div>
                ))
              ) : (
                <div className="px-6 py-8 text-xs text-slate-500 text-center">
                  No questions collected for this track yet.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Organized by Batch & Department */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900">By Batch (HSC & SSC)</h3>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {stats?.total ?? questions.length} total
            </span>
          </div>
          <div className="divide-y divide-slate-100">
            {BATCH_LEVELS.map((b) => {
              const count = stats?.byBatch?.[b.id] ?? 0;
              return (
                <div
                  key={b.id}
                  className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                >
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{b.label}</div>
                    <div className="text-xs font-mono tabular-nums text-slate-500">{count} rows</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        triggerServerExport(
                          'xlsx',
                          `batch=${b.id}`,
                          `boardbank-${b.id.toLowerCase()}`
                        )
                      }
                      className="px-2.5 py-1 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-md transition-colors cursor-pointer"
                    >
                      XLSX
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        triggerServerExport(
                          'csv',
                          `batch=${b.id}`,
                          `boardbank-${b.id.toLowerCase()}`
                        )
                      }
                      className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
                    >
                      CSV
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        triggerServerExport(
                          'json',
                          `batch=${b.id}`,
                          `boardbank-${b.id.toLowerCase()}`
                        )
                      }
                      className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
                    >
                      JSON
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900">
              By Department (Science / Arts / Commerce)
            </h3>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {stats?.total ?? questions.length} total
            </span>
          </div>
          <div className="divide-y divide-slate-100">
            {DEPARTMENTS.map((d) => {
              const count = stats?.byDepartment?.[d.id] ?? 0;
              return (
                <div
                  key={d.id}
                  className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                >
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{d.label}</div>
                    <div className="text-xs font-mono tabular-nums text-slate-500">{count} rows</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        triggerServerExport(
                          'xlsx',
                          `department=${d.id}`,
                          `boardbank-${d.id.toLowerCase()}`
                        )
                      }
                      className="px-2.5 py-1 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-md transition-colors cursor-pointer"
                    >
                      XLSX
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        triggerServerExport(
                          'csv',
                          `department=${d.id}`,
                          `boardbank-${d.id.toLowerCase()}`
                        )
                      }
                      className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
                    >
                      CSV
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        triggerServerExport(
                          'json',
                          `department=${d.id}`,
                          `boardbank-${d.id.toLowerCase()}`
                        )
                      }
                      className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
                    >
                      JSON
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Coverage Matrix & Per-Category Export */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Collected Coverage by Exam Track
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Download per-track Excel/JSON/SQL files or scrape more pages for any category.
            </p>
          </div>
          <span className="text-sm font-mono tabular-nums font-semibold text-slate-800">
            Total: {stats?.total ?? questions.length} questions
          </span>
        </div>

        <div className="divide-y divide-slate-100">
          {EXAM_CATEGORIES.map((cat) => {
            const count = stats?.byCategory?.[cat.id] ?? 0;
            return (
              <div
                key={cat.id}
                className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
              >
                <div>
                  <div className="text-sm font-semibold text-slate-900">{cat.label}</div>
                  <div className="text-xs text-slate-500">{cat.description}</div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-mono tabular-nums text-sm font-semibold text-slate-900 mr-2">
                    {count} rows
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      triggerServerExport(
                        'xlsx',
                        `level=${cat.id}`,
                        `boardbank-${cat.id.toLowerCase()}`
                      )
                    }
                    className="px-2.5 py-1 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-md transition-colors cursor-pointer"
                  >
                    XLSX
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      triggerServerExport(
                        'json',
                        `level=${cat.id}`,
                        `boardbank-${cat.id.toLowerCase()}`
                      )
                    }
                    className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
                  >
                    JSON
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      triggerServerExport(
                        'sql',
                        `level=${cat.id}`,
                        `boardbank-${cat.id.toLowerCase()}`
                      )
                    }
                    className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
                  >
                    SQL
                  </button>
                  <button
                    type="button"
                    onClick={() => onGoToScraper(cat.id)}
                    className="inline-flex items-center gap-1 px-3 py-1 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-md transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Scrape More</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Live REST API Reference */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
        <h3 className="text-base font-semibold text-slate-900">Direct API Endpoints</h3>
        <p className="text-xs text-slate-500">
          Fetch JSON/Excel directly from your external app or trigger automated harvests:
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-mono">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
            <span className="text-emerald-700 font-semibold">GET</span>{' '}
            /api/export?format=xlsx&batch=HSC&department=Science
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
            <span className="text-emerald-700 font-semibold">GET</span>{' '}
            /api/coverage-matrix (2000–2026 Year × Subject Matrix)
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
            <span className="text-slate-700 font-semibold">POST</span> /api/mega-harvest (Full
            Sitemap + Parquet SSE)
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
            <span className="text-slate-700 font-semibold">POST</span> /api/questions/dedupe
            (Zero-Duplicate Sync)
          </div>
        </div>
      </div>
    </div>
  );
}
