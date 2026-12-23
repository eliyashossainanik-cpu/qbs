import type { ExamCategory } from '../types/question';

export type SourceAccessType =
  | 'fast_html'
  | 'sitemap_crawl'
  | 'open_dataset'
  | 'ai_extract'
  | 'login_gated';

export interface SourceEntry {
  id: string;
  name: string;
  domain: string;
  url: string;
  categories: ExamCategory[];
  formats: Array<'MCQ' | 'CQ' | 'Written'>;
  access: SourceAccessType;
  estimatedVolume: string;
  notes: string;
  scrapeAction?: {
    kind: 'site_crawl' | 'dataset_bulk' | 'single_url' | 'raw_ocr';
    targetUrl: string;
    datasetPresetId?: string;
    defaultPages?: number;
  };
}

export interface OpenDatasetSpec {
  id: string;
  name: string;
  provider: 'Hugging Face' | 'GitHub';
  category: ExamCategory;
  subject: string;
  totalRowsLabel: string;
  description: string;
  type: 'hf_paginated' | 'hf_parquet' | 'github_csv_list' | 'direct_url_list';
  datasetId?: string;
  split?: string;
  maxRowsAvailable?: number;
  scienceOnly?: boolean;
  parquetUrls?: Array<{ split: string; url: string }>;
  csvUrls?: Array<{ label: string; category: ExamCategory; subject: string; url: string }>;
  sampleUrl: string;
}

