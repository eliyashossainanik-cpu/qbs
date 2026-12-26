import fs from 'fs';
import os from 'os';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import * as cheerio from 'cheerio';
import { parquetReadObjects } from 'hyparquet';
import { OPEN_DATASET_SPECS } from '../src/data/sourceRegistry.ts';
import type {
  BatchLevel,
  Department,
  ExamCategory,
  QuestionItem,
  QuestionType,
} from '../src/types/question.ts';
import {
  extractChorchaQuestionCard,
  scrapeUrlQuestions,
  validatePublicUrl,
  type ScrapeHints,
} from './scraper.ts';
import {
  getQuestionStats,
  isUrlCrawled,
  markCrawledUrls,
  readCrawledUrls,
  saveQuestions,
} from './store.ts';
import { inferDepartment, normalizeExamYear, normalizeQuestionTaxonomy } from './taxonomy.ts';

export interface CrawlEvent {
  type: 'status' | 'links_discovered' | 'page_done' | 'page_error' | 'complete' | 'error';
  message: string;
  url?: string;
  pageIndex?: number;
  totalPages?: number;
  extractedCount?: number;
  savedCount?: number;
  skippedCount?: number;
  totalBankCount?: number;
  urls?: string[];
}

type DraftQuestion = Omit<QuestionItem, 'id' | 'createdAt'>;

