import JSZip from 'jszip';
import { extractParentChapterNumber, resolveQuestionSyllabus } from './chapterGroups';
import { getCandidateSubjectIds } from './syllabusMatcher';

export interface R27ChunkQuestion {
  id: string;
  q: string;
  o: string[];
  a: number;
  e: string;
  s: string;
  c: number;
  y: number;
  v: number;
}

export interface R27Manifest {
  v: number;
  total: number;
  c: Record<string, number>;
  b: Record<string, Record<string, number>>;
  i: Record<string, Record<string, number>>;
}

export interface R27BuildReport {
  totalInFile: number;
  accepted: number;
  skippedUnpermitted: number;
  skippedNonMcq: number;
  skippedDuplicate: number;
  skippedInvalid: number;
  chapterFiles: number;
  boardFiles: number;
  instituteFiles: number;
  allowedPrefixes: string[];
  filename: string;
}

const BN_DIGITS: Record<string, string> = {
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

function toAsciiDigits(input: string): string {
  return input.replace(/[০-৯]/g, (d) => BN_DIGITS[d] ?? d);
}

function canonicalText(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/^(?:প্রশ্ন\s*[:\-]?\s*)?[০-৯\d]+[।.)\]:\-]+\s*/u, '')
    .replace(/[.,।?!;:'"“”‘’()[\]{}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function hashId(question: string, options: string[]): string {
  const input = `${canonicalText(question)}|${options
    .map((o) => canonicalText(o))
    .sort()
    .join('|')}`;
  // Dual 32-bit FNV-1a hashes to produce a deterministic 10-hex-char id ("q" + 10 hex)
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

function mapLevelPath(levelRaw: string): 'hsc' | 'ssc' | 'adm' {
  const l = levelRaw.trim().toLowerCase();
  if (l === 'ssc') return 'ssc';
  if (
    l === 'adm' ||
    l === 'du' ||
    l === 'ru_cu' ||
    l === 'medical' ||
    l === 'engineering' ||
    l === 'agri' ||
    l === 'gst'
  ) {
    return 'adm';
  }
  return 'hsc';
}

function mapSubjectId(
  subjectRaw: string,
  levelPath: 'hsc' | 'ssc' | 'adm',
  chapterRaw?: unknown,
  questionText?: string,
  options?: string[]
): { subjectId: string; chapterNum: number } {
  const s = toAsciiDigits(subjectRaw).toLowerCase();
  const syllabusLevel = levelPath === 'ssc' ? 'ssc' : 'hsc';
  const match = resolveQuestionSyllabus(
    questionText,
    options,
    chapterRaw,
    subjectRaw,
    syllabusLevel
  );
  const explicitNum = extractParentChapterNumber(chapterRaw, subjectRaw, syllabusLevel);

  // Exact official match gives both exact RestartX27 ID (e.g. che1, hm1, ar-4, cm-7, sphy) and chapter number
  if (match && (!match.crossSubject || getCandidateSubjectIds(subjectRaw, syllabusLevel).length === 0)) {
    return {
      subjectId: match.subjectId,
      chapterNum: explicitNum > 0 ? explicitNum : match.chapterNum,
    };
  }

  // Fallback to subject-level exact RestartX27 IDs
  const candidates = getCandidateSubjectIds(subjectRaw, syllabusLevel);
  if (candidates.length > 0) {
    return {
      subjectId: candidates[0],
      chapterNum: explicitNum > 0 ? explicitNum : (match?.chapterNum ?? 0),
    };
  }

  if (/(general\s*knowledge|সাধারণ\s*জ্ঞান|\bgk\b)/.test(s)) {
    return {
      subjectId: match?.subjectId ?? 'gk',
      chapterNum: explicitNum > 0 ? explicitNum : (match?.chapterNum ?? 0),
    };
  }

  const slug = s.replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 16);
  return {
    subjectId: match?.subjectId ?? (slug || 'gk'),
    chapterNum: explicitNum > 0 ? explicitNum : (match?.chapterNum ?? 0),
  };
}

function mapBoardId(boardRaw: string): string | null {
  const b = toAsciiDigits(boardRaw).toLowerCase().trim();
  if (!b) return null;
  if (/(dhaka|\bdb\b|ঢা\.?\s*বো|ঢাকা)/.test(b)) return 'dhaka';
  if (/(rajshahi|\brb\b|রা\.?\s*বো|রাজশাহী)/.test(b)) return 'rajshahi';
  if (/(cumilla|comilla|\bcb\b|কু\.?\s*বো|কুমিল্লা)/.test(b)) return 'cumilla';
  if (/(jashore|jessore|\bjb\b|য\.?\s*বো|যশোর)/.test(b)) return 'jashore';
  if (/(chattogram|chittagong|\bctg\.?b\b|চ\.?\s*বো|চট্টগ্রাম)/.test(b)) return 'chattogram';
  if (/(barishal|barisal|\bbb\b|ব\.?\s*বো|বরিশাল)/.test(b)) return 'barishal';
  if (/(sylhet|\bsb\b|সি\.?\s*বো|সিলেট)/.test(b)) return 'sylhet';
  if (/(dinajpur|\bdin\.?b\b|দি\.?\s*বো|দিনাজপুর)/.test(b)) return 'dinajpur';
  if (/(mymensingh|\bmb\b|ম\.?\s*বো|ময়মনসিংহ|ময়মনসিংহ)/.test(b)) return 'mymensingh';
  if (/(madrasah|মাদ্রাসা|আলিম|দাখিল)/.test(b)) return 'madrasah';
  if (/(technical|কারিগরি)/.test(b)) return 'technical';
  return null;
}

function mapInstituteId(boardRaw: string, levelRaw: string): string | null {
  const hay = `${boardRaw} ${levelRaw}`.toLowerCase();
  if (/(buet)/.test(hay)) return 'buet';
  if (/(cuet)/.test(hay)) return 'cuet';
  if (/(kuet)/.test(hay)) return 'kuet';
  if (/(ruet)/.test(hay)) return 'ruet';
  if (/(dental|bds|\bdat\b)/.test(hay)) return 'dental';
  if (/(medical|mbbs|\bmat\b|afmc)/.test(hay)) return 'med-central';
  if (/(agri|bau|sau|pstu|কৃষি)/.test(hay)) return 'agri-cluster';
  if (/(gst|sust|nstu|jnu|hstu|mbstu|pust|just|গুচ্ছ)/.test(hay)) return 'gst';
  if (/(\bdu\b|ঢা\.?\s*বি)/.test(hay)) return 'du';
  if (/(\bru\b|রাবি)/.test(hay)) return 'ru';
  if (/(\bcu\b|চবি)/.test(hay)) return 'cu';
  if (/(\bju\b|জাবি)/.test(hay)) return 'ju';
  return null;
}

const R27_HEADERS_CONTENT = `/*
  Access-Control-Allow-Origin: *
  Cache-Control: public, max-age=86400
/manifest.json
  Cache-Control: no-cache
`;

export async function buildR27ZipFromJson(
  rawItems: unknown[],
  allowedPrefixes: string[]
): Promise<{ blob: Blob | null; report: R27BuildReport }> {
  const normalizedPrefixes = allowedPrefixes
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  const effectivePrefixes = normalizedPrefixes.length > 0 ? normalizedPrefixes : ['own:'];

  const seenIds = new Set<string>();
  const chapterBuckets = new Map<string, R27ChunkQuestion[]>();
  const boardBuckets = new Map<string, R27ChunkQuestion[]>();
  const instituteBuckets = new Map<string, R27ChunkQuestion[]>();

  let accepted = 0;
  let skippedUnpermitted = 0;
  let skippedNonMcq = 0;
  let skippedDuplicate = 0;
  let skippedInvalid = 0;

  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object') {
      skippedInvalid += 1;
      continue;
    }
    const r = entry as Record<string, unknown>;

    const typeRaw = String(r.type ?? 'MCQ').trim().toUpperCase();
    if (typeRaw !== 'MCQ') {
      skippedNonMcq += 1;
      continue;
    }

    // Strict RESTART 27 Section 6 allowlist enforcement: only own:/permitted sources are packaged
    const sourceUrl = String(r.sourceUrl ?? r.source_url ?? '').trim();
    const srcLow = sourceUrl.toLowerCase();
    if (!srcLow || !effectivePrefixes.some((prefix) => srcLow.startsWith(prefix))) {
      skippedUnpermitted += 1;
      continue;
    }

    const qText = String(r.questionText ?? r.question ?? r.q ?? '').trim();
    const rawOpts = Array.isArray(r.options)
      ? r.options
      : Array.isArray(r.o)
        ? r.o
        : [r.option_a, r.option_b, r.option_c, r.option_d].filter(
            (v) => v !== undefined && v !== null && String(v).trim() !== ''
          );
    const options = rawOpts.map((o) => String(o ?? '').trim()).filter(Boolean);

    let answerIdx =
      typeof r.correctOptionIndex === 'number'
        ? r.correctOptionIndex
        : typeof r.a === 'number'
          ? r.a
          : -1;
    if (answerIdx < 0 && typeof r.correct_answer === 'string') {
      const ca = r.correct_answer.trim().toUpperCase();
      const map: Record<string, number> = { A: 0, B: 1, C: 2, D: 3, 'ক': 0, 'খ': 1, 'গ': 2, 'ঘ': 3 };
      if (ca in map) answerIdx = map[ca];
    }

    if (qText.length < 3 || options.length < 2 || answerIdx < 0 || answerIdx >= options.length) {
      skippedInvalid += 1;
      continue;
    }

    const id = hashId(qText, options);
    if (seenIds.has(id)) {
      skippedDuplicate += 1;
      continue;
    }
    seenIds.add(id);

    const levelRaw = String(r.level ?? r.category ?? 'HSC');
    const levelPath = mapLevelPath(levelRaw);
    const subjectNameRaw = String(r.subject ?? r.s ?? '');
    const { subjectId, chapterNum } = mapSubjectId(
      subjectNameRaw,
      levelPath,
      r.chapter ?? r.c,
      qText,
      options
    );
    const boardRaw = String(r.board ?? r.board_or_institution ?? '');
    const yearNum = Number(r.year ?? r.y ?? r.exam_year ?? 0);
    const validYear = Number.isInteger(yearNum) && yearNum >= 1990 && yearNum <= 2030 ? yearNum : 0;
    const explanation = String(r.explanation ?? r.e ?? '').trim();

    const chunkItem: R27ChunkQuestion = {
      id,
      q: qText,
      o: options.slice(0, 4),
      a: answerIdx,
      e: explanation,
      s: subjectId,
      c: chapterNum,
      y: validYear,
      v: r.verified ? 1 : 0,
    };

    const cKey = `${levelPath}/${subjectId}/${chapterNum}`;
    const cList = chapterBuckets.get(cKey);
    if (cList) cList.push(chunkItem);
    else chapterBuckets.set(cKey, [chunkItem]);

    if (validYear > 0) {
      const boardId = mapBoardId(boardRaw);
      if (boardId && (levelPath === 'hsc' || levelPath === 'ssc')) {
        const bKey = `${levelPath}/${boardId}/${validYear}`;
        const bList = boardBuckets.get(bKey);
        if (bList) bList.push(chunkItem);
        else boardBuckets.set(bKey, [chunkItem]);
      }
      const instId = mapInstituteId(boardRaw, levelRaw);
      if (instId) {
        const iKey = `${instId}/${validYear}`;
        const iList = instituteBuckets.get(iKey);
        if (iList) iList.push(chunkItem);
        else instituteBuckets.set(iKey, [chunkItem]);
      }
    }

    accepted += 1;
  }

  const filename = `r27-qbank-${Date.now()}.zip`;
  const report: R27BuildReport = {
    totalInFile: rawItems.length,
    accepted,
    skippedUnpermitted,
    skippedNonMcq,
    skippedDuplicate,
    skippedInvalid,
    chapterFiles: chapterBuckets.size,
    boardFiles: boardBuckets.size,
    instituteFiles: instituteBuckets.size,
    allowedPrefixes: effectivePrefixes,
    filename,
  };

  if (accepted === 0) {
    return { blob: null, report };
  }

  const zip = new JSZip();
  const manifest: R27Manifest = {
    v: Math.floor(Date.now() / 1000),
    total: accepted,
    c: {},
    b: {},
    i: {},
  };

  for (const [key, list] of chapterBuckets.entries()) {
    manifest.c[key] = list.length;
    zip.file(`c/${key}.json`, JSON.stringify(list));
  }
  for (const [key, list] of boardBuckets.entries()) {
    const [lvl, brd, yr] = key.split('/');
    const bKey = `${lvl}/${brd}`;
    if (!manifest.b[bKey]) manifest.b[bKey] = {};
    manifest.b[bKey][yr] = list.length;
    zip.file(`b/${key}.json`, JSON.stringify(list));
  }
  for (const [key, list] of instituteBuckets.entries()) {
    const [inst, yr] = key.split('/');
    if (!manifest.i[inst]) manifest.i[inst] = {};
    manifest.i[inst][yr] = list.length;
    zip.file(`i/${key}.json`, JSON.stringify(list));
  }

  zip.file('manifest.json', JSON.stringify(manifest));
  zip.file('_headers', R27_HEADERS_CONTENT);

  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  return { blob, report };
}
