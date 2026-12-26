import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import * as XLSX from 'xlsx';
import { SOURCE_DIRECTORY } from '../src/data/sourceRegistry.ts';
import type {
  BatchLevel,
  CoverageMatrix,
  CoverageYearRow,
  Department,
  ExamCategory,
  QuestionItem,
  QuestionStats,
  QuestionType,
  SourceType,
  TrackCoverageSummary,
  TrackSubjectStat,
} from '../src/types/question.ts';
import { SEED_QUESTIONS } from './seedData.ts';
import { isHighQualityQuestion, normalizeQuestionTaxonomy } from './taxonomy.ts';
import { inferParentChapterFromQuestion } from '../src/utils/chapterGroups.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'questions.json');
const CRAWLED_FILE = path.join(DATA_DIR, 'crawled_urls.json');

let startupNormalized = false;
let cachedQuestions: QuestionItem[] | null = null;
let cachedCrawledUrls: Set<string> | null = null;
let cachedDedupeKeys: Set<string> | null = null;
let cachedStats: QuestionStats | null = null;
let cachedCoverage: CoverageMatrix | null = null;
let crawledFlushTimer: ReturnType<typeof setTimeout> | null = null;
let crawledDirty = false;

function getDedupeKeys(): Set<string> {
  if (!cachedDedupeKeys) {
    cachedDedupeKeys = new Set(readQuestions().map(normalizeForDedupe));
  }
  return cachedDedupeKeys;
}

function ensureDb(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    const initial = SEED_QUESTIONS.map((q) => normalizeQuestionTaxonomy(q));
    fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2), 'utf-8');
  }
}

export function canonicalizePromptText(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/^(?:প্রশ্ন\s*[:\-]?\s*)?[০-৯\d]+[।.)\]:\-]+\s*/u, '')
    .replace(/[.,।?!;:'"“”‘’()\[\]{}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function normalizeForDedupe(
  q: Pick<QuestionItem, 'type' | 'questionText' | 'stem' | 'writtenPrompt' | 'options'>
): string {
  const body =
    q.type === 'MCQ'
      ? (q.questionText ?? '')
      : q.type === 'CQ'
        ? (q.stem ?? '')
        : (q.writtenPrompt ?? '');
  const canon = canonicalizePromptText(body);
  if (q.type === 'MCQ' && canon.length < 32 && Array.isArray(q.options) && q.options.length > 0) {
    const opts = q.options
      .map((o) => canonicalizePromptText(String(o)))
      .sort()
      .join('|');
    return `${q.type}|${canon}|${opts}`;
  }
  return `${q.type}|${canon}`;
}

function readRawQuestions(): QuestionItem[] {
  if (cachedQuestions) return cachedQuestions;
  ensureDb();
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    cachedQuestions = Array.isArray(parsed) ? (parsed as QuestionItem[]) : [];
    return cachedQuestions;
  } catch {
    cachedQuestions = [...SEED_QUESTIONS];
    return cachedQuestions;
  }
}

export function writeQuestions(items: QuestionItem[], preserveDedupeCache = false): void {
  ensureDb();
  cachedQuestions = items;
  cachedStats = null;
  cachedCoverage = null;
  if (!preserveDedupeCache) cachedDedupeKeys = null;
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(items), 'utf-8');
  fs.renameSync(tmpFile, DB_FILE);
}

export function readCrawledUrls(): Set<string> {
  if (cachedCrawledUrls) return new Set(cachedCrawledUrls);
  ensureDb();
  const urls = new Set<string>();
  for (const q of readQuestions()) {
    if (q.sourceUrl) urls.add(q.sourceUrl);
  }
  try {
    if (fs.existsSync(CRAWLED_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(CRAWLED_FILE, 'utf-8'));
      if (Array.isArray(parsed)) {
        for (const u of parsed) {
          if (typeof u === 'string' && u) urls.add(u);
        }
      }
    }
  } catch {
    // ignore corrupt cache file
  }
  cachedCrawledUrls = urls;
  return new Set(urls);
}