const EXAM_LINK_KEYWORDS = [
  'question',
  'mcq',
  'cq',
  'board',
  'hsc',
  'ssc',
  'medical',
  'mbbs',
  'buet',
  'engineering',
  'ckruet',
  'dhaka',
  'du-',
  'rajshahi',
  'chattogram',
  'agri',
  'gst',
  'admission',
  'physics',
  'chemistry',
  'biology',
  'math',
  'ict',
  'bangla',
  'english',
  'page=',
  'chapter',
  'model-test',
  'bank',
  'প্রশ্ন',
  'বোর্ড',
  'সৃজনশীল',
];

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>,
  options?: { signal?: AbortSignal; shouldStop?: () => boolean }
): Promise<void> {
  let cursor = 0;
  const workerCount = Math.min(Math.max(concurrency, 1), items.length || 1);
  const runners = Array.from({ length: workerCount }, async () => {
    while (cursor < items.length) {
      if (options?.signal?.aborted || options?.shouldStop?.()) return;
      const idx = cursor++;
      await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
}

function scoreLinkRelevance(urlStr: string, anchorText: string): number {
  const hay = `${urlStr} ${anchorText}`.toLowerCase();
  if (
    /\.(jpg|jpeg|png|gif|webp|svg|css|js|ico|woff|woff2|mp4|mp3|zip)(\?|$)/i.test(urlStr) ||
    hay.includes('login') ||
    hay.includes('register') ||
    hay.includes('signup') ||
    hay.includes('privacy') ||
    hay.includes('terms') ||
    hay.includes('contact')
  ) {
    return -10;
  }
  let score = 0;
  for (const kw of EXAM_LINK_KEYWORDS) {
    if (hay.includes(kw)) score += 2;
  }
  return score;
}

async function fetchTextSafe(url: string, timeoutMs = 12000): Promise<{ text: string; finalUrl: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'bn-BD,bn;q=0.9,en-US;q=0.8,en;q=0.7',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    return { text, finalUrl: res.url || url };
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchSitemapLocs(origin: string): Promise<string[]> {
  try {
    const { text } = await fetchTextSafe(`${origin}/sitemap.xml`, 10000);
    return [...text.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1].trim());
  } catch {
    return [];
  }
}

function discoverChildUrls(startUrl: URL, html: string, maxPages: number): string[] {
  const $ = cheerio.load(html);
  const candidates = new Map<string, number>();

  $('a[href]').each((_, el) => {
    const href = $(el).attr('href');
    if (!href) return;
    try {
      const resolved = new URL(href, startUrl.toString());
      if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return;
      if (resolved.hostname !== startUrl.hostname) return;
      resolved.hash = '';
      const normalized = resolved.toString();
      if (normalized === startUrl.toString()) return;

      const anchorText = $(el).text().trim();
      const score = scoreLinkRelevance(normalized, anchorText);
      if (score >= 0) {
        const existing = candidates.get(normalized) ?? -1;
        if (score > existing) candidates.set(normalized, score);
      }
    } catch {
      // ignore malformed href
    }
  });

  return Array.from(candidates.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, Math.max(0, maxPages - 1))
    .map(([u]) => u);
}

export async function crawlSiteMultiPage(
  params: {
    startUrl: string;
    maxPages?: number;
    hints?: ScrapeHints;
  },
  onEvent: (ev: CrawlEvent) => void
): Promise<void> {
  const start = validatePublicUrl(params.startUrl);
  const maxPages = Math.min(Math.max(params.maxPages ?? 10, 1), 100);

  onEvent({
    type: 'status',
    message: `Discovering pages & sitemaps on ${start.hostname}...`,
    url: start.toString(),
  });

  const queue: string[] = [];
  const pushUnique = (u: string) => {
    if (queue.length < maxPages && !queue.includes(u)) queue.push(u);
  };

  const host = start.hostname.toLowerCase();

  // Domain-smart discovery for maximum yield
  if (maxPages > 1 && host.includes('sattacademy.com') && start.pathname.includes('/ques-bank/')) {
    const base = `${start.origin}${start.pathname}`;
    for (let p = 1; p <= maxPages; p++) {
      pushUnique(p === 1 ? base : `${base}?page=${p}`);
    }
  } else if (maxPages > 1 && host.includes('ourschool.bd')) {
    const locs = await fetchSitemapLocs(start.origin);
    const decodedStart = decodeURIComponent(start.pathname);
    const trackSeg = decodedStart.split('/').filter(Boolean)[1]; // e.g. "HSC Exams", "SSC Exams", "Varsity Ka"
    const matching = locs.filter((u) => {
      if (!u.includes('/explore/')) return false;
      const segs = new URL(u).pathname.split('/').filter(Boolean);
      if (segs.length < 4) return false;
      if (trackSeg && decodedStart !== '/explore') {
        return decodeURIComponent(u).includes(`/${trackSeg}/`);
      }
      return true;
    });
    if (start.pathname.split('/').filter(Boolean).length >= 4) {
      pushUnique(start.toString());
    }
    for (const u of matching) pushUnique(u);
  } else if (maxPages > 1 && host.includes('admissiontestbd.com')) {
    const locs = await fetchSitemapLocs(start.origin);
    const matching = locs.filter(
      (u) =>
        u.includes('/bn/medical-admission/past-questions/') ||
        u.includes('/bn/medical-admission/study/')
    );
    // Prioritize past-questions (2026..2016) first because each has ~95-100 full MCQs
    const sorted = [
      ...matching.filter((u) => u.includes('/past-questions/')).sort().reverse(),
      ...matching.filter((u) => u.includes('/study/')),
    ];
    for (const u of sorted) pushUnique(u);
  } else if (maxPages > 1 && host.includes('proborton.org')) {
    try {
      const { text } = await fetchTextSafe('https://proborton.org/sitemap-question-bank.xml', 10000);
      const locs = [...text.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1].trim());
      const startSegs = start.pathname.split('/').filter(Boolean);
      const trackPrefix = startSegs[1] ? `/question-bank/${startSegs[1]}` : '/question-bank/';
      const matching = locs.filter((u) => u.includes(trackPrefix) && !u.includes('iit-jee'));
      pushUnique(start.toString());
      for (const u of matching) pushUnique(u);
    } catch {
      // fall through to link discovery
    }
  } else if (maxPages > 1 && host.includes('lessonkits.com')) {
    const locs = await fetchSitemapLocs(start.origin);
    const isSsc = start.pathname.includes('/ssc');
    const isHsc = start.pathname.includes('/hsc');
    const matching = locs.filter((u) => {
      if (!u.includes('/blog/post/')) return false;
      if (isSsc) return /\/ssc-/i.test(u);
      if (isHsc) return /\/hsc-/i.test(u);
      return /\/(hsc|ssc)-/i.test(u);
    });
    for (const u of matching) pushUnique(u);
  } else if (maxPages > 1 && host.includes('chorcha.net')) {
    if (start.pathname.startsWith('/question/')) {
      pushUnique(start.toString());
      try {
        const first = await scrapeUrlQuestions(start.toString(), params.hints);
        for (const rel of first.discoveredLinks ?? []) pushUnique(rel);
      } catch {
        // fallback to sitemap below
      }
    }
    if (queue.length < maxPages) {
      const locs = await fetchChorchaQuestionUrls(maxPages * 4, params.hints?.subject);
      for (const u of locs) pushUnique(u);
    }
  }

  // Fallback HTML link + sitemap discovery for general / Proborton URLs
  if (queue.length === 0) {
    pushUnique(start.toString());
    if (maxPages > 1) {
      try {
        const { text: html } = await fetchTextSafe(start.toString());
        const children = discoverChildUrls(start, html, maxPages);
        for (const c of children) pushUnique(c);
      } catch {
        // ignore HTML discovery error
      }
    }
  }

  onEvent({
    type: 'links_discovered',
    message: `Queued ${queue.length} target page${queue.length > 1 ? 's' : ''} (scraping with 5x concurrency)...`,
    urls: queue,
    totalPages: queue.length,
  });

  let completedCount = 0;
  let totalExtracted = 0;
  let totalSaved = 0;
  let totalSkipped = 0;

  await runWithConcurrency(queue, 5, async (pageUrl) => {
    try {
      const result = await scrapeUrlQuestions(pageUrl, params.hints);
      let savedCount = 0;
      let skippedCount = 0;

      if (result.questions.length > 0) {
        const saved = saveQuestions(result.questions);
        savedCount = saved.added.length;
        skippedCount = saved.skippedDuplicates;
      }

      totalExtracted += result.questions.length;
      totalSaved += savedCount;
      totalSkipped += skippedCount;
      completedCount += 1;

      onEvent({
        type: 'page_done',
        message: `${result.pageTitle}: extracted ${result.questions.length} (+${savedCount} new)`,
        url: pageUrl,
        pageIndex: completedCount,
        totalPages: queue.length,
        extractedCount: result.questions.length,
        savedCount,
        skippedCount,
      });
    } catch (err) {
      completedCount += 1;
      onEvent({
        type: 'page_error',
        message: err instanceof Error ? err.message : 'Failed to scrape page',
        url: pageUrl,
        pageIndex: completedCount,
        totalPages: queue.length,
      });
    }
  });

  onEvent({
    type: 'complete',
    message: `Finished! Saved +${totalSaved} new questions (${totalExtracted} extracted, ${totalSkipped} duplicates skipped).`,
    extractedCount: totalExtracted,
    savedCount: totalSaved,
    skippedCount: totalSkipped,
  });
}

async function resolveRedirectUrl(rawUrl: string): Promise<string | null> {
  try {
    const parsed = validatePublicUrl(rawUrl);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(parsed.toString(), {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        },
      });
      const resolved = res.url || parsed.toString();
      validatePublicUrl(resolved);
      return resolved;
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    return null;
  }
}

export async function deepCrawlWebSources(
  params: {
    level: ExamCategory;
    subject: string;
    board?: string;
    year?: number;
    type?: QuestionType | 'BOTH';
    customQuery?: string;
    maxSites?: number;
  },
  onEvent: (ev: CrawlEvent) => void
): Promise<void> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured. Please add it in Settings > Secrets.');
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const maxSites = Math.min(Math.max(params.maxSites ?? 5, 1), 10);
  const queryText =
    params.customQuery?.trim() ||
    `Bangladesh ${params.level} ${params.subject} ${params.board || ''} ${params.year || ''} question bank MCQ CQ with solution`;

  onEvent({
    type: 'status',
    message: `Searching the web for public question bank pages (${queryText})...`,
  });

  const searchRes = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Find real, publicly accessible Bangladeshi educational web pages that list actual past exam questions and answers for: ${queryText}. List the specific question pages and topics found.`,
    config: {
      tools: [{ googleSearch: {} }],
    },
  });

  const chunks = searchRes.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const rawUris: string[] = [];
  for (const chunk of chunks) {
    const uri = (chunk as { web?: { uri?: string } }).web?.uri;
    if (uri && !rawUris.includes(uri)) {
      rawUris.push(uri);
    }
  }

  if (rawUris.length === 0) {
    throw new Error('No external web sources were returned for that query. Try a broader subject or category.');
  }

  onEvent({
    type: 'status',
    message: `Found ${rawUris.length} web citations. Resolving direct source URLs...`,
  });

  const targetUrls: string[] = [];
  for (const uri of rawUris.slice(0, maxSites + 3)) {
    if (targetUrls.length >= maxSites) break;
    const resolved = await resolveRedirectUrl(uri);
    if (resolved && !targetUrls.includes(resolved)) {
      targetUrls.push(resolved);
    }
  }

  if (targetUrls.length === 0) {
    throw new Error('Could not resolve accessible source URLs from search results.');
  }

  onEvent({
    type: 'links_discovered',
    message: `Scraping ${targetUrls.length} external website${targetUrls.length > 1 ? 's' : ''}...`,
    urls: targetUrls,
    totalPages: targetUrls.length,
  });

  let completed = 0;
  let totalExtracted = 0;
  let totalSaved = 0;
  let totalSkipped = 0;

  await runWithConcurrency(targetUrls, 3, async (siteUrl) => {
    try {
      const scraped = await scrapeUrlQuestions(siteUrl, {
        level: params.level,
        subject: params.subject,
        board: params.board,
        year: params.year,
        type: params.type,
      });

      let savedCount = 0;
      let skippedCount = 0;
      if (scraped.questions.length > 0) {
        const saved = saveQuestions(scraped.questions);
        savedCount = saved.added.length;
        skippedCount = saved.skippedDuplicates;
      }

      totalExtracted += scraped.questions.length;
      totalSaved += savedCount;
      totalSkipped += skippedCount;
      completed += 1;

      onEvent({
        type: 'page_done',
        message: `${scraped.pageTitle}: extracted ${scraped.questions.length} (+${savedCount} saved)`,
        url: siteUrl,
        pageIndex: completed,
        totalPages: targetUrls.length,
        extractedCount: scraped.questions.length,
        savedCount,
        skippedCount,
      });
    } catch (err) {
      completed += 1;
      onEvent({
        type: 'page_error',
        message: err instanceof Error ? err.message : 'Source blocked or unreadable',
        url: siteUrl,
        pageIndex: completed,
        totalPages: targetUrls.length,
      });
    }
  });

  onEvent({
    type: 'complete',
    message: `Multi-source web crawl complete: +${totalSaved} new questions added from external websites.`,
    extractedCount: totalExtracted,
    savedCount: totalSaved,
    skippedCount: totalSkipped,
  });
}

function parseCsvRows(content: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    if (ch === '"') {
      if (inQuotes && content[i + 1] === '"') {
        cell += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      row.push(cell.trim());
      cell = '';
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && content[i + 1] === '\n') i++;
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((c) => c.length > 0)) rows.push(row);
  }
  return rows;
}

function mapExternalRecord(
  rawInput: Record<string, unknown>,
  defaultCategory: ExamCategory,
  defaultSubject: string,
  sourceUrl?: string
): DraftQuestion | null {
  const raw =
    rawInput.row && typeof rawInput.row === 'object' && !Array.isArray(rawInput.row)
      ? (rawInput.row as Record<string, unknown>)
      : rawInput;

  const questionText = String(
    raw.questionText ??
      raw.question ??
      raw['Bengali Question'] ??
      raw['English Question'] ??
      raw.prompt ??
      raw.ques ??
      raw.title ??
      ''
  ).trim();
  const stem = String(raw.stem ?? raw.uddipok ?? raw.passage ?? '').trim();

  let options: string[] = [];
  if (Array.isArray(raw.options)) {
    options = raw.options.map((o) => String(o ?? '').trim()).filter(Boolean);
  } else if (Array.isArray(raw.choices)) {
    options = raw.choices.map((o) => String(o ?? '').trim()).filter(Boolean);
  } else {
    const keys = [
      ['options/A', 'options/B', 'options/C', 'options/D'],
      ['A Bn', 'B Bn', 'C Bn', 'D Bn'],
      ['A', 'B', 'C', 'D'],
      ['opa', 'opb', 'opc', 'opd'],
      ['optionA', 'optionB', 'optionC', 'optionD'],
      ['option_a', 'option_b', 'option_c', 'option_d'],
      ['a', 'b', 'c', 'd'],
      ['opt1', 'opt2', 'opt3', 'opt4'],
    ];
    for (const group of keys) {
      const vals = group.map((k) => String(raw[k] ?? '').trim()).filter(Boolean);
      if (vals.length >= 2) {
        options = vals;
        break;
      }
    }
  }

  const levelRaw = String(
    raw.level ?? raw.category ?? raw.exam ?? raw.exam_name ?? defaultCategory
  ).toUpperCase();
  let level: ExamCategory = defaultCategory;
  if (
    levelRaw.includes('MED') ||
    levelRaw.includes('MBBS') ||
    levelRaw.includes('MAT') ||
    levelRaw.includes('DAT') ||
    levelRaw.includes('AFMC')
  )
    level = 'Medical';
  else if (levelRaw.includes('ENG') || levelRaw.includes('BUET') || levelRaw.includes('CKRUET'))
    level = 'Engineering';
  else if (levelRaw === 'DU' || levelRaw.includes('DHAKA UNI')) level = 'DU';
  else if (levelRaw.includes('RU') || levelRaw.includes('CU')) level = 'RU_CU';
  else if (levelRaw.includes('AGRI')) level = 'Agri';
  else if (levelRaw.includes('GST')) level = 'GST';
  else if (levelRaw.includes('SSC') || levelRaw.includes('10TH')) level = 'SSC';
  else if (levelRaw.includes('HSC') || levelRaw.includes('12TH')) level = 'HSC';

  const subject = String(raw.subject ?? raw.sub ?? defaultSubject).trim() || defaultSubject;
  const board = String(raw.board ?? raw.exam_name ?? raw.institution ?? raw.unit ?? 'All Boards').trim();
  const chapter = String(raw.chapter ?? raw.context ?? raw.topic ?? 'Imported Dataset').trim();
  const year = normalizeExamYear(raw.year, `${raw.exam_name ?? ''} ${board} ${chapter}`);

  if (questionText && options.length >= 2) {
    while (options.length < 4) options.push('উপরের কোনোটিই নয়');
    const ansRaw =
      raw.correctOptionIndex ??
      raw.correct_answer ??
      raw.correct_option ??
      raw.cop ??
      raw.answer ??
      raw['Correct Answer'] ??
      raw.correct ??
      0;
    let correctOptionIndex = 0;
    if (typeof ansRaw === 'number' && ansRaw >= 0 && ansRaw <= 3) {
      correctOptionIndex = ansRaw;
    } else {
      const s = String(ansRaw).trim().toLowerCase();
      if (s === '1' || s === 'a' || s === 'ক' || s === 'opa' || s === 'option_a')
        correctOptionIndex = 0;
      else if (s === '2' || s === 'b' || s === 'খ' || s === 'opb' || s === 'option_b')
        correctOptionIndex = 1;
      else if (s === '3' || s === 'c' || s === 'গ' || s === 'opc' || s === 'option_c')
        correctOptionIndex = 2;
      else if (s === '4' || s === 'd' || s === 'ঘ' || s === 'opd' || s === 'option_d')
        correctOptionIndex = 3;
      else {
        const matchIdx = options.findIndex((o) => o.toLowerCase() === s);
        if (matchIdx >= 0) correctOptionIndex = matchIdx;
      }
    }

    const rowSourceUrl =
      sourceUrl || (typeof raw.sourceUrl === 'string' && raw.sourceUrl.trim() ? raw.sourceUrl.trim() : undefined);
    const rowSourceTitle =
      (typeof raw.sourceTitle === 'string' && raw.sourceTitle.trim()) ||
      (rowSourceUrl ? new URL(rowSourceUrl).hostname : 'External Dataset Import');

    const explicitDept =
      raw.department === 'Science' ||
      raw.department === 'Arts' ||
      raw.department === 'Commerce' ||
      raw.department === 'Common'
        ? raw.department
        : undefined;

    return {
      level,
      department: explicitDept,
      type: 'MCQ',
      subject,
      chapter,
      board,
      year,
      questionText,
      options: options.slice(0, 4),
      correctOptionIndex,
      explanation: String(raw.explanation ?? raw.exp ?? raw.solution ?? '').trim() || undefined,
      sourceType: 'url_scrape',
      sourceUrl: rowSourceUrl,
      sourceTitle: rowSourceTitle,
      verified:
        raw.verified === true ||
        Boolean(rowSourceUrl && /benqa|banglamedqa|educatumschool|chorcha\.net/i.test(rowSourceUrl)),
    };
  }

  if (stem && Array.isArray(raw.subQuestions)) {
    return {
      level,
      type: 'CQ',
      subject,
      chapter,
      board,
      year,
      stem,
      subQuestions: raw.subQuestions as QuestionItem['subQuestions'],
      sourceType: 'url_scrape',
      sourceUrl,
      sourceTitle: sourceUrl ? new URL(sourceUrl).hostname : 'External Dataset Import',
      verified: false,
    };
  }

  const instruction = String(
    raw.instruction ?? raw.writtenPrompt ?? raw.question ?? raw.prompt ?? ''
  ).trim();
  const response = String(
    raw.response ?? raw.writtenAnswer ?? raw.output ?? raw.answer ?? ''
  ).trim();
  if (instruction && response) {
    return {
      level,
      type: 'Written',
      subject,
      chapter,
      board,
      year,
      writtenPrompt: instruction,
      writtenAnswer: response,
      writtenMarks: Number(raw.writtenMarks) || 5,
      sourceType: 'url_scrape',
      sourceUrl,
      sourceTitle: sourceUrl ? new URL(sourceUrl).hostname : 'External Dataset Import',
      verified: false,
    };
  }

  return null;
}

export async function importDatasetFeed(params: {
  feedUrl?: string;
  rawContent?: string;
  records?: Record<string, unknown>[];
  defaultCategory: ExamCategory;
  defaultSubject: string;
}): Promise<{
  parsedCount: number;
  savedCount: number;
  skippedCount: number;
}> {
  let content = params.rawContent?.trim() ?? '';
  let sourceUrl: string | undefined;

  if (Array.isArray(params.records) && params.records.length > 0) {
    const drafts: DraftQuestion[] = [];
    for (const r of params.records) {
      if (!r || typeof r !== 'object') continue;
      const mapped = mapExternalRecord(
        r,
        params.defaultCategory,
        params.defaultSubject,
        sourceUrl
      );
      if (mapped) drafts.push(mapped);
    }
    if (drafts.length === 0) {
      throw new Error('No compatible question rows found in uploaded chunk.');
    }
    const saved = saveQuestions(drafts);
    return {
      parsedCount: drafts.length,
      savedCount: saved.added.length,
      skippedCount: saved.skippedDuplicates,
    };
  }

  if (params.feedUrl?.trim()) {
    const valid = validatePublicUrl(params.feedUrl.trim());
    sourceUrl = valid.toString();

    let lastStatus = 0;
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30000);
      try {
        const res = await fetch(sourceUrl, {
          signal: controller.signal,
          redirect: 'follow',
          headers: { 'User-Agent': 'BoardBankBD/2.0' },
        });
        lastStatus = res.status;
        if (res.status === 429 && attempt === 0) {
          clearTimeout(timeout);
          await new Promise((r) => setTimeout(r, 2000));
          continue;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status} fetching dataset`);
        content = await res.text();
        break;
      } finally {
        clearTimeout(timeout);
      }
    }
    if (!content && lastStatus === 429) {
      throw new Error('HTTP 429 rate-limited by upstream API. Try again in a moment.');
    }
  }

  if (!content) {
    throw new Error('Dataset content is empty.');
  }

  let records: Record<string, unknown>[] = [];
  const trimmed = content.trimStart();

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        records = parsed;
      } else if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        const arr = obj.questions ?? obj.data ?? obj.items ?? obj.rows;
        if (Array.isArray(arr)) records = arr;
      }
    } catch {
      records = trimmed
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.startsWith('{'))
        .map((line) => {
          try {
            return JSON.parse(line) as Record<string, unknown>;
          } catch {
            return null;
          }
        })
        .filter((x): x is Record<string, unknown> => x !== null);
    }
  } else if (trimmed.includes('\n') && trimmed.includes(',')) {
    const parsedRows = parseCsvRows(trimmed);
    if (parsedRows.length >= 2) {
      const headers = parsedRows[0];
      for (let i = 1; i < parsedRows.length; i++) {
        const vals = parsedRows[i];
        const row: Record<string, unknown> = {};
        headers.forEach((h, idx) => {
          row[h] = vals[idx] ?? '';
        });
        records.push(row);
      }
    }
  }

  const drafts: DraftQuestion[] = [];
  for (const r of records) {
    const mapped = mapExternalRecord(
      r,
      params.defaultCategory,
      params.defaultSubject,
      sourceUrl
    );
    if (mapped) drafts.push(mapped);
  }

  if (drafts.length === 0) {
    throw new Error(
      'No compatible question rows found. Ensure JSON/JSONL/CSV contains question & options fields.'
    );
  }

  const saved = saveQuestions(drafts);
  return {
    parsedCount: drafts.length,
    savedCount: saved.added.length,
    skippedCount: saved.skippedDuplicates,
  };
}

