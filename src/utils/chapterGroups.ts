import {
  getOfficialChapterNames,
  resolveQuestionSyllabus,
  resolveSyllabusMatch,
  type SyllabusMatch,
} from './syllabusMatcher';

export { getOfficialChapterNames, resolveQuestionSyllabus, resolveSyllabusMatch };
export type { SyllabusMatch };

const BN_TO_EN_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

const EN_TO_BN_DIGITS: Record<string, string> = {
  '0': '০',
  '1': '১',
  '2': '২',
  '3': '৩',
  '4': '৪',
  '5': '৫',
  '6': '৬',
  '7': '৭',
  '8': '৮',
  '9': '৯',
};

export function toAsciiDigits(input: string): string {
  return input.replace(/[০-৯]/g, (d) => BN_TO_EN_DIGITS[d] ?? d);
}

export function toBanglaDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => EN_TO_BN_DIGITS[d] ?? d);
}

/**
 * Extracts the parent chapter integer (1–25) from chapter/sub-topic labels.
 * Checks explicit numbering first (e.g. "৩.৩", "3.1", "অধ্যায় ৩"), then resolves
 * unnumbered topics against the 57 official RESTART 27 syllabus subjects.
 */
export function extractParentChapterNumber(
  chapterRaw: unknown,
  subjectRaw?: string,
  levelRaw?: string
): number {
  if (typeof chapterRaw === 'number' && Number.isInteger(chapterRaw)) {
    return chapterRaw >= 1 && chapterRaw <= 30 ? chapterRaw : 0;
  }
  const s = toAsciiDigits(String(chapterRaw ?? '')).trim();
  if (!s) return 0;

  const direct = s.match(/^\d{1,2}$/);
  if (direct) {
    const n = Number(direct[0]);
    return n >= 1 && n <= 30 ? n : 0;
  }

  const dotted = s.match(/^(\d{1,2})\.\d+/);
  if (dotted) {
    const n = Number(dotted[1]);
    if (n >= 1 && n <= 30) return n;
  }

  const labelled = s.match(/(?:chapter|অধ্যায়|অধ্যায়|unit|পাঠ|অনুশীলনী|exercise)\s*[-:.]?\s*(\d{1,2})/i);
  if (labelled) {
    const n = Number(labelled[1]);
    if (n >= 1 && n <= 30) return n;
  }

  const leading = s.match(/^(\d{1,2})\s*[-–—.):।]/);
  if (leading) {
    const n = Number(leading[1]);
    if (n >= 1 && n <= 30) return n;
  }

  const match = resolveSyllabusMatch(s, subjectRaw, levelRaw);
  return match ? match.chapterNum : 0;
}

export function inferParentChapterFromQuestion(q: {
  chapter?: unknown;
  subject?: string;
  batch?: string;
  level?: string;
  questionText?: string;
  stem?: string;
  writtenPrompt?: string;
  options?: unknown;
}): number {
  const levelRaw = q.batch ?? q.level;
  const fromChapter = extractParentChapterNumber(q.chapter, q.subject, levelRaw);
  if (fromChapter > 0) return fromChapter;
  const qText = q.questionText ?? q.stem ?? q.writtenPrompt ?? '';
  const match = resolveQuestionSyllabus(qText, q.options, q.chapter, q.subject, levelRaw);
  return match ? match.chapterNum : 0;
}

export function formatParentChapterLabel(
  num: number,
  subjectRaw?: string,
  levelRaw?: string
): string {
  const base = `অধ্যায় ${toBanglaDigits(num)}`;
  const officialNames = getOfficialChapterNames(subjectRaw, num, levelRaw);
  if (officialNames.length > 0) {
    const joined = officialNames.slice(0, 2).join(' / ');
    return `${base} — ${joined}`;
  }
  return `${base} (Chapter ${num})`;
}

const TEXTBOOK_PATTERN =
  /(স্যার|sir\b|ম্যাডাম|বই|পাঠ্যবই|প্রকাশনী|ইসহাক|তপন|প্রামাণিক|আজিবুর|হাজারী|নাগ|কবির|সঞ্জিত|সেলিম|মাহবুব|গুহ|অক্ষরপত্র|পাঞ্জেরী|লেকচার|রয়্যাল|রয়্যাল|গাইড|হানি\s*নাটস|অনুশীলনী|টেস্ট\s*পেপার)/i;

export function isTextbookAuthorTag(boardRaw: string): boolean {
  const b = (boardRaw ?? '').trim();
  if (!b) return false;
  return TEXTBOOK_PATTERN.test(b);
}