export function isUrlCrawled(url: string): boolean {
  if (!url) return false;
  if (!cachedCrawledUrls) readCrawledUrls();
  return cachedCrawledUrls!.has(url);
}

function flushCrawledUrls(): void {
  crawledFlushTimer = null;
  if (!crawledDirty || !cachedCrawledUrls) return;
  crawledDirty = false;
  try {
    ensureDb();
    const tmpFile = `${CRAWLED_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(Array.from(cachedCrawledUrls)), 'utf-8');
    fs.renameSync(tmpFile, CRAWLED_FILE);
  } catch {
    // retry on next dirty write
  }
}

export function markCrawledUrls(urls: string[]): void {
  if (urls.length === 0) return;
  if (!cachedCrawledUrls) readCrawledUrls();
  let changed = false;
  for (const u of urls) {
    if (u && !cachedCrawledUrls!.has(u)) {
      cachedCrawledUrls!.add(u);
      changed = true;
    }
  }
  if (!changed) return;
  crawledDirty = true;
  if (!crawledFlushTimer) {
    crawledFlushTimer = setTimeout(flushCrawledUrls, 30000);
  }
}

export function normalizeAndDedupeAll(): {
  beforeCount: number;
  afterCount: number;
  removedDuplicates: number;
  removedLowQuality: number;
  normalizedCount: number;
} {
  const raw = readRawQuestions();
  const hasRealQuestions = raw.some((q) => q.sourceType !== 'seed');
  const beforeCount = raw.length;
  const dedupedMap = new Map<string, QuestionItem>();
  let normalizedCount = 0;
  let removedLowQuality = 0;

  for (const item of raw) {
    if (hasRealQuestions && item.sourceType === 'seed') {
      removedLowQuality++;
      continue;
    }
    if (!isHighQualityQuestion(item)) {
      removedLowQuality++;
      continue;
    }
    const normalized = normalizeQuestionTaxonomy(item);
    const srcLow = (normalized.sourceUrl ?? '').toLowerCase();
    if (!normalized.verified && (srcLow.includes('benqa') || srcLow.includes('banglamedqa'))) {
      normalized.verified = true;
      normalizedCount++;
    }
    if (
      normalized.batch !== item.batch ||
      normalized.department !== item.department ||
      normalized.subject !== item.subject ||
      normalized.board !== item.board ||
      normalized.chapter !== item.chapter ||
      normalized.year !== item.year
    ) {
      normalizedCount++;
    }
    const key = normalizeForDedupe(normalized);
    const existing = dedupedMap.get(key);
    if (!existing) {
      dedupedMap.set(key, normalized);
    } else {
      // Keep the richer copy (with explanation/verified/sourceUrl)
      const existingScore =
        (existing.explanation ? 2 : 0) +
        (existing.verified ? 2 : 0) +
        (existing.sourceUrl ? 1 : 0);
      const nextScore =
        (normalized.explanation ? 2 : 0) +
        (normalized.verified ? 2 : 0) +
        (normalized.sourceUrl ? 1 : 0);
      if (nextScore > existingScore) {
        dedupedMap.set(key, normalized);
      }
    }
  }

  const next = Array.from(dedupedMap.values());
  const removedDuplicates = beforeCount - removedLowQuality - next.length;
  if (removedLowQuality > 0 || removedDuplicates > 0 || normalizedCount > 0) {
    writeQuestions(next);
  }
  startupNormalized = true;

  return {
    beforeCount,
    afterCount: next.length,
    removedDuplicates,
    removedLowQuality,
    normalizedCount,
  };
}

export function readQuestions(): QuestionItem[] {
  const raw = readRawQuestions();
  if (!startupNormalized) {
    normalizeAndDedupeAll();
    return readRawQuestions();
  }
  return raw;
}

export interface QuestionFilter {
  batch?: BatchLevel | 'ALL';
  department?: Department | 'ALL';
  level?: ExamCategory | 'ALL' | string;
  type?: QuestionType | 'ALL';
  subject?: string;
  chapter?: string;
  board?: string;
  year?: number | 'ALL';
  search?: string;
  sort?: 'default' | 'newest';
  limit?: number;
  offset?: number;
}

const BATCH_SORT_ORDER: Record<BatchLevel, number> = { HSC: 0, SSC: 1 };
const DEPT_SORT_ORDER: Record<Department, number> = {
  Science: 0,
  Arts: 1,
  Commerce: 2,
  Common: 3,
};

export function queryQuestions(filter: QuestionFilter = {}): QuestionItem[] {
  const all = readQuestions();
  const searchLower = filter.search?.trim().toLowerCase() ?? '';

  const filtered = all
    .filter((q) => {
      if (filter.batch && filter.batch !== 'ALL' && q.batch !== filter.batch) return false;
      if (filter.department && filter.department !== 'ALL' && q.department !== filter.department)
        return false;
      if (filter.level && filter.level !== 'ALL') {
        const levels = String(filter.level)
          .split(',')
          .map((l) => l.trim())
          .filter(Boolean);
        if (levels.length > 0 && !levels.includes(q.level)) return false;
      }
      if (filter.type && filter.type !== 'ALL' && q.type !== filter.type) return false;
      if (filter.subject && filter.subject !== 'ALL' && q.subject !== filter.subject) return false;
      if (filter.chapter && filter.chapter !== 'ALL') {
        if (filter.chapter.startsWith('CHAPTER_NUM:')) {
          const targetNum = Number(filter.chapter.slice('CHAPTER_NUM:'.length));
          if (inferParentChapterFromQuestion(q) !== targetNum) return false;
        } else if (q.chapter !== filter.chapter) {
          return false;
        }
      }
      if (filter.board && filter.board !== 'ALL' && q.board !== filter.board) return false;
      if (filter.year !== undefined && filter.year !== 'ALL' && q.year !== Number(filter.year))
        return false;
      if (searchLower) {
        const hay = [
          q.batch ?? '',
          q.department ?? '',
          q.level,
          q.subject,
          q.chapter,
          q.board,
          q.year > 0 ? String(q.year) : 'corpus',
          q.questionText ?? '',
          q.stem ?? '',
          q.writtenPrompt ?? '',
          ...(q.options ?? []),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(searchLower)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (filter.sort === 'newest') {
        return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
      }
      const bDiff =
        (BATCH_SORT_ORDER[a.batch ?? 'HSC'] ?? 9) - (BATCH_SORT_ORDER[b.batch ?? 'HSC'] ?? 9);
      if (bDiff !== 0) return bDiff;
      const dDiff =
        (DEPT_SORT_ORDER[a.department ?? 'Common'] ?? 9) -
        (DEPT_SORT_ORDER[b.department ?? 'Common'] ?? 9);
      if (dDiff !== 0) return dDiff;
      if (a.subject !== b.subject) return a.subject < b.subject ? -1 : 1;
      if (b.year !== a.year) return b.year - a.year;
      return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
    });

  if (filter.limit && filter.limit > 0) {
    const start = Math.max(0, filter.offset ?? 0);
    return filtered.slice(start, start + filter.limit);
  }
  return filtered;
}

export function queryQuestionsPaginated(filter: QuestionFilter = {}): {
  questions: QuestionItem[];
  filteredTotal: number;
  total: number;
} {
  const all = readQuestions();
  const { limit, offset, ...rest } = filter;
  const fullFiltered = queryQuestions(rest);
  const start = Math.max(0, offset ?? 0);
  const questions =
    limit && limit > 0 ? fullFiltered.slice(start, start + limit) : fullFiltered;
  return {
    questions,
    filteredTotal: fullFiltered.length,
    total: all.length,
  };
}

export function saveQuestions(incoming: Omit<QuestionItem, 'id' | 'createdAt'>[]): {
  added: QuestionItem[];
  skippedDuplicates: number;
  rejectedLowQuality: number;
  total: number;
} {
  const existing = readQuestions();
  const seen = getDedupeKeys();
  const added: QuestionItem[] = [];
  let skippedDuplicates = 0;
  let rejectedLowQuality = 0;

  for (const rawItem of incoming) {
    if (!isHighQualityQuestion(rawItem)) {
      rejectedLowQuality += 1;
      continue;
    }
    const normalized = normalizeQuestionTaxonomy(rawItem);
    const key = normalizeForDedupe(normalized);
    if (seen.has(key)) {
      skippedDuplicates += 1;
      continue;
    }
    seen.add(key);
    const created: QuestionItem = {
      ...normalized,
      id: `q-${crypto.randomUUID().slice(0, 10)}`,
      createdAt: new Date().toISOString(),
    };
    added.push(created);
  }

  if (added.length > 0) {
    const next = [...added, ...existing];
    writeQuestions(next, true);
    const newUrls = added
      .map((q) => q.sourceUrl)
      .filter((u): u is string => typeof u === 'string' && u.length > 0);
    if (newUrls.length > 0) {
      markCrawledUrls(newUrls);
    }
    return { added, skippedDuplicates, rejectedLowQuality, total: next.length };
  }

  return { added, skippedDuplicates, rejectedLowQuality, total: existing.length };
}

export function updateQuestion(id: string, patch: Partial<QuestionItem>): QuestionItem | null {
  const all = readQuestions();
  const idx = all.findIndex((q) => q.id === id);
  if (idx === -1) return null;
  const updated = normalizeQuestionTaxonomy({
    ...all[idx],
    ...patch,
    id: all[idx].id,
    createdAt: all[idx].createdAt,
  });
  all[idx] = updated;
  writeQuestions(all);
  return updated;
}

export function deleteQuestion(id: string): boolean {
  const all = readQuestions();
  const next = all.filter((q) => q.id !== id);
  if (next.length === all.length) return false;
  writeQuestions(next);
  return true;
}

export function isChorchaQuestion(q: Pick<QuestionItem, 'sourceUrl' | 'sourceTitle' | 'board'>): boolean {
  return (
    (q.sourceUrl ?? '').toLowerCase().includes('chorcha.net') ||
    (q.sourceTitle ?? '').toLowerCase().includes('chorcha') ||
    (q.board ?? '').toLowerCase().includes('chorcha')
  );
}

export function keepOnlyChorchaQuestions(): {
  beforeCount: number;
  afterCount: number;
  removedCount: number;
} {
  const all = readQuestions();
  const chorchaOnly = all.filter((q) => isChorchaQuestion(q));
  writeQuestions(chorchaOnly);

  // Reset crawled_urls to only the Chorcha URLs actually saved so skipped URLs can be re-harvested
  const savedChorchaUrls = chorchaOnly
    .map((q) => q.sourceUrl)
    .filter((u): u is string => typeof u === 'string' && u.includes('chorcha.net'));
  cachedCrawledUrls = new Set(savedChorchaUrls);
  ensureDb();
  const tmpFile = `${CRAWLED_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(savedChorchaUrls), 'utf-8');
  fs.renameSync(tmpFile, CRAWLED_FILE);

  return {
    beforeCount: all.length,
    afterCount: chorchaOnly.length,
    removedCount: all.length - chorchaOnly.length,
  };
}

export function getQuestionStats(): QuestionStats {
  if (cachedStats) return cachedStats;
  const all = readQuestions();
  const subjectMap = new Map<string, number>();
  const chapterMap = new Map<string, { chapter: string; subject: string; total: number }>();
  const boardMap = new Map<string, number>();
  const byBatch: Record<BatchLevel, number> = {
    HSC: 0,
    SSC: 0,
  };
  const byDepartment: Record<Department, number> = {
    Science: 0,
    Arts: 0,
    Commerce: 0,
    Common: 0,
  };
  const byCategory: Record<ExamCategory, number> = {
    SSC: 0,
    HSC: 0,
    Medical: 0,
    Engineering: 0,
    DU: 0,
    RU_CU: 0,
    Agri: 0,
    GST: 0,
  };
  const bySource: Record<SourceType, number> = {
    seed: 0,
    url_scrape: 0,
    web_harvest: 0,
    raw_parse: 0,
    image_ocr: 0,
  };

  let mcqCount = 0;
  let cqCount = 0;
  let writtenCount = 0;

  const parentChapterMap = new Map<string, { subject: string; chapterNum: number; total: number }>();
  for (const q of all) {
    const batch = q.batch ?? (q.level === 'SSC' ? 'SSC' : 'HSC');
    const dept = q.department ?? 'Common';
    byBatch[batch] = (byBatch[batch] ?? 0) + 1;
    byDepartment[dept] = (byDepartment[dept] ?? 0) + 1;
    byCategory[q.level] = (byCategory[q.level] ?? 0) + 1;

    if (q.type === 'MCQ') mcqCount++;
    else if (q.type === 'CQ') cqCount++;
    else writtenCount++;

    bySource[q.sourceType] = (bySource[q.sourceType] ?? 0) + 1;
    subjectMap.set(q.subject, (subjectMap.get(q.subject) ?? 0) + 1);
    if (q.chapter) {
      const chKey = `${q.subject}|||${q.chapter}`;
      const existingCh = chapterMap.get(chKey);
      if (existingCh) existingCh.total += 1;
      else chapterMap.set(chKey, { chapter: q.chapter, subject: q.subject, total: 1 });
    }
    const pNum = inferParentChapterFromQuestion(q);
    const pKey = `${q.subject}|||${pNum}`;
    const existingP = parentChapterMap.get(pKey);
    if (existingP) existingP.total += 1;
    else parentChapterMap.set(pKey, { subject: q.subject, chapterNum: pNum, total: 1 });
    if (q.board && q.board.trim()) {
      boardMap.set(q.board, (boardMap.get(q.board) ?? 0) + 1);
    }
  }

  cachedStats = {
    total: all.length,
    byBatch,
    byDepartment,
    byCategory,
    mcqCount,
    cqCount,
    writtenCount,
    bySubject: Array.from(subjectMap.entries())
      .map(([subject, total]) => ({ subject, total }))
      .sort((a, b) => b.total - a.total),
    byChapter: Array.from(chapterMap.values()).sort((a, b) => b.total - a.total),
    byParentChapter: Array.from(parentChapterMap.values()).sort(
      (a, b) => a.chapterNum - b.chapterNum || b.total - a.total
    ),
    byBoard: Array.from(boardMap.entries())
      .map(([board, count]) => ({ board, count }))
      .sort((a, b) => b.count - a.count),
    bySource,
  };
  return cachedStats;
}

export function getCoverageMatrix(): CoverageMatrix {
  if (cachedCoverage) return cachedCoverage;
  const all = readQuestions();

  const yearMap = new Map<number, CoverageYearRow>();
  for (let y = 2026; y >= 2000; y--) {
    yearMap.set(y, {
      year: y,
      BUET: 0,
      OtherEng: 0,
      Medical: 0,
      HSC: 0,
      DU: 0,
      SSC: 0,
      OtherUni: 0,
      total: 0,
    });
  }

  let datedTotal = 0;
  let undatedCorpusCount = 0;

  interface SubjectAcc {
    total: number;
    mcq: number;
    cq: number;
    written: number;
    minYear: number | null;
    maxYear: number | null;
  }
  interface TrackAcc {
    trackId: string;
    label: string;
    total: number;
    datedTotal: number;
    undatedTotal: number;
    minYear: number | null;
    maxYear: number | null;
    subjects: Map<string, SubjectAcc>;
  }

  const trackConfigs: Array<{ id: string; label: string; match: (q: QuestionItem) => boolean }> = [
    { id: 'BUET', label: 'BUET (Bangladesh University of Engineering & Tech)', match: (q) => q.board === 'BUET' },
    {
      id: 'Engineering',
      label: 'Engineering All (BUET, CKRUET, CUET, KUET, RUET, IUT, MIST)',
      match: (q) => q.level === 'Engineering',
    },
    { id: 'Medical', label: 'Medical & Dental (MBBS, BDS, AFMC)', match: (q) => q.level === 'Medical' },
    { id: 'HSC', label: 'HSC Board + Academic Corpus', match: (q) => q.level === 'HSC' },
    { id: 'DU', label: 'Dhaka University (DU)', match: (q) => q.level === 'DU' },
    { id: 'SSC', label: 'SSC Board Archive', match: (q) => q.level === 'SSC' },
  ];

  const trackMap = new Map<string, TrackAcc>(
    trackConfigs.map((c) => [
      c.id,
      {
        trackId: c.id,
        label: c.label,
        total: 0,
        datedTotal: 0,
        undatedTotal: 0,
        minYear: null,
        maxYear: null,
        subjects: new Map(),
      },
    ])
  );

  for (const q of all) {
    const isDated = Number.isInteger(q.year) && q.year >= 1995 && q.year <= 2027;
    if (isDated) {
      datedTotal++;
      if (q.year >= 2000 && q.year <= 2026) {
        const row = yearMap.get(q.year)!;
        if (q.board === 'BUET') row.BUET++;
        else if (q.level === 'Engineering') row.OtherEng++;
        else if (q.level === 'Medical') row.Medical++;
        else if (q.level === 'HSC') row.HSC++;
        else if (q.level === 'DU') row.DU++;
        else if (q.level === 'SSC') row.SSC++;
        else row.OtherUni++;
        row.total++;
      }
    } else {
      undatedCorpusCount++;
    }

    for (const cfg of trackConfigs) {
      if (!cfg.match(q)) continue;
      const acc = trackMap.get(cfg.id)!;
      acc.total++;
      if (isDated) {
        acc.datedTotal++;
        acc.minYear = acc.minYear === null ? q.year : Math.min(acc.minYear, q.year);
        acc.maxYear = acc.maxYear === null ? q.year : Math.max(acc.maxYear, q.year);
      } else {
        acc.undatedTotal++;
      }

      let subAcc = acc.subjects.get(q.subject);
      if (!subAcc) {
        subAcc = { total: 0, mcq: 0, cq: 0, written: 0, minYear: null, maxYear: null };
        acc.subjects.set(q.subject, subAcc);
      }
      subAcc.total++;
      if (q.type === 'MCQ') subAcc.mcq++;
      else if (q.type === 'CQ') subAcc.cq++;
      else subAcc.written++;
      if (isDated) {
        subAcc.minYear = subAcc.minYear === null ? q.year : Math.min(subAcc.minYear, q.year);
        subAcc.maxYear = subAcc.maxYear === null ? q.year : Math.max(subAcc.maxYear, q.year);
      }
    }
  }

  const tracks: TrackCoverageSummary[] = trackConfigs.map((cfg) => {
    const acc = trackMap.get(cfg.id)!;
    const subjects: TrackSubjectStat[] = Array.from(acc.subjects.entries())
      .map(([subject, s]) => ({
        subject,
        ...s,
      }))
      .sort((a, b) => b.total - a.total);
    return {
      trackId: acc.trackId,
      label: acc.label,
      total: acc.total,
      datedTotal: acc.datedTotal,
      undatedTotal: acc.undatedTotal,
      minYear: acc.minYear,
      maxYear: acc.maxYear,
      subjects,
    };
  });

  cachedCoverage = {
    total: all.length,
    datedTotal,
    undatedCorpusCount,
    years: Array.from(yearMap.values()),
    tracks,
  };
  return cachedCoverage;
}

function toSpreadsheetRow(q: QuestionItem) {
  const prompt =
    q.type === 'MCQ'
      ? q.questionText ?? ''
      : q.type === 'CQ'
        ? q.stem ?? ''
        : q.writtenPrompt ?? '';

  const optA =
    q.type === 'MCQ'
      ? q.options?.[0] ?? ''
      : q.type === 'CQ'
        ? `ক (${q.subQuestions?.[0]?.marks ?? 1}): ${q.subQuestions?.[0]?.prompt ?? ''}`
        : '';
  const optB =
    q.type === 'MCQ'
      ? q.options?.[1] ?? ''
      : q.type === 'CQ'
        ? `খ (${q.subQuestions?.[1]?.marks ?? 2}): ${q.subQuestions?.[1]?.prompt ?? ''}`
        : '';
  const optC =
    q.type === 'MCQ'
      ? q.options?.[2] ?? ''
      : q.type === 'CQ'
        ? `গ (${q.subQuestions?.[2]?.marks ?? 3}): ${q.subQuestions?.[2]?.prompt ?? ''}`
        : '';
  const optD =
    q.type === 'MCQ'
      ? q.options?.[3] ?? ''
      : q.type === 'CQ'
        ? `ঘ (${q.subQuestions?.[3]?.marks ?? 4}): ${q.subQuestions?.[3]?.prompt ?? ''}`
        : '';

  const correctAnswer =
    q.type === 'MCQ'
      ? `${['ক', 'খ', 'গ', 'ঘ'][q.correctOptionIndex ?? 0] ?? 'ক'}: ${
          q.options?.[q.correctOptionIndex ?? 0] ?? ''
        }`
      : q.type === 'CQ'
        ? 'See CQ Solution'
        : `Written (${q.writtenMarks ?? 10} marks)`;

  const solution =
    q.type === 'MCQ'
      ? q.explanation ?? ''
      : q.type === 'CQ'
        ? (q.subQuestions ?? []).map((s) => `${s.label}: ${s.answer}`).join(' | ')
        : q.writtenAnswer ?? '';

  return {
    batch: q.batch ?? (q.level === 'SSC' ? 'SSC' : 'HSC'),
    department: q.department ?? 'Common',
    subject: q.subject,
    year: q.year > 0 ? q.year : 'Corpus',
    board_or_uni: q.board,
    track: q.level,
    type: q.type,
    chapter: q.chapter,
    question_or_stem: prompt,
    option_a: optA,
    option_b: optB,
    option_c: optC,
    option_d: optD,
    correct_answer: correctAnswer,
    explanation_or_solution: solution,
    source: q.sourceTitle ?? q.sourceType,
    source_url: q.sourceUrl ?? '',
    id: q.id,
  };
}

export function toCsv(items: QuestionItem[]): string {
  const escape = (val: unknown): string => {
    const str = String(val ?? '').replace(/\r?\n/g, ' ');
    return `"${str.replace(/"/g, '""')}"`;
  };

  const headers = [
    'batch',
    'department',
    'subject',
    'year',
    'board_or_uni',
    'track',
    'type',
    'chapter',
    'question_or_stem',
    'option_a',
    'option_b',
    'option_c',
    'option_d',
    'correct_answer',
    'explanation_or_solution',
    'source',
    'source_url',
    'id',
  ];

  const rows = items.map((q) => {
    const row = toSpreadsheetRow(q);
    return headers.map((h) => escape(row[h as keyof typeof row])).join(',');
  });

  return '\uFEFF' + [headers.join(','), ...rows].join('\n');
}

export function toExcelWorkbook(items: QuestionItem[]): Buffer {
  const wb = XLSX.utils.book_new();

  const makeSheet = (list: QuestionItem[]) => {
    const rows = list.map(toSpreadsheetRow);
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 8 }, // batch
      { wch: 11 }, // department
      { wch: 30 }, // subject
      { wch: 7 }, // year
      { wch: 24 }, // board_or_uni
      { wch: 12 }, // track
      { wch: 8 }, // type
      { wch: 24 }, // chapter
      { wch: 52 }, // question
      { wch: 24 }, // A
      { wch: 24 }, // B
      { wch: 24 }, // C
      { wch: 24 }, // D
      { wch: 24 }, // answer
      { wch: 44 }, // explanation
      { wch: 20 }, // source
      { wch: 36 }, // source_url
      { wch: 14 }, // id
    ];
    return ws;
  };

  XLSX.utils.book_append_sheet(wb, makeSheet(items), 'All Questions');

  const combos: Array<{ batch: BatchLevel; dept: Department; title: string }> = [
    { batch: 'HSC', dept: 'Science', title: 'HSC - Science' },
    { batch: 'HSC', dept: 'Arts', title: 'HSC - Arts' },
    { batch: 'HSC', dept: 'Commerce', title: 'HSC - Commerce' },
    { batch: 'HSC', dept: 'Common', title: 'HSC - Common' },
    { batch: 'SSC', dept: 'Science', title: 'SSC - Science' },
    { batch: 'SSC', dept: 'Arts', title: 'SSC - Arts' },
    { batch: 'SSC', dept: 'Commerce', title: 'SSC - Commerce' },
    { batch: 'SSC', dept: 'Common', title: 'SSC - Common' },
  ];

  for (const combo of combos) {
    const subset = items.filter(
      (q) =>
        (q.batch ?? (q.level === 'SSC' ? 'SSC' : 'HSC')) === combo.batch &&
        (q.department ?? 'Common') === combo.dept
    );
    if (subset.length > 0) {
      XLSX.utils.book_append_sheet(wb, makeSheet(subset), combo.title);
    }
  }

  const sourceRows = SOURCE_DIRECTORY.map((s) => ({
    name: s.name,
    tracks: s.categories.join(', '),
    formats: s.formats.join(', '),
    access_type: s.access,
    estimated_volume: s.estimatedVolume,
    url: s.url,
    notes: s.notes,
  }));
  const sourceSheet = XLSX.utils.json_to_sheet(sourceRows);
  sourceSheet['!cols'] = [
    { wch: 34 },
    { wch: 22 },
    { wch: 14 },
    { wch: 15 },
    { wch: 26 },
    { wch: 56 },
    { wch: 52 },
  ];
  XLSX.utils.book_append_sheet(wb, sourceSheet, 'All Source Links');

  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