async function importParquetSplit(params: {
  url: string;
  split: string;
  defaultCategory: ExamCategory;
  defaultSubject: string;
  scienceOnly?: boolean;
}): Promise<{ parsedCount: number; savedCount: number; skippedCount: number }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);
  let arrayBuffer: ArrayBuffer;
  try {
    const res = await fetch(params.url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'User-Agent': 'BoardBankBD/2.0' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} fetching Parquet ${params.split}`);
    arrayBuffer = await res.arrayBuffer();
  } finally {
    clearTimeout(timeout);
  }

  const rows = (await parquetReadObjects({ file: arrayBuffer })) as Array<Record<string, unknown>>;
  const drafts: DraftQuestion[] = [];

  for (const r of rows) {
    const enriched: Record<string, unknown> = {
      ...r,
      year: 0,
      board: 'Bangla-MMLU Corpus',
      chapter: `Bangla-MMLU · ${params.split}`,
    };
    const mapped = mapExternalRecord(
      enriched,
      params.defaultCategory,
      '',
      params.url
    );
    if (!mapped) continue;
    mapped.year = 0;
    mapped.board = 'Bangla-MMLU Corpus';
    mapped.sourceTitle = 'Bangla-MMLU Parquet';
    const norm = normalizeQuestionTaxonomy(mapped);

    if (params.scienceOnly) {
      const keepScience =
        norm.department === 'Science' ||
        norm.subject.includes('ICT') ||
        norm.subject.includes('General Math');
      if (!keepScience) continue;
    }
    drafts.push(norm);
  }

  if (drafts.length === 0) {
    return { parsedCount: 0, savedCount: 0, skippedCount: 0 };
  }

  const saved = saveQuestions(drafts);
  return {
    parsedCount: drafts.length,
    savedCount: saved.added.length,
    skippedCount: saved.skippedDuplicates,
  };
}

export async function importOpenDatasetBulk(
  params: {
    presetId: string;
    batches?: number;
  },
  onEvent: (ev: CrawlEvent) => void
): Promise<void> {
  const spec = OPEN_DATASET_SPECS.find((s) => s.id === params.presetId);
  if (!spec) {
    throw new Error(`Unknown dataset preset: ${params.presetId}`);
  }

  if (spec.type === 'hf_parquet' && spec.parquetUrls) {
    const splits = spec.parquetUrls;
    onEvent({
      type: 'links_discovered',
      message: `Streaming ${splits.length} Hugging Face Parquet splits directly (${spec.scienceOnly ? 'Science + ICT Filter' : 'All Subjects'})...`,
      urls: splits.map((s) => s.url),
      totalPages: splits.length,
    });

    let completed = 0;
    let totalParsed = 0;
    let totalSaved = 0;
    let totalSkipped = 0;

    for (const s of splits) {
      try {
        const res = await importParquetSplit({
          url: s.url,
          split: s.split,
          defaultCategory: spec.category,
          defaultSubject: spec.subject,
          scienceOnly: spec.scienceOnly,
        });
        totalParsed += res.parsedCount;
        totalSaved += res.savedCount;
        totalSkipped += res.skippedCount;
        completed += 1;

        onEvent({
          type: 'page_done',
          message: `Parquet [${s.split}]: ${res.parsedCount} matched (+${res.savedCount} new saved, ${res.skippedCount} dupes skipped)`,
          url: s.url,
          pageIndex: completed,
          totalPages: splits.length,
          extractedCount: res.parsedCount,
          savedCount: res.savedCount,
          skippedCount: res.skippedCount,
        });
      } catch (err) {
        completed += 1;
        onEvent({
          type: 'page_error',
          message: `Parquet [${s.split}]: ${err instanceof Error ? err.message : 'Parquet error'}`,
          url: s.url,
          pageIndex: completed,
          totalPages: splits.length,
        });
      }
    }

    onEvent({
      type: 'complete',
      message: `Parquet import finished: +${totalSaved} new questions saved (${totalParsed} matched, ${totalSkipped} duplicates skipped).`,
      extractedCount: totalParsed,
      savedCount: totalSaved,
      skippedCount: totalSkipped,
      totalBankCount: getQuestionStats().total,
    });
    return;
  }

  const jobs: Array<{ label: string; url: string; category: ExamCategory; subject: string }> = [];

  if ((spec.type === 'github_csv_list' || spec.type === 'direct_url_list') && spec.csvUrls) {
    for (const csv of spec.csvUrls) {
      jobs.push({
        label: csv.label,
        url: csv.url,
        category: csv.category,
        subject: csv.subject,
      });
    }
  } else if (spec.type === 'hf_paginated' && spec.datasetId) {
    const totalBatches = Math.min(Math.max(params.batches ?? 5, 1), 30);
    const split = spec.split || 'train';
    for (let b = 0; b < totalBatches; b++) {
      const offset = b * 100;
      if (spec.maxRowsAvailable && offset >= spec.maxRowsAvailable) break;
      const url = `https://datasets-server.huggingface.co/rows?dataset=${encodeURIComponent(
        spec.datasetId
      )}&config=default&split=${split}&offset=${offset}&length=100`;
      jobs.push({
        label: `${spec.name} (rows ${offset + 1}–${offset + 100})`,
        url,
        category: spec.category,
        subject: spec.subject,
      });
    }
  }

  onEvent({
    type: 'links_discovered',
    message: `Importing ${jobs.length} dataset file/batch${jobs.length > 1 ? 'es' : ''} from ${spec.name}...`,
    urls: jobs.map((j) => j.url),
    totalPages: jobs.length,
  });

  let completed = 0;
  let totalParsed = 0;
  let totalSaved = 0;
  let totalSkipped = 0;

  // Polite concurrency 1 for HF datasets-server API, 3 for CDN CSV/JSONL files
  const concurrency = spec.type === 'hf_paginated' ? 1 : 3;

  await runWithConcurrency(jobs, concurrency, async (job) => {
    try {
      const res = await importDatasetFeed({
        feedUrl: job.url,
        defaultCategory: job.category,
        defaultSubject: job.subject,
      });
      totalParsed += res.parsedCount;
      totalSaved += res.savedCount;
      totalSkipped += res.skippedCount;
      completed += 1;

      onEvent({
        type: 'page_done',
        message: `${job.label}: parsed ${res.parsedCount} (+${res.savedCount} saved)`,
        url: job.url,
        pageIndex: completed,
        totalPages: jobs.length,
        extractedCount: res.parsedCount,
        savedCount: res.savedCount,
        skippedCount: res.skippedCount,
      });
      if (spec.type === 'hf_paginated') {
        await new Promise((r) => setTimeout(r, 900));
      }
    } catch (err) {
      completed += 1;
      onEvent({
        type: 'page_error',
        message: `${job.label}: ${err instanceof Error ? err.message : 'Import error'}`,
        url: job.url,
        pageIndex: completed,
        totalPages: jobs.length,
      });
    }
  });

  onEvent({
    type: 'complete',
    message: `Dataset import finished: +${totalSaved} new questions saved (${totalParsed} parsed, ${totalSkipped} duplicates skipped).`,
    extractedCount: totalParsed,
    savedCount: totalSaved,
    skippedCount: totalSkipped,
  });
}

interface ScrapeJob {
  category: ExamCategory;
  board: string;
  url: string;
  label: string;
}

export async function collectAllVerifiedSources(
  params: {
    categories?: ExamCategory[];
    pagesPerTrack?: number;
    includeOpenDatasets?: boolean;
  },
  onEvent: (ev: CrawlEvent) => void
): Promise<void> {
  const pagesPerTrack = Math.min(Math.max(params.pagesPerTrack ?? 4, 1), 25);
  const selectedCats = new Set<ExamCategory>(
    params.categories && params.categories.length > 0
      ? params.categories
      : ['SSC', 'HSC', 'Medical', 'Engineering', 'DU', 'RU_CU', 'Agri', 'GST']
  );

  onEvent({
    type: 'status',
    message: 'Discovering live chapter sitemaps from OurSchool, Satt Academy & Proborton...',
  });

  // Fetch sitemaps concurrently so we never hardcode brittle dead chapter URLs
  const ourSchoolLocs = await fetchSitemapLocs('https://ourschool.bd');

  const ourSchoolByPrefix = (prefix: string) =>
    ourSchoolLocs.filter((u) => {
      const dec = decodeURIComponent(u);
      return dec.includes(`/explore/${prefix}/`) && dec.split('/').filter(Boolean).length >= 4;
    });

  const jobs: ScrapeJob[] = [];

  if (selectedCats.has('Medical')) {
    for (let p = 1; p <= pagesPerTrack; p++) {
      jobs.push({
        category: 'Medical',
        board: 'MBBS National Admission',
        url: p === 1 ? 'https://sattacademy.com/ques-bank/mat/mcq' : `https://sattacademy.com/ques-bank/mat/mcq?page=${p}`,
        label: `Satt Academy Medical MAT (p${p})`,
      });
    }
    jobs.push({
      category: 'Medical',
      board: 'BDS Dental Admission',
      url: 'https://sattacademy.com/ques-bank/dat/mcq',
      label: 'Satt Academy Dental DAT',
    });
    jobs.push({
      category: 'Medical',
      board: 'MBBS National Admission',
      url: 'https://proborton.org/question-bank/medical',
      label: 'Proborton Medical',
    });
  }

  if (selectedCats.has('Engineering')) {
    for (let p = 1; p <= Math.min(pagesPerTrack, 10); p++) {
      jobs.push({
        category: 'Engineering',
        board: 'BUET',
        url: p === 1 ? 'https://sattacademy.com/ques-bank/buet/mcq' : `https://sattacademy.com/ques-bank/buet/mcq?page=${p}`,
        label: `Satt Academy BUET (p${p})`,
      });
    }
    jobs.push({
      category: 'Engineering',
      board: 'CKRUET (CUET-KUET-RUET)',
      url: 'https://sattacademy.com/ques-bank/engineering-cluster-admission-test/mcq',
      label: 'Satt Academy CKRUET',
    });
    for (const u of ourSchoolByPrefix('BUET - KUET - CUET - RUET').slice(0, pagesPerTrack)) {
      jobs.push({
        category: 'Engineering',
        board: 'BUET / CKRUET',
        url: u,
        label: 'OurSchool Engineering',
      });
    }
    for (const exam of ['buet/2024', 'buet/2023', 'ckruet/2023'].slice(0, Math.min(pagesPerTrack, 3))) {
      jobs.push({
        category: 'Engineering',
        board: exam.startsWith('buet') ? 'BUET' : 'CKRUET (CUET-KUET-RUET)',
        url: `https://proborton.org/question-bank/${exam}`,
        label: `Proborton ${exam.toUpperCase()}`,
      });
    }
  }

  if (selectedCats.has('DU')) {
    for (let p = 1; p <= pagesPerTrack; p++) {
      jobs.push({
        category: 'DU',
        board: 'DU Ka (Science Unit)',
        url: p === 1 ? 'https://sattacademy.com/ques-bank/dhaka-university/mcq' : `https://sattacademy.com/ques-bank/dhaka-university/mcq?page=${p}`,
        label: `Satt Academy DU (p${p})`,
      });
    }
    for (const u of ourSchoolByPrefix('Varsity Ka').slice(0, pagesPerTrack)) {
      jobs.push({
        category: 'DU',
        board: 'DU Ka (Science Unit)',
        url: u,
        label: 'OurSchool Varsity Ka',
      });
    }
    jobs.push({
      category: 'DU',
      board: 'DU Ka (Science Unit)',
      url: 'https://proborton.org/question-bank/du-a-unit',
      label: 'Proborton DU A-Unit',
    });
  }

  if (selectedCats.has('RU_CU')) {
    for (let p = 1; p <= Math.ceil(pagesPerTrack / 2); p++) {
      jobs.push({
        category: 'RU_CU',
        board: 'Rajshahi University (RU)',
        url: p === 1 ? 'https://sattacademy.com/ques-bank/rajshahi-university/mcq' : `https://sattacademy.com/ques-bank/rajshahi-university/mcq?page=${p}`,
        label: `Satt Academy RU (p${p})`,
      });
      jobs.push({
        category: 'RU_CU',
        board: 'Chattogram University (CU)',
        url: p === 1 ? 'https://sattacademy.com/ques-bank/chittagong-university/mcq' : `https://sattacademy.com/ques-bank/chittagong-university/mcq?page=${p}`,
        label: `Satt Academy CU (p${p})`,
      });
    }
  }

  if (selectedCats.has('Agri')) {
    for (let p = 1; p <= Math.min(pagesPerTrack, 8); p++) {
      jobs.push({
        category: 'Agri',
        board: 'Agri Cluster (Combined)',
        url: p === 1 ? 'https://sattacademy.com/ques-bank/agriculture-cluster-admission-test/mcq' : `https://sattacademy.com/ques-bank/agriculture-cluster-admission-test/mcq?page=${p}`,
        label: `Satt Academy Agri (p${p})`,
      });
    }
    jobs.push({
      category: 'Agri',
      board: 'Agri Cluster (Combined)',
      url: 'https://proborton.org/question-bank/agri-cluster',
      label: 'Proborton Agri Cluster',
    });
  }

  if (selectedCats.has('GST')) {
    for (let p = 1; p <= Math.min(pagesPerTrack, 8); p++) {
      jobs.push({
        category: 'GST',
        board: 'GST Science (A Unit)',
        url: p === 1 ? 'https://sattacademy.com/ques-bank/gucch-biswbidzalygst/mcq' : `https://sattacademy.com/ques-bank/gucch-biswbidzalygst/mcq?page=${p}`,
        label: `Satt Academy GST (p${p})`,
      });
    }
    jobs.push({
      category: 'GST',
      board: 'GST Science (A Unit)',
      url: 'https://proborton.org/question-bank/gst',
      label: 'Proborton GST',
    });
  }

  if (selectedCats.has('HSC')) {
    for (const u of ourSchoolByPrefix('HSC Exams').slice(0, pagesPerTrack)) {
      jobs.push({ category: 'HSC', board: 'All Boards', url: u, label: 'OurSchool HSC Chapter' });
    }
    jobs.push({
      category: 'HSC',
      board: 'All Boards',
      url: 'https://lessonkits.com/blog/post/hsc-chemistry-1st-paper-creative-questions-cq/',
      label: 'LessonKits HSC Chemistry CQ',
    });
  }

  if (selectedCats.has('SSC')) {
    for (const u of ourSchoolByPrefix('SSC Exams').slice(0, pagesPerTrack)) {
      jobs.push({ category: 'SSC', board: 'All Boards', url: u, label: 'OurSchool SSC Chapter' });
    }
    jobs.push({
      category: 'SSC',
      board: 'All Boards',
      url: 'https://lessonkits.com/blog/post/ssc-physics-cq-question-full-set/',
      label: 'LessonKits SSC Physics CQ',
    });
  }

  const totalSteps = jobs.length + (params.includeOpenDatasets ? 3 : 0);

  onEvent({
    type: 'links_discovered',
    message: `Scraping ${jobs.length} live BD source pages${
      params.includeOpenDatasets ? ' + 3 open dataset feeds' : ''
    } with 5x concurrency...`,
    urls: jobs.map((j) => j.url),
    totalPages: totalSteps,
  });

  let completed = 0;
  let totalExtracted = 0;
  let totalSaved = 0;
  let totalSkipped = 0;

  await runWithConcurrency(jobs, 5, async (job) => {
    try {
      const scraped = await scrapeUrlQuestions(job.url, {
        level: job.category,
        board: job.board,
      });

      let savedCount = 0;
      let skippedCount = 0;
      if (scraped.questions.length > 0) {
        const saved = saveQuestions(scraped.questions);
        savedCount = saved.added.length;
        skippedCount = saved.skippedDuplicates;
      }

      totalExtracted += scraped.questions.length;
      totalSaved += savedCount;
      totalSkipped += skippedCount;
      completed += 1;

      onEvent({
        type: 'page_done',
        message: `${job.label}: extracted ${scraped.questions.length} (+${savedCount} saved)`,
        url: job.url,
        pageIndex: completed,
        totalPages: totalSteps,
        extractedCount: scraped.questions.length,
        savedCount,
        skippedCount,
      });
    } catch (err) {
      completed += 1;
      onEvent({
        type: 'page_error',
        message: `${job.label}: ${err instanceof Error ? err.message : 'Failed'}`,
        url: job.url,
        pageIndex: completed,
        totalPages: totalSteps,
      });
    }
  });

  if (params.includeOpenDatasets) {
    const quickFeeds: Array<{ label: string; url: string; category: ExamCategory; subject: string }> = [
      {
        label: 'BanglaMedQA Direct CSV (Medical)',
        url: 'https://huggingface.co/datasets/ajwad-abrar/BanglaMedQA/resolve/main/bangla-med-qa.csv',
        category: 'Medical',
        subject: 'Biology & Medical Science',
      },
      {
        label: 'BEnQA HSC Physics I CSV',
        url: 'https://raw.githubusercontent.com/sheikhshafayat/BEnQA/master/data/BEnQA/12th-Physics-I.csv',
        category: 'HSC',
        subject: 'Physics 1st Paper (পদার্থবিজ্ঞান ১ম)',
      },
      {
        label: 'BEnQA SSC Physics CSV',
        url: 'https://raw.githubusercontent.com/sheikhshafayat/BEnQA/master/data/BEnQA/10th-Physics.csv',
        category: 'SSC',
        subject: 'Physics (পদার্থবিজ্ঞান)',
      },
    ];

    await runWithConcurrency(quickFeeds, 3, async (feed) => {
      try {
        const res = await importDatasetFeed({
          feedUrl: feed.url,
          defaultCategory: feed.category,
          defaultSubject: feed.subject,
        });
        totalExtracted += res.parsedCount;
        totalSaved += res.savedCount;
        totalSkipped += res.skippedCount;
        completed += 1;
        onEvent({
          type: 'page_done',
          message: `${feed.label}: parsed ${res.parsedCount} (+${res.savedCount} saved)`,
          url: feed.url,
          pageIndex: completed,
          totalPages: totalSteps,
          extractedCount: res.parsedCount,
          savedCount: res.savedCount,
          skippedCount: res.skippedCount,
        });
      } catch (err) {
        completed += 1;
        onEvent({
          type: 'page_error',
          message: `${feed.label}: ${err instanceof Error ? err.message : 'Failed'}`,
          url: feed.url,
          pageIndex: completed,
          totalPages: totalSteps,
        });
      }
    });
  }

  onEvent({
    type: 'complete',
    message: `Turbo scrape complete! Collected +${totalSaved} new real questions (${totalExtracted} extracted, ${totalSkipped} duplicates skipped).`,
    extractedCount: totalExtracted,
    savedCount: totalSaved,
    skippedCount: totalSkipped,
  });
}

