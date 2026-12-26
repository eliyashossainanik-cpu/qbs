import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  BookMarked,
  BookOpen,
  Check,
  Copy,
  Cpu,
  Download,
  GraduationCap,
  LayoutGrid,
  Library,
  Microscope,
  Search,
  Sparkles,
  Table2,
  Trash2,
} from 'lucide-react';
import type {
  BatchLevel,
  Department,
  ExamCategory,
  QuestionItem,
  QuestionStats,
  QuestionType,
} from '../types/question';
import {
  BATCH_LEVELS,
  BOARDS_AND_INSTITUTIONS,
  DEPARTMENTS,
  EXAM_CATEGORIES,
  EXAM_YEARS,
  SUBJECTS_BY_CATEGORY,
} from '../types/question';
import { QuestionCard } from './QuestionCard';
import { exportQuestionsDownload } from '../utils/exportClient';
import {
  extractParentChapterNumber,
  formatParentChapterLabel,
  inferParentChapterFromQuestion,
  isTextbookAuthorTag,
} from '../utils/chapterGroups';

import { GK_AUTO_CHAPTER_NAMES } from '../utils/syllabusMatcher';

interface QuestionBankViewProps {
  questions: QuestionItem[];
  stats: QuestionStats | null;
  loading: boolean;
  mergedQuestions?: QuestionItem[] | null;
  mergedStats?: QuestionStats | null;
  onDelete: (id: string) => Promise<void>;
  onToggleVerify: (id: string, verified: boolean) => Promise<void>;
  onGoToScraper: (presetCategory?: ExamCategory) => void;
  onGoToMerge?: () => void;
}

type ViewMode = 'spreadsheet' | 'cards' | 'hub';
type SortKey = 'createdAt' | 'batch' | 'department' | 'level' | 'year' | 'subject' | 'board';

const OPTION_LABELS = ['ক', 'খ', 'গ', 'ঘ'];

