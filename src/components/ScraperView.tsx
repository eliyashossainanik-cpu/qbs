import { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  Globe,
  Link2,
  Loader2,
  Play,
  Radar,
  RefreshCw,
  Save,
  Square,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { OPEN_DATASET_SPECS } from '../data/sourceRegistry';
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
import type { ScraperLaunchIntent } from './SourceDirectoryView';
import { exportQuestionsDownload, type ExportFormat } from '../utils/exportClient';
import type { ProgressCheckpoint } from '../utils/progressCheckpoint';
import {
  readFilesIntoRawEntries,
  type LoadedFileSummary,
  type RawExtractedEntry,
} from '../utils/offlineMerger';

interface ScraperViewProps {
  initialCategory?: ExamCategory;
  launchIntent?: ScraperLaunchIntent | null;
  stats: QuestionStats | null;
  questions?: QuestionItem[];
  vaultCount?: number;
  vaultNote?: string;
  checkpoint?: ProgressCheckpoint | null;
  sessionNewCounts?: { total: number; mcq: number; cq: number };
  collectionEntries?: Array<{
    id: string;
    time: string;
    addedTotal: number;
    addedMcq: number;
    addedCq: number;
    totalAfter: number;
    label: string;
  }>;
  mergedSummary?: { total: number; mcq: number; cq: number; markedPct: number } | null;
  onQuestionsSaved: () => Promise<void>;
  onResetVaultFromServer?: () => Promise<void>;
  onDownloadVaultJson?: () => Promise<void>;
  onViewRecords: () => void;
  onOpenSources: () => void;
  onOpenMerge?: () => void;
  onMergeUploadedFiles?: (
    entries: RawExtractedEntry[],
    summaries: LoadedFileSummary[]
  ) => Promise<{
    addedUnique: number;
    addedMcq: number;
    addedCq: number;
    duplicatesInEntry: number;
    uniqueTotal: number;
  }>;
}

type ScraperTab = 'bulk_bd' | 'feed' | 'site_crawl' | 'deep_crawl' | 'raw';

interface CrawlLogItem {
  id: string;
  type: 'status' | 'page_done' | 'page_error' | 'complete' | 'error' | 'links_discovered';
  message: string;
  url?: string;
  savedCount?: number;
}

const KNOWN_BD_SOURCES: Array<{
  name: string;
  url: string;
  scope: string;
  category: ExamCategory;
  pages: number;
}> = [
  {
    name: 'OurSchool BD (Full Sitemap)',
    url: 'https://ourschool.bd/explore',
    scope: '765+ SSC, HSC, BUET & Varsity chapters (~19k MCQs)',
    category: 'HSC',
    pages: 35,
  },
  {
    name: 'OurSchool BD (Varsity Ka)',
    url: 'https://ourschool.bd/explore/Varsity%20Ka/Physics%202nd%20Paper/%E0%A6%85%E0%A6%A7%E0%A7%8D%E0%A6%AF%E0%A6%BE%E0%A7%9F-%E0%A7%A6%E0%A7%A8%E0%A6%83%20%E0%A6%B8%E0%A7%8D%E0%A6%A5%E0%A6%BF%E0%A6%B0%20%E0%A6%A4%E0%A7%9C%E0%A6%BF%E0%A7%8E',
    scope: '496 Science Varsity Ka chapters',
    category: 'DU',
    pages: 35,
  },
  {
    name: 'LessonKits (HSC & SSC CQ)',
    url: 'https://lessonkits.com/blog/class/hsc/',
    scope: '216+ Science Creative CQ sets',
    category: 'HSC',
    pages: 25,
  },
  {
    name: 'Satt Academy (Medical MAT)',
    url: 'https://sattacademy.com/ques-bank/mat/mcq',
    scope: 'Public ?page=1 (15 MCQs; p2+ login-gated)',
    category: 'Medical',
    pages: 1,
  },
  {
    name: 'Satt Academy (Dhaka Uni)',
    url: 'https://sattacademy.com/ques-bank/dhaka-university/mcq',
    scope: 'Public ?page=1 (15 MCQs; p2+ login-gated)',
    category: 'DU',
    pages: 1,
  },
  {
    name: 'Satt Academy (BUET / Eng)',
    url: 'https://sattacademy.com/ques-bank/buet/mcq',
    scope: 'Public ?page=1 across Engineering tracks',
    category: 'Engineering',
    pages: 1,
  },
  {
    name: 'AdmissionTestBD (Medical 2016–2026)',
    url: 'https://admissiontestbd.com/bn/medical-admission/past-questions/2026',
    scope: 'MBBS 2016–2026 (~1,450 subject-wise MCQs)',
    category: 'Medical',
    pages: 25,
  },
  {
    name: 'Proborton (Dhaka Board 2024)',
    url: 'https://proborton.org/question-bank/dhaka-board/2024',
    scope: '1,200+ BD Board & Uni sitemap pages',
    category: 'HSC',
    pages: 30,
  },
  {
    name: 'Proborton (BUET 2024)',
    url: 'https://proborton.org/question-bank/buet/2024',
    scope: 'BUET / CKRUET / Medical / DU-A',
    category: 'Engineering',
    pages: 60,
  },
  {
    name: 'Chorcha (Public 410k Sitemap)',
    url: 'https://chorcha.net/question-bank',
    scope: 'Public /question/ SSR cards + verified green answers',
    category: 'HSC',
    pages: 50,
  },
  {
    name: 'Educatum School (MCQ World)',
    url: 'https://educatumschool.com/mcq-world',
    scope: '75,738 HSC MCQs (Catalog public; chapter quiz free OTP login)',
    category: 'HSC',
    pages: 10,
  },
];

export function ScraperView({
  initialCategory,
  launchIntent,
  stats,
  questions,
  vaultCount = 0,
  vaultNote = '',
  checkpoint = null,
  sessionNewCounts = { total: 0, mcq: 0, cq: 0 },
  collectionEntries = [],
  mergedSummary = null,
  onQuestionsSaved,
  onResetVaultFromServer,
  onDownloadVaultJson,
  onViewRecords,
  onOpenSources,
  onOpenMerge,
  onMergeUploadedFiles,
}: ScraperViewProps) {
  const [activeTab, setActiveTab] = useState<ScraperTab>('bulk_bd');

  // Tab 1: 1-Click Mega Harvest (5,000 - 30,000+ organized unique questions)
  const [selectedBatches, setSelectedBatches] = useState<BatchLevel[]>(['HSC', 'SSC']);
  const [selectedDepts, setSelectedDepts] = useState<Department[]>(['Science']);
  const [selectedCategories, setSelectedCategories] = useState<ExamCategory[]>([
    'HSC',
    'Medical',
    'Engineering',
  ]);
  const [megaPreset, setMegaPreset] = useState<'standard_5k' | 'deep_10k' | 'max_15k'>(
    'standard_5k'
  );
  const [includeBanglaMmluScience, setIncludeBanglaMmluScience] = useState(false);
  const [chorchaCount, setChorchaCount] = useState<number>(500000);
  const [chorchaKeyword, setChorchaKeyword] = useState('');
  const [chorchaScienceOnly, setChorchaScienceOnly] = useState(false);
  const [deduping, setDeduping] = useState(false);
  const [chorchaJobRunning, setChorchaJobRunning] = useState(false);
  const [autoChorchaOnOpen, setAutoChorchaOnOpen] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('boardbank_auto_chorcha');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const streamAbortRef = useRef<AbortController | null>(null);
  const chorchaPollRef = useRef<number | null>(null);
  const hasAutoStartedRef = useRef(false);

  // Tab 2: Open Datasets Bulk & Custom JSON/CSV Feed
  const [selectedPresetId, setSelectedPresetId] = useState<string>(OPEN_DATASET_SPECS[0].id);
  const [datasetBatches, setDatasetBatches] = useState<number>(10);
  const [feedUrl, setFeedUrl] = useState('');
  const [feedRaw, setFeedRaw] = useState('');
  const [feedCategory, setFeedCategory] = useState<ExamCategory>('HSC');
  const [feedSubject, setFeedSubject] = useState('Physics (পদার্থবিজ্ঞান)');

  // Tab 3: Multi-Page Site Crawler state + Educatum Live Catalog
  const [siteUrl, setSiteUrl] = useState('https://ourschool.bd/explore');
  const [maxPages, setMaxPages] = useState<number>(20);
  const [siteHintLevel, setSiteHintLevel] = useState<ExamCategory | 'AUTO'>('AUTO');
  const [siteHintSubject, setSiteHintSubject] = useState('');
  const [siteCookie, setSiteCookie] = useState('');
  const [singlePreviewMode, setSinglePreviewMode] = useState(false);
  const [educatumLoading, setEducatumLoading] = useState(false);
  const [educatumScope, setEducatumScope] = useState<'ALL' | 'বিজ্ঞান' | 'মানবিক' | 'ব্যবসায়' | 'আবশ্যিক'>('ALL');
  const [copiedScript, setCopiedScript] = useState<'educatum' | 'chorcha' | 'pc' | null>(null);
  const [educatumCatalog, setEducatumCatalog] = useState<{
    groups: Array<{ id: number; name: string; subjects_count?: number; questions_count?: number }>;
    subjects: Array<{ id: number; name: string; chapters_count?: number; questions_count?: number }>;
    chapters: Array<{ id: number; name: string; count?: number }>;
    activeGroupId?: number;
    activeSubjectId?: number;
  } | null>(null);

  // Tab 4: Multi-Source Deep Web Crawl state
  const [crawlCategory, setCrawlCategory] = useState<ExamCategory>(initialCategory || 'HSC');
  const [crawlBoard, setCrawlBoard] = useState<string>(
    BOARDS_AND_INSTITUTIONS[initialCategory || 'HSC'][0]
  );
  const [crawlSubject, setCrawlSubject] = useState<string>(
    SUBJECTS_BY_CATEGORY[initialCategory || 'HSC'][0]
  );
  const [crawlYear, setCrawlYear] = useState<number>(2024);
  const [crawlType, setCrawlType] = useState<QuestionType | 'BOTH'>('BOTH');
  const [customQuery, setCustomQuery] = useState('');
  const [maxSites, setMaxSites] = useState<number>(5);

  // Tab 5: Paste Text / Image OCR state
  const [rawText, setRawText] = useState('');
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageMimeType, setImageMimeType] = useState<string>('');
  const [rawHintLevel, setRawHintLevel] = useState<ExamCategory | 'AUTO'>('AUTO');
  const [rawHintSubject, setRawHintSubject] = useState('');

  // Shared Streaming & Draft state
  const [streaming, setStreaming] = useState(false);
  const [crawlLogs, setCrawlLogs] = useState<CrawlLogItem[]>([]);
  const [progress, setProgress] = useState<{ current: number; total: number }>({
    current: 0,
    total: 0,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Array<Omit<QuestionItem, 'id' | 'createdAt'>>>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (initialCategory) {
      setSelectedBatches(initialCategory === 'SSC' ? ['SSC'] : ['HSC']);
      setCrawlCategory(initialCategory);
      setCrawlBoard(BOARDS_AND_INSTITUTIONS[initialCategory][0]);
      setCrawlSubject(SUBJECTS_BY_CATEGORY[initialCategory][0]);
    }
  }, [initialCategory]);

  useEffect(() => {
    if (!launchIntent) return;
    setActiveTab(launchIntent.tab);
    if (launchIntent.tab === 'site_crawl' && launchIntent.url) {
      setSiteUrl(launchIntent.url);
      if (launchIntent.pages) setMaxPages(launchIntent.pages);
      setSiteHintLevel('AUTO');
    }
    if (launchIntent.tab === 'feed' && launchIntent.datasetPresetId) {
      setSelectedPresetId(launchIntent.datasetPresetId);
    }
  }, [launchIntent]);

  const handleCategorySwitch = (cat: ExamCategory) => {
    setCrawlCategory(cat);
    setCrawlBoard(BOARDS_AND_INSTITUTIONS[cat][0]);
    setCrawlSubject(SUBJECTS_BY_CATEGORY[cat][0]);
  };

  const toggleBatchSelection = (b: BatchLevel) => {
    setSelectedBatches((prev) =>
      prev.includes(b) ? prev.filter((item) => item !== b) : [...prev, b]
    );
  };

  const toggleDeptSelection = (d: Department) => {
    setSelectedDepts((prev) =>
      prev.includes(d) ? prev.filter((item) => item !== d) : [...prev, d]
    );
  };

  const toggleCategorySelection = (cat: ExamCategory) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((item) => item !== cat) : [...prev, cat]
    );
  };

  const appendLog = (item: Omit<CrawlLogItem, 'id'>) => {
    setCrawlLogs((prev) => [
      ...prev,
      { ...item, id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}` },
    ]);
  };

  const stopActiveStream = async () => {
    streamAbortRef.current?.abort();
    if (chorchaJobRunning) {
      try {
        await fetch('/api/chorcha-job/stop', { method: 'POST' });
      } catch {
        // ignore stop failure
      }
    }
  };

  const readSseEndpoint = async (endpoint: string, payload: unknown) => {
    streamAbortRef.current?.abort();
    const controller = new AbortController();
    streamAbortRef.current = controller;

    setStreaming(true);
    setError(null);
    setStatusMsg(null);
    setCrawlLogs([]);
    setProgress({ current: 0, total: 0 });

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        const text = await res.text();
        throw new Error(text || `HTTP ${res.status}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const chunks = buffer.split('\n\n');
        buffer = chunks.pop() ?? '';

        for (const chunk of chunks) {
          const line = chunk.split('\n').find((l) => l.startsWith('data: '));
          if (!line) continue;

          try {
            const ev = JSON.parse(line.slice(6));
            if (ev.totalPages) {
              setProgress({
                current: ev.pageIndex ?? 0,
                total: ev.totalPages,
              });
            }
            if (ev.type === 'error') {
              setError(ev.message);
            } else if (ev.type === 'complete') {
              setStatusMsg(ev.message);
            }
            appendLog({
              type: ev.type,
              message: ev.message,
              url: ev.url,
              savedCount: ev.savedCount,
            });
          } catch {
            // ignore partial JSON chunk
          }
        }
      }

      await onQuestionsSaved();
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        setStatusMsg('Harvest stopped. All extracted questions up to this point are safely saved.');
        await onQuestionsSaved();
      } else {
        setError(err instanceof Error ? err.message : 'Crawl stream failed');
      }
    } finally {
      setStreaming(false);
      streamAbortRef.current = null;
    }
  };

  const runMegaHarvest = () => {
    if (selectedBatches.length === 0 || selectedDepts.length === 0) {
      setError('Select at least one Batch and one Department.');
      return;
    }
    readSseEndpoint('/api/mega-harvest', {
      targetPreset: megaPreset,
      batches: selectedBatches,
      departments: selectedDepts,
      categories: selectedCategories.length > 0 ? selectedCategories : undefined,
      includeBanglaMmluScience,
    });
  };

  const applyChorchaJobSnapshot = async (
    job: {
      running: boolean;
      processed: number;
      totalPages: number;
      savedCount: number;
      statusMessage: string;
      logs: string[];
      error: string | null;
    },
    refreshStats: boolean
  ) => {
    setChorchaJobRunning(job.running);
    setStreaming(job.running);
    if (job.totalPages > 0) {
      setProgress({ current: job.processed, total: job.totalPages });
    }
    if (job.statusMessage) setStatusMsg(job.statusMessage);
    if (Array.isArray(job.logs) && job.logs.length > 0) {
      setCrawlLogs(
        job.logs
          .slice()
          .reverse()
          .map((msg, idx) => ({
            id: `bg-${idx}-${msg.slice(0, 12)}`,
            type: msg.startsWith('ERROR') ? 'error' : 'status',
            message: msg,
          }))
      );
    }
    if (job.error) setError(job.error);
    if (refreshStats) {
      await onQuestionsSaved();
    }
  };

  useEffect(() => {
    let active = true;
    let tickCount = 0;

    const pollOnce = async () => {
      try {
        const res = await fetch('/api/chorcha-job/status');
        if (!res.ok || !active) return;
        const job = await res.json();
        if (!active) return;
        if (job.running) {
          hasAutoStartedRef.current = true;
          tickCount += 1;
          await applyChorchaJobSnapshot(job, tickCount % 2 === 0);
          if (!chorchaPollRef.current) {
            chorchaPollRef.current = window.setInterval(() => {
              void pollOnce();
            }, 2000);
          }
        } else if (chorchaPollRef.current) {
          window.clearInterval(chorchaPollRef.current);
          chorchaPollRef.current = null;
          await applyChorchaJobSnapshot(job, true);
        } else {
          if (job.startedAt && job.logs?.length > 0) {
            await applyChorchaJobSnapshot(job, false);
          }
          if (autoChorchaOnOpen && !hasAutoStartedRef.current) {
            hasAutoStartedRef.current = true;
            await runChorchaHarvest();
          }
        }
      } catch {
        // ignore transient poll error
      }
    };

    void pollOnce();

    return () => {
      active = false;
      if (chorchaPollRef.current) {
        window.clearInterval(chorchaPollRef.current);
        chorchaPollRef.current = null;
      }
    };
  }, []);

  const toggleAutoChorcha = (checked: boolean) => {
    setAutoChorchaOnOpen(checked);
    try {
      localStorage.setItem('boardbank_auto_chorcha', String(checked));
    } catch {
      // ignore storage error
    }
  };

  const runChorchaHarvest = async () => {
    setError(null);
    setCrawlLogs([]);
    setProgress({ current: 0, total: 0 });
    setStatusMsg('Starting server-side Chorcha background harvest...');
    try {
      const res = await fetch('/api/chorcha-job/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetCount: chorchaCount,
          keyword: chorchaKeyword.trim() || undefined,
          scienceOnly: chorchaScienceOnly,
        }),
      });
      const job = await res.json();
      if (!res.ok) throw new Error(job.error || 'Failed to start Chorcha job');
      await applyChorchaJobSnapshot(job, false);

      if (chorchaPollRef.current) {
        window.clearInterval(chorchaPollRef.current);
      }
      let pollTick = 0;
      chorchaPollRef.current = window.setInterval(async () => {
        try {
          const r = await fetch('/api/chorcha-job/status');
          if (!r.ok) return;
          const next = await r.json();
          pollTick += 1;
          if (next.running) {
            await applyChorchaJobSnapshot(next, pollTick % 2 === 0);
          } else {
            if (chorchaPollRef.current) {
              window.clearInterval(chorchaPollRef.current);
              chorchaPollRef.current = null;
            }
            await applyChorchaJobSnapshot(next, true);
          }
        } catch {
          // ignore transient poll error
        }
      }, 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start Chorcha harvest');
      setStreaming(false);
      setChorchaJobRunning(false);
    }
  };

  const runKeepOnlyChorcha = async () => {
    setDeduping(true);
    setError(null);
    try {
      const res = await fetch('/api/questions/chorcha-only', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to clean non-Chorcha questions');
      setStatusMsg(
        `Removed ${data.removedCount.toLocaleString()} non-Chorcha records. Spreadsheet now holds ${data.afterCount.toLocaleString()} Chorcha-only questions.`
      );
      if (onResetVaultFromServer) {
        await onResetVaultFromServer();
      } else {
        await onQuestionsSaved();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cleanup failed');
    } finally {
      setDeduping(false);
    }
  };

  const loadEducatumCatalog = async (groupId?: number, subjectId?: number) => {
    setEducatumLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (groupId) qs.set('groupId', String(groupId));
      if (subjectId) qs.set('subjectId', String(subjectId));
      const res = await fetch(`/api/educatum/catalog?${qs.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load Educatum catalog');
      setEducatumCatalog({
        groups: data.groups || [],
        subjects: data.subjects || [],
        chapters: data.chapters || [],
        activeGroupId: data.activeGroup?.id ?? groupId ?? data.groups?.[0]?.id,
        activeSubjectId: data.activeSubject?.id ?? subjectId ?? data.subjects?.[0]?.id,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Educatum catalog');
    } finally {
      setEducatumLoading(false);
    }
  };

  const copyEducatumExporterScript = async () => {
    const scopeLiteral = JSON.stringify(educatumScope);
    const script = `(async()=>{const SCOPE=${scopeLiteral};const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));const parsePage=(h)=>{const d=new DOMParser().parseFromString(h,"text/html");const e=d.querySelector("[data-page]");return e?JSON.parse(e.getAttribute("data-page")||"{}"):null};const xsrf=()=>{const m=document.cookie.match(/(?:^|;\\s*)XSRF-TOKEN=([^;]+)/);return m?decodeURIComponent(m[1]):""};const deptFor=(gName)=>{if(!gName)return"Common";if(gName.includes("বিজ্ঞান"))return"Science";if(gName.includes("মানবিক"))return"Arts";if(gName.includes("ব্যবসায়")||gName.includes("ব্যবসায়"))return"Commerce";return"Common"};const dlJson=(list,name)=>{if(!list.length)return;const b=new Blob([JSON.stringify(list,null,2)],{type:"application/json"});const a=document.createElement("a");a.href=URL.createObjectURL(b);a.download=name;a.click()};const saveFrom=(pd,chName,dept,map)=>{const qs=pd?.props?.questions||[];const sub=pd?.props?.exam?.subject?.name||pd?.props?.subject?.name||"";for(const q of qs){if(!q?.question||!q?.correct_answer)continue;map.set(sub+"|"+q.question,{level:"HSC",department:dept,subject:sub,chapter:chName||pd?.props?.chapter?.name||"Educatum MCQ World",board:"All Boards",year:2024,question:q.question,option_a:q.option_a,option_b:q.option_b,option_c:q.option_c,option_d:q.option_d,correct_answer:q.correct_answer,explanation:q.explanation||"",sourceUrl:"https://educatumschool.com/mcq-world",sourceTitle:"Educatum School MCQ World",verified:true})}return qs.length};const postJson=async(url,body)=>{for(let a=0;a<2;a++){const r=await fetch(url,{method:"POST",credentials:"include",headers:{"Content-Type":"application/json","X-XSRF-TOKEN":xsrf()},body:JSON.stringify(body)});if(r.status===429&&a===0){await sleep(3000);continue}return r}throw new Error("HTTP 429")};const finishExam=async(id,chName,dept,map)=>{await postJson("/mcq-world/"+id+"/submit",{answers:{}});const r=await fetch("/mcq-world/"+id+"/result",{credentials:"include"});return saveFrom(parsePage(await r.text()),chName,dept,map)};try{const idx=parsePage(await(await fetch("/mcq-world",{credentials:"include"})).text());if(!idx?.props?.auth?.user){alert("Age educatumschool.com e login kore nao!");return}if(idx.props.inProgress?.id){const activeMap=new Map();console.log("Saving active exam #"+idx.props.inProgress.id+"...");await finishExam(idx.props.inProgress.id,"Active Exam","Science",activeMap);dlJson(Array.from(activeMap.values()),"educatum-active-exam-"+activeMap.size+".json")}let gs=[...(idx.props.groups||[])];if(SCOPE!=="ALL"){gs=gs.filter(g=>(g.name||"").includes(SCOPE))}else{const order=["Science","Common","Commerce","Arts"];gs.sort((a,b)=>order.indexOf(deptFor(a.name))-order.indexOf(deptFor(b.name)))}for(const g of gs){const dept=deptFor(g.name);const gMap=new Map();console.log("=== Starting "+g.name+" ("+dept+") ===");try{const grp=parsePage(await(await fetch("/mcq-world/group/"+g.id,{credentials:"include"})).text());for(const sub of(grp?.props?.subjects||[])){const sd=parsePage(await(await fetch("/mcq-world/subject/"+sub.id,{credentials:"include"})).text());for(const ch of(sd?.props?.chapters||[])){const passes=ch.count>100?Math.min(5,Math.ceil(ch.count/55)):1;for(let p=0;p<passes;p++){try{const sr=await postJson("/mcq-world/start",{chapter_ids:[ch.id],total:Math.min(100,Math.max(5,ch.count||100)),duration:20,negative_mark:0});const m=sr.url.match(/\\/mcq-world\\/(\\d+)/);if(m)await finishExam(m[1],sub.name+" — "+ch.name,dept,gMap)}catch(err){console.warn("Retry/skip "+ch.name+":",err);await sleep(1200)}await sleep(250)}console.log("["+dept+" | "+sub.name+"] "+ch.name+" -> Group saved: "+gMap.size)}}}finally{const list=Array.from(gMap.values());dlJson(list,"educatum-"+dept.toLowerCase()+"-"+list.length+".json");console.log("DOWNLOADED "+dept+": "+list.length+" MCQs!")}}}catch(e){console.error("Educatum export error:",e)}})();`;
    await navigator.clipboard.writeText(script);
    setCopiedScript('educatum');
    setStatusMsg(
      `Educatum ${educatumScope === 'ALL' ? 'ALL-Sections (Science + Arts + Commerce + Common)' : educatumScope} script copied! Now go to educatumschool.com/mcq-world tab -> F12 -> Console -> Paste & Enter.`
    );
  };

  const copyChorchaExporterScript = async () => {
    const script = `(()=>{const clean=(el)=>{const c=el.cloneNode(true);c.querySelectorAll(".katex-mathml,script,style").forEach(n=>n.remove());return(c.innerText||c.textContent||"").replace(/\\u200B/g,"").replace(/\\s+/g," ").trim()};const crumbs=Array.from(document.querySelectorAll("nav a, [class*=breadcrumb] a, [class*=breadcrumb] span")).map(e=>e.textContent?.trim()).filter(Boolean);const heading=(document.querySelector("h1,h2")?.innerText||"").trim();const pageTitle=(document.title||"").replace(/\\s*-\\s*চর্চা.*$/,"").trim();const chapterName=heading||crumbs[crumbs.length-1]||pageTitle||"Chorcha Pro";const subjectHint=crumbs.find(c=>/(পদার্থ|রসায়ন|রসায়ন|জীববিজ্ঞান|গণিত|বাংলা|ইংরেজি|তথ্য|physics|chemistry|biology|math|ict|english|bangla)/i.test(c))||"";const out=[];const seen=new Set();const boxes=Array.from(document.querySelectorAll("div,section,article")).filter(box=>{const btns=box.querySelectorAll(":scope > button, :scope > div > button");return btns.length>=2&&btns.length<=5&&box.querySelectorAll(".qDybqa_card").length>=1});for(const box of boxes){const cards=Array.from(box.querySelectorAll(".qDybqa_card"));const qText=clean(cards[0]).replace(/^[০-৯\\d]+[.)।:\\-\\s]+/u,"").trim();if(!qText||qText.length<6||seen.has(qText))continue;const btns=Array.from(box.querySelectorAll("button"));const opts=[];let ansIdx=-1;btns.forEach((b,idx)=>{const cls=(b.className||"")+" "+(b.innerHTML||"");if(cls.includes("017A47")||cls.includes("emerald")||cls.includes("green"))ansIdx=idx;const oc=b.querySelector(".qDybqa_card");const ot=(oc?clean(oc):clean(b)).replace(/^[কখগঘA-D০-৯\\d][.)।:\\-\\s]*/u,"").trim();if(ot)opts.push(ot)});if(opts.length>=2&&ansIdx>=0){while(opts.length<4)opts.push("উপরের কোনোটিই নয়");seen.add(qText);const tag=box.querySelector(".tag,span[class*=tag-]")?.textContent?.trim()||"";const localChap=box.closest("section,article")?.querySelector("h2,h3")?.innerText?.trim()||chapterName;out.push({level:"HSC",subject:subjectHint,chapter:localChap,board:tag||"Chorcha Pro",year:0,question:qText,options:opts.slice(0,4),correctOptionIndex:ansIdx,sourceUrl:location.href,sourceTitle:"Chorcha Pro Archive",verified:true})}}if(out.length){const safeName=(chapterName||"chorcha-pro").replace(/[^\\p{L}\\p{N}_-]+/gu,"-").slice(0,40);const blob=new Blob([JSON.stringify(out,null,2)],{type:"application/json"});const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=safeName+"-"+out.length+".json";a.click();alert("Exported "+out.length+" Chorcha questions with chapter ("+chapterName+")! Upload this file into BoardBank.")}else{alert("Open a Chorcha practice/archive/solution page with visible answers first, then run again.")}})();`;
    await navigator.clipboard.writeText(script);
    setCopiedScript('chorcha');
    setStatusMsg(
      'Chorcha Pro Page Exporter copied! Open any Chorcha Pro archive/solution page where questions & answers are visible, press F12 -> Console, paste & Enter.'
    );
  };

  const copyPcOneLinerCommand = async () => {
    setError(null);
    try {
      const res = await fetch('/chorcha-local.mjs');
      if (!res.ok) throw new Error('Failed to load chorcha-local.mjs');
      const sourceText = await res.text();
      const bytes = new TextEncoder().encode(sourceText);
      let binary = '';
      const CHUNK = 8192;
      for (let i = 0; i < bytes.length; i += CHUNK) {
        binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
      }
      const b64 = btoa(binary);
      const cmd = `mkdir "$HOME\\chorcha" -Force | Out-Null; cd "$HOME\\chorcha"; [IO.File]::WriteAllBytes("chorcha-local.mjs",[Convert]::FromBase64String("${b64}")); if (!(Test-Path node_modules\\cheerio)) { npm init -y | Out-Null; npm install cheerio }; node chorcha-local.mjs`;
      await navigator.clipboard.writeText(cmd);
      setCopiedScript('pc');
      setStatusMsg(
        'PC PowerShell command copied! Open PowerShell on Windows (Win+R -> powershell -> Enter), press Ctrl+V and Enter — no file download needed.'
      );
      window.setTimeout(() => setCopiedScript((prev) => (prev === 'pc' ? null : prev)), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not copy PC command');
    }
  };

  const uploadRawInChunks = async (
    rawContent: string,
    fileLabel: string,
    defaultCategory: ExamCategory,
    defaultSubject: string
  ): Promise<{ savedCount: number; parsedCount: number; skippedCount: number }> => {
    const trimmed = rawContent.trimStart();
    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed);
        const arr: unknown[] | null = Array.isArray(parsed)
          ? parsed
          : parsed && typeof parsed === 'object'
            ? (parsed.questions ?? parsed.data ?? parsed.items ?? parsed.rows ?? null)
            : null;
        if (Array.isArray(arr) && arr.length > 0) {
          const CHUNK = 2500;
          const totalChunks = Math.ceil(arr.length / CHUNK);
          let savedCount = 0;
          let parsedCount = 0;
          let skippedCount = 0;
          for (let i = 0; i < arr.length; i += CHUNK) {
            const chunkIdx = Math.floor(i / CHUNK) + 1;
            const chunk = arr.slice(i, i + CHUNK);
            setStatusMsg(
              `Uploading ${fileLabel}: batch ${chunkIdx}/${totalChunks} (${savedCount} new saved so far)...`
            );
            const res = await fetch('/api/import-feed', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                records: chunk,
                defaultCategory,
                defaultSubject,
              }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(`${fileLabel} (batch ${chunkIdx}): ${data.error || 'Import failed'}`);
            savedCount += data.savedCount ?? 0;
            parsedCount += data.parsedCount ?? 0;
            skippedCount += data.skippedCount ?? 0;
          }
          return { savedCount, parsedCount, skippedCount };
        }
      } catch (parseErr) {
        if (parseErr instanceof Error && parseErr.message.includes('batch')) throw parseErr;
        // Fall through to rawContent path for JSONL/CSV
      }
    }

    const res = await fetch('/api/import-feed', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rawContent,
        defaultCategory,
        defaultSubject,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(`${fileLabel}: ${data.error || 'Import failed'}`);
    return {
      savedCount: data.savedCount ?? 0,
      parsedCount: data.parsedCount ?? 0,
      skippedCount: data.skippedCount ?? 0,
    };
  };

  const handleBrowserExportUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0) return;
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      if (onMergeUploadedFiles) {
        const validFiles = files.filter((f) => {
          const l = f.name.toLowerCase();
          return l.endsWith('.json') || l.endsWith('.zip');
        });
        if (validFiles.length === 0) {
          throw new Error('শুধু .json অথবা .zip ফাইল দাও।');
        }
        setStatusMsg('Reading file(s) & checking duplicates against your saved bank...');
        const { entries, summaries } = await readFilesIntoRawEntries(validFiles, (msg) =>
          setStatusMsg(msg)
        );
        const out = await onMergeUploadedFiles(entries, summaries);
        setStatusMsg(
          `Imported ${validFiles.length} file(s) into your saved bank: +${out.addedUnique.toLocaleString()} new unique (MCQ +${out.addedMcq.toLocaleString()} · CQ +${out.addedCq.toLocaleString()}), ${out.duplicatesInEntry.toLocaleString()} duplicates skipped. Total saved: ${out.uniqueTotal.toLocaleString()} Qs.`
        );
        return;
      }

      let totalSaved = 0;
      let totalParsed = 0;
      let totalSkipped = 0;
      for (const file of files) {
        const rawContent = await file.text();
        const res = await uploadRawInChunks(
          rawContent,
          file.name,
          'HSC',
          'General Knowledge (সাধারণ জ্ঞান)'
        );
        totalSaved += res.savedCount;
        totalParsed += res.parsedCount;
        totalSkipped += res.skippedCount;
      }
      setStatusMsg(
        `Imported ${files.length} file(s)! +${totalSaved} new verified questions added (${totalParsed} parsed, ${totalSkipped} duplicates skipped).`
      );
      if (totalSaved > 0) await onQuestionsSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import uploaded file(s)');
    } finally {
      setBusy(false);
    }
  };

  const runDedupeBank = async () => {
    setDeduping(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/questions/dedupe', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Deduplication failed');
      await onQuestionsSaved();
      setStatusMsg(
        `Bank verified & organized: ${data.afterCount} clean questions (${data.removedLowQuality ?? 0} synthetic/invalid purged, ${data.removedDuplicates} duplicates removed, ${data.normalizedCount} rows standardized by Batch / Dept / Subject / Year).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Deduplication failed');
    } finally {
      setDeduping(false);
    }
  };

  const runOpenDatasetBulk = () => {
    readSseEndpoint('/api/import-dataset-bulk', {
      presetId: selectedPresetId,
      batches: datasetBatches,
    });
  };

  const runDeepWebCrawl = () => {
    readSseEndpoint('/api/deep-crawl', {
      level: crawlCategory,
      board: crawlBoard,
      subject: crawlSubject,
      year: crawlYear,
      type: crawlType,
      customQuery: customQuery.trim() || undefined,
      maxSites,
    });
  };

  const runSiteCrawl = async () => {
    if (!siteUrl.trim()) {
      setError('Enter a starting website URL.');
      return;
    }

    const hintsPayload = {
      level: siteHintLevel,
      subject: siteHintSubject.trim() || 'AUTO',
      sessionCookie: siteCookie.trim() || undefined,
    };

    if (singlePreviewMode) {
      setBusy(true);
      setError(null);
      setStatusMsg(null);
      try {
        const res = await fetch('/api/scrape-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: siteUrl.trim(),
            hints: hintsPayload,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Scrape failed');
        const items = Array.isArray(data.questions) ? data.questions : [];
        setDrafts(items);
        setStatusMsg(
          `Extracted ${items.length} questions from "${data.pageTitle}". Review below and save.`
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Scrape failed');
      } finally {
        setBusy(false);
      }
      return;
    }

    readSseEndpoint('/api/crawl-site', {
      startUrl: siteUrl.trim(),
      maxPages,
      hints: hintsPayload,
    });
  };

  const runFeedImport = async () => {
    if (!feedUrl.trim() && !feedRaw.trim()) {
      setError('Enter a JSON/JSONL/CSV URL or upload a dataset file.');
      return;
    }
    setBusy(true);
    setError(null);
    setStatusMsg(null);

    try {
      if (!feedUrl.trim() && feedRaw.trim()) {
        const data = await uploadRawInChunks(
          feedRaw.trim(),
          'Custom Dataset',
          feedCategory,
          feedSubject
        );
        await onQuestionsSaved();
        setStatusMsg(
          `Imported ${data.savedCount} new questions (${data.parsedCount} parsed, ${data.skippedCount} duplicates skipped).`
        );
        setFeedRaw('');
        return;
      }

      const res = await fetch('/api/import-feed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          feedUrl: feedUrl.trim() || undefined,
          rawContent: feedRaw.trim() || undefined,
          defaultCategory: feedCategory,
          defaultSubject: feedSubject,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Dataset import failed');

      await onQuestionsSaved();
      setStatusMsg(
        `Imported ${data.savedCount} new questions (${data.parsedCount} parsed, ${data.skippedCount} duplicates skipped).`
      );
      setFeedRaw('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dataset import failed');
    } finally {
      setBusy(false);
    }
  };

  const runRawParse = async () => {
    if (!rawText.trim() && !imagePreview) {
      setError('Paste raw question text/HTML or upload a question paper image.');
      return;
    }
    setBusy(true);
    setError(null);
    setStatusMsg(null);

    try {
      const res = await fetch('/api/parse-raw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: rawText.trim() || undefined,
          imageBase64: imagePreview || undefined,
          mimeType: imageMimeType || undefined,
          hints: {
            level: rawHintLevel,
            subject: rawHintSubject.trim() || 'AUTO',
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Parsing failed');

      const items = Array.isArray(data.questions) ? data.questions : [];
      setDrafts(items);
      setStatusMsg(`Parsed ${items.length} structured questions. Review below and save.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse input');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDrafts = async () => {
    if (drafts.length === 0) return;
    setSaving(true);
    setError(null);

    try {
      const res = await fetch('/api/questions/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ questions: drafts }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Save failed');

      await onQuestionsSaved();
      const added = data.added?.length ?? 0;
      const skipped = data.skippedDuplicates ?? 0;
      setStatusMsg(
        `Saved ${added} new questions to Spreadsheet${
          skipped > 0 ? ` (${skipped} duplicates skipped)` : ''
        }.`
      );
      setDrafts([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save questions');
    } finally {
      setSaving(false);
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageMimeType(file.type || 'image/png');
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setImagePreview(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleDatasetFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setFeedRaw(reader.result);
    };
    reader.readAsText(file, 'utf-8');
  };

  const activeSpec = OPEN_DATASET_SPECS.find((s) => s.id === selectedPresetId);

  return (
    <div className="space-y-6">
      {/* Front-Page Live Collection Overview: Total, MCQ, CQ & New Collection */}
      <div className="space-y-3">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Collected Bank (Server)
            </div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {(stats?.total ?? 0).toLocaleString()}
            </div>
            <div className="mt-1 text-[11px] text-emerald-700 font-medium">
              {vaultNote ? vaultNote : `Browser Saved: ${vaultCount.toLocaleString()} Qs`}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
              MCQ Collected
            </div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-emerald-700">
              {(stats?.mcqCount ?? 0).toLocaleString()}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {mergedSummary
                ? `Merged MCQ: ${mergedSummary.mcq.toLocaleString()}`
                : 'Multiple-choice questions'}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-indigo-700">
              CQ / Written Collected
            </div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-indigo-700">
              {((stats?.cqCount ?? 0) + (stats?.writtenCount ?? 0)).toLocaleString()}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {mergedSummary
                ? `Merged CQ: ${mergedSummary.cq.toLocaleString()}`
                : `CQ ${(stats?.cqCount ?? 0).toLocaleString()} · Written ${(stats?.writtenCount ?? 0).toLocaleString()}`}
            </div>
          </div>

          <div className="bg-white border border-amber-200 rounded-xl px-4 py-3.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-700">
              New Collection (এই সেশন)
            </div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-amber-700">
              +{sessionNewCounts.total.toLocaleString()}
            </div>
            <div className="mt-1 text-[11px] text-slate-600 font-mono tabular-nums">
              MCQ +{sessionNewCounts.mcq.toLocaleString()} · CQ +{sessionNewCounts.cq.toLocaleString()}
            </div>
          </div>
        </div>

        {collectionEntries.length > 0 && (
          <div className="bg-amber-50/60 border border-amber-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
            <span className="font-semibold text-amber-900 whitespace-nowrap">
              প্রতি এন্ট্রিতে নতুন সংগ্রহ:
            </span>
            {collectionEntries.slice(0, 5).map((entry) => (
              <span
                key={entry.id}
                className="font-mono tabular-nums text-slate-800 whitespace-nowrap"
              >
                <span className="text-slate-500">{entry.time}</span>{' '}
                <strong className="text-emerald-700">+{entry.addedTotal.toLocaleString()}</strong>{' '}
                <span className="text-slate-500">
                  (M+{entry.addedMcq.toLocaleString()} · C+{entry.addedCq.toLocaleString()})
                </span>
              </span>
            ))}
          </div>
        )}

        {/* Quick Navigation & Export Bar */}
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <button
              type="button"
              onClick={onViewRecords}
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 underline underline-offset-4 cursor-pointer"
            >
              Open Practice &amp; Bank
            </button>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            {onOpenMerge && (
              <>
                <button
                  type="button"
                  onClick={onOpenMerge}
                  className="text-xs font-semibold text-slate-700 hover:text-slate-900 underline underline-offset-4 cursor-pointer"
                >
                  Open Merge &amp; Mark
                </button>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
              </>
            )}
            <button
              type="button"
              onClick={onOpenSources}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>Browse All Source Links</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { fmt: 'xlsx', label: 'Excel (.xlsx)', primary: true },
                { fmt: 'csv', label: 'CSV' },
                { fmt: 'json', label: 'JSON' },
                { fmt: 'sql', label: 'SQL' },
                { fmt: 'ts', label: 'TS' },
              ] as Array<{ fmt: ExportFormat; label: string; primary?: boolean }>
            ).map((item) => (
              <button
                key={item.fmt}
                type="button"
                onClick={() =>
                  void exportQuestionsDownload(item.fmt, {
                    useServer: true,
                  }).catch((err) => setError(err instanceof Error ? err.message : 'Export failed'))
                }
                className={
                  item.primary
                    ? 'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer'
                    : 'inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer'
                }
              >
                {item.primary ? (
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </div>

        {(mergedSummary || checkpoint) && (
          <div className="bg-slate-900 text-slate-100 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {mergedSummary ? (
                <>
                  <span className="font-semibold text-emerald-300">
                    Saved Merged Bank: {mergedSummary.total.toLocaleString()} Qs
                  </span>
                  <span className="text-slate-400">
                    (MCQ {mergedSummary.mcq.toLocaleString()} · CQ{' '}
                    {mergedSummary.cq.toLocaleString()} · Marked {mergedSummary.markedPct}%)
                  </span>
                </>
              ) : checkpoint ? (
                <>
                  <span className="font-semibold text-emerald-300">
                    Saved Checkpoint: {checkpoint.totalUnique.toLocaleString()} Qs
                  </span>
                  <span className="text-slate-400">
                    (MCQ {checkpoint.mcqCount.toLocaleString()} · CQ{' '}
                    {(checkpoint.cqCount + checkpoint.writtenCount).toLocaleString()} · Marked{' '}
                    {checkpoint.markedPct}%)
                  </span>
                </>
              ) : null}
              {checkpoint && checkpoint.gapSubjects.length > 0 && (
                <span className="text-amber-300 font-mono text-[11px]">
                  · Next gaps: {checkpoint.gapSubjects.slice(0, 4).map((g) => g.subjectId).join(', ')}
                </span>
              )}
            </div>
            {onOpenMerge && (
              <button
                type="button"
                onClick={onOpenMerge}
                className="text-[11px] font-semibold text-emerald-300 hover:text-emerald-200 underline cursor-pointer"
              >
                Open Merge &amp; Mark
              </button>
            )}
          </div>
        )}
      </div>

      {/* Main Scraper Engine Workspace */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">
              High-Speed Multi-Source Scraper & Dataset Harvester
            </h1>
            <p className="text-sm text-slate-500 mt-0.5">
              8x concurrent sitemaps, auto-pagination, and verified Hugging Face / GitHub CSV loaders
              with strict synthetic-slop filtering.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setActiveTab('bulk_bd')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'bulk_bd'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Play className="w-3.5 h-3.5" />
              <span>Mega Harvest (5k–30k+)</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('feed')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'feed'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              <span>Open Datasets Bulk</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('site_crawl')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'site_crawl'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Site Crawler</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('deep_crawl')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'deep_crawl'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Radar className="w-3.5 h-3.5" />
              <span>Web Search</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('raw')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'raw'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Paste / OCR</span>
            </button>
          </div>
        </div>

        {/* Always-Visible Logged-In Browser Sync Bar for Educatum (All Sections 75k+) & Chorcha Pro */}
        <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-emerald-950">
                Educatum (75,738 Qs · All Sections) &amp; Chorcha Browser Exporter
              </h2>
              <p className="text-xs text-emerald-900 mt-0.5">
                তোমার খোলা <span className="font-mono font-semibold">educatumschool.com/mcq-world</span> ট্যাবে{' '}
                <span className="font-mono font-semibold">F12 → Console</span>-এ গিয়ে কোডটি Paste করে Enter দাও (প্রথমবার হলে আগে <span className="font-mono">allow pasting</span> লিখবে)। প্রতিটি সেকশন শেষ হওয়ার সাথে সাথেই <span className="font-mono">.json</span> ডাউনলোড হবে — তারপর ডানদিকের আপলোড বাটনে একসাথে দিয়ে দাও।
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={educatumScope}
              onChange={(e) =>
                setEducatumScope(
                  e.target.value as 'ALL' | 'বিজ্ঞান' | 'মানবিক' | 'ব্যবসায়' | 'আবশ্যিক'
                )
              }
              className="px-3 py-2 text-xs font-medium bg-white border border-emerald-300 rounded-lg text-slate-800 focus:outline-none focus:border-emerald-700"
            >
              <option value="ALL">All 4 Sections (75,738 Qs)</option>
              <option value="বিজ্ঞান">Science / বিজ্ঞান (9,616 Qs)</option>
              <option value="আবশ্যিক">Compulsory / আবশ্যিক (5,597 Qs)</option>
              <option value="ব্যবসায়">Commerce / ব্যবসায় শিক্ষা (8,617 Qs)</option>
              <option value="মানবিক">Arts / মানবিক (51,908 Qs)</option>
            </select>

            <button
              type="button"
              onClick={copyEducatumExporterScript}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 transition-colors cursor-pointer"
            >
              {copiedScript === 'educatum' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>
                {copiedScript === 'educatum'
                  ? 'Copied Educatum Script!'
                  : '1. Copy Educatum Auto-Exporter'}
              </span>
            </button>

            <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-white text-emerald-950 border border-emerald-300 rounded-lg hover:bg-emerald-100/60 cursor-pointer transition-colors">
              <Upload className="w-3.5 h-3.5" />
              <span>{busy ? 'Merging...' : '2. Upload .json / .zip (Auto-Dedupe)'}</span>
              <input
                type="file"
                accept=".json,.zip"
                multiple
                disabled={busy}
                onChange={handleBrowserExportUpload}
                className="hidden"
              />
            </label>

            <button
              type="button"
              onClick={copyChorchaExporterScript}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {copiedScript === 'chorcha' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>
                {copiedScript === 'chorcha'
                  ? 'Copied Chorcha Script!'
                  : 'Copy Chorcha Pro Page Exporter'}
              </span>
            </button>
          </div>
        </div>

        {/* TAB 1: Single 1-Click Mega Harvest (5,000 - 15,000+ Unique Questions) */}
        {activeTab === 'bulk_bd' && (
          <div className="space-y-5">
            <p className="text-sm text-slate-600">
              Collects <span className="font-semibold text-slate-900">5,000 to 30,000+</span>{' '}
              verified real BD exam questions (defaulting to{' '}
              <span className="font-semibold text-emerald-700">Science</span> first; Arts & Commerce
              ready anytime) across{' '}
              <span className="font-mono text-xs text-slate-800">BEnQA</span>,{' '}
              <span className="font-mono text-xs text-slate-800">BanglaMedQA (BD MBBS/BDS)</span>,{' '}
              <span className="font-mono text-xs text-slate-800">OurSchool</span>,{' '}
              <span className="font-mono text-xs text-slate-800">LessonKits</span>,{' '}
              <span className="font-mono text-xs text-slate-800">Satt Academy</span> &{' '}
              <span className="font-mono text-xs text-slate-800">Proborton</span> — auto-sorted by{' '}
              <span className="font-semibold text-slate-800">Batch → Dept → Subject → Year (20xx)</span>{' '}
              with strict duplicate & quality filtering.
            </p>

            {/* Batch & Department Selectors */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-4 space-y-2">
                <div className="text-xs font-semibold text-slate-700">1. Select Batch</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
                  {BATCH_LEVELS.map((b) => {
                    const checked = selectedBatches.includes(b.id);
                    const count = stats?.byBatch?.[b.id] ?? 0;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        disabled={streaming}
                        onClick={() => toggleBatchSelection(b.id)}
                        className={`text-left px-3.5 py-3 rounded-xl border transition-colors flex items-center justify-between gap-2.5 ${
                          checked
                            ? 'border-emerald-600 bg-emerald-50/40'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div>
                          <div className="text-sm font-semibold text-slate-900">{b.label}</div>
                          <div className="text-xs font-mono tabular-nums text-emerald-700">
                            {count} stored
                          </div>
                        </div>
                        <div
                          className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                            checked
                              ? 'bg-emerald-700 border-emerald-700 text-white'
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {checked && <Check className="w-3 h-3" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="lg:col-span-8 space-y-2">
                <div className="text-xs font-semibold text-slate-700">
                  2. Select Department (Science, Arts, Commerce, Common)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {DEPARTMENTS.map((dept) => {
                    const checked = selectedDepts.includes(dept.id);
                    const count = stats?.byDepartment?.[dept.id] ?? 0;
                    return (
                      <button
                        key={dept.id}
                        type="button"
                        disabled={streaming}
                        onClick={() => toggleDeptSelection(dept.id)}
                        className={`text-left px-3.5 py-3 rounded-xl border transition-colors flex items-center justify-between gap-2.5 ${
                          checked
                            ? 'border-emerald-600 bg-emerald-50/40'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 truncate">
                            {dept.label}
                          </div>
                          <div className="text-xs font-mono tabular-nums text-emerald-700">
                            {count} stored
                          </div>
                        </div>
                        <div
                          className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                            checked
                              ? 'bg-emerald-700 border-emerald-700 text-white'
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {checked && <Check className="w-3 h-3" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* 3. Target Exam Track Focus */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-700">
                  3. Focus Exam Tracks (Leave empty for all tracks)
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    disabled={streaming}
                    onClick={() => setSelectedCategories(['Engineering', 'Medical', 'HSC'])}
                    className="text-emerald-700 hover:text-emerald-800 font-semibold"
                  >
                    BUET + Medical + HSC
                  </button>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <button
                    type="button"
                    disabled={streaming}
                    onClick={() => setSelectedCategories(EXAM_CATEGORIES.map((c) => c.id))}
                    className="text-slate-600 hover:text-slate-900 font-medium"
                  >
                    Select All
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
                {EXAM_CATEGORIES.map((cat) => {
                  const checked = selectedCategories.includes(cat.id);
                  const count = stats?.byCategory?.[cat.id] ?? 0;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      disabled={streaming}
                      onClick={() => toggleCategorySelection(cat.id)}
                      className={`text-left px-2.5 py-2 rounded-lg border transition-colors flex items-center justify-between gap-1.5 ${
                        checked
                          ? 'border-emerald-600 bg-emerald-50/40'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 truncate">
                          {cat.shortLabel}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-emerald-700">
                          {count}
                        </div>
                      </div>
                      <div
                        className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 ${
                          checked
                            ? 'bg-emerald-700 border-emerald-700 text-white'
                            : 'border-slate-300 bg-white'
                        }`}
                      >
                        {checked && <Check className="w-2.5 h-2.5" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Scale Target + Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-3">
                <label className="text-xs font-medium text-slate-600">Target Volume:</label>
                <select
                  value={megaPreset}
                  disabled={streaming}
                  onChange={(e) =>
                    setMegaPreset(e.target.value as 'standard_5k' | 'deep_10k' | 'max_15k')
                  }
                  className="px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
                >
                  <option value="standard_5k">Standard · Unvisited Portal Batch + Pagination</option>
                  <option value="deep_10k">Deep · 15,000+ Full Chapters + Proborton 600</option>
                  <option value="max_15k">Max Full Archive · All Remaining Portals + 1.2k /question/</option>
                </select>

                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeBanglaMmluScience}
                    disabled={streaming}
                    onChange={(e) => setIncludeBanglaMmluScience(e.target.checked)}
                    className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                  />
                  <span>+ Include Bangla-MMLU Science Parquet (~35k+ MCQs, 4s)</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={streaming || deduping}
                  onClick={runDedupeBank}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg disabled:opacity-60 transition-colors whitespace-nowrap"
                >
                  {deduping ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>{deduping ? 'Organizing...' : 'Dedupe & Reorganize Bank'}</span>
                </button>

                {streaming && (
                  <button
                    type="button"
                    onClick={stopActiveStream}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                    <span>Stop</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={
                    streaming || selectedBatches.length === 0 || selectedDepts.length === 0
                  }
                  onClick={runMegaHarvest}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 transition-colors whitespace-nowrap"
                >
                  {streaming && !chorchaJobRunning ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Play className="w-4 h-4" />
                  )}
                  <span>
                    {streaming && !chorchaJobRunning
                      ? 'Mega Harvest Running...'
                      : 'Run 1-Click Mega Harvest'}
                  </span>
                </button>
              </div>
            </div>

            {/* Dedicated Chorcha 460k+ Public Sitemap Harvester */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Chorcha Public Sitemap Harvester (460,000+ /question/ URLs)
                  </h2>
                  <p className="text-xs text-slate-600">
                    Runs in the server background across all 9 public Chorcha sitemaps with
                    verified green (#017A47) answer keys, 6x paced concurrency, and auto-cooldown
                    recovery — safe to close this tab while the server runs.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    value={chorchaCount}
                    disabled={streaming}
                    onChange={(e) => setChorchaCount(Number(e.target.value))}
                    className="px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
                  >
                    <option value={1000}>1,000 Chorcha URLs (~18m)</option>
                    <option value={5000}>5,000 Chorcha URLs (~1.5h)</option>
                    <option value={15000}>15,000 Chorcha URLs (~4.5h)</option>
                    <option value={50000}>50,000 Chorcha URLs (Multi-session)</option>
                    <option value={500000}>All 460k+ Sitemap URLs (Auto-Resume)</option>
                  </select>

                  <input
                    type="text"
                    value={chorchaKeyword}
                    disabled={streaming}
                    onChange={(e) => setChorchaKeyword(e.target.value)}
                    placeholder="Topic/Keyword (optional, e.g. ভেক্টর, জৈব)"
                    className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600 w-56"
                  />

                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={chorchaScienceOnly}
                      disabled={streaming}
                      onChange={(e) => setChorchaScienceOnly(e.target.checked)}
                      className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                    />
                    <span>Science & ICT Only</span>
                  </label>

                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={autoChorchaOnOpen}
                      onChange={(e) => toggleAutoChorcha(e.target.checked)}
                      className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                    />
                    <span>Auto-scrape on open</span>
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {vaultCount > 0 && onDownloadVaultJson && (
                    <button
                      type="button"
                      onClick={() => void onDownloadVaultJson()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Browser Vault ({vaultCount.toLocaleString()} JSON)</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void copyPcOneLinerCommand()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-emerald-800 bg-white border border-emerald-300 hover:bg-emerald-50 rounded-lg transition-colors whitespace-nowrap"
                  >
                    {copiedScript === 'pc' ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedScript === 'pc' ? 'Copied PC Command!' : 'Copy PC Command'}</span>
                  </button>

                  <a
                    href="/chorcha-local.mjs"
                    download="chorcha-local.mjs"
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>PC Script (.mjs)</span>
                  </a>

                  <button
                    type="button"
                    disabled={streaming || deduping}
                    onClick={runKeepOnlyChorcha}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Keep Only Chorcha</span>
                  </button>

                  {streaming && (
                    <button
                      type="button"
                      onClick={stopActiveStream}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" />
                      <span>Stop</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={streaming}
                    onClick={runChorchaHarvest}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    {streaming ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Play className="w-3.5 h-3.5" />
                    )}
                    <span>{chorchaJobRunning ? 'Chorcha Running...' : 'Harvest Chorcha Public MCQs'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: Open Datasets Multi-Batch Harvester + Custom Feed */}
        {activeTab === 'feed' && (
          <div className="space-y-6">
            {/* Multi-Batch Open Datasets */}
            <div className="p-4 rounded-xl bg-slate-50/80 border border-slate-200 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Bulk Open Dataset Harvester (Hugging Face & GitHub)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Pull 500 to 3,000+ questions per run directly into your organized spreadsheet.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {OPEN_DATASET_SPECS.map((spec) => (
                  <button
                    key={spec.id}
                    type="button"
                    disabled={streaming}
                    onClick={() => setSelectedPresetId(spec.id)}
                    className={`text-left p-3 rounded-lg border transition-colors ${
                      selectedPresetId === spec.id
                        ? 'border-emerald-600 bg-white ring-1 ring-emerald-600/20'
                        : 'border-slate-200 bg-white/70 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-mono uppercase font-semibold text-emerald-700">
                        {spec.provider}
                      </span>
                      <span className="text-[11px] font-mono text-slate-600">
                        {spec.totalRowsLabel}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-slate-900 mt-1">{spec.name}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                      {spec.description}
                    </div>
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-200/80">
                <div className="flex items-center gap-3">
                  {activeSpec?.type === 'hf_parquet' ? (
                    <span className="text-xs text-slate-600">
                      Streams all 3 Hugging Face Parquet splits (~14 MB) in ~4 seconds with zero API
                      rate limits.
                    </span>
                  ) : activeSpec?.type === 'hf_paginated' ? (
                    <>
                      <label className="text-xs font-medium text-slate-600">
                        Rows to Fetch (100/batch):
                      </label>
                      <select
                        value={datasetBatches}
                        disabled={streaming}
                        onChange={(e) => setDatasetBatches(Number(e.target.value))}
                        className="px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
                      >
                        <option value={5}>500 rows (5 batches)</option>
                        <option value={10}>1,000 rows (10 batches)</option>
                        <option value={20}>2,000 rows (20 batches)</option>
                        <option value={30}>3,000 rows / Full BanglaMedQA (30 batches)</option>
                      </select>
                    </>
                  ) : activeSpec?.type === 'direct_url_list' ? (
                    <span className="text-xs text-slate-600">
                      Downloads full direct CDN dataset file(s) with zero API rate limits.
                    </span>
                  ) : (
                    <span className="text-xs text-slate-600">
                      Imports all 13 SSC & HSC Science CSV files (4,603 verified MCQs) automatically.
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  disabled={streaming}
                  onClick={runOpenDatasetBulk}
                  className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 transition-colors whitespace-nowrap"
                >
                  {streaming ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Database className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {streaming
                      ? 'Importing Batches...'
                      : `Bulk Import ${activeSpec?.name.split('(')[0].trim()}`}
                  </span>
                </button>
              </div>
            </div>

            {/* Single Custom Feed URL or File Upload */}
            <div className="space-y-3 pt-1">
              <div className="text-xs font-semibold text-slate-700">
                Or Import Custom JSON / JSONL / CSV URL or Local File
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
                <div className="lg:col-span-2">
                  <input
                    type="url"
                    value={feedUrl}
                    onChange={(e) => setFeedUrl(e.target.value)}
                    placeholder="https://raw.githubusercontent.com/.../questions.csv"
                    className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <select
                    value={feedCategory}
                    onChange={(e) => setFeedCategory(e.target.value as ExamCategory)}
                    className="w-full px-2.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
                  >
                    {EXAM_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.shortLabel}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={feedSubject}
                    onChange={(e) => setFeedSubject(e.target.value)}
                    placeholder="Default Subject"
                    className="w-full px-2.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="lg:col-span-2">
                  <textarea
                    rows={3}
                    value={feedRaw}
                    onChange={(e) => setFeedRaw(e.target.value)}
                    placeholder='Paste JSON, JSONL, or CSV rows here...'
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
                  />
                </div>
                <label className="flex flex-col items-center justify-center h-[78px] border border-dashed border-slate-300 rounded-lg bg-slate-50 hover:bg-slate-100/70 cursor-pointer transition-colors p-3 text-center">
                  <Upload className="w-4 h-4 text-slate-400 mb-1" />
                  <span className="text-xs font-medium text-slate-700">
                    Upload .json, .jsonl, or .csv
                  </span>
                  <input
                    type="file"
                    accept=".json,.jsonl,.csv,.txt"
                    onChange={handleDatasetFileUpload}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={busy}
                  onClick={runFeedImport}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg disabled:opacity-60 transition-colors"
                >
                  {busy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Database className="w-3.5 h-3.5" />
                  )}
                  <span>{busy ? 'Importing...' : 'Import Custom Feed'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: Multi-Page Domain Crawler (up to 100 pages) */}
        {activeTab === 'site_crawl' && (
          <div className="space-y-4">
            <div>
              <div className="text-xs font-medium text-slate-600 mb-2">
                Verified BD Sitemaps & Paginated Archives (Click to Load)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {KNOWN_BD_SOURCES.map((src) => (
                  <button
                    key={src.url}
                    type="button"
                    onClick={() => {
                      setSiteUrl(src.url);
                      setSiteHintLevel(src.category);
                      setMaxPages(src.pages);
                    }}
                    className={`text-left p-3 rounded-lg border transition-colors ${
                      siteUrl === src.url
                        ? 'border-emerald-600 bg-emerald-50/50'
                        : 'border-slate-200 bg-slate-50/40 hover:bg-slate-100/70'
                    }`}
                  >
                    <div className="text-xs font-semibold text-slate-900">{src.name}</div>
                    <div className="text-[11px] font-mono text-emerald-700 truncate">{src.url}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5 truncate">{src.scope}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 pt-2">
              <div className="lg:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  Target Website / Sitemap / Paginated URL
                </label>
                <input
                  type="url"
                  value={siteUrl}
                  onChange={(e) => setSiteUrl(e.target.value)}
                  placeholder="https://ourschool.bd/explore"
                  className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  Exam Category Hint
                </label>
                <select
                  value={siteHintLevel}
                  onChange={(e) => setSiteHintLevel(e.target.value as ExamCategory | 'AUTO')}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
                >
                  <option value="AUTO">Auto-Detect</option>
                  {EXAM_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  Max Pages (1–100)
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  disabled={singlePreviewMode}
                  value={maxPages}
                  onChange={(e) => setMaxPages(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600 disabled:opacity-50"
                />
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-100">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={siteHintSubject}
                  onChange={(e) => setSiteHintSubject(e.target.value)}
                  placeholder="Subject hint (optional)"
                  className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
                />
                <input
                  type="password"
                  value={siteCookie}
                  onChange={(e) => setSiteCookie(e.target.value)}
                  placeholder="Optional Session Cookie (for Educatum free OTP login / gated chapters)"
                  className="px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={singlePreviewMode}
                      onChange={(e) => setSinglePreviewMode(e.target.checked)}
                      className="w-4 h-4 accent-emerald-700 rounded"
                    />
                    <span>Single page preview before saving</span>
                  </label>

                  <button
                    type="button"
                    disabled={educatumLoading}
                    onClick={() => loadEducatumCatalog()}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800"
                  >
                    {educatumLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Database className="w-3.5 h-3.5" />
                    )}
                    <span>Load Educatum 75k Catalog</span>
                  </button>
                </div>

                <button
                  type="button"
                  disabled={streaming || busy}
                  onClick={runSiteCrawl}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 transition-colors whitespace-nowrap"
                >
                  {streaming || busy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Globe className="w-4 h-4" />
                  )}
                  <span>
                    {singlePreviewMode
                      ? busy
                        ? 'Scraping URL...'
                        : 'Scrape Single Page'
                      : streaming
                        ? 'Crawling...'
                        : `Crawl & Auto-Save (${maxPages} Pages)`}
                  </span>
                </button>
              </div>

              {educatumCatalog && (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-slate-900">
                      Educatum MCQ World Live Directory (Click Group → Subject → Chapter)
                    </div>
                    <span className="text-[11px] text-slate-500">
                      Use the 1-Click Educatum Auto-Exporter above to pull all chapters cleanly!
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {educatumCatalog.groups.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => loadEducatumCatalog(g.id)}
                        className={`px-2.5 py-1 text-xs rounded-md border ${
                          educatumCatalog.activeGroupId === g.id
                            ? 'bg-emerald-700 text-white border-emerald-700'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {g.name} ({g.questions_count ?? 0})
                      </button>
                    ))}
                  </div>

                  {educatumCatalog.subjects.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                      {educatumCatalog.subjects.map((sub) => (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() =>
                            loadEducatumCatalog(educatumCatalog.activeGroupId, sub.id)
                          }
                          className={`px-2 py-1 text-[11px] rounded border ${
                            educatumCatalog.activeSubjectId === sub.id
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {sub.name} ({sub.questions_count ?? 0})
                        </button>
                      ))}
                    </div>
                  )}

                  {educatumCatalog.chapters.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-40 overflow-y-auto">
                      {educatumCatalog.chapters.map((ch) => (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => {
                            setSiteUrl(`https://educatumschool.com/mcq-world/chapter/${ch.id}`);
                            setSinglePreviewMode(true);
                          }}
                          className="text-left px-2.5 py-1.5 text-[11px] bg-white border border-slate-200 rounded hover:border-emerald-600 truncate"
                        >
                          {ch.name} ({ch.count ?? 0})
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: Web Search & Scrape */}
        {activeTab === 'deep_crawl' && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {EXAM_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  disabled={streaming}
                  onClick={() => handleCategorySwitch(cat.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    crawlCategory === cat.id
                      ? 'bg-emerald-700 border-emerald-700 text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  Board / University / Unit
                </label>
                <select
                  value={crawlBoard}
                  onChange={(e) => setCrawlBoard(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
                >
                  {BOARDS_AND_INSTITUTIONS[crawlCategory].map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">Subject</label>
                <select
                  value={crawlSubject}
                  onChange={(e) => setCrawlSubject(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
                >
                  {SUBJECTS_BY_CATEGORY[crawlCategory].map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">Year</label>
                <select
                  value={crawlYear}
                  onChange={(e) => setCrawlYear(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
                >
                  {EXAM_YEARS.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  External Sites to Scrape
                </label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={maxSites}
                  onChange={(e) => setMaxSites(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
                />
              </div>

              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  Custom Search Query Override (Optional)
                </label>
                <input
                  type="text"
                  value={customQuery}
                  onChange={(e) => setCustomQuery(e.target.value)}
                  placeholder="e.g., HSC Physics Dhaka Board 2024 CQ MCQ solution"
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">Format</label>
                <select
                  value={crawlType}
                  onChange={(e) => setCrawlType(e.target.value as QuestionType | 'BOTH')}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
                >
                  <option value="BOTH">All Formats (MCQ/CQ/Written)</option>
                  <option value="MCQ">MCQ Only</option>
                  <option value="CQ">CQ Only</option>
                  <option value="Written">Written Only</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={streaming}
                onClick={runDeepWebCrawl}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                {streaming ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Radar className="w-4 h-4" />
                )}
                <span>{streaming ? 'Crawling External Sites...' : 'Discover & Scrape Websites'}</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 5: Paste Text / Scan Paper Image */}
        {activeTab === 'raw' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  Category Hint
                </label>
                <select
                  value={rawHintLevel}
                  onChange={(e) => setRawHintLevel(e.target.value as ExamCategory | 'AUTO')}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
                >
                  <option value="AUTO">Auto-Detect</option>
                  {EXAM_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  Subject Hint (Optional)
                </label>
                <input
                  type="text"
                  value={rawHintSubject}
                  onChange={(e) => setRawHintSubject(e.target.value)}
                  placeholder="e.g., Chemistry 2nd Paper"
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  Paste Raw Questions, Chorcha/PDF Copy, or HTML Snippet
                </label>
                <textarea
                  rows={6}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder="১। নিচের কোনটি ভেক্টর রাশি? (ক) কাজ (খ) ক্ষমতা (গ) বেগ (ঘ) শক্তি..."
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  Or Upload Question Paper Photo
                </label>
                <label className="flex flex-col items-center justify-center h-[146px] border border-dashed border-slate-300 rounded-lg bg-slate-50 hover:bg-slate-100/70 cursor-pointer transition-colors p-4 text-center">
                  {imagePreview ? (
                    <div className="space-y-1.5">
                      <img
                        src={imagePreview}
                        alt="Question paper preview"
                        className="max-h-20 mx-auto rounded border border-slate-200 object-contain"
                      />
                      <span className="text-xs text-emerald-700 font-medium block">
                        Image ready · Click to replace
                      </span>
                    </div>
                  ) : (
                    <>
                      <Upload className="w-5 h-5 text-slate-400 mb-2" />
                      <span className="text-xs font-medium text-slate-700">
                        Upload JPG / PNG / WebP
                      </span>
                      <span className="text-xs text-slate-400 mt-0.5">
                        Extracts Bangla & English OCR
                      </span>
                    </>
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleImageUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={runRawParse}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                {busy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <FileText className="w-4 h-4" />
                )}
                <span>{busy ? 'Parsing Content...' : 'Parse & Extract Questions'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Live Crawl Progress & Log */}
        {(streaming || crawlLogs.length > 0) && (
          <div className="border border-slate-200 rounded-xl bg-slate-50/70 p-4 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-800">
                {streaming ? 'Concurrent Harvester Running' : 'Harvest Log'}
              </span>
              {progress.total > 0 && (
                <span className="font-mono tabular-nums text-slate-600">
                  {progress.current} / {progress.total} batches
                </span>
              )}
            </div>

            {progress.total > 0 && (
              <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-600 transition-all duration-300"
                  style={{
                    width: `${Math.min(100, Math.round((progress.current / progress.total) * 100))}%`,
                  }}
                />
              </div>
            )}

            <div className="max-h-60 overflow-y-auto divide-y divide-slate-200/70 text-xs">
              {crawlLogs.map((log) => (
                <div key={log.id} className="py-2 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2 min-w-0">
                    {log.type === 'page_done' || log.type === 'complete' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                    ) : log.type === 'page_error' || log.type === 'error' ? (
                      <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
                    ) : (
                      <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <div className="text-slate-800 break-words">{log.message}</div>
                      {log.url && (
                        <a
                          href={log.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-mono text-[11px] text-emerald-700 hover:underline truncate block"
                        >
                          {log.url}
                        </a>
                      )}
                    </div>
                  </div>
                  {typeof log.savedCount === 'number' && (
                    <span className="font-mono tabular-nums font-semibold text-emerald-700 shrink-0">
                      +{log.savedCount}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Feedback Banner */}
        {error && (
          <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
            {error}
          </div>
        )}
        {statusMsg && !error && (
          <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-900">
            {statusMsg}
          </div>
        )}
      </div>

      {/* Extracted Drafts Staging Area */}
      {drafts.length > 0 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl px-5 py-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Extracted Question Preview ({drafts.length})
              </h3>
              <p className="text-xs text-slate-500">
                Inspect extracted questions and save them permanently to your Spreadsheet Bank.
              </p>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setDrafts([])}
                className="px-3.5 py-2 text-xs font-medium text-slate-600 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors"
              >
                Discard All
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveDrafts}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 transition-colors"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                <span>Save {drafts.length} to Spreadsheet</span>
              </button>
            </div>
          </div>

          <div className="space-y-4">
            {drafts.map((draft, idx) => (
              <div key={idx} className="relative">
                <QuestionCard
                  question={{
                    ...draft,
                    id: `draft-${idx}`,
                    createdAt: new Date().toISOString(),
                  }}
                  index={idx}
                  compact
                />
                <button
                  type="button"
                  onClick={() => setDrafts((prev) => prev.filter((_, i) => i !== idx))}
                  className="absolute top-4 right-4 inline-flex items-center gap-1 text-xs text-slate-400 hover:text-red-600 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