export type MegaHarvestPreset = 'standard_5k' | 'deep_10k' | 'max_15k';


function classifyLessonKitsSlug(urlStr: string): {
  batch: BatchLevel;
  department: Department;
  level: ExamCategory;
} | null {
  const low = urlStr.toLowerCase();
  if (!low.includes('/blog/post/')) return null;
  const isSsc = /\/ssc-/i.test(low);
  const isHsc = /\/hsc-/i.test(low);
  if (!isSsc && !isHsc) return null;

  const batch: BatchLevel = isSsc ? 'SSC' : 'HSC';
  const level: ExamCategory = batch === 'SSC' ? 'SSC' : 'HSC';
  const department = inferDepartment(low.replace(/-/g, ' '), level);
  return { batch, department, level };
}

function classifyProbortonUrl(urlStr: string): {
  category: ExamCategory;
  board: string;
  batch: BatchLevel;
  department: Department;
  label: string;
} | null {
  try {
    const segs = new URL(urlStr).pathname.split('/').filter(Boolean);
    if (segs[0] !== 'question-bank' || segs.length < 2) return null;
    const slug = segs[1].toLowerCase();
    // Skip Indian IIT-JEE pages
    if (slug.includes('iit-jee')) return null;

    let category: ExamCategory = 'HSC';
    let board = 'All Boards';

    if (slug === 'buet') {
      category = 'Engineering';
      board = 'BUET';
    } else if (slug === 'ckruet') {
      category = 'Engineering';
      board = 'CKRUET (CUET-KUET-RUET)';
    } else if (slug === 'cuet') {
      category = 'Engineering';
      board = 'CUET';
    } else if (slug === 'kuet') {
      category = 'Engineering';
      board = 'KUET';
    } else if (slug === 'ruet') {
      category = 'Engineering';
      board = 'RUET';
    } else if (slug === 'iut') {
      category = 'Engineering';
      board = 'IUT';
    } else if (slug === 'butex') {
      category = 'Engineering';
      board = 'BUTEX';
    } else if (slug === 'mist') {
      category = 'Engineering';
      board = 'MIST';
    } else if (slug === 'medical') {
      category = 'Medical';
      board = 'MBBS National Admission';
    } else if (slug === 'du-a-unit') {
      category = 'DU';
      board = 'DU Ka (Science Unit)';
    } else if (slug === 'agri-cluster') {
      category = 'Agri';
      board = 'Agri Cluster (Combined)';
    } else if (slug === 'gst' || slug === 'sust' || slug === 'bup-fst') {
      category = 'GST';
      board = slug === 'sust' ? 'SUST' : slug === 'bup-fst' ? 'BUP FST' : 'GST Science (A Unit)';
    } else if (slug.endsWith('-board')) {
      category = 'HSC';
      const base = slug.replace(/-board$/, '');
      board = `${base.charAt(0).toUpperCase() + base.slice(1)} Board`;
    } else {
      return null;
    }

    const sub = (segs[2] || '').toLowerCase();
    const department: Department =
      category === 'Medical' || category === 'Engineering'
        ? 'Science'
        : /bangla|english|ict/i.test(sub)
          ? 'Common'
          : 'Science';
    return {
      category,
      board,
      batch: 'HSC',
      department,
      label: `Proborton · ${segs.slice(1, 3).join('/').toUpperCase()}`,
    };
  } catch {
    return null;
  }
}

