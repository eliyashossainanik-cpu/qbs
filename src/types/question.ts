export type ExamCategory =
  | 'SSC'
  | 'HSC'
  | 'Medical'
  | 'Engineering'
  | 'DU'
  | 'RU_CU'
  | 'Agri'
  | 'GST';

export type BatchLevel = 'HSC' | 'SSC';
export type Department = 'Science' | 'Arts' | 'Commerce' | 'Common';

export type QuestionType = 'MCQ' | 'CQ' | 'Written';
export type SourceType = 'seed' | 'url_scrape' | 'web_harvest' | 'raw_parse' | 'image_ocr';

export interface CQSubQuestion {
  label: 'ক' | 'খ' | 'গ' | 'ঘ';
  marks: number;
  prompt: string;
  answer: string;
}

export interface QuestionItem {
  id: string;
  batch?: BatchLevel;
  department?: Department;
  level: ExamCategory;
  type: QuestionType;
  subject: string;
  chapter: string;
  board: string; // Board name or University/Unit name (e.g., "Dhaka Board", "BUET", "DU Ka Unit", "MBBS")
  year: number;
  // MCQ fields
  questionText?: string;
  options?: string[];
  correctOptionIndex?: number;
  explanation?: string;
  // CQ fields
  stem?: string;
  subQuestions?: CQSubQuestion[];
  // Written (Admission) fields
  writtenPrompt?: string;
  writtenAnswer?: string;
  writtenMarks?: number;
  // Provenance
  sourceType: SourceType;
  sourceUrl?: string;
  sourceTitle?: string;
  verified: boolean;
  createdAt: string;
}

export interface QuestionStats {
  total: number;
  byBatch: Record<BatchLevel, number>;
  byDepartment: Record<Department, number>;
  byCategory: Record<ExamCategory, number>;
  mcqCount: number;
  cqCount: number;
  writtenCount: number;
  bySubject: Array<{ subject: string; total: number }>;
  byChapter: Array<{ chapter: string; subject: string; total: number }>;
  byParentChapter?: Array<{ subject: string; chapterNum: number; total: number }>;
  byBoard: Array<{ board: string; count: number }>;
  bySource: Record<SourceType, number>;
}

export interface CoverageYearRow {
  year: number;
  BUET: number;
  OtherEng: number;
  Medical: number;
  HSC: number;
  DU: number;
  SSC: number;
  OtherUni: number;
  total: number;
}

export interface TrackSubjectStat {
  subject: string;
  total: number;
  mcq: number;
  cq: number;
  written: number;
  minYear: number | null;
  maxYear: number | null;
}

export interface TrackCoverageSummary {
  trackId: string;
  label: string;
  total: number;
  datedTotal: number;
  undatedTotal: number;
  minYear: number | null;
  maxYear: number | null;
  subjects: TrackSubjectStat[];
}

export interface CoverageMatrix {
  total: number;
  datedTotal: number;
  undatedCorpusCount: number;
  years: CoverageYearRow[];
  tracks: TrackCoverageSummary[];
}

export const BATCH_LEVELS: Array<{ id: BatchLevel; label: string }> = [
  { id: 'HSC', label: 'HSC (+ Admission)' },
  { id: 'SSC', label: 'SSC (9th–10th)' },
];

export const DEPARTMENTS: Array<{ id: Department; label: string }> = [
  { id: 'Science', label: 'Science' },
  { id: 'Arts', label: 'Arts / Humanities' },
  { id: 'Commerce', label: 'Commerce / Business' },
  { id: 'Common', label: 'Common (Bangla / Eng / ICT)' },
];

export const EXAM_CATEGORIES: Array<{
  id: ExamCategory;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  { id: 'HSC', label: 'HSC Board', shortLabel: 'HSC Board', description: 'Higher Secondary Board MCQ & CQ' },
  { id: 'SSC', label: 'SSC Board', shortLabel: 'SSC Board', description: 'Secondary Board MCQ & CQ' },
  { id: 'Medical', label: 'Medical & Dental', shortLabel: 'Medical', description: 'MBBS, BDS & AFMC Admission' },
  { id: 'Engineering', label: 'Engineering', shortLabel: 'Engineering', description: 'BUET, CKRUET, IUT & BUTEX' },
  { id: 'DU', label: 'Dhaka University', shortLabel: 'Dhaka Uni', description: 'DU Ka, Kha, Ga & IBA Units' },
  { id: 'RU_CU', label: 'RU & CU', shortLabel: 'RU & CU', description: 'Rajshahi, Chattogram & JU' },
  { id: 'Agri', label: 'Agri Cluster', shortLabel: 'Agri', description: 'BAU & 9-University Agri Cluster' },
  { id: 'GST', label: 'GST Cluster', shortLabel: 'GST', description: '24 General, Science & Tech Universities' },
];