function sqlStr(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  return `'${String(val).replace(/'/g, "''")}'`;
}

export function toSql(items: QuestionItem[]): string {
  const ddl = `-- BoardBank BD Question Bank Export (${items.length} questions)
CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY,
  batch TEXT NOT NULL,
  department TEXT NOT NULL,
  category TEXT NOT NULL,
  type TEXT NOT NULL,
  subject TEXT NOT NULL,
  chapter TEXT,
  board_or_institution TEXT,
  exam_year INTEGER,
  question_or_stem TEXT NOT NULL,
  options_json TEXT,
  correct_option_index INTEGER,
  answer_or_explanation TEXT,
  sub_questions_json TEXT,
  source_url TEXT,
  created_at TEXT
);
`;

  const inserts = items.map((q) => {
    const prompt =
      q.type === 'MCQ' ? q.questionText ?? '' : q.type === 'CQ' ? q.stem ?? '' : q.writtenPrompt ?? '';
    const answerText =
      q.type === 'MCQ'
        ? q.explanation ?? ''
        : q.type === 'Written'
          ? q.writtenAnswer ?? ''
          : '';
    const optionsJson = q.options ? JSON.stringify(q.options) : null;
    const subJson = q.subQuestions ? JSON.stringify(q.subQuestions) : null;
    const batch = q.batch ?? (q.level === 'SSC' ? 'SSC' : 'HSC');
    const dept = q.department ?? 'Common';

    return `INSERT INTO questions (id, batch, department, category, type, subject, chapter, board_or_institution, exam_year, question_or_stem, options_json, correct_option_index, answer_or_explanation, sub_questions_json, source_url, created_at) VALUES (${sqlStr(q.id)}, ${sqlStr(batch)}, ${sqlStr(dept)}, ${sqlStr(q.level)}, ${sqlStr(q.type)}, ${sqlStr(q.subject)}, ${sqlStr(q.chapter)}, ${sqlStr(q.board)}, ${q.year}, ${sqlStr(prompt)}, ${sqlStr(optionsJson)}, ${q.correctOptionIndex ?? 'NULL'}, ${sqlStr(answerText)}, ${sqlStr(subJson)}, ${sqlStr(q.sourceUrl ?? null)}, ${sqlStr(q.createdAt)});`;
  });

  return ddl + '\n' + inserts.join('\n');
}

export function toTypeScript(items: QuestionItem[]): string {
  return `// BoardBank BD Question Bank (${items.length} questions)\nexport const QUESTION_BANK = ${JSON.stringify(items, null, 2)} as const;\n`;
}