export async function megaHarvestAllSources(
  params: {
    targetPreset?: MegaHarvestPreset;
    batches?: BatchLevel[];
    departments?: Department[];
    categories?: ExamCategory[];
    includeBanglaMmluScience?: boolean;
  },
  onEvent: (ev: CrawlEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  const preset: MegaHarvestPreset = params.targetPreset || 'standard_5k';
  const selectedBatches = new Set<BatchLevel>(
    params.batches && params.batches.length > 0 ? params.batches : ['HSC', 'SSC']
  );
  const selectedDepts = new Set<Department>(
    params.departments && params.departments.length > 0 ? params.departments : ['Science']
  );
  const selectedCats =
    params.categories && params.categories.length > 0
      ? new Set<ExamCategory>(params.categories)
      : null;

  // Persistent visited URL set (data/crawled_urls.json + existing DB sourceUrls)
  const alreadyScrapedUrls = readCrawledUrls();

  const targetNewCap =
    preset === 'max_15k' ? 40000 : preset === 'deep_10k' ? 20000 : 8000;
  const ourSchoolCap = preset === 'max_15k' ? 800 : preset === 'deep_10k' ? 450 : 250;
  const probortonCap = preset === 'max_15k' ? 950 : preset === 'deep_10k' ? 500 : 250;
  const probortonQuestionCap = preset === 'max_15k' ? 120 : preset === 'deep_10k' ? 60 : 30;
  const lessonKitsCap = preset === 'max_15k' ? 60 : preset === 'deep_10k' ? 35 : 20;

  onEvent({
    type: 'status',
    message:
      'Discovering unvisited sitemaps across AdmissionTestBD, Proborton (1,278 bank + 4,873 /question/ + 27 CQ), OurSchool (765+ chapters & pagination) & LessonKits...',
  });

  const [ourSchoolLocs, lessonKitsLocs, admLocs, probortonXml, probortonQXml, probortonCqXml] =
    await Promise.all([
      fetchSitemapLocs('https://ourschool.bd'),
      fetchSitemapLocs('https://lessonkits.com'),
      fetchSitemapLocs('https://admissiontestbd.com'),
      fetchTextSafe('https://proborton.org/sitemap-question-bank.xml', 10000)
        .then((r) => r.text)
        .catch(() => ''),
      fetchTextSafe('https://proborton.org/sitemap-questions-1.xml', 12000)
        .then((r) => r.text)
        .catch(() => ''),
      fetchTextSafe('https://proborton.org/sitemap-cqs-1.xml', 10000)
        .then((r) => r.text)
        .catch(() => ''),
    ]);

  const probortonLocs = [...probortonXml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1].trim());
  const probortonQLocs = [...probortonQXml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1].trim());
  const probortonCqLocs = [...probortonCqXml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) =>
    m[1].trim()
  );

  type MegaTask =
    | {
        kind: 'dataset';
        label: string;
        url: string;
        category: ExamCategory;
        subject: string;
        batch: BatchLevel;
        department: Department;
      }
    | {
        kind: 'scrape';
        label: string;
        url: string;
        category: ExamCategory;
        board: string;
        subjectHint?: string;
        batch: BatchLevel;
        department: Department;
      };

  const tasks: MegaTask[] = [];
  const seenUrls = new Set<string>();
  const pushTask = (task: MegaTask) => {
    if (!selectedBatches.has(task.batch) || !selectedDepts.has(task.department)) return;
    if (selectedCats && !selectedCats.has(task.category)) return;
    if (seenUrls.has(task.url)) return;
    seenUrls.add(task.url);
    tasks.push(task);
  };

  // 1. AdmissionTestBD Verified Medical 2016–2026 Papers & Study Chapters
  const admPast = admLocs
    .filter((u) => u.includes('/bn/medical-admission/past-questions/20'))
    .sort()
    .reverse();
  const admStudy = admLocs.filter((u) => u.includes('/bn/medical-admission/study/'));
  const admOrdered = [...admPast, ...admStudy].filter((u) => !alreadyScrapedUrls.has(u));
  for (const u of admOrdered) {
    const seg = u.split('/').pop() || '';
    pushTask({
      kind: 'scrape',
      label: u.includes('/past-questions/')
        ? `AdmissionTestBD · MBBS ${seg}`
        : `AdmissionTestBD · Medical Study`,
      url: u,
      category: 'Medical',
      board: 'MBBS National Admission',
      batch: 'HSC',
      department: 'Science',
    });
  }

  // 2. Official Verified Datasets (BEnQA 13 CSVs + BanglaMedQA Core BD MBBS/BDS CSV)
  const benqaSpec = OPEN_DATASET_SPECS.find((s) => s.id === 'gh-benqa-all');
  if (benqaSpec?.csvUrls) {
    for (const csv of benqaSpec.csvUrls) {
      if (alreadyScrapedUrls.has(csv.url)) continue;
      const batch: BatchLevel = csv.category === 'SSC' ? 'SSC' : 'HSC';
      const department = inferDepartment(csv.subject, csv.category);
      pushTask({
        kind: 'dataset',
        label: `BEnQA · ${csv.label}`,
        url: csv.url,
        category: csv.category,
        subject: csv.subject,
        batch,
        department,
      });
    }
  }

  const banglaMedQaUrl =
    'https://huggingface.co/datasets/ajwad-abrar/BanglaMedQA/resolve/main/bangla-med-qa.csv';
  if (!alreadyScrapedUrls.has(banglaMedQaUrl)) {
    pushTask({
      kind: 'dataset',
      label: 'BanglaMedQA Official BD Medical CSV (995 MCQs)',
      url: banglaMedQaUrl,
      category: 'Medical',
      subject: 'Biology & Medical Science',
      batch: 'HSC',
      department: 'Science',
    });
  }

  // 3A. Proborton.org Question-Bank Category/Year Sitemap (pre-filtered by selected tracks)
  const pbParsed = probortonLocs
    .map((u) => ({ url: u, meta: classifyProbortonUrl(u) }))
    .filter(
      (x): x is { url: string; meta: NonNullable<ReturnType<typeof classifyProbortonUrl>> } =>
        x.meta !== null &&
        selectedBatches.has(x.meta.batch) &&
        selectedDepts.has(x.meta.department) &&
        (!selectedCats || selectedCats.has(x.meta.category))
    );
  const pbUnscraped = pbParsed.filter((x) => !alreadyScrapedUrls.has(x.url));

  const pbBuckets: Record<string, typeof pbUnscraped> = {
    buet: [],
    medical: [],
    hscBoards: [],
    otherEng: [],
    varsity: [],
  };
  for (const item of pbUnscraped) {
    if (item.url.includes('/buet')) pbBuckets.buet.push(item);
    else if (item.meta.category === 'Medical') pbBuckets.medical.push(item);
    else if (item.meta.category === 'HSC') pbBuckets.hscBoards.push(item);
    else if (item.meta.category === 'Engineering') pbBuckets.otherEng.push(item);
    else pbBuckets.varsity.push(item);
  }
  const pbInterleaved: typeof pbUnscraped = [];
  const pbLists = [
    pbBuckets.buet,
    pbBuckets.medical,
    pbBuckets.hscBoards,
    pbBuckets.otherEng,
    pbBuckets.varsity,
  ];
  let pbIdx = 0;
  while (pbInterleaved.length < probortonCap) {
    let pushed = false;
    for (const list of pbLists) {
      if (pbIdx < list.length && pbInterleaved.length < probortonCap) {
        pbInterleaved.push(list[pbIdx]);
        pushed = true;
      }
    }
    if (!pushed) break;
    pbIdx++;
  }
  for (const item of pbInterleaved) {
    pushTask({
      kind: 'scrape',
      label: item.meta.label,
      url: item.url,
      category: item.meta.category,
      board: item.meta.board,
      batch: item.meta.batch,
      department: item.meta.department,
    });
  }

  // 3B. Proborton.org 27 Full Creative CQ Pages (sitemap-cqs-1.xml)
  if (selectedBatches.has('HSC') && (!selectedCats || selectedCats.has('HSC'))) {
    for (const u of probortonCqLocs) {
      if (alreadyScrapedUrls.has(u)) continue;
      pushTask({
        kind: 'scrape',
        label: 'Proborton · HSC Creative CQ',
        url: u,
        category: 'HSC',
        board: 'All Boards',
        batch: 'HSC',
        department: 'Science',
      });
    }
  }

  // 3C (Proborton Individual /question/... archive) moved after high-yield multi-question portals below so pagination runs fast.

  // 4. OurSchool.bd Verified Chapters — filter by selected batch/dept/category BEFORE slicing to ourSchoolCap!
  const osClassified = ourSchoolLocs
    .map((u) => {
      const dec = decodeURIComponent(u);
      if (!dec.includes('/explore/') || dec.split('/').filter(Boolean).length < 4) return null;
      let category: ExamCategory = 'HSC';
      let batch: BatchLevel = 'HSC';
      if (dec.includes('/SSC Exams/')) {
        category = 'SSC';
        batch = 'SSC';
      } else if (dec.includes('/BUET')) {
        category = 'Engineering';
      } else if (dec.includes('/Varsity Ka/')) {
        category = 'DU';
      }
      const department: Department = /Bangla|English|ICT/i.test(dec) ? 'Common' : 'Science';
      return { url: u, dec, category, batch, department };
    })
    .filter(
      (x): x is NonNullable<typeof x> =>
        x !== null &&
        !alreadyScrapedUrls.has(x.url) &&
        selectedBatches.has(x.batch) &&
        selectedDepts.has(x.department) &&
        (!selectedCats || selectedCats.has(x.category))
    );

  const osBuckets: Record<string, typeof osClassified> = {
    hsc: [],
    eng: [],
    ssc: [],
    varsity: [],
  };
  for (const item of osClassified) {
    if (item.category === 'SSC') osBuckets.ssc.push(item);
    else if (item.category === 'Engineering') osBuckets.eng.push(item);
    else if (item.category === 'DU') osBuckets.varsity.push(item);
    else osBuckets.hsc.push(item);
  }
  const osInterleaved: typeof osClassified = [];
  const bucketLists = [osBuckets.hsc, osBuckets.eng, osBuckets.ssc, osBuckets.varsity];
  let idx = 0;
  while (osInterleaved.length < ourSchoolCap) {
    let addedAny = false;
    for (const list of bucketLists) {
      if (idx < list.length && osInterleaved.length < ourSchoolCap) {
        osInterleaved.push(list[idx]);
        addedAny = true;
      }
    }
    if (!addedAny) break;
    idx++;
  }

  for (const item of osInterleaved) {
    pushTask({
      kind: 'scrape',
      label: `OurSchool · ${item.batch} ${item.category}`,
      url: item.url,
      category: item.category,
      board:
        item.category === 'DU'
          ? 'DU Ka (Science Unit)'
          : item.category === 'Engineering'
            ? 'BUET / CKRUET'
            : 'All Boards',
      batch: item.batch,
      department: item.department,
    });
  }

  // 5. LessonKits Verified CQ Sets (সৃজনশীল)
  const lkAll = lessonKitsLocs
    .map((u) => ({ url: u, meta: classifyLessonKitsSlug(u) }))
    .filter(
      (x): x is { url: string; meta: NonNullable<ReturnType<typeof classifyLessonKitsSlug>> } =>
        x.meta !== null &&
        !alreadyScrapedUrls.has(x.url) &&
        selectedBatches.has(x.meta.batch) &&
        selectedDepts.has(x.meta.department) &&
        (!selectedCats || selectedCats.has(x.meta.level))
    );
  for (const item of lkAll.slice(0, lessonKitsCap)) {
    pushTask({
      kind: 'scrape',
      label: `LessonKits CQ · ${item.meta.batch} ${item.meta.department}`,
      url: item.url,
      category: item.meta.level,
      board: 'All Boards',
      batch: item.meta.batch,
      department: item.meta.department,
    });
  }

  // 6. Satt Academy Public Track Landing Pages (?page=1 across 25 public Science/Eng/Med/Varsity tracks)
  const sattPublicTracks: Array<{
    path: string;
    category: ExamCategory;
    board: string;
    label: string;
  }> = [
    { path: '/ques-bank/mat/mcq', category: 'Medical', board: 'MBBS National Admission', label: 'Medical MAT' },
    { path: '/ques-bank/dat/mcq', category: 'Medical', board: 'BDS Dental Admission', label: 'Dental DAT' },
    { path: '/ques-bank/buet/mcq', category: 'Engineering', board: 'BUET', label: 'BUET' },
    { path: '/ques-bank/kuet/mcq', category: 'Engineering', board: 'KUET', label: 'KUET' },
    { path: '/ques-bank/cuet/mcq', category: 'Engineering', board: 'CUET', label: 'CUET' },
    { path: '/ques-bank/ruet/mcq', category: 'Engineering', board: 'RUET', label: 'RUET' },
    { path: '/ques-bank/engineering-cluster-admission-test/mcq', category: 'Engineering', board: 'CKRUET (CUET-KUET-RUET)', label: 'CKRUET' },
    { path: '/ques-bank/dhaka-university/mcq', category: 'DU', board: 'DU Ka (Science Unit)', label: 'DU' },
    { path: '/ques-bank/rajshahi-university/mcq', category: 'RU_CU', board: 'Rajshahi University (RU)', label: 'RU' },
    { path: '/ques-bank/chittagong-university/mcq', category: 'RU_CU', board: 'Chattogram University (CU)', label: 'CU' },
    { path: '/ques-bank/jahangirnagar-university/mcq', category: 'RU_CU', board: 'Jahangirnagar University (JU)', label: 'JU' },
    { path: '/ques-bank/jagannath-university/mcq', category: 'GST', board: 'Jagannath University (JnU)', label: 'JnU' },
    { path: '/ques-bank/sust/mcq', category: 'GST', board: 'SUST', label: 'SUST' },
    { path: '/ques-bank/mbstu/mcq', category: 'GST', board: 'MBSTU', label: 'MBSTU' },
    { path: '/ques-bank/nstu/mcq', category: 'GST', board: 'NSTU', label: 'NSTU' },
    { path: '/ques-bank/hstu/mcq', category: 'GST', board: 'HSTU', label: 'HSTU' },
    { path: '/ques-bank/pstu/mcq', category: 'Agri', board: 'PSTU', label: 'PSTU' },
    { path: '/ques-bank/pust/mcq', category: 'GST', board: 'PUST', label: 'PUST' },
    { path: '/ques-bank/just/mcq', category: 'GST', board: 'JUST', label: 'JUST' },
    { path: '/ques-bank/bsmrstu/mcq', category: 'GST', board: 'BSMRSTU', label: 'BSMRSTU' },
    { path: '/ques-bank/khulna-university/mcq', category: 'GST', board: 'Khulna University (KU)', label: 'KU' },
    { path: '/ques-bank/agriculture-cluster-admission-test/mcq', category: 'Agri', board: 'Agri Cluster (Combined)', label: 'Agri Cluster' },
    { path: '/ques-bank/bangladesh-agricultural-university/mcq', category: 'Agri', board: 'BAU Mymensingh', label: 'BAU' },
    { path: '/ques-bank/sylhet-agricultural-university/mcq', category: 'Agri', board: 'SAU Sylhet', label: 'SAU' },
    { path: '/ques-bank/gucch-biswbidzalygst/mcq', category: 'GST', board: 'GST Science (A Unit)', label: 'GST' },
  ];

  for (const cfg of sattPublicTracks) {
    const url = `https://sattacademy.com${cfg.path}`;
    if (alreadyScrapedUrls.has(url)) continue;
    pushTask({
      kind: 'scrape',
      label: `Satt Academy · ${cfg.label}`,
      url,
      category: cfg.category,
      board: cfg.board,
      batch: 'HSC',
      department: 'Science',
    });
  }

  // 7. Proborton.org Individual /question/... Archive (small fast tail batch of highest-priority unvisited BD questions)
  if (selectedBatches.has('HSC') && selectedDepts.has('Science')) {
    const pbIndUnvisited = probortonQLocs.filter(
      (u) => !alreadyScrapedUrls.has(u) && !/(iit-jee|jee-main|jee-advanced|neet)/i.test(u)
    );
    const prioritized = [...pbIndUnvisited].sort((a, b) => {
      const score = (url: string) =>
        /(buet|medical|mbbs|dhaka-board|physics|chemistry|math|calculus|vector|organic)/i.test(url)
          ? 0
          : 1;
      return score(a) - score(b);
    });
    for (const u of prioritized.slice(0, probortonQuestionCap)) {
      pushTask({
        kind: 'scrape',
        label: 'Proborton · Individual Question Archive',
        url: u,
        category: selectedCats?.size === 1 ? Array.from(selectedCats)[0] : 'HSC',
        board: 'AUTO',
        batch: 'HSC',
        department: 'Science',
      });
    }
  }

  if (tasks.length === 0 && !params.includeBanglaMmluScience) {
    onEvent({
      type: 'complete',
      message:
        'All matching unvisited portal URLs in this batch filter are already checked! Enable Bangla-MMLU Science Parquet or broaden tracks.',
      extractedCount: 0,
      savedCount: 0,
      skippedCount: 0,
      totalBankCount: getQuestionStats().total,
    });
    return;
  }

  const visitedToPersist: string[] = [];
  const discoveredPaginationTasks: MegaTask[] = [];
  let completed = 0;
  let totalExtracted = 0;
  let totalSaved = 0;
  let totalSkipped = 0;

  if (tasks.length > 0) {
    onEvent({
      type: 'links_discovered',
      message: `Mega Harvest queued ${tasks.length} unvisited sources (${
        selectedCats ? Array.from(selectedCats).join(', ') : Array.from(selectedBatches).join(' & ')
      }) at 12x concurrency...`,
      urls: tasks.slice(0, 40).map((t) => t.url),
      totalPages: tasks.length,
    });

    await runWithConcurrency(
      tasks,
      12,
      async (task) => {
        if (signal?.aborted || totalSaved >= targetNewCap) return;
        try {
          let extracted = 0;
          let savedCount = 0;
          let skippedCount = 0;

          if (task.kind === 'dataset') {
            const res = await importDatasetFeed({
              feedUrl: task.url,
              defaultCategory: task.category,
              defaultSubject: task.subject,
            });
            extracted = res.parsedCount;
            savedCount = res.savedCount;
            skippedCount = res.skippedCount;
          } else {
            const scraped = await scrapeUrlQuestions(task.url, {
              level: selectedCats?.size === 1 && task.label.includes('Individual')
                ? undefined
                : task.category,
              board: task.board === 'AUTO' ? undefined : task.board,
              subject: task.subjectHint,
            });
            extracted = scraped.questions.length;
            if (scraped.questions.length > 0) {
              const saved = saveQuestions(scraped.questions);
              savedCount = saved.added.length;
              skippedCount = saved.skippedDuplicates;
            }
            if (scraped.discoveredLinks && scraped.discoveredLinks.length > 0) {
              for (const subUrl of scraped.discoveredLinks) {
                if (!alreadyScrapedUrls.has(subUrl) && !seenUrls.has(subUrl)) {
                  seenUrls.add(subUrl);
                  discoveredPaginationTasks.push({
                    ...task,
                    label: `${task.label} (Page)`,
                    url: subUrl,
                  });
                }
              }
            }
          }

          visitedToPersist.push(task.url);
          if (visitedToPersist.length >= 25) {
            markCrawledUrls(visitedToPersist.splice(0, visitedToPersist.length));
          }

          totalExtracted += extracted;
          totalSaved += savedCount;
          totalSkipped += skippedCount;
          completed += 1;

          onEvent({
            type: 'page_done',
            message: `${task.label}: ${extracted} parsed (+${savedCount} new, ${skippedCount} dupes skipped)`,
            url: task.url,
            pageIndex: completed,
            totalPages: tasks.length,
            extractedCount: extracted,
            savedCount,
            skippedCount,
          });
        } catch (err) {
          completed += 1;
          onEvent({
            type: 'page_error',
            message: `${task.label}: ${err instanceof Error ? err.message : 'Failed'}`,
            url: task.url,
            pageIndex: completed,
            totalPages: tasks.length,
          });
        }
      },
      {
        signal,
        shouldStop: () => totalSaved >= targetNewCap,
      }
    );
  }

  // Phase 2: Crawl any newly discovered OurSchool ?page=2..N pagination pages!
  const cappedPagination = discoveredPaginationTasks.slice(0, ourSchoolCap);
  if (cappedPagination.length > 0 && !signal?.aborted && totalSaved < targetNewCap) {
    onEvent({
      type: 'status',
      message: `Discovered ${cappedPagination.length} OurSchool paginated sub-pages (?page=2..N). Harvesting at 12x concurrency...`,
    });
    const combinedTotal = tasks.length + cappedPagination.length;

    await runWithConcurrency(
      cappedPagination,
      12,
      async (task) => {
        if (signal?.aborted || totalSaved >= targetNewCap || task.kind !== 'scrape') return;
        try {
          const scraped = await scrapeUrlQuestions(task.url, {
            level: task.category,
            board: task.board,
          });
          let savedCount = 0;
          let skippedCount = 0;
          if (scraped.questions.length > 0) {
            const saved = saveQuestions(scraped.questions);
            savedCount = saved.added.length;
            skippedCount = saved.skippedDuplicates;
          }
          visitedToPersist.push(task.url);
          totalExtracted += scraped.questions.length;
          totalSaved += savedCount;
          totalSkipped += skippedCount;
          completed += 1;

          onEvent({
            type: 'page_done',
            message: `${task.label}: ${scraped.questions.length} parsed (+${savedCount} new)`,
            url: task.url,
            pageIndex: completed,
            totalPages: combinedTotal,
            extractedCount: scraped.questions.length,
            savedCount,
            skippedCount,
          });
        } catch {
          completed += 1;
        }
      },
      {
        signal,
        shouldStop: () => totalSaved >= targetNewCap,
      }
    );
  }

  if (visitedToPersist.length > 0) {
    markCrawledUrls(visitedToPersist);
  }

  // Phase 3: Optional fast Bangla-MMLU Science Parquet import (~4s)
  if (params.includeBanglaMmluScience && !signal?.aborted) {
    onEvent({
      type: 'status',
      message: 'Streaming Bangla-MMLU Science + ICT Parquet splits (~35k+ Science MCQs)...',
    });
    await importOpenDatasetBulk(
      { presetId: 'hf-bangla-mmlu-science' },
      (ev) => {
        if (ev.type === 'page_done') {
          totalExtracted += ev.extractedCount ?? 0;
          totalSaved += ev.savedCount ?? 0;
          totalSkipped += ev.skippedCount ?? 0;
        }
        if (ev.type !== 'complete') onEvent(ev);
      }
    );
  }

  const finalStats = getQuestionStats();
  const stopReason = signal?.aborted
    ? 'Mega Harvest stopped by user (visited progress saved).'
    : `Mega Harvest complete! Added +${totalSaved} verified unique questions (${totalExtracted} parsed, ${totalSkipped} duplicates skipped). Bank total: ${finalStats.total}.`;

  onEvent({
    type: 'complete',
    message: stopReason,
    extractedCount: totalExtracted,
    savedCount: totalSaved,
    skippedCount: totalSkipped,
    totalBankCount: finalStats.total,
  });
}