export const OPEN_DATASET_SPECS: OpenDatasetSpec[] = [
  {
    id: 'hf-banglamedqa',
    name: 'BanglaMedQA (Real MBBS / BDS / AFMC)',
    provider: 'Hugging Face',
    category: 'Medical',
    subject: 'Biology, Chemistry & Physics',
    totalRowsLabel: '995 MCQs',
    description: 'Genuine Bangladesh MBBS, BDS & AFMC past admission MCQs with Bangla explanations.',
    type: 'direct_url_list',
    sampleUrl:
      'https://huggingface.co/datasets/ajwad-abrar/BanglaMedQA/resolve/main/bangla-med-qa.csv',
    csvUrls: [
      {
        label: 'BanglaMedQA Official BD Medical CSV (995)',
        category: 'Medical',
        subject: 'Biology & Medical Science',
        url: 'https://huggingface.co/datasets/ajwad-abrar/BanglaMedQA/resolve/main/bangla-med-qa.csv',
      },
    ],
  },
  {
    id: 'gh-benqa-all',
    name: 'BEnQA Official SSC & HSC Science CSVs',
    provider: 'GitHub',
    category: 'HSC',
    subject: 'Physics, Chemistry, Math & Biology',
    totalRowsLabel: '4,603 MCQs (13 CSVs)',
    description:
      'Verified NCTB 10th (SSC) & 12th (HSC) Physics, Chemistry, Math I/II, Biology I/II MCQs.',
    type: 'github_csv_list',
    sampleUrl:
      'https://raw.githubusercontent.com/sheikhshafayat/BEnQA/master/data/BEnQA/12th-Physics-I.csv',
    csvUrls: [
      {
        label: 'SSC Physics (10th)',
        category: 'SSC',
        subject: 'Physics (পদার্থবিজ্ঞান)',
        url: 'https://raw.githubusercontent.com/sheikhshafayat/BEnQA/master/data/BEnQA/10th-Physics.csv',
      },
      {
        label: 'SSC Chemistry (10th)',
        category: 'SSC',
        subject: 'Chemistry (রসায়ন)',
        url: 'https://raw.githubusercontent.com/sheikhshafayat/BEnQA/master/data/BEnQA/10th-Chemistry.csv',
      },
      {
        label: 'SSC Biology (10th)',
        category: 'SSC',
        subject: 'Biology (জীববিজ্ঞান)',
        url: 'https://raw.githubusercontent.com/sheikhshafayat/BEnQA/master/data/BEnQA/10th-Biology.csv',
      },
      {
        label: 'SSC General Math (10th)',
        category: 'SSC',
        subject: 'General Math (সাধারণ গণিত)',
        url: 'https://raw.githubusercontent.com/sheikhshafayat/BEnQA/master/data/BEnQA/10th-Math.csv',
      },
      {
        label: 'SSC Higher Math (10th)',
        category: 'SSC',
        subject: 'Higher Math (উচ্চতর গণিত)',
        url: 'https://raw.githubusercontent.com/sheikhshafayat/BEnQA/master/data/BEnQA/10th-Math-II.csv',
      },
      {
        label: 'HSC Physics 1st (12th)',
        category: 'HSC',
        subject: 'Physics 1st Paper (পদার্থবিজ্ঞান ১ম)',
        url: 'https://raw.githubusercontent.com/sheikhshafayat/BEnQA/master/data/BEnQA/12th-Physics-I.csv',
      },
      {
        label: 'HSC Physics 2nd (12th)',
        category: 'HSC',
        subject: 'Physics 2nd Paper (পদার্থবিজ্ঞান ২য়)',
        url: 'https://raw.githubusercontent.com/sheikhshafayat/BEnQA/master/data/BEnQA/12th-Physics-II.csv',
      },
      {
        label: 'HSC Chemistry 1st (12th)',
        category: 'HSC',
        subject: 'Chemistry 1st Paper (রসায়ন ১ম)',
        url: 'https://raw.githubusercontent.com/sheikhshafayat/BEnQA/master/data/BEnQA/12th-Chemistry-I.csv',
      },
      {
        label: 'HSC Chemistry 2nd (12th)',
        category: 'HSC',
        subject: 'Chemistry 2nd Paper (রসায়ন ২য়)',
        url: 'https://raw.githubusercontent.com/sheikhshafayat/BEnQA/master/data/BEnQA/12th-Chemistry-II.csv',
      },
      {
        label: 'HSC Biology 1st (12th)',
        category: 'HSC',
        subject: 'Biology 1st Paper (উদ্ভিদবিজ্ঞান)',
        url: 'https://raw.githubusercontent.com/sheikhshafayat/BEnQA/master/data/BEnQA/12th-Biology-I.csv',
      },
      {
        label: 'HSC Biology 2nd (12th)',
        category: 'HSC',
        subject: 'Biology 2nd Paper (প্রাণিবিজ্ঞান)',
        url: 'https://raw.githubusercontent.com/sheikhshafayat/BEnQA/master/data/BEnQA/12th-Biology-II.csv',
      },
      {
        label: 'HSC Higher Math 1st (12th)',
        category: 'HSC',
        subject: 'Higher Math 1st Paper (উচ্চতর গণিত ১ম)',
        url: 'https://raw.githubusercontent.com/sheikhshafayat/BEnQA/master/data/BEnQA/12th-Math-I.csv',
      },
      {
        label: 'HSC Higher Math 2nd (12th)',
        category: 'HSC',
        subject: 'Higher Math 2nd Paper (উচ্চতর গণিত ২য়)',
        url: 'https://raw.githubusercontent.com/sheikhshafayat/BEnQA/master/data/BEnQA/12th-Math-II.csv',
      },
    ],
  },
  {
    id: 'hf-bangla-mmlu-science',
    name: 'Bangla-MMLU Science & ICT (Full Parquet)',
    provider: 'Hugging Face',
    category: 'HSC',
    subject: 'Physics, Chemistry, Biology, Math & ICT',
    totalRowsLabel: '~35k+ Science MCQs',
    description:
      'Downloads all 3 Parquet splits (87,869 rows) in ~4s and keeps Science + ICT questions tagged cleanly.',
    type: 'hf_parquet',
    datasetId: 'hishab/bangla-mmlu',
    scienceOnly: true,
    parquetUrls: [
      {
        split: 'dev',
        url: 'https://huggingface.co/datasets/hishab/bangla-mmlu/resolve/refs%2Fconvert%2Fparquet/default/dev/0000.parquet',
      },
      {
        split: 'test',
        url: 'https://huggingface.co/datasets/hishab/bangla-mmlu/resolve/refs%2Fconvert%2Fparquet/default/test/0000.parquet',
      },
      {
        split: 'validation',
        url: 'https://huggingface.co/datasets/hishab/bangla-mmlu/resolve/refs%2Fconvert%2Fparquet/default/validation/0000.parquet',
      },
    ],
    sampleUrl:
      'https://huggingface.co/datasets/hishab/bangla-mmlu/resolve/refs%2Fconvert%2Fparquet/default/test/0000.parquet',
  },
  {
    id: 'hf-bangla-mmlu',
    name: 'Bangla-MMLU Full Archive (All Subjects)',
    provider: 'Hugging Face',
    category: 'HSC',
    subject: 'Physics, Chem, Bio, Math, Bangla, Eng & GK',
    totalRowsLabel: '87,869 MCQs',
    description:
      'Complete 87,869 Bengali academic MCQs imported directly via Hugging Face Parquet in ~5 seconds.',
    type: 'hf_parquet',
    datasetId: 'hishab/bangla-mmlu',
    scienceOnly: false,
    parquetUrls: [
      {
        split: 'dev',
        url: 'https://huggingface.co/datasets/hishab/bangla-mmlu/resolve/refs%2Fconvert%2Fparquet/default/dev/0000.parquet',
      },
      {
        split: 'test',
        url: 'https://huggingface.co/datasets/hishab/bangla-mmlu/resolve/refs%2Fconvert%2Fparquet/default/test/0000.parquet',
      },
      {
        split: 'validation',
        url: 'https://huggingface.co/datasets/hishab/bangla-mmlu/resolve/refs%2Fconvert%2Fparquet/default/validation/0000.parquet',
      },
    ],
    sampleUrl:
      'https://huggingface.co/datasets/hishab/bangla-mmlu/resolve/refs%2Fconvert%2Fparquet/default/validation/0000.parquet',
  },
];

