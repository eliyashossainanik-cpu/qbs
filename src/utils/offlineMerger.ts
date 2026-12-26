import JSZip from 'jszip';
import {
  extractParentChapterNumber,
  resolveQuestionSyllabus,
  toAsciiDigits,
} from './chapterGroups';
import { R27_SYLLABUS_SUBJECTS, type SyllabusSubjectEntry } from './syllabusData';
import {
  classifyGkAutoChapter,
  getCandidateSubjectIds,
  GK_AUTO_CHAPTER_NAMES,
  normalizeBanglaLoose,
} from './syllabusMatcher';
import type {
  BatchLevel,
  CQSubQuestion,
  Department,
  ExamCategory,
  QuestionItem,
  QuestionStats,
  QuestionType,
  SourceType,
} from '../types/question';

export interface UnifiedQuestionRecord {
  id: string;
  level: string;
  type: string;
  subject: string;
  r27SubjectId: string;
  chapter: string;
  chapterNumber: number;
  r27ChapterName: string;
  board: string;
  year: number;
  questionText: string;
  options: string[];
  correctOptionIndex: number;
  explanation: string;
  // CQ & Written fields (kept intact & grouped cleanly — never dropped!)
  stem?: string;
  subQuestions?: CQSubQuestion[];
  writtenPrompt?: string;
  writtenAnswer?: string;
  writtenMarks?: number;
  cqGroup?: string;
  sourceUrl: string;
  sourceTitle: string;
  verified: boolean;
  department: string;
  batch: string;
  _origin: 'json' | 'zip';
  _fromFile: string;
  _rawSubject: string;
  _rawChapter: string;
  _markedBy: 'override' | 'explicit' | 'syllabus' | 'gk_auto' | 'zip' | 'unmarked';
}

export interface TopicOverride {
  subjectId: string;
  chapterNum: number;
}

export interface LoadedFileSummary {
  name: string;
  kind: 'json' | 'zip';
  sizeBytes: number;
  extractedCount: number;
  mcqCount?: number;
  cqCount?: number;
  chunksRead: number;
  addedUnique?: number;
  addedMcq?: number;
  addedCq?: number;
  duplicatesInEntry?: number;
  upgradedInEntry?: number;
  importedAt?: string;
}

export interface SubjectMergeStat {
  subjectId: string;
  label: string;
  total: number;
  mcqCount: number;
  cqCount: number;
  marked: number;
  unmarked: number;
}

export interface UnmarkedTopicGroup {
  topicKey: string;
  rawChapter: string;
  rawSubject: string;
  count: number;
  sampleQuestion: string;
}

export interface CqSubjectSummary {
  subjectId: string;
  label: string;
  total: number;
  chapters: Array<{ chapterNum: number; name: string; total: number }>;
}

export interface MergeResultSummary {
  files: LoadedFileSummary[];
  rawTotal: number;
  uniqueTotal: number;
  mcqCount: number;
  cqCount: number;
  writtenCount: number;
  duplicatesRemoved: number;
  upgradedOnMerge: number;
  invalidSkipped: number;
  markedTotal: number;
  unmarkedTotal: number;
  byMarkedBy: Record<UnifiedQuestionRecord['_markedBy'], number>;
  bySubject: SubjectMergeStat[];
  cqBySubject: CqSubjectSummary[];
  unmarkedGroups: UnmarkedTopicGroup[];
  records: UnifiedQuestionRecord[];
}

const SUBJECT_BY_ID = new Map<string, SyllabusSubjectEntry>(
  R27_SYLLABUS_SUBJECTS.map((s) => [s.id, s])
);

export function getOfficialSubjectLabel(subjectId: string): string {
  const entry = SUBJECT_BY_ID.get(subjectId);
  if (!entry) return subjectId === 'gk' ? 'General Knowledge (GK)' : subjectId;
  return `${entry.name}${entry.paper ? ` — ${entry.paper}` : ''} (${entry.id})`;
}

export function getOfficialChapterNameById(subjectId: string, chapterNum: number): string {
  if (!chapterNum || chapterNum < 1) return '';
  if (subjectId === 'gk') return GK_AUTO_CHAPTER_NAMES[chapterNum] ?? '';
  const entry = SUBJECT_BY_ID.get(subjectId);
  return entry?.ch[chapterNum - 1]?.name ?? '';
}