const CHORCHA_SCIENCE_URL_REGEX =
  /(ভেক্টর|স্কেলার|নিউটন|গতি|ত্বরণ|বল|ভরবেগ|তরঙ্গ|তড়িৎ|চৌম্বক|আলোক|প্রতিসরণ|তাপ|গ্যাস|ফোটন|পরমাণু|মোল|বিক্রিয়া|জারণ|বিজারণ|অ্যালকেন|অ্যালকিন|বেনজিন|অ্যাসিড|অম্ল|ক্ষার|হাইড্রোকার্বন|ইলেকট্রন|দ্রবণ|দ্রাব্যতা|সমযোজী|আয়নিক|জৈব|এনজাইম|হরমোন|ডিএনএ|আরএনএ|রক্ত|হৃৎপিণ্ড|মস্তিষ্ক|কোষ|মাইটোসিস|মিয়োসিস|সালোকসংশ্লেষণ|শালোকসংশ্লেষণ|উদ্ভিদ|প্রাণী|ভাইরাস|ব্যাকটেরিয়া|ঘাসফড়িং|ম্যালেরিয়া|জিন|ম্যাট্রিক্স|নির্ণায়ক|সমাকলন|অন্তরীকরণ|ত্রিকোণমিতি|বৃত্ত|সরলরেখা|পরাবৃত্ত|জটিল|বিন্যাস|সমাবেশ|সম্ভাব্যতা|অক্টাল|বাইনারি|হেক্সাডেসিমাল|লজিক|বুলিয়ান|এইচটিএমএল|ডাটাবেস|টপোলজি|ব্যান্ডউইথ|ফ্লোচার্ট|প্রোগ্রামিং|অ্যালগরিদম|পদার্থ|রসায়ন|জীববিজ্ঞান|উচ্চতর|\b(?:buet|ckruet|kuet|cuet|ruet|medical|mbbs|afmc|physics|chemistry|biology|math|mathematics|calculus|vector|organic|matrix|dna|rna|enzyme|cell|integral|derivative|differential|capacitance|inductance|resistance|alternating|voltage|gravitational|thermodynamic|enthalpy|entropy|velocity|acceleration|momentum|wavelength|diffraction|quantum|molarity|oxidation|reduction|mitosis|meiosis|photosynthesis|chromosome)\b)/i;

