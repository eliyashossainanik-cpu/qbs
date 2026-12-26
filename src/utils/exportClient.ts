import * as XLSX from 'xlsx';
import { SOURCE_DIRECTORY } from '../data/sourceRegistry';
import type { BatchLevel, Department, QuestionItem } from '../types/question';

export type ExportFormat = 'xlsx' | 'csv' | 'json' | 'r27' | 'sql' | 'ts';

function toSpreadsheetRow(q: QuestionItem) {
  const prompt =
    q.type === 'MCQ'
      ? (q.questionText ?? '')
      : q.type === 'CQ'
        ? (q.stem ?? '')
        : (q.writtenPrompt ?? '');

  const optA =
    q.type === 'MCQ'
      ? (q.options?.[0] ?? '')
      : q.type === 'CQ'
        ? `ক (${q.subQuestions?.[0]?.marks ?? 1}): ${q.subQuestions?.[0]?.prompt ?? ''}`
        : '';
  const optB =
    q.type === 'MCQ'
      ? (q.options?.[1] ?? '')
      : q.type === 'CQ'
        ? `খ (${q.subQuestions?.[1]?.marks ?? 2}): ${q.subQuestions?.[1]?.prompt ?? ''}`
        : '';
  const optC =
    q.type === 'MCQ'
      ? (q.options?.[2] ?? '')
      : q.type === 'CQ'
        ? `গ (${q.subQuestions?.[2]?.marks ?? 3}): ${q.subQuestions?.[2]?.prompt ?? ''}`
        : '';
  const optD =
    q.type === 'MCQ'
      ? (q.options?.[3] ?? '')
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
      ? (q.explanation ?? '')
      : q.type === 'CQ'
        ? (q.subQuestions ?? []).map((s) => `${s.label}: ${s.answer}`).join(' | ')
        : (q.writtenAnswer ?? '');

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

function buildCsvString(items: QuestionItem[]): string {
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

function buildExcelArrayBuffer(items: QuestionItem[]): ArrayBuffer {
  const wb = XLSX.utils.book_new();

  const makeSheet = (list: QuestionItem[]) => {
    const rows = list.map(toSpreadsheetRow);
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 8 },
      { wch: 11 },
      { wch: 30 },
      { wch: 7 },
      { wch: 24 },
      { wch: 12 },
      { wch: 8 },
      { wch: 24 },
      { wch: 52 },
      { wch: 24 },
      { wch: 24 },
      { wch: 24 },
      { wch: 24 },
      { wch: 24 },
      { wch: 44 },
      { wch: 20 },
      { wch: 36 },
      { wch: 14 },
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

  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

function sqlStr(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  return `'${String(val).replace(/'/g, "''")}'`;
}

function buildSqlString(items: QuestionItem[]): string {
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
      q.type === 'MCQ'
        ? (q.questionText ?? '')
        : q.type === 'CQ'
          ? (q.stem ?? '')
          : (q.writtenPrompt ?? '');
    const answerText =
      q.type === 'MCQ'
        ? (q.explanation ?? '')
        : q.type === 'Written'
          ? (q.writtenAnswer ?? '')
          : '';
    const optionsJson = q.options ? JSON.stringify(q.options) : null;
    const subJson = q.subQuestions ? JSON.stringify(q.subQuestions) : null;
    const batch = q.batch ?? (q.level === 'SSC' ? 'SSC' : 'HSC');
    const dept = q.department ?? 'Common';

    return `INSERT INTO questions (id, batch, department, category, type, subject, chapter, board_or_institution, exam_year, question_or_stem, options_json, correct_option_index, answer_or_explanation, sub_questions_json, source_url, created_at) VALUES (${sqlStr(q.id)}, ${sqlStr(batch)}, ${sqlStr(dept)}, ${sqlStr(q.level)}, ${sqlStr(q.type)}, ${sqlStr(q.subject)}, ${sqlStr(q.chapter)}, ${sqlStr(q.board)}, ${q.year}, ${sqlStr(prompt)}, ${sqlStr(optionsJson)}, ${q.correctOptionIndex ?? 'NULL'}, ${sqlStr(answerText)}, ${sqlStr(subJson)}, ${sqlStr(q.sourceUrl ?? null)}, ${sqlStr(q.createdAt)});`;
  });

  return ddl + '\n' + inserts.join('\n');
}

function buildTypeScriptString(items: QuestionItem[]): string {
  return `// BoardBank BD Question Bank (${items.length} questions)\nexport const QUESTION_BANK = ${JSON.stringify(items, null, 2)} as const;\n`;
}

function buildBlobForFormat(format: ExportFormat, items: QuestionItem[]): { blob: Blob; ext: string } {
  if (format === 'xlsx') {
    const buf = buildExcelArrayBuffer(items);
    return {
      blob: new Blob([buf], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      ext: 'xlsx',
    };
  }
  if (format === 'csv') {
    return {
      blob: new Blob([buildCsvString(items)], { type: 'text/csv;charset=utf-8' }),
      ext: 'csv',
    };
  }
  if (format === 'sql') {
    return {
      blob: new Blob([buildSqlString(items)], { type: 'application/sql;charset=utf-8' }),
      ext: 'sql',
    };
  }
  if (format === 'ts') {
    return {
      blob: new Blob([buildTypeScriptString(items)], { type: 'text/typescript;charset=utf-8' }),
      ext: 'ts',
    };
  }
  return {
    blob: new Blob([JSON.stringify(items, null, 2)], { type: 'application/json;charset=utf-8' }),
    ext: 'json',
  };
}

export async function exportQuestionsDownload(
  format: ExportFormat,
  options?: {
    questions?: QuestionItem[];
    filenameBase?: string;
    queryParams?: string;
    useServer?: boolean;
  }
): Promise<void> {
  let blob: Blob;
  const ext = format === 'r27' ? 'json' : format;

  if (options?.useServer || !options?.questions) {
    const qs = new URLSearchParams(options?.queryParams || '');
    qs.set('format', format);
    const res = await fetch(`/api/export?${qs.toString()}`, { credentials: 'include' });
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || ct.includes('text/html')) {
      throw new Error(
        'Could not export from server (session check blocked). Try refreshing the preview tab and clicking Download again.'
      );
    }
    blob = await res.blob();
  } else {
    blob = buildBlobForFormat(format, options.questions).blob;
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${options?.filenameBase || 'boardbank-qbank'}.${ext}`;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 1500);
}
