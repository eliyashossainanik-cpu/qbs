import type { MergeResultSummary } from './offlineMerger';

export const CHECKPOINT_STORAGE_KEY = 'boardbank_progress_checkpoint_v1';

export interface SubjectCheckpoint {
  subjectId: string;
  label: string;
  total: number;
  mcq: number;
  cq: number;
  marked: number;
  chaptersMarkedCount: number;
}

export interface ProgressCheckpoint {
  version: 1;
  savedAt: string;
  sourceFiles: Array<{ name: string; kind: 'json' | 'zip'; count: number }>;
  totalUnique: number;
  mcqCount: number;
  cqCount: number;
  writtenCount: number;
  markedTotal: number;
  unmarkedTotal: number;
  markedPct: number;
  bySubject: SubjectCheckpoint[];
  byYear: Array<{ year: number; count: number }>;
  topBoards: Array<{ board: string; count: number }>;
  gapSubjects: Array<{ subjectId: string; label: string; total: number; cq: number }>;
  latestYear: number;
  oldestYear: number;
}

export function buildProgressCheckpoint(result: MergeResultSummary): ProgressCheckpoint {
  const yearMap = new Map<number, number>();
  const boardMap = new Map<string, number>();
  const subMcq = new Map<string, number>();
  const subCq = new Map<string, number>();
  const subChapters = new Map<string, Set<number>>();

  let latestYear = 0;
  let oldestYear = 9999;

  for (const r of result.records) {
    const sKey = r.r27SubjectId || 'gk';
    if (r.type === 'CQ' || r.type === 'WRITTEN') {
      subCq.set(sKey, (subCq.get(sKey) ?? 0) + 1);
    } else {
      subMcq.set(sKey, (subMcq.get(sKey) ?? 0) + 1);
    }
    if (r.chapterNumber > 0) {
      let set = subChapters.get(sKey);
      if (!set) {
        set = new Set<number>();
        subChapters.set(sKey, set);
      }
      set.add(r.chapterNumber);
    }
    if (r.year >= 1990 && r.year <= 2030) {
      yearMap.set(r.year, (yearMap.get(r.year) ?? 0) + 1);
      if (r.year > latestYear) latestYear = r.year;
      if (r.year < oldestYear) oldestYear = r.year;
    }
    if (r.board) {
      boardMap.set(r.board, (boardMap.get(r.board) ?? 0) + 1);
    }
  }

  const bySubject: SubjectCheckpoint[] = result.bySubject.map((s) => ({
    subjectId: s.subjectId,
    label: s.label,
    total: s.total,
    mcq: subMcq.get(s.subjectId) ?? 0,
    cq: subCq.get(s.subjectId) ?? 0,
    marked: s.marked,
    chaptersMarkedCount: subChapters.get(s.subjectId)?.size ?? 0,
  }));

  const gapSubjects = [...bySubject]
    .filter((s) => s.subjectId !== 'gk')
    .sort((a, b) => a.total - b.total)
    .slice(0, 8)
    .map((s) => ({ subjectId: s.subjectId, label: s.label, total: s.total, cq: s.cq }));

  const markedPct =
    result.uniqueTotal > 0 ? Number(((result.markedTotal * 100) / result.uniqueTotal).toFixed(1)) : 0;

  return {
    version: 1,
    savedAt: new Date().toISOString(),
    sourceFiles: result.files.map((f) => ({
      name: f.name,
      kind: f.kind,
      count: f.extractedCount,
    })),
    totalUnique: result.uniqueTotal,
    mcqCount: result.mcqCount,
    cqCount: result.cqCount,
    writtenCount: result.writtenCount,
    markedTotal: result.markedTotal,
    unmarkedTotal: result.unmarkedTotal,
    markedPct,
    bySubject,
    byYear: Array.from(yearMap.entries())
      .map(([year, count]) => ({ year, count }))
      .sort((a, b) => b.year - a.year),
    topBoards: Array.from(boardMap.entries())
      .map(([board, count]) => ({ board, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 15),
    gapSubjects,
    latestYear,
    oldestYear: oldestYear === 9999 ? 0 : oldestYear,
  };
}

export function saveCheckpoint(cp: ProgressCheckpoint): void {
  try {
    localStorage.setItem(CHECKPOINT_STORAGE_KEY, JSON.stringify(cp));
  } catch {
    // ignore storage quota errors
  }
}

export function loadCheckpoint(): ProgressCheckpoint | null {
  try {
    const raw = localStorage.getItem(CHECKPOINT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ProgressCheckpoint;
    if (!parsed || parsed.version !== 1 || typeof parsed.totalUnique !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearCheckpoint(): void {
  try {
    localStorage.removeItem(CHECKPOINT_STORAGE_KEY);
  } catch {
    // ignore
  }
}