let cachedChorchaSitemaps: string[] | null = null;
const CHORCHA_SITEMAP_CACHE_FILE = path.join(os.tmpdir(), 'chorcha_sitemaps.json');
const CHORCHA_SITEMAP_MAX_AGE_MS = 24 * 60 * 60 * 1000;

async function fetchChorchaQuestionUrls(
  limit: number,
  keyword?: string,
  scienceOnly = true
): Promise<string[]> {
  if (!cachedChorchaSitemaps || cachedChorchaSitemaps.length === 0) {
    try {
      if (fs.existsSync(CHORCHA_SITEMAP_CACHE_FILE)) {
        const stat = fs.statSync(CHORCHA_SITEMAP_CACHE_FILE);
        if (Date.now() - stat.mtimeMs < CHORCHA_SITEMAP_MAX_AGE_MS) {
          const parsed = JSON.parse(fs.readFileSync(CHORCHA_SITEMAP_CACHE_FILE, 'utf-8'));
          if (Array.isArray(parsed) && parsed.length > 0) {
            cachedChorchaSitemaps = parsed as string[];
          }
        }
      }
    } catch {
      // ignore corrupt sitemap cache
    }
  }

  if (!cachedChorchaSitemaps || cachedChorchaSitemaps.length === 0) {
    // Load sitemaps 5..9 (Bengali HSC/SSC/Admission MCQs) first, then 2..4 & 1 (~460,000+ URLs)
    const sitemapIndices = [5, 6, 7, 8, 9, 2, 3, 4, 1];
    const shardLocs = new Map<number, string[]>();
    await runWithConcurrency(sitemapIndices, 2, async (idx) => {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const { text } = await fetchTextSafe(
            `https://chorcha.net/sitemaps/sitemap/${idx}.xml`,
            30000
          );
          const locs: string[] = [];
          const matches = text.matchAll(/<loc>(https:\/\/chorcha\.net\/question\/[^<]+)<\/loc>/g);
          for (const m of matches) {
            locs.push(m[1].trim());
          }
          if (locs.length > 0) {
            shardLocs.set(idx, locs);
            break;
          }
        } catch {
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 1500));
          }
        }
      }
    });
    const allLocs: string[] = [];
    for (const idx of sitemapIndices) {
      const locs = shardLocs.get(idx);
      if (locs && locs.length > 0) allLocs.push(...locs);
    }
    if (allLocs.length > 0) {
      cachedChorchaSitemaps = allLocs;
      try {
        const dir = path.dirname(CHORCHA_SITEMAP_CACHE_FILE);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        const tmp = `${CHORCHA_SITEMAP_CACHE_FILE}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(allLocs), 'utf-8');
        fs.renameSync(tmp, CHORCHA_SITEMAP_CACHE_FILE);
      } catch {
        // non-fatal if cache write fails
      }
    }
  }

  const pool = cachedChorchaSitemaps ?? [];
  const alreadyVisited = readCrawledUrls();
  const kwLower = keyword?.trim().toLowerCase() ?? '';
  const selected: string[] = [];

  const visitedIndices: number[] = [];
  for (let i = 0; i < pool.length; i++) {
    if (alreadyVisited.has(pool[i])) visitedIndices.push(i);
  }
  const frontierIdx =
    visitedIndices.length >= 200
      ? visitedIndices[Math.floor(visitedIndices.length * 0.99)] + 1
      : 0;

  const tryAddUrl = (u: string): boolean => {
    if (alreadyVisited.has(u)) return false;
    let decoded = u;
    try {
      decoded = decodeURIComponent(u);
    } catch {
      // keep raw
    }
    if (kwLower) {
      if (!decoded.toLowerCase().includes(kwLower)) return false;
    } else if (scienceOnly && !CHORCHA_SCIENCE_URL_REGEX.test(decoded)) {
      return false;
    }
    selected.push(u);
    return selected.length >= limit;
  };

  for (let i = frontierIdx; i < pool.length; i++) {
    if (tryAddUrl(pool[i])) return selected;
  }
  for (let i = 0; i < frontierIdx; i++) {
    if (tryAddUrl(pool[i])) return selected;
  }

  return selected;
}

export async function harvestChorchaPublicArchive(
  params: {
    targetCount?: number;
    keyword?: string;
    scienceOnly?: boolean;
    unlimitedCooldowns?: boolean;
  },
  onEvent: (ev: CrawlEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  const requested = params.targetCount ?? 15000;
  const targetCount = Math.min(Math.max(requested, 20), 500000);
  const scienceOnly = params.scienceOnly ?? true;
  const maxCooldownCycles = params.unlimitedCooldowns ? 240 : 5;

  onEvent({
    type: 'status',
    message:
      'Loading Chorcha public sitemaps (460,000+ indexed /question/ URLs across 9 shards) & queuing unvisited pages...',
  });

  const alreadyVisited = readCrawledUrls();
  const urls = await fetchChorchaQuestionUrls(
    targetCount,
    params.keyword?.trim() || undefined,
    scienceOnly
  );

  if (urls.length === 0) {
    onEvent({
      type: 'complete',
      message: 'No matching unvisited Chorcha /question/ URLs found for that filter.',
      extractedCount: 0,
      savedCount: 0,
      skippedCount: 0,
      totalBankCount: getQuestionStats().total,
    });
    return;
  }

  onEvent({
    type: 'links_discovered',
    message: `Queued ${urls.length.toLocaleString()} unvisited Chorcha pages (adaptive steady pacing to prevent cooldown stalls)...`,
    urls: urls.slice(0, 30),
    totalPages: urls.length,
  });

  let completed = 0;
  let totalExtracted = 0;
  let totalSaved = 0;
  let totalSkipped = 0;
  let rateLimitedCount = 0;
  let consecutiveSoftLimits = 0;
  let cooldownCycles = 0;
  let stopDueToCooldown = false;
  let activeCooldownPromise: Promise<void> | null = null;
  let spacingMs = 300;
  let cleanStreak = 0;
  let lastBackoffAt = 0;
  let nextSlotTime = Date.now();
  const visitedBatch: string[] = [];
  const draftBuffer: DraftQuestion[] = [];
  const progressInterval = urls.length <= 200 ? 10 : 15;

  const acquirePaceSlot = async () => {
    const now = Date.now();
    const waitUntil = Math.max(now, nextSlotTime);
    nextSlotTime = waitUntil + spacingMs;
    const delay = waitUntil - now;
    if (delay > 0) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, delay);
        signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true }
        );
      });
    }
  };

  const flushBuffers = () => {
    if (draftBuffer.length > 0) {
      const saved = saveQuestions(draftBuffer.splice(0, draftBuffer.length));
      totalSaved += saved.added.length;
      totalSkipped += saved.skippedDuplicates;
    }
    if (visitedBatch.length > 0) {
      markCrawledUrls(visitedBatch.splice(0, visitedBatch.length));
    }
  };

  const triggerCooldownWait = async (retryAfterMs = 0): Promise<void> => {
    if (activeCooldownPromise) {
      await activeCooldownPromise;
      return;
    }
    cooldownCycles += 1;
    if (cooldownCycles > maxCooldownCycles) {
      stopDueToCooldown = true;
      return;
    }
    const waitMs = Math.max(30000, Math.min(retryAfterMs || 0, 120000));
    activeCooldownPromise = (async () => {
      flushBuffers();
      spacingMs = Math.min(900, Math.round(spacingMs * 1.25));
      lastBackoffAt = Date.now();
      onEvent({
        type: 'status',
        message: `Chorcha cooldown (${cooldownCycles}/${maxCooldownCycles}) — +${totalSaved.toLocaleString()} saved, waiting ${Math.round(waitMs / 1000)}s & adapting pace to ${(1000 / spacingMs).toFixed(1)} req/s...`,
      });
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, waitMs);
        signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true }
        );
      });
      consecutiveSoftLimits = 0;
      nextSlotTime = Date.now();
    })();
    try {
      await activeCooldownPromise;
    } finally {
      activeCooldownPromise = null;
    }
  };

  await runWithConcurrency(
    urls,
    3,
    async (url) => {
      if (signal?.aborted || stopDueToCooldown) return;
      if (isUrlCrawled(url)) {
        alreadyVisited.add(url);
        completed += 1;
        return;
      }
      if (activeCooldownPromise) await activeCooldownPromise;
      if (signal?.aborted || stopDueToCooldown) return;
      await acquirePaceSlot();
      if (signal?.aborted || stopDueToCooldown) return;
      if (isUrlCrawled(url)) {
        alreadyVisited.add(url);
        completed += 1;
        return;
      }

      try {
        const res = await fetch(url, {
          signal: signal
            ? AbortSignal.any([signal, AbortSignal.timeout(15000)])
            : AbortSignal.timeout(15000),
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'bn-BD,bn;q=0.9,en-US;q=0.8,en;q=0.7',
          },
        });

        if (res.status === 429 || res.status === 503) {
          const retryHeader = res.headers.get('retry-after');
          const retryAfterMs = retryHeader && Number.isFinite(Number(retryHeader))
            ? Number(retryHeader) * 1000
            : 0;
          rateLimitedCount += 1;
          consecutiveSoftLimits += 1;
          cleanStreak = 0;
          if (Date.now() - lastBackoffAt > 3000) {
            spacingMs = Math.min(900, Math.round(spacingMs * 1.25));
            lastBackoffAt = Date.now();
          }
          if (consecutiveSoftLimits >= 8 || retryAfterMs >= 5000) {
            await triggerCooldownWait(retryAfterMs);
          } else {
            await new Promise((r) => setTimeout(r, 2000));
          }
          completed += 1;
          return;
        }
        if (!res.ok) {
          if (!alreadyVisited.has(url)) visitedBatch.push(url);
          completed += 1;
          return;
        }

        const html = await res.text();
        if (
          !html.includes('qDybqa_card') &&
          (html.includes('NEXT_HTTP_ERROR_FALLBACK') ||
            html.includes('পাওয়া যায়নি') ||
            html.includes('পাওয়া যায়নি'))
        ) {
          // Chorcha SSR soft rate-limit / soft-empty: do NOT mark URL as visited so it retries cleanly later
          rateLimitedCount += 1;
          consecutiveSoftLimits += 1;
          cleanStreak = 0;
          if (Date.now() - lastBackoffAt > 3000) {
            spacingMs = Math.min(900, Math.round(spacingMs * 1.25));
            lastBackoffAt = Date.now();
          }
          if (consecutiveSoftLimits >= 8) {
            await triggerCooldownWait();
          } else {
            await new Promise((r) => setTimeout(r, 1500));
          }
          completed += 1;
          return;
        }

        consecutiveSoftLimits = 0;
        cleanStreak += 1;
        if (cleanStreak >= 25) {
          cleanStreak = 0;
          const step = Math.max(15, Math.round(spacingMs * 0.08));
          spacingMs = Math.max(250, spacingMs - step);
        }

        const extracted = extractChorchaQuestionCard(
          html,
          url,
          scienceOnly ? {} : { board: 'AUTO' }
        );
        const filtered = scienceOnly
          ? extracted.questions.filter((q) => {
              const norm = normalizeQuestionTaxonomy(q);
              return (
                norm.department === 'Science' ||
                norm.level === 'Medical' ||
                norm.level === 'Engineering' ||
                norm.subject.includes('ICT')
              );
            })
          : extracted.questions;

        totalExtracted += filtered.length;
        if (filtered.length > 0) {
          draftBuffer.push(...filtered);
        }
        if (!alreadyVisited.has(url)) {
          alreadyVisited.add(url);
          visitedBatch.push(url);
        }

        if (draftBuffer.length >= 20 || visitedBatch.length >= 40) {
          flushBuffers();
        }

        completed += 1;
        if (completed % progressInterval === 0 || completed === urls.length) {
          onEvent({
            type: 'page_done',
            message: `Chorcha [${completed.toLocaleString()}/${urls.length.toLocaleString()}]: ${totalExtracted.toLocaleString()} parsed (+${totalSaved.toLocaleString()} saved · ${(1000 / spacingMs).toFixed(1)} req/s${rateLimitedCount > 0 ? `, ${rateLimitedCount} throttled` : ''})`,
            url,
            pageIndex: completed,
            totalPages: urls.length,
            extractedCount: totalExtracted,
            savedCount: totalSaved,
            skippedCount: totalSkipped,
          });
        }
      } catch (err) {
        completed += 1;
        if (completed % 100 === 0) {
          onEvent({
            type: 'page_error',
            message: err instanceof Error ? err.message : 'Chorcha fetch error',
            url,
            pageIndex: completed,
            totalPages: urls.length,
          });
        }
      }
    },
    { signal, shouldStop: () => stopDueToCooldown }
  );

  flushBuffers();

  const finalStats = getQuestionStats();
  onEvent({
    type: 'complete',
    message: stopDueToCooldown
      ? `Chorcha rate-limit persisted after ${maxCooldownCycles} auto-waits (+${totalSaved.toLocaleString()} saved). Unsaved URLs are preserved — resume anytime. Bank total: ${finalStats.total.toLocaleString()}.`
      : signal?.aborted
        ? `Chorcha harvest paused (+${totalSaved.toLocaleString()} saved, resume anytime). Bank total: ${finalStats.total.toLocaleString()}.`
        : `Chorcha Harvest finished! +${totalSaved.toLocaleString()} verified unique questions added (${totalExtracted.toLocaleString()} parsed, ${totalSkipped.toLocaleString()} duplicates skipped). Bank total: ${finalStats.total.toLocaleString()}.`,
    extractedCount: totalExtracted,
    savedCount: totalSaved,
    skippedCount: totalSkipped,
    totalBankCount: finalStats.total,
  });
}

export interface ChorchaBackgroundJobStatus {
  running: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  targetCount: number;
  keyword: string;
  scienceOnly: boolean;
  processed: number;
  totalPages: number;
  extractedCount: number;
  savedCount: number;
  skippedCount: number;
  totalBankCount: number;
  statusMessage: string;
  logs: string[];
  error: string | null;
}

const chorchaBgState: ChorchaBackgroundJobStatus & {
  abortController: AbortController | null;
} = {
  running: false,
  startedAt: null,
  finishedAt: null,
  targetCount: 0,
  keyword: '',
  scienceOnly: false,
  processed: 0,
  totalPages: 0,
  extractedCount: 0,
  savedCount: 0,
  skippedCount: 0,
  totalBankCount: 0,
  statusMessage: '',
  logs: [],
  error: null,
  abortController: null,
};

function pushChorchaLog(line: string) {
  chorchaBgState.logs = [line, ...chorchaBgState.logs].slice(0, 60);
}

export function getChorchaBackgroundJobStatus(): ChorchaBackgroundJobStatus {
  const { abortController: _ac, ...publicState } = chorchaBgState;
  return {
    ...publicState,
    totalBankCount: getQuestionStats().total,
  };
}

const CHORCHA_JOB_STATE_FILE = path.resolve(process.cwd(), 'data', 'chorcha_job_state.json');

function saveChorchaJobDesiredState(state: {
  enabled: boolean;
  targetCount: number;
  keyword: string;
  scienceOnly: boolean;
}) {
  try {
    const dir = path.dirname(CHORCHA_JOB_STATE_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const tmp = `${CHORCHA_JOB_STATE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state), 'utf-8');
    fs.renameSync(tmp, CHORCHA_JOB_STATE_FILE);
  } catch {
    // ignore state persistence errors
  }
}