export const BOARDS_AND_INSTITUTIONS: Record<ExamCategory, string[]> = {
  SSC: [
    'Dhaka Board',
    'Rajshahi Board',
    'Chattogram Board',
    'Cumilla Board',
    'Sylhet Board',
    'Dinajpur Board',
    'Jashore Board',
    'Barishal Board',
    'Mymensingh Board',
    'Madrasah Board',
    'All Boards',
  ],
  HSC: [
    'Dhaka Board',
    'Rajshahi Board',
    'Chattogram Board',
    'Cumilla Board',
    'Sylhet Board',
    'Dinajpur Board',
    'Jashore Board',
    'Barishal Board',
    'Mymensingh Board',
    'Madrasah Board',
    'All Boards',
  ],
  Medical: ['MBBS National Admission', 'BDS Dental Admission', 'AFMC / AMC'],
  Engineering: ['BUET', 'CKRUET (CUET-KUET-RUET)', 'IUT', 'BUTEX', 'MIST'],
  DU: ['DU Ka (Science Unit)', 'DU Kha (Arts & Humanities)', 'DU Ga (Business Studies)', 'DU IBA'],
  RU_CU: ['Rajshahi University (RU)', 'Chattogram University (CU)', 'Jahangirnagar University (JU)'],
  Agri: ['Agri Cluster (Combined)', 'BAU Mymensingh', 'SAU Dhaka', 'BSMRAU'],
  GST: ['GST Science (A Unit)', 'GST Humanities (B Unit)', 'GST Business (C Unit)'],
};

export const EXAM_YEARS = [2025, 2024, 2023, 2022, 2021, 2020, 2019, 2018] as const;

export const SUBJECTS_BY_CATEGORY: Record<ExamCategory, string[]> = {
  SSC: [
    'Physics (পদার্থবিজ্ঞান)',
    'Chemistry (রসায়ন)',
    'Biology (জীববিজ্ঞান)',
    'Higher Math (উচ্চতর গণিত)',
    'General Math (সাধারণ গণিত)',
    'ICT (তথ্য ও যোগাযোগ প্রযুক্তি)',
    'Bangla 1st Paper (বাংলা ১ম পত্র)',
    'Bangla 2nd Paper (বাংলা ২য় পত্র)',
    'English 1st Paper',
    'English 2nd Paper',
    'Bangladesh & Global Studies (বাওবি)',
    'Accounting (হিসাববিজ্ঞান)',
  ],
  HSC: [
    'Physics 1st Paper (পদার্থবিজ্ঞান ১ম)',
    'Physics 2nd Paper (পদার্থবিজ্ঞান ২য়)',
    'Chemistry 1st Paper (রসায়ন ১ম)',
    'Chemistry 2nd Paper (রসায়ন ২য়)',
    'Biology 1st Paper (উদ্ভিদবিজ্ঞান)',
    'Biology 2nd Paper (প্রাণিবিজ্ঞান)',
    'Higher Math 1st Paper (উচ্চতর গণিত ১ম)',
    'Higher Math 2nd Paper (উচ্চতর গণিত ২য়)',
    'ICT (তথ্য ও যোগাযোগ প্রযুক্তি)',
    'Bangla 1st Paper (বাংলা ১ম পত্র)',
    'English 1st Paper',
    'Accounting 1st Paper (হিসাববিজ্ঞান ১ম)',
  ],
  Medical: [
    'Biology (জীববিজ্ঞান)',
    'Chemistry (রসায়ন)',
    'Physics (পদার্থবিজ্ঞান)',
    'English',
    'General Knowledge (সাধারণ জ্ঞান)',
  ],
  Engineering: [
    'Physics (পদার্থবিজ্ঞান)',
    'Chemistry (রসায়ন)',
    'Higher Math (উচ্চতর গণিত)',
    'English (IUT/BUET)',
  ],
  DU: [
    'Physics (পদার্থবিজ্ঞান)',
    'Chemistry (রসায়ন)',
    'Higher Math (উচ্চতর গণিত)',
    'Biology (জীববিজ্ঞান)',
    'Bangla (বাংলা)',
    'English',
    'General Knowledge (সাধারণ জ্ঞান)',
    'Accounting & Management',
  ],
  RU_CU: [
    'Physics (পদার্থবিজ্ঞান)',
    'Chemistry (রসায়ন)',
    'Higher Math (উচ্চতর গণিত)',
    'Biology (জীববিজ্ঞান)',
    'ICT (তথ্য ও যোগাযোগ প্রযুক্তি)',
    'Bangla (বাংলা)',
    'English',
    'General Knowledge (সাধারণ জ্ঞান)',
  ],
  Agri: [
    'Biology (জীববিজ্ঞান)',
    'Chemistry (রসায়ন)',
    'Physics (পদার্থবিজ্ঞান)',
    'Higher Math (উচ্চতর গণিত)',
    'English',
  ],
  GST: [
    'Physics (পদার্থবিজ্ঞান)',
    'Chemistry (রসায়ন)',
    'Higher Math (উচ্চতর গণিত)',
    'Biology (জীববিজ্ঞান)',
    'Bangla (বাংলা)',
    'English',
    'ICT (তথ্য ও যোগাযোগ প্রযুক্তি)',
  ],
};