function canonicalText(text: string): string {
  return String(text ?? '')
    .normalize('NFC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/^(?:প্রশ্ন\s*[:\-]?\s*)?[০-৯\d]+[।.)\]:\-]+\s*/u, '')
    .replace(/[.,।?!;:'"“”‘’()[\]{}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function computeQuestionHashId(question: string, options: string[]): string {
  const input = `${canonicalText(question)}|${options
    .map((o) => canonicalText(o))
    .sort()
    .join('|')}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((h2 << 6) + (h2 >> 2));
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hex = `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
  return `q${hex.slice(0, 10)}`;
}

export function makeTopicOverrideKey(rawSubject: string, rawChapter: string): string {
  return `${normalizeBanglaLoose(rawSubject)}|||${normalizeBanglaLoose(rawChapter)}`;
}

interface RawExtractedEntry {
  raw: Record<string, unknown>;
  origin: 'json' | 'zip';
  fileName: string;
  hintLevel?: string;
  hintSubjectId?: string;
  hintChapterNum?: number;
  hintBoard?: string;
  hintYear?: number;
}

function normalizeLevel(raw: unknown, hint?: string): string {
  const s = String(raw ?? hint ?? 'HSC').trim();
  const l = s.toLowerCase();
  if (l === 'ssc') return 'SSC';
  if (l === 'adm') return 'Admission';
  if (l === 'du') return 'DU';
  if (l === 'ru_cu') return 'RU_CU';
  if (l === 'medical') return 'Medical';
  if (l === 'engineering') return 'Engineering';
  if (l === 'agri') return 'Agri';
  if (l === 'gst') return 'GST';
  return 'HSC';
}

function parseAnswerIndex(r: Record<string, unknown>, optionCount: number): number {
  if (typeof r.correctOptionIndex === 'number' && r.correctOptionIndex >= 0) {
    return r.correctOptionIndex < optionCount ? r.correctOptionIndex : -1;
  }
  if (typeof r.a === 'number' && r.a >= 0) {
    return r.a < optionCount ? r.a : -1;
  }
  const str = String(r.correct_answer ?? r.answer ?? '').trim().toUpperCase();
  const map: Record<string, number> = { A: 0, B: 1, C: 2, D: 3, 'ক': 0, 'খ': 1, 'গ': 2, 'ঘ': 3 };
  if (str in map && map[str] < optionCount) return map[str];
  return -1;
}

function cleanPlaceholder(val: unknown): string {
  const s = String(val ?? '').trim();
  if (/^(chorcha(\s+question|\s+cq)?\s+archive)$/i.test(s)) return '';
  return s;
}

function classifyEntry(
  entry: RawExtractedEntry,
  overrides: Record<string, TopicOverride>
): UnifiedQuestionRecord | null {
  const r = entry.raw;
  const qText = String(r.questionText ?? r.question ?? r.q ?? r.stem ?? r.writtenPrompt ?? '').trim();
  const rawOpts = Array.isArray(r.options)
    ? r.options
    : Array.isArray(r.o)
      ? r.o
      : [r.option_a, r.option_b, r.option_c, r.option_d].filter(
          (v) => v !== undefined && v !== null && String(v).trim() !== ''
        );
  const options = rawOpts.map((o) => String(o ?? '').trim()).filter(Boolean);
  const type = String(r.type ?? (options.length >= 2 ? 'MCQ' : 'CQ')).trim().toUpperCase();

  if (qText.length < 2) return null;
  if (type === 'MCQ' && options.length < 2) return null;

  const rawLevel = String(r.level ?? r.category ?? '').trim();
  const level = normalizeLevel(rawLevel || undefined, entry.hintLevel);
  const syllabusLevel: 'hsc' | 'ssc' = level === 'SSC' ? 'ssc' : 'hsc';
  const batch = String(r.batch ?? (level === 'SSC' ? 'SSC' : 'HSC'));
  const department = String(r.department ?? '').trim();

  const rawSubject = String(r.subject ?? r.s ?? entry.hintSubjectId ?? '').trim();
  const rawChapterVal = r.chapter ?? r.c ?? (entry.hintChapterNum && entry.hintChapterNum > 0 ? entry.hintChapterNum : '');
  const rawChapter = cleanPlaceholder(typeof rawChapterVal === 'number' ? '' : rawChapterVal);
  const board = cleanPlaceholder(r.board ?? r.board_or_institution ?? entry.hintBoard ?? '');
  const yearNum = Number(r.year ?? r.y ?? r.exam_year ?? entry.hintYear ?? 0);
  const year = Number.isInteger(yearNum) && yearNum >= 1990 && yearNum <= 2030 ? yearNum : 0;
  const explanation = String(r.explanation ?? r.e ?? '').trim();
  // Never erase or fabricate sourceUrl attribution
  const sourceUrl = String(r.sourceUrl ?? r.source_url ?? r.source ?? '').trim();
  const sourceTitle = String(r.sourceTitle ?? r.source_title ?? '').trim();
  const verified = Boolean(r.verified || r.v === 1 || r.v === true);
  const correctOptionIndex = type === 'MCQ' ? parseAnswerIndex(r, options.length) : -1;

  // 1) Check user manual topic override first (only for named chapter buckets)
  const ovKey = makeTopicOverrideKey(rawSubject, rawChapter);
  const ov = rawChapter ? overrides[ovKey] : undefined;
  let r27SubjectId = '';
  let chapterNumber = 0;
  let r27ChapterName = '';
  let markedBy: UnifiedQuestionRecord['_markedBy'] = 'unmarked';

  if (ov && SUBJECT_BY_ID.has(ov.subjectId) && ov.chapterNum >= 1) {
    r27SubjectId = ov.subjectId;
    chapterNumber = ov.chapterNum;
    r27ChapterName = getOfficialChapterNameById(ov.subjectId, ov.chapterNum);
    markedBy = 'override';
  }

  // 2) Check explicit chapter number in raw chapter text
  if (markedBy === 'unmarked') {
    const existingR27Id = String(r.r27SubjectId ?? r.s ?? entry.hintSubjectId ?? '').trim().toLowerCase();
    const validExistingId = SUBJECT_BY_ID.has(existingR27Id) ? existingR27Id : '';
    const candidates = getCandidateSubjectIds(rawSubject, syllabusLevel);

    const directNumFromRaw =
      typeof r.chapterNumber === 'number' && Number.isInteger(r.chapterNumber) && r.chapterNumber >= 1 && r.chapterNumber <= 30
        ? r.chapterNumber
        : typeof r.c === 'number' && Number.isInteger(r.c) && r.c >= 1 && r.c <= 30
          ? r.c
          : typeof entry.hintChapterNum === 'number' && entry.hintChapterNum >= 1 && entry.hintChapterNum <= 30
            ? entry.hintChapterNum
            : 0;

    // Explicit dotted/numbered chapter label (e.g. "৩.১১", "3.2", "অধ্যায় ৪")
    const sAscii = toAsciiDigits(rawChapter);
    const hasExplicitNum =
      /^\d{1,2}(?:\.\d+)?$/.test(sAscii) ||
      /^\d{1,2}\.\d+/.test(sAscii) ||
      /(?:chapter|অধ্যায়|অধ্যায়|unit|পাঠ|অনুশীলনী|exercise)\s*[-:.]?\s*\d{1,2}/i.test(sAscii) ||
      /^\d{1,2}\s*[-–—.):।]/.test(sAscii);

    if (hasExplicitNum) {
      const n = extractParentChapterNumber(rawChapter, rawSubject, syllabusLevel);
      if (n >= 1 && n <= 30) {
        r27SubjectId = validExistingId || candidates[0] || 'gk';
        chapterNumber = n;
        r27ChapterName = getOfficialChapterNameById(r27SubjectId, n);
        markedBy = 'explicit';
      }
    }

    // 3) Run official 57-subject syllabus matcher (checks chapter tag + questionText + CQ subQuestions + options!)
    if (markedBy === 'unmarked') {
      const cqSubPrompts =
        (type === 'CQ' || type === 'WRITTEN') && Array.isArray(r.subQuestions)
          ? (r.subQuestions as Array<{ prompt?: string; answer?: string }>)
              .map((sq) => String(sq?.prompt ?? '').trim())
              .filter(Boolean)
              .join(' ')
          : '';
      const richQuestionText = [
        qText,
        typeof r.stem === 'string' ? r.stem : '',
        typeof r.writtenPrompt === 'string' ? r.writtenPrompt : '',
        cqSubPrompts,
      ]
        .filter(Boolean)
        .join(' ')
        .trim();
      const match = resolveQuestionSyllabus(
        richQuestionText,
        options,
        rawChapter,
        rawSubject,
        syllabusLevel
      );
      if (match && match.chapterNum >= 1) {
        // Always keep (subjectId, chapterNum, chapterName) strictly paired from the matched official subject
        r27SubjectId = match.subjectId;
        chapterNumber = match.chapterNum;
        r27ChapterName = match.chapterName || getOfficialChapterNameById(match.subjectId, match.chapterNum);
        markedBy = 'syllabus';
      }
    }

    // 4) Respect pre-tagged ZIP chunk chapter (>0) when syllabus matcher didn't override
    if (markedBy === 'unmarked' && directNumFromRaw >= 1 && validExistingId) {
      r27SubjectId = validExistingId;
      chapterNumber = directNumFromRaw;
      r27ChapterName = getOfficialChapterNameById(validExistingId, directNumFromRaw);
      markedBy = 'zip';
    }

    // 5) Final fallback subject ID
    if (!r27SubjectId) {
      r27SubjectId = validExistingId || candidates[0] || 'gk';
    }

    // 6) Automated GK / General Science / General topic classifier so nothing is left confusingly blank
    if (
      markedBy === 'unmarked' &&
      (r27SubjectId === 'gk' ||
        /^(general|general\s*knowledge|সাধারণ\s*জ্ঞান|সাধারণ\s*বিজ্ঞান|gk)$/i.test(rawSubject))
    ) {
      const gkMatch = classifyGkAutoChapter(qText, options, rawChapter);
      if (gkMatch) {
        r27SubjectId = 'gk';
        chapterNumber = gkMatch.chapterNum;
        r27ChapterName = gkMatch.chapterName;
        markedBy = 'gk_auto';
      }
    }
  }

  const finalChapterDisplay =
    rawChapter || (chapterNumber > 0 && r27ChapterName ? `${chapterNumber}. ${r27ChapterName}` : '');

  const id = computeQuestionHashId(qText, options);
  const isCqOrWritten = type === 'CQ' || type === 'WRITTEN';
  const stem = typeof r.stem === 'string' && r.stem.trim() ? r.stem.trim() : undefined;
  const writtenPrompt =
    typeof r.writtenPrompt === 'string' && r.writtenPrompt.trim()
      ? r.writtenPrompt.trim()
      : undefined;
  const writtenAnswer =
    typeof r.writtenAnswer === 'string' && r.writtenAnswer.trim()
      ? r.writtenAnswer.trim()
      : undefined;
  const writtenMarks = typeof r.writtenMarks === 'number' ? r.writtenMarks : undefined;
  const subQuestions = Array.isArray(r.subQuestions)
    ? (r.subQuestions as CQSubQuestion[])
    : undefined;
  const cqGroup = isCqOrWritten ? `${r27SubjectId}/ch-${chapterNumber}` : undefined;

  return {
    id,
    level,
    type,
    subject: rawSubject || getOfficialSubjectLabel(r27SubjectId),
    r27SubjectId,
    chapter: finalChapterDisplay,
    chapterNumber,
    r27ChapterName,
    board,
    year,
    questionText: qText,
    options,
    correctOptionIndex,
    explanation,
    ...(stem ? { stem } : {}),
    ...(subQuestions && subQuestions.length > 0 ? { subQuestions } : {}),
    ...(writtenPrompt ? { writtenPrompt } : {}),
    ...(writtenAnswer ? { writtenAnswer } : {}),
    ...(typeof writtenMarks === 'number' ? { writtenMarks } : {}),
    ...(cqGroup ? { cqGroup } : {}),
    sourceUrl,
    sourceTitle,
    verified,
    department,
    batch,
    _origin: entry.origin,
    _fromFile: entry.fileName,
    _rawSubject: rawSubject,
    _rawChapter: rawChapter,
    _markedBy: markedBy,
  };
}

function recordScore(rec: UnifiedQuestionRecord): number {
  let score = 0;
  if (rec.chapterNumber > 0) score += 20;
  if (rec._markedBy === 'override') score += 30;
  if (rec._markedBy === 'explicit') score += 10;
  if (rec.r27SubjectId && rec.r27SubjectId !== 'gk') score += 8;
  if (rec.sourceUrl) score += 6;
  if (rec.board) score += 4;
  if (rec.year > 0) score += 3;
  if (rec.explanation) score += 2;
  if (rec.correctOptionIndex >= 0) score += 5;
  return score;
}

function mergeTwoRecords(
  existing: UnifiedQuestionRecord,
  incoming: UnifiedQuestionRecord
): UnifiedQuestionRecord {
  const winner = recordScore(incoming) > recordScore(existing) ? incoming : existing;
  const loser = winner === incoming ? existing : incoming;
  return {
    ...winner,
    chapter: winner.chapter || loser.chapter,
    chapterNumber: winner.chapterNumber > 0 ? winner.chapterNumber : loser.chapterNumber,
    r27ChapterName: winner.chapterNumber > 0 ? winner.r27ChapterName : loser.r27ChapterName,
    r27SubjectId:
      winner.chapterNumber > 0
        ? winner.r27SubjectId
        : loser.chapterNumber > 0
          ? loser.r27SubjectId
          : winner.r27SubjectId && winner.r27SubjectId !== 'gk'
            ? winner.r27SubjectId
            : loser.r27SubjectId,
    board: winner.board || loser.board,
    year: winner.year > 0 ? winner.year : loser.year,
    explanation: winner.explanation || loser.explanation,
    ...(winner.stem || loser.stem ? { stem: winner.stem || loser.stem } : {}),
    ...(winner.subQuestions?.length || loser.subQuestions?.length
      ? { subQuestions: winner.subQuestions?.length ? winner.subQuestions : loser.subQuestions }
      : {}),
    ...(winner.writtenPrompt || loser.writtenPrompt
      ? { writtenPrompt: winner.writtenPrompt || loser.writtenPrompt }
      : {}),
    ...(winner.writtenAnswer || loser.writtenAnswer
      ? { writtenAnswer: winner.writtenAnswer || loser.writtenAnswer }
      : {}),
    ...(typeof winner.writtenMarks === 'number' || typeof loser.writtenMarks === 'number'
      ? { writtenMarks: winner.writtenMarks ?? loser.writtenMarks }
      : {}),
    ...(winner.type === 'CQ' || winner.type === 'WRITTEN'
      ? {
          cqGroup: `${
            winner.chapterNumber > 0
              ? winner.r27SubjectId
              : loser.chapterNumber > 0
                ? loser.r27SubjectId
                : winner.r27SubjectId
          }/ch-${winner.chapterNumber > 0 ? winner.chapterNumber : loser.chapterNumber}`,
        }
      : {}),
    sourceUrl: winner.sourceUrl || loser.sourceUrl,
    sourceTitle: winner.sourceTitle || loser.sourceTitle,
    verified: winner.verified || loser.verified,
    correctOptionIndex:
      winner.correctOptionIndex >= 0 ? winner.correctOptionIndex : loser.correctOptionIndex,
    _rawSubject: winner._rawSubject || loser._rawSubject,
    _rawChapter: winner._rawChapter || loser._rawChapter,
    _markedBy: winner.chapterNumber > 0 ? winner._markedBy : loser._markedBy,
  };
}

export async function readFilesIntoRawEntries(
  files: File[],
  onProgress?: (msg: string) => void
): Promise<{ entries: RawExtractedEntry[]; summaries: LoadedFileSummary[] }> {
  const entries: RawExtractedEntry[] = [];
  const summaries: LoadedFileSummary[] = [];

  for (const file of files) {
    const lowName = file.name.toLowerCase();
    if (lowName.endsWith('.zip')) {
      onProgress?.(`Reading ZIP archive: ${file.name}...`);
      const buf = await file.arrayBuffer();
      const zip = await JSZip.loadAsync(buf);
      const allPaths = Object.keys(zip.files).filter(
        (p) => !zip.files[p].dir && p.toLowerCase().endsWith('.json') && !p.endsWith('manifest.json')
      );
      const cPaths = allPaths.filter((p) => /(?:^|\/)c\/[^/]+\/[^/]+\/[^/]+\.json$/i.test(p));
      const bPaths = allPaths.filter((p) => /(?:^|\/)b\/[^/]+\/[^/]+\/[^/]+\.json$/i.test(p));
      const iPaths = allPaths.filter((p) => /(?:^|\/)i\/[^/]+\/[^/]+\.json$/i.test(p));
      const otherPaths = allPaths.filter(
        (p) => !cPaths.includes(p) && !bPaths.includes(p) && !iPaths.includes(p)
      );

      // Prefer c/ chunks as primary (avoids triple-counting b/ and i/ overlap), plus any board/institute metadata
      const targetPaths = cPaths.length > 0 ? cPaths : [...bPaths, ...iPaths, ...otherPaths];
      let fileCount = 0;

      // Read board/year metadata map from b/ and i/ when c/ chunks exist (fast ID lookup)
      const idMeta = new Map<string, { board?: string; year?: number; level?: string }>();
      if (cPaths.length > 0 && (bPaths.length > 0 || iPaths.length > 0)) {
        onProgress?.(`Indexing board/institute tags from ${file.name}...`);
        for (const p of [...bPaths, ...iPaths]) {
          try {
            const bm = p.match(/(?:^|\/)b\/([^/]+)\/([^/]+)\/(\d{4})\.json$/i);
            const im = p.match(/(?:^|\/)i\/([^/]+)\/(\d{4})\.json$/i);
            const arr = JSON.parse(await zip.file(p)!.async('string'));
            if (!Array.isArray(arr)) continue;
            for (const item of arr) {
              if (!item || typeof item !== 'object' || !item.id) continue;
              const prev = idMeta.get(String(item.id)) ?? {};
              if (bm) {
                idMeta.set(String(item.id), {
                  ...prev,
                  level: prev.level || bm[1],
                  board: prev.board || bm[2],
                  year: prev.year || Number(bm[3]),
                });
              } else if (im) {
                idMeta.set(String(item.id), {
                  ...prev,
                  board: prev.board || im[1],
                  year: prev.year || Number(im[2]),
                });
              }
            }
          } catch {
            // skip malformed chunk
          }
        }
      }

      for (const p of targetPaths) {
        try {
          const text = await zip.file(p)!.async('string');
          const parsed = JSON.parse(text);
          const arr = Array.isArray(parsed)
            ? parsed
            : parsed && Array.isArray(parsed.questions)
              ? parsed.questions
              : [];
          const cm = p.match(/(?:^|\/)c\/([^/]+)\/([^/]+)\/(\d+)\.json$/i);
          const bm = p.match(/(?:^|\/)b\/([^/]+)\/([^/]+)\/(\d{4})\.json$/i);
          const im = p.match(/(?:^|\/)i\/([^/]+)\/(\d{4})\.json$/i);

          for (const item of arr) {
            if (!item || typeof item !== 'object') continue;
            const rec = item as Record<string, unknown>;
            const meta = rec.id ? idMeta.get(String(rec.id)) : undefined;
            entries.push({
              raw: rec,
              origin: 'zip',
              fileName: file.name,
              hintLevel: cm?.[1] ?? bm?.[1] ?? meta?.level,
              hintSubjectId: cm?.[2],
              hintChapterNum: cm ? Number(cm[3]) : undefined,
              hintBoard: bm?.[2] ?? im?.[1] ?? meta?.board,
              hintYear: bm ? Number(bm[3]) : im ? Number(im[2]) : meta?.year,
            });
            fileCount++;
          }
        } catch {
          // skip unreadable chunk
        }
      }

      const cqInZip = 0;
      summaries.push({
        name: file.name,
        kind: 'zip',
        sizeBytes: file.size,
        extractedCount: fileCount,
        mcqCount: fileCount - cqInZip,
        cqCount: cqInZip,
        chunksRead: targetPaths.length,
      });
    } else if (lowName.endsWith('.json')) {
      onProgress?.(`Reading JSON file: ${file.name}...`);
      const text = await file.text();
      const parsed = JSON.parse(text);
      const arr = Array.isArray(parsed)
        ? parsed
        : parsed && Array.isArray(parsed.questions)
          ? parsed.questions
          : [];
      let fileCount = 0;
      let fileMcq = 0;
      let fileCq = 0;
      for (const item of arr) {
        if (!item || typeof item !== 'object') continue;
        const recObj = item as Record<string, unknown>;
        const t = String(recObj.type ?? '').trim().toUpperCase();
        if (t === 'CQ' || t === 'WRITTEN' || (!t && (recObj.stem || recObj.writtenPrompt) && !Array.isArray(recObj.options))) {
          fileCq++;
        } else {
          fileMcq++;
        }
        entries.push({
          raw: recObj,
          origin: 'json',
          fileName: file.name,
        });
        fileCount++;
      }
      summaries.push({
        name: file.name,
        kind: 'json',
        sizeBytes: file.size,
        extractedCount: fileCount,
        mcqCount: fileMcq,
        cqCount: fileCq,
        chunksRead: 1,
      });
    }
  }

  return { entries, summaries };
}

export function summarizeMergedRecords(
  records: UnifiedQuestionRecord[],
  files: LoadedFileSummary[],
  rawTotal: number,
  duplicatesRemoved: number,
  upgradedOnMerge: number,
  invalidSkipped: number
): MergeResultSummary {
  const byMarkedBy: Record<UnifiedQuestionRecord['_markedBy'], number> = {
    override: 0,
    explicit: 0,
    syllabus: 0,
    gk_auto: 0,
    zip: 0,
    unmarked: 0,
  };
  const subjectStats = new Map<string, SubjectMergeStat>();
  const unmarkedMap = new Map<string, UnmarkedTopicGroup>();
  const cqSubMap = new Map<
    string,
    { subjectId: string; label: string; total: number; chapters: Map<number, { name: string; total: number }> }
  >();

  let markedTotal = 0;
  let unmarkedTotal = 0;
  let mcqCount = 0;
  let cqCount = 0;
  let writtenCount = 0;

  for (const rec of records) {
    byMarkedBy[rec._markedBy] += 1;
    const isCq = rec.type === 'CQ' || rec.type === 'WRITTEN';
    if (rec.type === 'CQ') cqCount++;
    else if (rec.type === 'WRITTEN') writtenCount++;
    else mcqCount++;

    const isMarked = rec.chapterNumber > 0;
    if (isMarked) markedTotal++;
    else unmarkedTotal++;

    const sKey = rec.r27SubjectId || 'gk';
    const existingSub = subjectStats.get(sKey);
    if (existingSub) {
      existingSub.total++;
      if (isCq) existingSub.cqCount++;
      else existingSub.mcqCount++;
      if (isMarked) existingSub.marked++;
      else existingSub.unmarked++;
    } else {
      subjectStats.set(sKey, {
        subjectId: sKey,
        label: getOfficialSubjectLabel(sKey),
        total: 1,
        mcqCount: isCq ? 0 : 1,
        cqCount: isCq ? 1 : 0,
        marked: isMarked ? 1 : 0,
        unmarked: isMarked ? 0 : 1,
      });
    }

    if (isCq) {
      let cs = cqSubMap.get(sKey);
      if (!cs) {
        cs = {
          subjectId: sKey,
          label: getOfficialSubjectLabel(sKey),
          total: 0,
          chapters: new Map(),
        };
        cqSubMap.set(sKey, cs);
      }
      cs.total++;
      const chEntry = cs.chapters.get(rec.chapterNumber);
      if (chEntry) chEntry.total++;
      else {
        cs.chapters.set(rec.chapterNumber, {
          name: rec.r27ChapterName || (rec.chapterNumber > 0 ? `অধ্যায় ${rec.chapterNumber}` : 'সাধারণ / Mixed'),
          total: 1,
        });
      }
    }

    if (!isMarked) {
      const tKey = makeTopicOverrideKey(rec._rawSubject, rec._rawChapter);
      const ex = unmarkedMap.get(tKey);
      if (ex) {
        ex.count++;
      } else {
        unmarkedMap.set(tKey, {
          topicKey: tKey,
          rawChapter: rec._rawChapter || '(খালি / Empty Chapter)',
          rawSubject: rec._rawSubject || rec.subject || '(Unknown)',
          count: 1,
          sampleQuestion: rec.questionText.slice(0, 120),
        });
      }
    }
  }

  const cqBySubject: CqSubjectSummary[] = Array.from(cqSubMap.values())
    .map((s) => ({
      subjectId: s.subjectId,
      label: s.label,
      total: s.total,
      chapters: Array.from(s.chapters.entries())
        .map(([chapterNum, info]) => ({ chapterNum, name: info.name, total: info.total }))
        .sort((a, b) => a.chapterNum - b.chapterNum),
    }))
    .sort((a, b) => b.total - a.total);

  return {
    files,
    rawTotal,
    uniqueTotal: records.length,
    mcqCount,
    cqCount,
    writtenCount,
    duplicatesRemoved,
    upgradedOnMerge,
    invalidSkipped,
    markedTotal,
    unmarkedTotal,
    byMarkedBy,
    bySubject: Array.from(subjectStats.values()).sort((a, b) => b.total - a.total),
    cqBySubject,
    unmarkedGroups: Array.from(unmarkedMap.values()).sort((a, b) => b.count - a.count),
    records,
  };
}

export function mergeAndMarkEntries(
  entries: RawExtractedEntry[],
  files: LoadedFileSummary[],
  overrides: Record<string, TopicOverride>
): MergeResultSummary {
  return mergeIncrementalEntries([], entries, null, files, overrides);
}

/**
 * Incrementally merges new JSON/ZIP entries or newly collected server bank records
 * right on top of the existing persisted IndexedDB bank without losing prior work.
 */
export function mergeIncrementalEntries(
  existingRecords: UnifiedQuestionRecord[],
  newEntries: RawExtractedEntry[],
  prevSummary: Pick<
    MergeResultSummary,
    'files' | 'rawTotal' | 'duplicatesRemoved' | 'upgradedOnMerge' | 'invalidSkipped'
  > | null,
  newFiles: LoadedFileSummary[],
  overrides: Record<string, TopicOverride>
): MergeResultSummary {
  const deduped = new Map<string, UnifiedQuestionRecord>();
  for (let i = 0; i < existingRecords.length; i++) {
    const rec = existingRecords[i];
    deduped.set(rec.id, rec);
  }

  let duplicatesRemoved = prevSummary?.duplicatesRemoved ?? 0;
  let upgradedOnMerge = prevSummary?.upgradedOnMerge ?? 0;
  let invalidSkipped = prevSummary?.invalidSkipped ?? 0;

  const perFileStats = new Map<
    string,
    { addedUnique: number; addedMcq: number; addedCq: number; duplicatesInEntry: number; upgradedInEntry: number }
  >();
  for (const f of newFiles) {
    perFileStats.set(f.name, {
      addedUnique: 0,
      addedMcq: 0,
      addedCq: 0,
      duplicatesInEntry: 0,
      upgradedInEntry: 0,
    });
  }
  const singleFileFallback = newFiles.length === 1 ? newFiles[0].name : null;

  for (const entry of newEntries) {
    const rec = classifyEntry(entry, overrides);
    if (!rec) {
      invalidSkipped++;
      continue;
    }
    const statKey = perFileStats.has(entry.fileName)
      ? entry.fileName
      : singleFileFallback;
    const fStat = statKey ? perFileStats.get(statKey) : undefined;

    const existing = deduped.get(rec.id);
    if (existing) {
      duplicatesRemoved++;
      if (fStat) fStat.duplicatesInEntry++;
      const merged = mergeTwoRecords(existing, rec);
      if (
        (existing.chapterNumber === 0 && merged.chapterNumber > 0) ||
        (!existing.sourceUrl && merged.sourceUrl) ||
        (!existing.board && merged.board)
      ) {
        upgradedOnMerge++;
        if (fStat) fStat.upgradedInEntry++;
      }
      deduped.set(rec.id, merged);
    } else {
      deduped.set(rec.id, rec);
      if (fStat) {
        fStat.addedUnique++;
        if (rec.type === 'CQ' || rec.type === 'WRITTEN') {
          fStat.addedCq++;
        } else {
          fStat.addedMcq++;
        }
      }
    }
  }

  const nowIso = new Date().toISOString();
  const enrichedNewFiles: LoadedFileSummary[] = newFiles.map((f) => {
    const s = perFileStats.get(f.name);
    return {
      ...f,
      addedUnique: s?.addedUnique ?? 0,
      addedMcq: s?.addedMcq ?? 0,
      addedCq: s?.addedCq ?? 0,
      duplicatesInEntry: s?.duplicatesInEntry ?? 0,
      upgradedInEntry: s?.upgradedInEntry ?? 0,
      importedAt: nowIso,
    };
  });

  const allFiles = [...(prevSummary?.files ?? []), ...enrichedNewFiles];
  const rawTotal = (prevSummary?.rawTotal ?? existingRecords.length) + newEntries.length;
  return summarizeMergedRecords(
    Array.from(deduped.values()),
    allFiles,
    rawTotal,
    duplicatesRemoved,
    upgradedOnMerge,
    invalidSkipped
  );
}

export function reapplyOverridesToRecords(
  records: UnifiedQuestionRecord[],
  overrides: Record<string, TopicOverride>
): UnifiedQuestionRecord[] {
  return records.map((rec) => {
    if (!rec._rawChapter) return rec;
    const ovKey = makeTopicOverrideKey(rec._rawSubject, rec._rawChapter);
    const ov = overrides[ovKey];
    if (ov && SUBJECT_BY_ID.has(ov.subjectId) && ov.chapterNum >= 1) {
      const chName = getOfficialChapterNameById(ov.subjectId, ov.chapterNum);
      return {
        ...rec,
        r27SubjectId: ov.subjectId,
        chapterNumber: ov.chapterNum,
        r27ChapterName: chName,
        ...(rec.type === 'CQ' || rec.type === 'WRITTEN'
          ? { cqGroup: `${ov.subjectId}/ch-${ov.chapterNum}` }
          : {}),
        _markedBy: 'override',
      };
    }
    return rec;
  });
}

export function serializeMergedJson(
  records: UnifiedQuestionRecord[],
  mode: 'all' | 'mcq' | 'unmarked' | boolean = 'all'
): Blob {
  const effectiveMode = typeof mode === 'boolean' ? (mode ? 'unmarked' : 'all') : mode;
  const filtered =
    effectiveMode === 'unmarked'
      ? records.filter((r) => r.chapterNumber === 0)
      : effectiveMode === 'mcq'
        ? records.filter((r) => r.type === 'MCQ')
        : records;

  const list = filtered.map(
    ({ _origin: _o, _fromFile: _f, _rawSubject: _rs, _rawChapter: _rc, _markedBy: _m, ...clean }) => clean
  );
  // Keep compact JSON for large banks (25k+) so Chrome exports 200k+ items quickly without OOM
  const payload = list.length > 25000 ? JSON.stringify(list) : JSON.stringify(list, null, 2);
  return new Blob([payload], { type: 'application/json;charset=utf-8' });
}

/**
 * Exports all CQ & Written questions neatly organized by Subject -> Chapter
 * while keeping CQs untouched in the main combined JSON export as well.
 */
export function serializeCqOrganizedJson(records: UnifiedQuestionRecord[]): Blob {
  const cqRecords = records.filter((r) => r.type === 'CQ' || r.type === 'WRITTEN');
  const subjects: Record<
    string,
    {
      label: string;
      total: number;
      chapters: Record<string, { name: string; total: number; questions: Array<Record<string, unknown>> }>;
    }
  > = {};

  for (const r of cqRecords) {
    const sKey = r.r27SubjectId || 'gk';
    if (!subjects[sKey]) {
      subjects[sKey] = {
        label: getOfficialSubjectLabel(sKey),
        total: 0,
        chapters: {},
      };
    }
    const cKey = String(r.chapterNumber || 0);
    if (!subjects[sKey].chapters[cKey]) {
      subjects[sKey].chapters[cKey] = {
        name: r.r27ChapterName || (r.chapterNumber > 0 ? `অধ্যায় ${r.chapterNumber}` : 'সাধারণ / Mixed'),
        total: 0,
        questions: [],
      };
    }
    const {
      _origin: _o,
      _fromFile: _f,
      _rawSubject: _rs,
      _rawChapter: _rc,
      _markedBy: _m,
      ...clean
    } = r;
    subjects[sKey].total++;
    subjects[sKey].chapters[cKey].total++;
    subjects[sKey].chapters[cKey].questions.push(clean);
  }

  // Sort chapters numerically within every subject for clean Subject -> Chapter output
  const sortedSubjects: typeof subjects = {};
  for (const [sKey, sData] of Object.entries(subjects).sort((a, b) => b[1].total - a[1].total)) {
    const orderedChapters: typeof sData.chapters = {};
    for (const [cKey, cData] of Object.entries(sData.chapters).sort(
      (a, b) => Number(a[0]) - Number(b[0])
    )) {
      orderedChapters[cKey] = cData;
    }
    sortedSubjects[sKey] = {
      ...sData,
      chapters: orderedChapters,
    };
  }

  const output = {
    generatedAt: new Date().toISOString(),
    totalCq: cqRecords.length,
    summary: Object.entries(sortedSubjects)
      .map(([subjectId, data]) => ({
        subjectId,
        label: data.label,
        total: data.total,
        chapters: Object.entries(data.chapters).map(([cKey, cData]) => ({
          chapterNum: Number(cKey),
          name: cData.name,
          total: cData.total,
        })),
      })),
    subjects: sortedSubjects,
  };

  const payload =
    cqRecords.length > 5000 ? JSON.stringify(output) : JSON.stringify(output, null, 2);
  return new Blob([payload], { type: 'application/json;charset=utf-8' });
}

function toExamCategory(level: string): ExamCategory {
  if (
    level === 'SSC' ||
    level === 'HSC' ||
    level === 'Medical' ||
    level === 'Engineering' ||
    level === 'DU' ||
    level === 'RU_CU' ||
    level === 'Agri' ||
    level === 'GST'
  ) {
    return level;
  }
  return 'HSC';
}

function toQuestionType(t: string): QuestionType {
  if (t === 'CQ') return 'CQ';
  if (t === 'WRITTEN' || t === 'Written') return 'Written';
  return 'MCQ';
}

/**
 * Single-pass conversion of merged records -> QuestionItem[] & QuestionStats
 * so Practice & Bank displays 250k+ questions instantly in memory.
 */
export function convertMergedRecordsToQuestionItemsAndStats(
  records: UnifiedQuestionRecord[]
): { items: QuestionItem[]; stats: QuestionStats } {
  const byBatch: Record<BatchLevel, number> = { HSC: 0, SSC: 0 };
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

  const subjectMap = new Map<string, number>();
  const chapterMap = new Map<string, { subject: string; chapter: string; total: number }>();
  const parentMap = new Map<string, { subject: string; chapterNum: number; total: number }>();
  const boardMap = new Map<string, number>();

  let mcqCount = 0;
  let cqCount = 0;
  let writtenCount = 0;
  const nowIso = new Date().toISOString();
  const items: QuestionItem[] = new Array(records.length);

  const inferDept = (subjectId: string, rawDept: string): Department => {
    if (
      rawDept === 'Science' ||
      rawDept === 'Arts' ||
      rawDept === 'Commerce' ||
      rawDept === 'Common'
    ) {
      return rawDept;
    }
    if (/^(?:s)?(?:phy|che|bio|hm|gm)/i.test(subjectId)) return 'Science';
    if (/^ar-/i.test(subjectId)) return 'Arts';
    if (/^cm-/i.test(subjectId)) return 'Commerce';
    return 'Common';
  };

  const inferLevelFromBoard = (baseLevel: ExamCategory, board: string): ExamCategory => {
    if (baseLevel !== 'HSC') return baseLevel;
    const b = board.toLowerCase();
    if (!b) return baseLevel;
    if (/(buet|cuet|kuet|ruet|ckruet|butex|iut|mist)/.test(b)) return 'Engineering';
    if (/(medical|mbbs|dental|bds|afmc|\bmat\b|\bdat\b|med-central)/.test(b)) return 'Medical';
    if (/(\bdu\b|ঢা\.?\s*বি|dhaka\s*uni)/.test(b)) return 'DU';
    if (/(\bru\b|\bcu\b|\bju\b|রাবি|চবি|জাবি)/.test(b)) return 'RU_CU';
    if (/(agri|\bbau\b|\bsau\b|কৃষি)/.test(b)) return 'Agri';
    if (/(gst|গুচ্ছ|sust|nstu|jnu)/.test(b)) return 'GST';
    return baseLevel;
  };

  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    const baseLevel = toExamCategory(r.level);
    const level = inferLevelFromBoard(baseLevel, r.board);
    const batch: BatchLevel = r.batch === 'SSC' || level === 'SSC' ? 'SSC' : 'HSC';
    const department = inferDept(r.r27SubjectId || 'gk', r.department);
    const qType = toQuestionType(r.type);
    const subjectLabel = getOfficialSubjectLabel(r.r27SubjectId || 'gk');

    byBatch[batch]++;
    byDepartment[department]++;
    byCategory[level]++;
    bySource.raw_parse++;
    if (qType === 'CQ') cqCount++;
    else if (qType === 'Written') writtenCount++;
    else mcqCount++;

    subjectMap.set(subjectLabel, (subjectMap.get(subjectLabel) ?? 0) + 1);
    if (r.chapter) {
      const ck = `${subjectLabel}|||${r.chapter}`;
      const ce = chapterMap.get(ck);
      if (ce) ce.total++;
      else chapterMap.set(ck, { subject: subjectLabel, chapter: r.chapter, total: 1 });
    }
    const pk = `${subjectLabel}|||${r.chapterNumber}`;
    const pe = parentMap.get(pk);
    if (pe) pe.total++;
    else parentMap.set(pk, { subject: subjectLabel, chapterNum: r.chapterNumber, total: 1 });

    if (r.board) {
      boardMap.set(r.board, (boardMap.get(r.board) ?? 0) + 1);
    }

    items[i] = {
      id: r.id,
      batch,
      department,
      level,
      type: qType,
      subject: subjectLabel,
      chapter: r.chapterNumber > 0 && r.r27ChapterName ? `${r.chapterNumber}. ${r.r27ChapterName}` : r.chapter,
      board: r.board,
      year: r.year,
      questionText: r.questionText,
      options: r.options,
      correctOptionIndex: r.correctOptionIndex,
      explanation: r.explanation,
      ...(r.stem ? { stem: r.stem } : {}),
      ...(r.subQuestions ? { subQuestions: r.subQuestions } : {}),
      ...(r.writtenPrompt ? { writtenPrompt: r.writtenPrompt } : {}),
      ...(r.writtenAnswer ? { writtenAnswer: r.writtenAnswer } : {}),
      ...(typeof r.writtenMarks === 'number' ? { writtenMarks: r.writtenMarks } : {}),
      sourceType: 'raw_parse',
      sourceUrl: r.sourceUrl,
      sourceTitle: r.sourceTitle,
      verified: r.verified,
      createdAt: nowIso,
    };
  }

  const stats: QuestionStats = {
    total: records.length,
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
    byParentChapter: Array.from(parentMap.values()),
    byBoard: Array.from(boardMap.entries())
      .map(([board, count]) => ({ board, count }))
      .sort((a, b) => b.count - a.count),
    bySource,
  };

  return { items, stats };
}

export type { RawExtractedEntry };