export function resumeChorchaBackgroundJobIfEnabled(): void {
  try {
    if (!fs.existsSync(CHORCHA_JOB_STATE_FILE)) return;
    const saved = JSON.parse(fs.readFileSync(CHORCHA_JOB_STATE_FILE, 'utf-8'));
    if (saved && saved.enabled === true && !chorchaBgState.running) {
      startChorchaBackgroundJob({
        targetCount: Number(saved.targetCount) || 500000,
        keyword: typeof saved.keyword === 'string' ? saved.keyword : undefined,
        scienceOnly: Boolean(saved.scienceOnly),
      });
    }
  } catch {
    // ignore corrupt state file
  }
}

export function startChorchaBackgroundJob(params: {
  targetCount?: number;
  keyword?: string;
  scienceOnly?: boolean;
}): ChorchaBackgroundJobStatus {
  if (chorchaBgState.running) {
    return getChorchaBackgroundJobStatus();
  }

  const targetCount = params.targetCount ?? 500000;
  const keyword = params.keyword?.trim() || '';
  const scienceOnly = Boolean(params.scienceOnly);
  saveChorchaJobDesiredState({
    enabled: true,
    targetCount,
    keyword,
    scienceOnly,
  });

  const controller = new AbortController();
  chorchaBgState.running = true;
  chorchaBgState.startedAt = new Date().toISOString();
  chorchaBgState.finishedAt = null;
  chorchaBgState.targetCount = targetCount;
  chorchaBgState.keyword = keyword;
  chorchaBgState.scienceOnly = scienceOnly;
  chorchaBgState.processed = 0;
  chorchaBgState.totalPages = 0;
  chorchaBgState.extractedCount = 0;
  chorchaBgState.savedCount = 0;
  chorchaBgState.skippedCount = 0;
  chorchaBgState.totalBankCount = getQuestionStats().total;
  chorchaBgState.statusMessage =
    'Background Chorcha harvest started — safe to close browser or turn off PC while server stays active.';
  chorchaBgState.logs = [];
  chorchaBgState.error = null;
  chorchaBgState.abortController = controller;

  void harvestChorchaPublicArchive(
    {
      targetCount: chorchaBgState.targetCount,
      keyword: chorchaBgState.keyword || undefined,
      scienceOnly: chorchaBgState.scienceOnly,
      unlimitedCooldowns: true,
    },
    (ev) => {
      if (ev.message) {
        chorchaBgState.statusMessage = ev.message;
        pushChorchaLog(ev.message);
      }
      if (typeof ev.totalPages === 'number') chorchaBgState.totalPages = ev.totalPages;
      if (typeof ev.pageIndex === 'number') chorchaBgState.processed = ev.pageIndex;
      if (typeof ev.savedCount === 'number') chorchaBgState.savedCount = ev.savedCount;
      if (typeof ev.skippedCount === 'number') chorchaBgState.skippedCount = ev.skippedCount;
      if (typeof ev.totalBankCount === 'number') {
        chorchaBgState.totalBankCount = ev.totalBankCount;
      }
      if (ev.type === 'page_done' && typeof ev.extractedCount === 'number') {
        chorchaBgState.extractedCount = ev.extractedCount;
      }
      if (ev.type === 'complete' && typeof ev.extractedCount === 'number') {
        chorchaBgState.extractedCount = ev.extractedCount;
        if (!controller.signal.aborted) {
          saveChorchaJobDesiredState({
            enabled: false,
            targetCount,
            keyword,
            scienceOnly,
          });
        }
      }
      if (ev.type === 'error') {
        chorchaBgState.error = ev.message;
      }
    },
    controller.signal
  )
    .catch((err) => {
      const msg = err instanceof Error ? err.message : 'Background Chorcha harvest failed';
      chorchaBgState.error = msg;
      chorchaBgState.statusMessage = msg;
      pushChorchaLog(`ERROR: ${msg}`);
    })
    .finally(() => {
      chorchaBgState.running = false;
      chorchaBgState.finishedAt = new Date().toISOString();
      chorchaBgState.abortController = null;
      chorchaBgState.totalBankCount = getQuestionStats().total;
    });

  return getChorchaBackgroundJobStatus();
}

export function stopChorchaBackgroundJob(): ChorchaBackgroundJobStatus {
  saveChorchaJobDesiredState({
    enabled: false,
    targetCount: chorchaBgState.targetCount || 500000,
    keyword: chorchaBgState.keyword || '',
    scienceOnly: chorchaBgState.scienceOnly,
  });
  if (chorchaBgState.running && chorchaBgState.abortController) {
    chorchaBgState.statusMessage = 'Stopping background Chorcha harvest & saving progress...';
    chorchaBgState.abortController.abort();
  }
  return getChorchaBackgroundJobStatus();
}