export const SOURCE_DIRECTORY: SourceEntry[] = [
  // Open Datasets
  {
    id: 'src-banglamedqa',
    name: 'BanglaMedQA Dataset (Hugging Face)',
    domain: 'huggingface.co',
    url: 'https://huggingface.co/datasets/ajwad-abrar/BanglaMedQA',
    categories: ['Medical'],
    formats: ['MCQ'],
    access: 'open_dataset',
    estimatedVolume: '995 MCQs',
    notes: 'Genuine Bangladesh MBBS / BDS / AFMC past admission papers with Bangla explanations.',
    scrapeAction: {
      kind: 'dataset_bulk',
      targetUrl: OPEN_DATASET_SPECS[0].sampleUrl,
      datasetPresetId: 'hf-banglamedqa',
    },
  },
  {
    id: 'src-benqa',
    name: 'BEnQA Parallel Science Bank (GitHub)',
    domain: 'github.com',
    url: 'https://github.com/SheikhShafayat/BEnQA/tree/master/data/BEnQA',
    categories: ['SSC', 'HSC'],
    formats: ['MCQ'],
    access: 'open_dataset',
    estimatedVolume: '4,603 MCQs (13 CSVs)',
    notes: 'Official SSC & HSC Physics, Chemistry, Math I/II, Biology I/II in Bangla & English.',
    scrapeAction: {
      kind: 'dataset_bulk',
      targetUrl: OPEN_DATASET_SPECS[1].sampleUrl,
      datasetPresetId: 'gh-benqa-all',
    },
  },
  {
    id: 'src-bangla-mmlu',
    name: 'Bangla-MMLU Science & Full Parquet (Hugging Face)',
    domain: 'huggingface.co',
    url: 'https://huggingface.co/datasets/hishab/bangla-mmlu',
    categories: ['SSC', 'HSC', 'DU', 'GST'],
    formats: ['MCQ'],
    access: 'open_dataset',
    estimatedVolume: '87,869 MCQs (~35k+ Science via Parquet)',
    notes: 'Direct Parquet download (no rate limits) with Science-only filter or full 87,869 academic MCQ archive.',
    scrapeAction: {
      kind: 'dataset_bulk',
      targetUrl: OPEN_DATASET_SPECS[2].sampleUrl,
      datasetPresetId: 'hf-bangla-mmlu-science',
    },
  },

  // OurSchool.bd (789 chapter pages via sitemap)
  {
    id: 'os-hsc',
    name: 'OurSchool BD — HSC Board Archive',
    domain: 'ourschool.bd',
    url: 'https://ourschool.bd/explore/HSC%20Exams/Physics%201st%20Paper/Chapter-4%3A%20Newtonian%20Mechanics',
    categories: ['HSC'],
    formats: ['MCQ'],
    access: 'sitemap_crawl',
    estimatedVolume: '81 Chapters (~2,000+ MCQs)',
    notes: 'Zero-LLM fast HTML parser; auto-discovers all HSC chapters from sitemap.xml with Board & Year tags.',
    scrapeAction: {
      kind: 'site_crawl',
      targetUrl: 'https://ourschool.bd/explore',
      defaultPages: 25,
    },
  },
  {
    id: 'os-ssc',
    name: 'OurSchool BD — SSC Board Archive',
    domain: 'ourschool.bd',
    url: 'https://ourschool.bd/explore/SSC%20Exams/Chemistry/%E0%A6%85%E0%A6%A7%E0%A7%8D%E0%A6%AF%E0%A6%BE%E0%A7%9F-%E0%A7%A8%E0%A6%83%20%E0%A6%AA%E0%A6%A6%E0%A6%BE%E0%A6%B0%E0%A7%8D%E0%A6%A5%E0%A7%87%E0%A6%B0%20%E0%A6%85%E0%A6%AC%E0%A6%B8%E0%A7%8D%E0%A6%A5%E0%A6%BE',
    categories: ['SSC'],
    formats: ['MCQ'],
    access: 'sitemap_crawl',
    estimatedVolume: '175 Chapters (~4,300+ MCQs)',
    notes: 'All SSC chapters across Science, General Math & ICT from ourschool.bd/sitemap.xml.',
    scrapeAction: {
      kind: 'site_crawl',
      targetUrl: 'https://ourschool.bd/explore',
      defaultPages: 25,
    },
  },
  {
    id: 'os-varsity',
    name: 'OurSchool BD — Varsity Ka (DU / RU / CU / GST)',
    domain: 'ourschool.bd',
    url: 'https://ourschool.bd/explore/Varsity%20Ka/Physics%202nd%20Paper/%E0%A6%85%E0%A6%A7%E0%A7%8D%E0%A6%AF%E0%A6%BE%E0%A7%9F-%E0%A7%A6%E0%A7%A8%E0%A6%83%20%E0%A6%B8%E0%A7%8D%E0%A6%A5%E0%A6%BF%E0%A6%B0%20%E0%A6%A4%E0%A7%9C%E0%A6%BF%E0%A7%8E',
    categories: ['DU', 'RU_CU', 'GST'],
    formats: ['MCQ'],
    access: 'sitemap_crawl',
    estimatedVolume: '496 Chapters (~12,000+ MCQs)',
    notes: 'Largest open Varsity Ka question directory covering DU, RU, CU, JU & GST.',
    scrapeAction: {
      kind: 'site_crawl',
      targetUrl: 'https://ourschool.bd/explore',
      defaultPages: 30,
    },
  },
  {
    id: 'os-eng',
    name: 'OurSchool BD — BUET / KUET / CUET / RUET',
    domain: 'ourschool.bd',
    url: 'https://ourschool.bd/explore/BUET%20-%20KUET%20-%20CUET%20-%20RUET/Chemistry%202nd%20Paper/Chapter%202%3A%20Organic%20Chemistry',
    categories: ['Engineering'],
    formats: ['MCQ'],
    access: 'sitemap_crawl',
    estimatedVolume: '13 Chapters (~325+ MCQs)',
    notes: 'Direct Engineering chapter archive with institution & year badges.',
    scrapeAction: {
      kind: 'site_crawl',
      targetUrl:
        'https://ourschool.bd/explore/BUET%20-%20KUET%20-%20CUET%20-%20RUET/Chemistry%202nd%20Paper/Chapter%202%3A%20Organic%20Chemistry',
      defaultPages: 15,
    },
  },

  // Satt Academy (paginated tracks)
  {
    id: 'sa-mat',
    name: 'Satt Academy — Medical (MAT & DAT)',
    domain: 'sattacademy.com',
    url: 'https://sattacademy.com/ques-bank/mat/mcq',
    categories: ['Medical'],
    formats: ['MCQ'],
    access: 'fast_html',
    estimatedVolume: '15 free MCQs / track (25+ tracks)',
    notes: 'Public ?page=1 per track across MAT, DAT, BUET, KUET, CUET, RUET, DU, RU, CU, SUST & GST (?page=2+ requires login).',
    scrapeAction: {
      kind: 'site_crawl',
      targetUrl: 'https://sattacademy.com/ques-bank/mat/mcq',
      defaultPages: 1,
    },
  },
  {
    id: 'sa-dat',
    name: 'Satt Academy — Dental (DAT)',
    domain: 'sattacademy.com',
    url: 'https://sattacademy.com/ques-bank/dat/mcq',
    categories: ['Medical'],
    formats: ['MCQ'],
    access: 'fast_html',
    estimatedVolume: '15 free MCQs (p1 public)',
    notes: 'BDS Dental admission archive (?page=1 public; ?page=2+ login-gated).',
    scrapeAction: {
      kind: 'site_crawl',
      targetUrl: 'https://sattacademy.com/ques-bank/dat/mcq',
      defaultPages: 1,
    },
  },
  {
    id: 'sa-buet',
    name: 'Satt Academy — BUET & Engineering Cluster',
    domain: 'sattacademy.com',
    url: 'https://sattacademy.com/ques-bank/buet/mcq',
    categories: ['Engineering'],
    formats: ['MCQ'],
    access: 'fast_html',
    estimatedVolume: '15 free MCQs / uni track',
    notes: 'Covers BUET, KUET, CUET, RUET & CKRUET public ?page=1 listings.',
    scrapeAction: {
      kind: 'site_crawl',
      targetUrl: 'https://sattacademy.com/ques-bank/buet/mcq',
      defaultPages: 1,
    },
  },
  {
    id: 'sa-du',
    name: 'Satt Academy — Dhaka University (DU)',
    domain: 'sattacademy.com',
    url: 'https://sattacademy.com/ques-bank/dhaka-university/mcq',
    categories: ['DU'],
    formats: ['MCQ'],
    access: 'fast_html',
    estimatedVolume: '15 free MCQs (p1 public)',
    notes: 'DU admission questions (?page=1 public; ?page=2+ requires Satt Academy login).',
    scrapeAction: {
      kind: 'site_crawl',
      targetUrl: 'https://sattacademy.com/ques-bank/dhaka-university/mcq',
      defaultPages: 1,
    },
  },
  {
    id: 'sa-ru-cu',
    name: 'Satt Academy — Rajshahi & Chattogram Uni (RU/CU)',
    domain: 'sattacademy.com',
    url: 'https://sattacademy.com/ques-bank/rajshahi-university/mcq',
    categories: ['RU_CU'],
    formats: ['MCQ'],
    access: 'fast_html',
    estimatedVolume: '15 free MCQs / uni track',
    notes: 'RU, CU & Jahangirnagar University public ?page=1 tracks.',
    scrapeAction: {
      kind: 'site_crawl',
      targetUrl: 'https://sattacademy.com/ques-bank/rajshahi-university/mcq',
      defaultPages: 1,
    },
  },
  {
    id: 'sa-agri',
    name: 'Satt Academy — Agri Cluster & BAU',
    domain: 'sattacademy.com',
    url: 'https://sattacademy.com/ques-bank/agriculture-cluster-admission-test/mcq',
    categories: ['Agri'],
    formats: ['MCQ'],
    access: 'fast_html',
    estimatedVolume: '15 free MCQs / uni track',
    notes: 'Combined Agri cluster, BAU & SAU public ?page=1 tracks.',
    scrapeAction: {
      kind: 'site_crawl',
      targetUrl: 'https://sattacademy.com/ques-bank/agriculture-cluster-admission-test/mcq',
      defaultPages: 1,
    },
  },
  {
    id: 'sa-gst',
    name: 'Satt Academy — GST Cluster (24 Universities)',
    domain: 'sattacademy.com',
    url: 'https://sattacademy.com/ques-bank/gucch-biswbidzalygst/mcq',
    categories: ['GST'],
    formats: ['MCQ'],
    access: 'fast_html',
    estimatedVolume: '15 free MCQs / uni track',
    notes: 'GST, SUST, JnU, MBSTU, NSTU, HSTU, PUST, JUST public ?page=1 tracks.',
    scrapeAction: {
      kind: 'site_crawl',
      targetUrl: 'https://sattacademy.com/ques-bank/gucch-biswbidzalygst/mcq',
      defaultPages: 1,
    },
  },

  // Proborton.org (1,200+ BD Exam, Year & Science Chapter Pages via Sitemap)
  {
    id: 'pr-eng',
    name: 'Proborton — BUET / CKRUET / IUT / BUTEX',
    domain: 'proborton.org',
    url: 'https://proborton.org/question-bank/buet/2024',
    categories: ['Engineering'],
    formats: ['MCQ'],
    access: 'sitemap_crawl',
    estimatedVolume: '1,200+ BD Pages in Sitemap',
    notes: 'Full sitemap-question-bank.xml covering BUET, CKRUET, KUET, RUET, CUET, IUT, BUTEX & 9 HSC Boards.',
    scrapeAction: {
      kind: 'site_crawl',
      targetUrl: 'https://proborton.org/question-bank/buet/2024',
      defaultPages: 15,
    },
  },
  {
    id: 'pr-med-du-gst',
    name: 'Proborton — Medical / DU-A / Agri / GST / HSC Boards',
    domain: 'proborton.org',
    url: 'https://proborton.org/question-bank/du-a-unit',
    categories: ['Medical', 'DU', 'Agri', 'GST', 'HSC'],
    formats: ['MCQ'],
    access: 'sitemap_crawl',
    estimatedVolume: '1,200+ BD Pages in Sitemap',
    notes: 'Covers /medical, /du-a-unit, /agri-cluster, /gst, /sust & all 9 HSC Boards by year & chapter.',
    scrapeAction: {
      kind: 'site_crawl',
      targetUrl: 'https://proborton.org/question-bank/du-a-unit',
      defaultPages: 15,
    },
  },

  // AdmissionTestBD (Medical 2016-2026 Papers & Study Chapters)
  {
    id: 'adm-med',
    name: 'AdmissionTestBD — Medical 2016–2026 & Chapters',
    domain: 'admissiontestbd.com',
    url: 'https://admissiontestbd.com/bn/medical-admission/past-questions/2026',
    categories: ['Medical'],
    formats: ['MCQ'],
    access: 'sitemap_crawl',
    estimatedVolume: '1,450+ Medical MCQs (2016–2026)',
    notes: 'Full MBBS 2016–2026 past papers (100 MCQs/year) + 70 chapter study pages with Physics, Chemistry, Biology, English & GK labels.',
    scrapeAction: {
      kind: 'site_crawl',
      targetUrl: 'https://admissiontestbd.com/bn/medical-admission/past-questions/2026',
      defaultPages: 25,
    },
  },

  // LessonKits (Verified CQ/MCQ blog posts)
  {
    id: 'lk-cq',
    name: 'LessonKits — HSC & SSC CQ Sets',
    domain: 'lessonkits.com',
    url: 'https://lessonkits.com/blog/class/hsc/',
    categories: ['HSC', 'SSC'],
    formats: ['CQ'],
    access: 'fast_html',
    estimatedVolume: '25+ Full Sets (24 CQs/page = 600+ CQs)',
    notes: 'Zero-LLM parser extracts full উদ্দীপক + ক, খ, গ, ঘ creative questions directly.',
    scrapeAction: {
      kind: 'site_crawl',
      targetUrl: 'https://lessonkits.com/blog/class/hsc/',
      defaultPages: 10,
    },
  },

  // Chorcha Public Sitemap + Educatum MCQ World
  {
    id: 'src-chorcha-public',
    name: 'Chorcha — Public 410k+ Question Pages (/question/)',
    domain: 'chorcha.net',
    url: 'https://chorcha.net/sitemaps/sitemap/1.xml',
    categories: ['SSC', 'HSC', 'Medical', 'Engineering', 'DU', 'RU_CU', 'Agri', 'GST'],
    formats: ['MCQ', 'CQ'],
    access: 'sitemap_crawl',
    estimatedVolume: '410,515+ Public Question URLs',
    notes:
      'Individual /question/... URLs render publicly with topic, exam/year tag & verified green (#017A47) answer key. Full /question-bank/{exam} packs remain Pro login-gated.',
    scrapeAction: {
      kind: 'site_crawl',
      targetUrl: 'https://chorcha.net/question-bank',
      defaultPages: 50,
    },
  },
  {
    id: 'src-educatum',
    name: 'Educatum School — MCQ World (Free Account)',
    domain: 'educatumschool.com',
    url: 'https://educatumschool.com/mcq-world',
    categories: ['HSC'],
    formats: ['MCQ'],
    access: 'login_gated',
    estimatedVolume: '75,738 HSC MCQs (9,616 Science + 51,908 Arts + 8,617 Commerce + 5,597 Common)',
    notes:
      'Subject & chapter directory (/mcq-world/group, /subject) is public; starting a chapter exam requires free mobile-OTP login (paste Session Cookie in Site Crawler or copy quiz text to Paste / OCR).',
    scrapeAction: {
      kind: 'site_crawl',
      targetUrl: 'https://educatumschool.com/mcq-world',
      defaultPages: 10,
    },
  },
  {
    id: 'ref-jachaai',
    name: 'Jachaai Training Ground',
    domain: 'jachaai.com',
    url: 'https://jachaai.com/training-ground',
    categories: ['HSC', 'Medical', 'Engineering', 'DU', 'GST'],
    formats: ['MCQ'],
    access: 'login_gated',
    estimatedVolume: 'Auth Required',
    notes: 'Protected by NextAuth login wall; cannot be crawled anonymously.',
    scrapeAction: {
      kind: 'raw_ocr',
      targetUrl: 'https://jachaai.com/training-ground',
    },
  },
  {
    id: 'ref-udvash-pdf',
    name: 'Udvash / Unmesh / Retina / Board PDFs',
    domain: 'udvash-unmesh.com',
    url: 'https://udvash-unmesh.com',
    categories: ['HSC', 'Medical', 'Engineering', 'DU', 'RU_CU', 'Agri', 'GST'],
    formats: ['MCQ', 'CQ', 'Written'],
    access: 'login_gated',
    estimatedVolume: 'PDF / Image Scan',
    notes: 'Upload page photos or paste copied PDF text in Paste / Scan tab to convert to JSON/Excel.',
    scrapeAction: {
      kind: 'raw_ocr',
      targetUrl: 'https://udvash-unmesh.com',
    },
  },
];