export function QuestionBankView({
  questions: serverPropQuestions,
  stats: serverPropStats,
  loading,
  mergedQuestions,
  mergedStats,
  onDelete,
  onToggleVerify,
  onGoToScraper,
  onGoToMerge,
}: QuestionBankViewProps) {
  const hasMerged = Boolean(mergedQuestions && mergedQuestions.length > 0);
  const [dataSource, setDataSource] = useState<'merged' | 'server'>(
    hasMerged ? 'merged' : 'server'
  );
  useEffect(() => {
    if (hasMerged) setDataSource('merged');
    else setDataSource('server');
  }, [hasMerged, mergedQuestions?.length]);

  const isMergedActive = hasMerged && dataSource === 'merged';
  const questions = isMergedActive && mergedQuestions ? mergedQuestions : serverPropQuestions;
  const stats = isMergedActive && mergedStats ? mergedStats : serverPropStats;

  const [viewMode, setViewMode] = useState<ViewMode>('hub');
  const [hubSubView, setHubSubView] = useState<'categories' | 'books'>('categories');
  const [batch, setBatch] = useState<BatchLevel | 'ALL'>('ALL');
  const [department, setDepartment] = useState<Department | 'ALL'>('ALL');
  const [category, setCategory] = useState<ExamCategory | 'ALL'>('ALL');
  const [trackGroup, setTrackGroup] = useState<'NONE' | 'ACADEMIC' | 'VARSITY'>('NONE');
  const [questionType, setQuestionType] = useState<QuestionType | 'ALL'>('ALL');
  const [subject, setSubject] = useState<string>('ALL');
  const [chapter, setChapter] = useState<string>('ALL');
  const [board, setBoard] = useState<string>('ALL');
  const [year, setYear] = useState<string>('ALL');
  const [search, setSearch] = useState<string>('');
  const [sortKey, setSortKey] = useState<SortKey>('subject');
  const [sortAsc, setSortAsc] = useState(true);
  const [page, setPage] = useState(1);
  const [copiedTsv, setCopiedTsv] = useState(false);
  const [serverRows, setServerRows] = useState<QuestionItem[] | null>(null);
  const [serverTotal, setServerTotal] = useState<number | null>(null);
  const [fetchingSlice, setFetchingSlice] = useState(false);

  const pageSize = 50;

  const activeQueryString = useMemo(() => {
    const qs = new URLSearchParams();
    if (batch !== 'ALL') qs.set('batch', batch);
    if (department !== 'ALL') qs.set('department', department);
    if (trackGroup === 'ACADEMIC') qs.set('level', 'HSC,SSC');
    else if (trackGroup === 'VARSITY') qs.set('level', 'DU,RU_CU,Agri,GST');
    else if (category !== 'ALL') qs.set('level', category);
    if (questionType !== 'ALL') qs.set('type', questionType);
    if (subject !== 'ALL') qs.set('subject', subject);
    if (chapter !== 'ALL') qs.set('chapter', chapter);
    if (board !== 'ALL') qs.set('board', board);
    if (year !== 'ALL') qs.set('year', year);
    if (search.trim()) qs.set('search', search.trim());
    return qs.toString();
  }, [batch, department, category, trackGroup, questionType, subject, chapter, board, year, search]);

  useEffect(() => {
    if (isMergedActive) {
      setServerRows(null);
      setServerTotal(null);
      setFetchingSlice(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setFetchingSlice(true);
      try {
        const qs = new URLSearchParams(activeQueryString);
        qs.set('limit', '2000');
        const res = await fetch(`/api/questions?${qs.toString()}`);
        if (res.ok && !cancelled) {
          const data = await res.json();
          setServerRows(Array.isArray(data.questions) ? data.questions : []);
          setServerTotal(
            typeof data.filteredTotal === 'number' ? data.filteredTotal : null
          );
        }
      } catch {
        // fallback to prop questions
      } finally {
        if (!cancelled) setFetchingSlice(false);
      }
    }, search.trim() ? 220 : 20);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeQueryString, questions.length, search, isMergedActive]);

  const availableSubjects = useMemo(() => {
    const set = new Set<string>();
    (stats?.bySubject ?? []).forEach((s) => set.add(s.subject));
    if (category === 'ALL') {
      Object.values(SUBJECTS_BY_CATEGORY)
        .flat()
        .forEach((s) => set.add(s));
    } else {
      SUBJECTS_BY_CATEGORY[category].forEach((s) => set.add(s));
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [category, stats]);

  const availableChapters = useMemo(() => {
    const counts = new Map<string, number>();
    (stats?.byChapter ?? []).forEach((c) => {
      if (subject !== 'ALL' && c.subject !== subject) return;
      if (!c.chapter) return;
      counts.set(c.chapter, (counts.get(c.chapter) ?? 0) + c.total);
    });
    if (counts.size === 0) {
      questions.forEach((q) => {
        if (subject !== 'ALL' && q.subject !== subject) return;
        if (!q.chapter) return;
        counts.set(q.chapter, (counts.get(q.chapter) ?? 0) + 1);
      });
    }
    return Array.from(counts.entries())
      .map(([name, total]) => ({ name, total }))
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  }, [stats, questions, subject]);

  const { groupedParentChapters, unmatchedChapterCount } = useMemo(() => {
    const counts = new Map<number, number>();
    let unmatched = 0;
    const activeLevel = batch !== 'ALL' ? batch : category !== 'ALL' ? category : undefined;
    const serverParent = stats?.byParentChapter ?? [];

    if (serverParent.length > 0) {
      for (const row of serverParent) {
        if (subject !== 'ALL' && row.subject !== subject) continue;
        if (row.chapterNum > 0) {
          counts.set(row.chapterNum, (counts.get(row.chapterNum) ?? 0) + row.total);
        } else {
          unmatched += row.total;
        }
      }
    } else {
      const byChapterEntries =
        (stats?.byChapter ?? []).length > 0
          ? (stats?.byChapter ?? []).filter((c) => subject === 'ALL' || c.subject === subject)
          : availableChapters.map((c) => ({ chapter: c.name, subject: subject === 'ALL' ? '' : subject, total: c.total }));
      for (const ch of byChapterEntries) {
        const num = ch.chapter
          ? extractParentChapterNumber(ch.chapter, ch.subject, activeLevel)
          : 0;
        if (num > 0) {
          counts.set(num, (counts.get(num) ?? 0) + ch.total);
        } else {
          unmatched += ch.total;
        }
      }
    }
    const labelSubject = subject === 'ALL' ? undefined : subject;
    const isGkSubject = Boolean(labelSubject && /\(GK\)|general knowledge/i.test(labelSubject));
    const grouped = Array.from(counts.entries())
      .map(([num, total]) => ({
        num,
        total,
        label:
          isGkSubject && GK_AUTO_CHAPTER_NAMES[num]
            ? `অধ্যায় ${num} — ${GK_AUTO_CHAPTER_NAMES[num]}`
            : formatParentChapterLabel(num, labelSubject, activeLevel),
      }))
      .sort((a, b) => a.num - b.num);
    return { groupedParentChapters: grouped, unmatchedChapterCount: unmatched };
  }, [stats, subject, availableChapters, batch, category]);

  const subjectCards = useMemo(() => {
    return [...(stats?.bySubject ?? [])].sort((a, b) => b.total - a.total);
  }, [stats]);

  const availableBoards = useMemo(() => {
    const set = new Set<string>();
    (stats?.byBoard ?? []).forEach((b) => {
      if (b.board && !/^chorcha(\s+question|\s+cq)?\s+archive$/i.test(b.board.trim())) {
        set.add(b.board);
      }
    });
    if (category !== 'ALL') {
      BOARDS_AND_INSTITUTIONS[category].forEach((b) => set.add(b));
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [category, stats]);

  const { textbookBoards, examBoards } = useMemo(() => {
    const boardCounts = new Map<string, number>();
    (stats?.byBoard ?? []).forEach((b) => boardCounts.set(b.board, b.count));
    const books: Array<{ name: string; count: number }> = [];
    const exams: Array<{ name: string; count: number }> = [];
    for (const name of availableBoards) {
      const count = boardCounts.get(name) ?? 0;
      if (isTextbookAuthorTag(name)) books.push({ name, count });
      else exams.push({ name, count });
    }
    books.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    exams.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    return { textbookBoards: books, examBoards: exams };
  }, [availableBoards, stats]);

  const hubCounts = useMemo(() => {
    const academic = (stats?.byCategory?.HSC ?? 0) + (stats?.byCategory?.SSC ?? 0);
    const books = textbookBoards.reduce((sum, b) => sum + b.count, 0);
    const engineering = stats?.byCategory?.Engineering ?? 0;
    const medical = stats?.byCategory?.Medical ?? 0;
    const varsity =
      (stats?.byCategory?.DU ?? 0) +
      (stats?.byCategory?.RU_CU ?? 0) +
      (stats?.byCategory?.Agri ?? 0) +
      (stats?.byCategory?.GST ?? 0);
    return { academic, books, engineering, medical, varsity };
  }, [stats, textbookBoards]);

  const availableYears = useMemo(() => {
    const set = new Set<number>(EXAM_YEARS);
    for (let y = 2026; y >= 2000; y--) set.add(y);
    questions.forEach((q) => {
      if (Number.isInteger(q.year) && q.year >= 1990) set.add(q.year);
    });
    return Array.from(set).sort((a, b) => b - a);
  }, [questions]);

  const filteredQuestions = useMemo(() => {
    const useSearch = search.trim().toLowerCase();
    const targetChapterNum = chapter.startsWith('CHAPTER_NUM:')
      ? Number(chapter.slice('CHAPTER_NUM:'.length))
      : null;

    const list =
      !isMergedActive && serverRows
        ? serverRows
        : questions.filter((q) => {
            const qBatch: BatchLevel = q.batch ?? (q.level === 'SSC' ? 'SSC' : 'HSC');
            const qDept: Department = q.department ?? 'Common';
            if (batch !== 'ALL' && qBatch !== batch) return false;
            if (department !== 'ALL' && qDept !== department) return false;
            if (trackGroup === 'ACADEMIC' && q.level !== 'HSC' && q.level !== 'SSC') return false;
            if (
              trackGroup === 'VARSITY' &&
              q.level !== 'DU' &&
              q.level !== 'RU_CU' &&
              q.level !== 'Agri' &&
              q.level !== 'GST'
            ) {
              return false;
            }
            if (trackGroup === 'NONE' && category !== 'ALL' && q.level !== category) return false;
            if (questionType !== 'ALL' && q.type !== questionType) return false;
            if (subject !== 'ALL' && q.subject !== subject) return false;
            if (chapter !== 'ALL') {
              if (targetChapterNum !== null) {
                const fastNumMatch = q.chapter.match(/^(\d{1,2})\.\s/);
                const qChNum = fastNumMatch
                  ? Number(fastNumMatch[1])
                  : isMergedActive
                    ? 0
                    : inferParentChapterFromQuestion(q);
                if (qChNum !== targetChapterNum) return false;
              } else if (q.chapter !== chapter) {
                return false;
              }
            }
            if (board !== 'ALL' && q.board !== board) return false;
            if (year !== 'ALL' && q.year !== Number(year)) return false;
            if (useSearch) {
              const hay = `${q.questionText ?? ''} ${q.stem ?? ''} ${q.writtenPrompt ?? ''} ${q.chapter} ${q.subject}`.toLowerCase();
              if (!hay.includes(useSearch)) return false;
            }
            return true;
          });

    // Skip expensive localeCompare sort on huge in-memory merged lists (> 8,000 items)
    if (isMergedActive && list.length > 8000) {
      if (sortKey === 'year') {
        return [...list].sort((a, b) => (sortAsc ? a.year - b.year : b.year - a.year));
      }
      return list;
    }

    return [...list].sort((a, b) => {
      let cmp = 0;
      const aBatch = a.batch ?? (a.level === 'SSC' ? 'SSC' : 'HSC');
      const bBatch = b.batch ?? (b.level === 'SSC' ? 'SSC' : 'HSC');
      const aDept = a.department ?? 'Common';
      const bDept = b.department ?? 'Common';

      if (sortKey === 'batch') cmp = aBatch.localeCompare(bBatch);
      else if (sortKey === 'department') cmp = aDept.localeCompare(bDept);
      else if (sortKey === 'year') cmp = a.year - b.year;
      else if (sortKey === 'level') cmp = a.level.localeCompare(b.level);
      else if (sortKey === 'subject') {
        cmp = a.subject.localeCompare(b.subject) || b.year - a.year;
      } else if (sortKey === 'board') cmp = (a.board ?? '').localeCompare(b.board ?? '');
      else cmp = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      return sortAsc ? cmp : -cmp;
    });
  }, [
    isMergedActive,
    serverRows,
    questions,
    batch,
    department,
    category,
    trackGroup,
    questionType,
    subject,
    chapter,
    board,
    year,
    search,
    sortKey,
    sortAsc,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredQuestions.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedQuestions = useMemo(
    () => filteredQuestions.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredQuestions, safePage]
  );

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc((prev) => !prev);
    else {
      setSortKey(key);
      setSortAsc(key !== 'createdAt' && key !== 'year');
    }
    setPage(1);
  };

  const handleBatchChange = (next: BatchLevel | 'ALL') => {
    setBatch(next);
    setSubject('ALL');
    setChapter('ALL');
    setBoard('ALL');
    setPage(1);
  };

  const handleDeptChange = (next: Department | 'ALL') => {
    setDepartment(next);
    setSubject('ALL');
    setChapter('ALL');
    setBoard('ALL');
    setPage(1);
  };

  const handleCategoryChange = (next: ExamCategory | 'ALL') => {
    setTrackGroup('NONE');
    setCategory(next);
    setSubject('ALL');
    setChapter('ALL');
    setBoard('ALL');
    setPage(1);
  };

  const handleFilteredExport = (fmt: 'xlsx' | 'csv' | 'json') => {
    const parts = [
      'boardbank',
      batch !== 'ALL' ? batch.toLowerCase() : null,
      department !== 'ALL' ? department.toLowerCase() : null,
      category !== 'ALL' ? category.toLowerCase() : null,
    ].filter(Boolean);
    void exportQuestionsDownload(fmt, {
      useServer: true,
      queryParams: activeQueryString,
      filenameBase: parts.join('-'),
    });
  };

  const copySpreadsheetTsv = async () => {
    const clean = (v: unknown) => String(v ?? '').replace(/[\t\r\n]+/g, ' ').trim();
    const header = [
      'Batch',
      'Dept',
      'Subject',
      'Year',
      'Board / Uni',
      'Track',
      'Type',
      'Chapter',
      'Question / Stem',
      'Option A',
      'Option B',
      'Option C',
      'Option D',
      'Correct Answer',
      'Solution / Explanation',
      'Source URL',
    ].join('\t');

    const lines = filteredQuestions.map((q) => {
      const qBatch = q.batch ?? (q.level === 'SSC' ? 'SSC' : 'HSC');
      const qDept = q.department ?? 'Common';
      const prompt =
        q.type === 'MCQ' ? q.questionText : q.type === 'CQ' ? q.stem : q.writtenPrompt;
      const ans =
        q.type === 'MCQ'
          ? `${OPTION_LABELS[q.correctOptionIndex ?? 0]}: ${
              q.options?.[q.correctOptionIndex ?? 0] ?? ''
            }`
          : q.type === 'CQ'
            ? 'CQ Solution'
            : q.writtenAnswer ?? '';
      const sol =
        q.type === 'MCQ'
          ? q.explanation ?? ''
          : q.type === 'CQ'
            ? (q.subQuestions ?? []).map((s) => `${s.label}: ${s.answer}`).join(' | ')
            : q.writtenAnswer ?? '';
      return [
        qBatch,
        qDept,
        q.subject,
        q.year > 0 ? q.year : 'Corpus',
        q.board,
        q.level,
        q.type,
        q.chapter,
        prompt,
        q.options?.[0] ?? '',
        q.options?.[1] ?? '',
        q.options?.[2] ?? '',
        q.options?.[3] ?? '',
        ans,
        sol,
        q.sourceUrl ?? '',
      ]
        .map(clean)
        .join('\t');
    });

    try {
      await navigator.clipboard.writeText([header, ...lines].join('\n'));
      setCopiedTsv(true);
      setTimeout(() => setCopiedTsv(false), 2000);
    } catch {
      // ignore clipboard error
    }
  };

  return (
    <div className="space-y-5">
      {/* Data Source Switcher: Auto-activated when Merged Bank is loaded */}
      {hasMerged && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-emerald-900 font-medium">
            {isMergedActive ? (
              <span>
                <strong>Merged Auto-Marked Bank</strong> চালু আছে — সব MCQ ও CQ এখানেই সাজানো।
              </span>
            ) : (
              <span>সার্ভারের ডেটাবেস দেখানো হচ্ছে।</span>
            )}
          </div>
          <div className="flex items-center gap-1 p-0.5 bg-white border border-emerald-200 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setDataSource('merged');
                setSubject('ALL');
                setChapter('ALL');
                setPage(1);
              }}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                isMergedActive
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Merged: MCQ {(mergedStats?.mcqCount ?? 0).toLocaleString()} · CQ{' '}
              {((mergedStats?.cqCount ?? 0) + (mergedStats?.writtenCount ?? 0)).toLocaleString()}
            </button>
            <button
              type="button"
              onClick={() => {
                setDataSource('server');
                setSubject('ALL');
                setChapter('ALL');
                setPage(1);
              }}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                !isMergedActive
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Server: MCQ {(serverPropStats?.mcqCount ?? 0).toLocaleString()} · CQ{' '}
              {((serverPropStats?.cqCount ?? 0) + (serverPropStats?.writtenCount ?? 0)).toLocaleString()}
            </button>
          </div>
        </div>
      )}
      {!hasMerged && onGoToMerge && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onGoToMerge}
            className="text-xs font-medium text-emerald-700 hover:text-emerald-900 underline cursor-pointer"
          >
            + পিসির JSON / ZIP লোড করে অটো-মার্কড ব্যাংক দেখো (Merge &amp; Mark)
          </button>
        </div>
      )}

      {/* Batch + Dept + Track Bar & Spreadsheet Export Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3.5">
        {/* Row 1: Batch & Department Segmented Filters + View/Export Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {/* Batch Segmented Control */}
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => handleBatchChange('ALL')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  batch === 'ALL'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All Batch
              </button>
              {BATCH_LEVELS.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => handleBatchChange(b.id)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    batch === b.id
                      ? 'bg-emerald-700 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {b.id}{' '}
                  <span className="font-mono tabular-nums opacity-80">
                    ({stats?.byBatch?.[b.id] ?? 0})
                  </span>
                </button>
              ))}
            </div>

            {/* Department Segmented Control */}
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => handleDeptChange('ALL')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  department === 'ALL'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All Depts
              </button>
              {DEPARTMENTS.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => handleDeptChange(d.id)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    department === d.id
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {d.id}{' '}
                  <span className="font-mono tabular-nums opacity-80">
                    ({stats?.byDepartment?.[d.id] ?? 0})
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center p-0.5 bg-slate-100 rounded-lg mr-1">
              <button
                type="button"
                onClick={() => {
                  setViewMode('hub');
                  setHubSubView('categories');
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'hub'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Practice Hub</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('spreadsheet')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'spreadsheet'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" />
                <span>Spreadsheet</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'cards'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Cards</span>
              </button>
            </div>

            <button
              type="button"
              onClick={copySpreadsheetTsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
              title="Paste straight into Google Sheets or Microsoft Excel"
            >
              {copiedTsv ? (
                <Check className="w-3.5 h-3.5 text-emerald-700" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedTsv ? 'Copied Sheet' : 'Copy for Sheets'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleFilteredExport('xlsx')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Excel (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={() => handleFilteredExport('csv')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
            <button
              type="button"
              onClick={() => handleFilteredExport('json')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>JSON</span>
            </button>
          </div>
        </div>

        {/* Row 2: Exam Track Bar */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-slate-100">
          <button
            type="button"
            onClick={() => handleCategoryChange('ALL')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              trackGroup === 'NONE' && category === 'ALL'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            All Tracks <span className="font-mono tabular-nums opacity-80">({stats?.total ?? questions.length})</span>
          </button>
          {EXAM_CATEGORIES.map((cat) => {
            const count = stats?.byCategory?.[cat.id] ?? 0;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleCategoryChange(cat.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  trackGroup === 'NONE' && category === cat.id
                    ? 'bg-emerald-700 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {cat.shortLabel} <span className="font-mono tabular-nums opacity-80">({count})</span>
              </button>
            );
          })}
        </div>

        {/* Row 3: Search, Subject, Chapter, Board, Year & Type Dropdowns */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 pt-2.5 border-t border-slate-100">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search question, option, chapter, board, or formula..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
            />
          </div>

          <select
            value={subject}
            onChange={(e) => {
              setSubject(e.target.value);
              setChapter('ALL');
              setPage(1);
            }}
            className="px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
          >
            <option value="ALL">All Subjects ({availableSubjects.length})</option>
            {availableSubjects.map((sub) => (
              <option key={sub} value={sub}>
                {sub}
              </option>
            ))}
          </select>

          <select
            value={chapter}
            onChange={(e) => {
              setChapter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
          >
            <option value="ALL">
              All Chapters ({groupedParentChapters.length > 0 ? `${groupedParentChapters.length} grouped · ` : ''}{availableChapters.length} topics)
            </option>
            {groupedParentChapters.length > 0 && (
              <optgroup label="মূল অধ্যায় (3.1, 3.2, 3.3 সব একসাথে)">
                {groupedParentChapters.map((g) => (
                  <option key={`CHAPTER_NUM:${g.num}`} value={`CHAPTER_NUM:${g.num}`}>
                    {g.label} ({g.total})
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="সাব-টপিক / সেকশন">
              {availableChapters.map((ch) => (
                <option key={ch.name} value={ch.name}>
                  {ch.name} ({ch.total})
                </option>
              ))}
            </optgroup>
          </select>

          <select
            value={board}
            onChange={(e) => {
              setBoard(e.target.value);
              if (isTextbookAuthorTag(e.target.value)) {
                setViewMode('cards');
              }
              setPage(1);
            }}
            className="px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
          >
            <option value="ALL">All Boards / Books ({textbookBoards.length} books)</option>
            {textbookBoards.length > 0 && (
              <optgroup label="মূল বই / লেখক (Practice)">
                {textbookBoards.map((b) => (
                  <option key={b.name} value={b.name}>
                    {b.name} ({b.count})
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="বোর্ড / বিশ্ববিদ্যালয় / প্রতিষ্ঠান">
              {examBoards.map((b) => (
                <option key={b.name} value={b.name}>
                  {b.name} {b.count > 0 ? `(${b.count})` : ''}
                </option>
              ))}
            </optgroup>
          </select>

          <div className="flex items-center gap-2">
            <select
              value={year}
              onChange={(e) => {
                setYear(e.target.value);
                setPage(1);
              }}
              className="w-1/2 px-2.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
            >
              <option value="ALL">All Years</option>
              <option value="0">Undated Corpus</option>
              {availableYears.map((y) => (
                <option key={y} value={String(y)}>
                  {y}
                </option>
              ))}
            </select>

            <select
              value={questionType}
              onChange={(e) => {
                setQuestionType(e.target.value as QuestionType | 'ALL');
                setPage(1);
              }}
              className="w-1/2 px-2.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
            >
              <option value="ALL">All Types</option>
              <option value="MCQ">MCQ</option>
              <option value="CQ">CQ</option>
              <option value="Written">Written</option>
            </select>
          </div>
        </div>
      </div>

      {/* Results Header & Pagination */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 px-1">
        <div className="flex items-center gap-3">
          <span className="font-mono tabular-nums">
            Showing {pagedQuestions.length.toLocaleString()} of{' '}
            {(!isMergedActive && serverTotal !== null
              ? serverTotal
              : filteredQuestions.length
            ).toLocaleString()}{' '}
            matching ({(stats?.total ?? questions.length).toLocaleString()}{' '}
            {isMergedActive ? 'in Merged Bank' : 'total in DB'})
            {fetchingSlice ? ' · refreshing...' : ''}
          </span>
          {(batch !== 'ALL' ||
            department !== 'ALL' ||
            category !== 'ALL' ||
            trackGroup !== 'NONE' ||
            subject !== 'ALL' ||
            chapter !== 'ALL' ||
            board !== 'ALL' ||
            year !== 'ALL' ||
            questionType !== 'ALL' ||
            search) && (
            <button
              type="button"
              onClick={() => {
                setBatch('ALL');
                setDepartment('ALL');
                setCategory('ALL');
                setTrackGroup('NONE');
                setSubject('ALL');
                setChapter('ALL');
                setBoard('ALL');
                setYear('ALL');
                setQuestionType('ALL');
                setSearch('');
                setPage(1);
              }}
              className="text-emerald-700 hover:text-emerald-800 font-medium"
            >
              Clear Filters
            </button>
          )}
        </div>

        {totalPages > 1 && (
          <div className="flex items-center gap-2 font-mono">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 bg-white border border-slate-200 rounded hover:bg-slate-50 disabled:opacity-40"
            >
              Prev
            </button>
            <span className="tabular-nums">
              Page {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-2.5 py-1 bg-white border border-slate-200 rounded hover:bg-slate-50 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        )}
      </div>

      {/* Main Data Surface */}
      {viewMode === 'hub' ? (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {(hubSubView === 'books' || subject !== 'ALL') && (
                <button
                  type="button"
                  onClick={() => {
                    if (hubSubView === 'books') setHubSubView('categories');
                    else {
                      setSubject('ALL');
                      setChapter('ALL');
                    }
                  }}
                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
                  aria-label="Back"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  {hubSubView === 'books'
                    ? `${subject !== 'ALL' ? `${subject} · ` : ''}মূলবই (Main Book)`
                    : subject !== 'ALL'
                      ? subject
                      : 'প্র্যাকটিস হাব (RESTART 27 সিলেবাস অনুযায়ী সাজানো)'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {hubSubView === 'books'
                    ? 'বই / লেখক বেছে নিলেই অনুশীলন প্রশ্নগুলো কার্ড ভিউতে খুলে যাবে'
                    : subject !== 'ALL'
                      ? 'নিচে যে কোনো অফিসিয়াল অধ্যায় বেছে নিয়ে সরাসরি প্র্যাকটিস শুরু করো'
                      : 'প্রথমে নিচ থেকে একটি বিষয় বা উপরের যে কোনো ক্যাটাগরি বেছে নাও'}
                </p>
              </div>
            </div>
            {subject !== 'ALL' && groupedParentChapters.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
                <span className="text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-lg">
                  {groupedParentChapters.length} টি অধ্যায় সাজানো
                </span>
                {unmatchedChapterCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setChapter('CHAPTER_NUM:0');
                      setViewMode('cards');
                      setPage(1);
                    }}
                    className="text-amber-800 bg-amber-50 border border-amber-200 px-3 py-1 rounded-lg hover:bg-amber-100 cursor-pointer"
                  >
                    অন্যান্য / Mixed: {unmatchedChapterCount.toLocaleString()}
                  </button>
                )}
              </div>
            )}
          </div>

          {hubSubView === 'categories' ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                <button
                  type="button"
                  onClick={() => {
                    setCategory('ALL');
                    setTrackGroup('ACADEMIC');
                    setBoard('ALL');
                    setViewMode('cards');
                    setPage(1);
                  }}
                  className="group relative overflow-hidden rounded-2xl p-5 text-left bg-gradient-to-br from-amber-500 to-yellow-600 text-white shadow-sm hover:shadow-md transition-all cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <h4 className="text-xl font-bold tracking-tight">একাডেমিক</h4>
                      <p className="text-[11px] text-amber-50/90">HSC ও SSC বোর্ড</p>
                    </div>
                    <Library className="w-5 h-5 opacity-90 shrink-0" />
                  </div>
                  <div className="mt-4 inline-flex items-center px-2.5 py-0.5 rounded-lg bg-white text-amber-900 text-xs font-mono font-bold tabular-nums">
                    {hubCounts.academic.toLocaleString()}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setHubSubView('books')}
                  className="group relative overflow-hidden rounded-2xl p-5 text-left bg-gradient-to-br from-purple-700 to-indigo-800 text-white shadow-sm hover:shadow-md transition-all cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <h4 className="text-xl font-bold tracking-tight">মূলবই</h4>
                      <p className="text-[11px] text-purple-100/90">
                        {textbookBoards.length} লেখক / বই
                      </p>
                    </div>
                    <BookMarked className="w-5 h-5 opacity-90 shrink-0" />
                  </div>
                  <div className="mt-4 inline-flex items-center px-2.5 py-0.5 rounded-lg bg-white text-purple-900 text-xs font-mono font-bold tabular-nums">
                    {hubCounts.books.toLocaleString()}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setTrackGroup('NONE');
                    setCategory('Engineering');
                    setBoard('ALL');
                    setViewMode('cards');
                    setPage(1);
                  }}
                  className="group relative overflow-hidden rounded-2xl p-5 text-left bg-gradient-to-br from-rose-800 to-red-900 text-white shadow-sm hover:shadow-md transition-all cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <h4 className="text-xl font-bold tracking-tight">ইঞ্জিনিয়ারিং</h4>
                      <p className="text-[11px] text-rose-100/90">BUET, CUET, KUET, RUET</p>
                    </div>
                    <Cpu className="w-5 h-5 opacity-90 shrink-0" />
                  </div>
                  <div className="mt-4 inline-flex items-center px-2.5 py-0.5 rounded-lg bg-white text-rose-900 text-xs font-mono font-bold tabular-nums">
                    {hubCounts.engineering.toLocaleString()}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setTrackGroup('NONE');
                    setCategory('Medical');
                    setBoard('ALL');
                    setViewMode('cards');
                    setPage(1);
                  }}
                  className="group relative overflow-hidden rounded-2xl p-5 text-left bg-gradient-to-br from-blue-600 to-indigo-700 text-white shadow-sm hover:shadow-md transition-all cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <h4 className="text-xl font-bold tracking-tight">মেডিকেল</h4>
                      <p className="text-[11px] text-blue-100/90">MBBS, BDS ও AFMC</p>
                    </div>
                    <Microscope className="w-5 h-5 opacity-90 shrink-0" />
                  </div>
                  <div className="mt-4 inline-flex items-center px-2.5 py-0.5 rounded-lg bg-white text-blue-900 text-xs font-mono font-bold tabular-nums">
                    {hubCounts.medical.toLocaleString()}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCategory('ALL');
                    setTrackGroup('VARSITY');
                    setBoard('ALL');
                    setViewMode('cards');
                    setPage(1);
                  }}
                  className="group relative overflow-hidden rounded-2xl p-5 text-left bg-gradient-to-br from-emerald-600 to-teal-700 text-white shadow-sm hover:shadow-md transition-all cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <h4 className="text-xl font-bold tracking-tight">ভার্সিটি &apos;ক&apos;</h4>
                      <p className="text-[11px] text-emerald-50/90">DU, RU, CU, Agri ও GST</p>
                    </div>
                    <GraduationCap className="w-5 h-5 opacity-90 shrink-0" />
                  </div>
                  <div className="mt-4 inline-flex items-center px-2.5 py-0.5 rounded-lg bg-white text-emerald-900 text-xs font-mono font-bold tabular-nums">
                    {hubCounts.varsity.toLocaleString()}
                  </div>
                </button>
              </div>

              {/* Drill-down: Subjects -> Official Chapters */}
              <div className="pt-5 border-t border-slate-100 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-slate-900">
                    {subject === 'ALL'
                      ? '১) বিষয় বেছে নাও (Subject-wise)'
                      : `২) অধ্যায় বেছে নাও — ${subject}`}
                  </h4>
                  {subject !== 'ALL' && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setChapter('ALL');
                          setViewMode('cards');
                          setPage(1);
                        }}
                        className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
                      >
                        এই বিষয়ের সব প্রশ্ন দেখো →
                      </button>
                    </div>
                  )}
                </div>

                {subject === 'ALL' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                    {subjectCards.map((s) => (
                      <button
                        key={s.subject}
                        type="button"
                        onClick={() => {
                          setSubject(s.subject);
                          setChapter('ALL');
                          setPage(1);
                        }}
                        className="text-left p-4 rounded-xl border border-slate-200 hover:border-emerald-500 hover:bg-emerald-50/40 transition-all cursor-pointer flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 truncate">
                            {s.subject}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            অধ্যায় তালিকা দেখতে ক্লিক করো
                          </div>
                        </div>
                        <span className="font-mono tabular-nums text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-1 rounded-md shrink-0">
                          {s.total.toLocaleString()}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                    {groupedParentChapters.map((g) => (
                      <button
                        key={`hub-ch-${g.num}`}
                        type="button"
                        onClick={() => {
                          setChapter(`CHAPTER_NUM:${g.num}`);
                          setViewMode('cards');
                          setPage(1);
                        }}
                        className="text-left p-4 rounded-xl border border-slate-200 hover:border-emerald-500 hover:bg-emerald-50/40 transition-all cursor-pointer flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 leading-snug">
                            {g.label}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-1">
                            প্র্যাকটিস কার্ড খুলতে ক্লিক করো →
                          </div>
                        </div>
                        <span className="font-mono tabular-nums text-xs font-bold text-slate-900 bg-slate-100 px-2.5 py-1 rounded-md shrink-0">
                          {g.total.toLocaleString()}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : textbookBoards.length === 0 ? (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-600">
              বর্তমান ডেটাবেসে এখনো কোনো লেখক/মূলবই ট্যাগযুক্ত প্রশ্ন পাওয়া যায়নি।
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {textbookBoards.map((book, idx) => {
                const palettes = [
                  'from-stone-50 to-amber-50 border-amber-200 text-rose-800',
                  'from-emerald-50 to-teal-50 border-emerald-200 text-emerald-900',
                  'from-sky-50 to-indigo-50 border-sky-200 text-indigo-900',
                  'from-purple-50 to-fuchsia-50 border-purple-200 text-purple-900',
                ];
                const tone = palettes[idx % palettes.length];
                return (
                  <button
                    key={book.name}
                    type="button"
                    onClick={() => {
                      setTrackGroup('NONE');
                      setCategory('ALL');
                      setBoard(book.name);
                      setViewMode('cards');
                      setPage(1);
                    }}
                    className={`rounded-2xl border bg-gradient-to-br p-5 text-left hover:shadow-md transition-all cursor-pointer ${tone}`}
                  >
                    <div className="bg-white/95 rounded-xl px-4 py-4 text-center shadow-xs border border-white">
                      <div className="text-xl font-bold tracking-tight">{book.name}</div>
                      <div className="text-xs text-slate-500 mt-1">অনুশীলন প্রশ্ন</div>
                    </div>
                    <div className="mt-4 flex items-center justify-between text-xs font-mono">
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white text-slate-900 font-bold tabular-nums shadow-xs">
                        {book.count.toLocaleString()} প্রশ্ন
                      </span>
                      <span className="font-semibold opacity-80">প্র্যাকটিস →</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
          Loading spreadsheet rows...
        </div>
      ) : filteredQuestions.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
          <div className="max-w-md mx-auto space-y-2">
            <h3 className="text-lg font-semibold text-slate-900">No rows match this filter yet</h3>
            <p className="text-sm text-slate-600">
              Run the 1-Click Mega Harvest engine to collect unique questions for{' '}
              <span className="font-medium text-slate-800">
                {batch === 'ALL' ? 'HSC & SSC' : batch}{' '}
                {department === 'ALL' ? 'all departments' : department}
              </span>
              .
            </p>
          </div>
          <button
            type="button"
            onClick={() => onGoToScraper(category === 'ALL' ? 'HSC' : category)}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors"
          >
            <Sparkles className="w-4 h-4" />
            <span>Open Mega Harvest Engine</span>
          </button>
        </div>
      ) : viewMode === 'spreadsheet' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
          <div className="overflow-x-auto max-h-[68vh]">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200 text-slate-700 font-semibold">
                <tr>
                  <th className="py-2.5 px-3 border-r border-slate-200 w-10 text-center">#</th>
                  <th className="py-2.5 px-3 border-r border-slate-200 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('batch')}
                      className="inline-flex items-center gap-1 hover:text-emerald-700"
                    >
                      <span>Batch</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 border-r border-slate-200 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('department')}
                      className="inline-flex items-center gap-1 hover:text-emerald-700"
                    >
                      <span>Dept</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 border-r border-slate-200 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('subject')}
                      className="inline-flex items-center gap-1 hover:text-emerald-700"
                    >
                      <span>Subject</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-2.5 border-r border-slate-200 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('year')}
                      className="inline-flex items-center gap-1 hover:text-emerald-700"
                    >
                      <span>Year</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 border-r border-slate-200 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('board')}
                      className="inline-flex items-center gap-1 hover:text-emerald-700"
                    >
                      <span>Board / Uni</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 border-r border-slate-200 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('level')}
                      className="inline-flex items-center gap-1 hover:text-emerald-700"
                    >
                      <span>Track</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-2.5 border-r border-slate-200 whitespace-nowrap">Type</th>
                  <th className="py-2.5 px-3 border-r border-slate-200 whitespace-nowrap">Chapter</th>
                  <th className="py-2.5 px-3 border-r border-slate-200 min-w-[280px]">
                    Question / Stem
                  </th>
                  <th className="py-2.5 px-3 border-r border-slate-200 min-w-[140px]">Option A (ক)</th>
                  <th className="py-2.5 px-3 border-r border-slate-200 min-w-[140px]">Option B (খ)</th>
                  <th className="py-2.5 px-3 border-r border-slate-200 min-w-[140px]">Option C (গ)</th>
                  <th className="py-2.5 px-3 border-r border-slate-200 min-w-[140px]">Option D (ঘ)</th>
                  <th className="py-2.5 px-3 border-r border-slate-200 min-w-[140px]">Answer</th>
                  <th className="py-2.5 px-3 border-r border-slate-200 whitespace-nowrap">Source</th>
                  <th className="py-2.5 px-2.5 text-center whitespace-nowrap">Del</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80">
                {pagedQuestions.map((q, idx) => {
                  const rowNum = (safePage - 1) * pageSize + idx + 1;
                  const qBatch = q.batch ?? (q.level === 'SSC' ? 'SSC' : 'HSC');
                  const qDept = q.department ?? 'Common';
                  const prompt =
                    q.type === 'MCQ'
                      ? q.questionText
                      : q.type === 'CQ'
                        ? q.stem
                        : q.writtenPrompt;
                  const answerText =
                    q.type === 'MCQ'
                      ? `${OPTION_LABELS[q.correctOptionIndex ?? 0]}: ${
                          q.options?.[q.correctOptionIndex ?? 0] ?? ''
                        }`
                      : q.type === 'CQ'
                        ? 'CQ (ক-ঘ)'
                        : `${q.writtenMarks ?? 10} Marks`;

                  return (
                    <tr key={q.id} className="hover:bg-emerald-50/30 transition-colors align-top">
                      <td className="py-2 px-2.5 border-r border-slate-100 font-mono tabular-nums text-slate-400 text-center">
                        {rowNum}
                      </td>
                      <td className="py-2 px-3 border-r border-slate-100 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {qBatch}
                      </td>
                      <td className="py-2 px-3 border-r border-slate-100 text-slate-700 font-medium whitespace-nowrap">
                        {qDept}
                      </td>
                      <td className="py-2 px-3 border-r border-slate-100 text-slate-900 font-medium whitespace-nowrap max-w-[200px] truncate">
                        {q.subject}
                      </td>
                      <td className="py-2 px-2.5 border-r border-slate-100 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {q.year > 0 ? q.year : 'Corpus'}
                      </td>
                      <td className="py-2 px-3 border-r border-slate-100 whitespace-nowrap text-slate-700">
                        {q.board || '—'}
                      </td>
                      <td className="py-2 px-3 border-r border-slate-100 font-mono text-slate-600 whitespace-nowrap">
                        {q.level}
                      </td>
                      <td className="py-2 px-2.5 border-r border-slate-100 font-mono text-slate-600 whitespace-nowrap">
                        {q.type}
                      </td>
                      <td className="py-2 px-3 border-r border-slate-100 text-slate-600 max-w-[160px] truncate">
                        {q.chapter}
                      </td>
                      <td className="py-2 px-3 border-r border-slate-100 text-slate-900 font-medium leading-snug max-w-[340px]">
                        <div className="line-clamp-3">{prompt}</div>
                      </td>
                      <td className="py-2 px-3 border-r border-slate-100 text-slate-700 max-w-[180px]">
                        <div className="line-clamp-2">
                          {q.type === 'MCQ'
                            ? q.options?.[0]
                            : q.subQuestions?.[0]?.prompt ?? '—'}
                        </div>
                      </td>
                      <td className="py-2 px-3 border-r border-slate-100 text-slate-700 max-w-[180px]">
                        <div className="line-clamp-2">
                          {q.type === 'MCQ'
                            ? q.options?.[1]
                            : q.subQuestions?.[1]?.prompt ?? '—'}
                        </div>
                      </td>
                      <td className="py-2 px-3 border-r border-slate-100 text-slate-700 max-w-[180px]">
                        <div className="line-clamp-2">
                          {q.type === 'MCQ'
                            ? q.options?.[2]
                            : q.subQuestions?.[2]?.prompt ?? '—'}
                        </div>
                      </td>
                      <td className="py-2 px-3 border-r border-slate-100 text-slate-700 max-w-[180px]">
                        <div className="line-clamp-2">
                          {q.type === 'MCQ'
                            ? q.options?.[3]
                            : q.subQuestions?.[3]?.prompt ?? '—'}
                        </div>
                      </td>
                      <td className="py-2 px-3 border-r border-slate-100 font-medium text-emerald-800 bg-emerald-50/30 max-w-[190px]">
                        <div className="line-clamp-2">{answerText}</div>
                      </td>
                      <td className="py-2 px-3 border-r border-slate-100 whitespace-nowrap">
                        {q.sourceUrl ? (
                          <a
                            href={q.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-emerald-700 hover:underline font-mono text-[11px]"
                          >
                            {q.sourceTitle || 'Source'}
                          </a>
                        ) : (
                          <span className="text-slate-400">{q.sourceTitle || q.sourceType}</span>
                        )}
                      </td>
                      <td className="py-2 px-2.5 text-center">
                        <button
                          type="button"
                          onClick={() => onDelete(q.id)}
                          className="p-1 text-slate-400 hover:text-red-600 transition-colors"
                          title="Delete row"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {pagedQuestions.map((q, idx) => (
            <QuestionCard
              key={q.id}
              question={q}
              index={(safePage - 1) * pageSize + idx}
              onDelete={onDelete}
              onToggleVerify={onToggleVerify}
            />
          ))}
        </div>
      )}
    </div>
  );
}
