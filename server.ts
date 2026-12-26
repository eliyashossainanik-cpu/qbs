import 'dotenv/config';
import express from 'express';
import path from 'path';
import {
  deleteQuestion,
  getCoverageMatrix,
  getQuestionStats,
  keepOnlyChorchaQuestions,
  normalizeAndDedupeAll,
  queryQuestions,
  queryQuestionsPaginated,
  readQuestions,
  saveQuestions,
  toCsv,
  toExcelWorkbook,
  toSql,
  toTypeScript,
  updateQuestion,
} from './server/store.ts';
import {
  fetchEducatumCatalog,
  harvestFromWeb,
  parseRawContent,
  scrapeUrlQuestions,
} from './server/scraper.ts';
import {
  collectAllVerifiedSources,
  crawlSiteMultiPage,
  deepCrawlWebSources,
  getChorchaBackgroundJobStatus,
  harvestChorchaPublicArchive,
  importDatasetFeed,
  importOpenDatasetBulk,
  megaHarvestAllSources,
  resumeChorchaBackgroundJobIfEnabled,
  startChorchaBackgroundJob,
  stopChorchaBackgroundJob,
  type CrawlEvent,
  type MegaHarvestPreset,
} from './server/crawler.ts';
import type { BatchLevel, Department, ExamCategory, QuestionType } from './src/types/question.ts';
import {
  extractParentChapterNumber,
  resolveQuestionSyllabus,
} from './src/utils/chapterGroups.ts';
import { getCandidateSubjectIds } from './src/utils/syllabusMatcher.ts';

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '25mb' }));

// List & filter questions (supports ?limit=&offset= for fast scalable UI loading)
app.get('/api/questions', (req, res) => {
  try {
    const batch = req.query.batch as BatchLevel | 'ALL' | undefined;
    const department = req.query.department as Department | 'ALL' | undefined;
    const level = req.query.level as ExamCategory | 'ALL' | undefined;
    const type = req.query.type as QuestionType | 'ALL' | undefined;
    const subject = req.query.subject as string | undefined;
    const chapter = req.query.chapter as string | undefined;
    const board = req.query.board as string | undefined;
    const yearRaw = req.query.year as string | undefined;
    const search = req.query.search as string | undefined;
    const sort = req.query.sort === 'newest' ? 'newest' : 'default';
    const limitRaw = Number(req.query.limit);
    const offsetRaw = Number(req.query.offset);

    const result = queryQuestionsPaginated({
      batch: batch || 'ALL',
      department: department || 'ALL',
      level: level || 'ALL',
      type: type || 'ALL',
      subject: subject || 'ALL',
      chapter: chapter || 'ALL',
      board: board || 'ALL',
      year: yearRaw && yearRaw !== 'ALL' ? Number(yearRaw) : 'ALL',
      search,
      sort,
      limit: Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : undefined,
      offset: Number.isFinite(offsetRaw) && offsetRaw >= 0 ? offsetRaw : undefined,
    });

    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load questions' });
  }
});

// Fast unsorted raw chunk endpoint for reliable browser IndexedDB backup & merging
app.get('/api/questions/chunk', (req, res) => {
  try {
    const all = readQuestions();
    const offsetRaw = Number(req.query.offset ?? 0);
    const limitRaw = Number(req.query.limit ?? 2000);
    const offset = Number.isFinite(offsetRaw) && offsetRaw > 0 ? Math.floor(offsetRaw) : 0;
    const limit =
      Number.isFinite(limitRaw) && limitRaw > 0
        ? Math.min(Math.floor(limitRaw), 5000)
        : 2000;
    res.json({
      total: all.length,
      offset,
      limit,
      questions: all.slice(offset, offset + limit),
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to read chunk' });
  }
});

// Stats endpoint
app.get('/api/stats', (_req, res) => {
  try {
    res.json(getQuestionStats());
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to compute stats' });
  }
});

// Coverage Matrix endpoint (2000-2026 Year x Track x Subject breakdown)
app.get('/api/coverage-matrix', (_req, res) => {
  try {
    res.json(getCoverageMatrix());
  } catch (err) {
    res
      .status(500)
      .json({ error: err instanceof Error ? err.message : 'Failed to compute coverage matrix' });
  }
});

// Normalize & purge duplicates across entire database
app.post('/api/questions/dedupe', (_req, res) => {
  try {
    const summary = normalizeAndDedupeAll();
    const stats = getQuestionStats();
    res.json({ ...summary, stats });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Deduplication failed' });
  }
});

// Export XLSX, CSV, JSON, SQL, or TypeScript
app.get('/api/export', (req, res) => {
  try {
    const format = String(req.query.format ?? 'json').toLowerCase();
    const batch = req.query.batch as BatchLevel | 'ALL' | undefined;
    const department = req.query.department as Department | 'ALL' | undefined;
    const level = req.query.level as ExamCategory | 'ALL' | undefined;
    const type = req.query.type as QuestionType | 'ALL' | undefined;
    const subject = req.query.subject as string | undefined;
    const chapter = req.query.chapter as string | undefined;
    const board = req.query.board as string | undefined;
    const yearRaw = req.query.year as string | undefined;
    const search = req.query.search as string | undefined;

    const items = queryQuestions({
      batch: batch || 'ALL',
      department: department || 'ALL',
      level: level || 'ALL',
      type: type || 'ALL',
      subject: subject || 'ALL',
      chapter: chapter || 'ALL',
      board: board || 'ALL',
      year: yearRaw && yearRaw !== 'ALL' ? Number(yearRaw) : 'ALL',
      search,
    });

    if (format === 'xlsx' || format === 'excel') {
      const buf = toExcelWorkbook(items);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', 'attachment; filename="boardbank-qbank.xlsx"');
      return res.send(buf);
    }

    if (format === 'csv') {
      const csv = toCsv(items);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="boardbank-qbank.csv"');
      return res.send(csv);
    }

    if (format === 'sql') {
      const sql = toSql(items);
      res.setHeader('Content-Type', 'application/sql; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="boardbank-qbank.sql"');
      return res.send(sql);
    }

    if (format === 'ts' || format === 'typescript') {
      const ts = toTypeScript(items);
      res.setHeader('Content-Type', 'text/typescript; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="boardbank-qbank.ts"');
      return res.send(ts);
    }

    if (format === 'r27') {
      const r27Items = items
        .filter((q) => q.type === 'MCQ' && (q.questionText ?? '').trim().length > 0)
        .map((q) => {
          const syllabusLevel = q.level === 'SSC' ? 'ssc' : 'hsc';
          const match = resolveQuestionSyllabus(
            q.questionText ?? q.stem ?? q.writtenPrompt ?? '',
            q.options,
            q.chapter,
            q.subject,
            syllabusLevel
          );
          const explicitNum = extractParentChapterNumber(q.chapter, q.subject, syllabusLevel);
          const candidates = getCandidateSubjectIds(q.subject, syllabusLevel);
          const r27SubjectId =
            match && (!match.crossSubject || candidates.length === 0)
              ? match.subjectId
              : candidates[0] ?? match?.subjectId ?? 'gk';
          const chapterNumber = explicitNum > 0 ? explicitNum : (match?.chapterNum ?? 0);
          return {
            level: q.level,
            type: 'MCQ' as const,
            department: q.department ?? 'Common',
            subject: q.subject ?? '',
            r27SubjectId,
            chapter: q.chapter ?? '',
            chapterNumber,
            r27ChapterName: match?.chapterName ?? '',
            board: q.board ?? '',
            year: Number.isInteger(q.year) && q.year > 0 ? q.year : 0,
            questionText: q.questionText ?? '',
            options: Array.isArray(q.options) ? q.options : [],
            correctOptionIndex: typeof q.correctOptionIndex === 'number' ? q.correctOptionIndex : 0,
            explanation: q.explanation ?? '',
            sourceUrl: q.sourceUrl ?? '',
          };
        });
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="r27-incoming-${Date.now()}.json"`);
      return res.send(JSON.stringify(r27Items, null, 2));
    }

    const normalizedForJson = items.map((q) => {
      const syllabusLevel = q.level === 'SSC' ? 'ssc' : 'hsc';
      const match = resolveQuestionSyllabus(
        q.questionText ?? q.stem ?? q.writtenPrompt ?? '',
        q.options,
        q.chapter,
        q.subject,
        syllabusLevel
      );
      const explicitNum = extractParentChapterNumber(q.chapter, q.subject, syllabusLevel);
      const candidates = getCandidateSubjectIds(q.subject, syllabusLevel);
      const r27SubjectId =
        match && (!match.crossSubject || candidates.length === 0)
          ? match.subjectId
          : candidates[0] ?? match?.subjectId ?? 'gk';
      const chapterNumber = explicitNum > 0 ? explicitNum : (match?.chapterNum ?? 0);
      return {
        ...q,
        questionText: q.questionText ?? q.stem ?? q.writtenPrompt ?? '',
        options: q.options ?? [],
        correctOptionIndex: typeof q.correctOptionIndex === 'number' ? q.correctOptionIndex : -1,
        explanation: q.explanation ?? '',
        subject: q.subject ?? '',
        r27SubjectId,
        chapter: q.chapter ?? '',
        chapterNumber,
        r27ChapterName: match?.chapterName ?? '',
        board: q.board ?? '',
        year: q.year ?? 0,
        sourceUrl: q.sourceUrl ?? '',
      };
    });

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="boardbank-qbank.json"');
    return res.send(JSON.stringify(normalizedForJson, null, 2));
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Export failed' });
  }
});

// RESTART 27 status (safe metadata only — never exposes tokens)
app.get('/api/r27/status', (_req, res) => {
  const tokenConfigured = Boolean(process.env.GITHUB_TOKEN && process.env.GITHUB_TOKEN.trim());
  const repo = (process.env.R27_GITHUB_REPO || 'eliyashossainanik-cpu/r27-qbank-auto').trim();
  const prefixes = (process.env.R27_ALLOWED_SOURCE_PREFIXES || 'own:')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  return res.json({ tokenConfigured, repo, allowedSourcePrefixes: prefixes });
});

// Push permitted MCQ questions (matching R27_ALLOWED_SOURCE_PREFIXES) to GitHub incoming/*.json
app.post('/api/r27/push', async (req, res) => {
  try {
    const token = (process.env.GITHUB_TOKEN || '').trim();
    if (!token) {
      return res.status(400).json({
        error:
          'GITHUB_TOKEN is not configured in server secrets (.env). Add a fine-grained token with Contents read/write for the target repo.',
      });
    }

    const repo = (process.env.R27_GITHUB_REPO || 'eliyashossainanik-cpu/r27-qbank-auto').trim();
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
      return res.status(400).json({ error: 'Invalid R27_GITHUB_REPO format (expected owner/repo).' });
    }

    const prefixes = (process.env.R27_ALLOWED_SOURCE_PREFIXES || 'own:')
      .split(',')
      .map((p) => p.trim().toLowerCase())
      .filter(Boolean);

    const { subject, chapter, board, year, level } = (req.body ?? {}) as Record<string, unknown>;
    const rawItems = queryQuestions({
      level: typeof level === 'string' && level ? (level as ExamCategory | 'ALL') : 'ALL',
      subject: typeof subject === 'string' && subject ? subject : 'ALL',
      chapter: typeof chapter === 'string' && chapter ? chapter : 'ALL',
      board: typeof board === 'string' && board ? board : 'ALL',
      year: typeof year === 'number' ? year : 'ALL',
      type: 'MCQ',
    });

    const permitted = rawItems
      .filter((q) => {
        if (q.type !== 'MCQ' || !(q.questionText ?? '').trim()) return false;
        const src = (q.sourceUrl ?? '').trim().toLowerCase();
        if (!src) return false;
        return prefixes.some((prefix) => src.startsWith(prefix));
      })
      .map((q) => ({
        level: q.level,
        type: 'MCQ' as const,
        department: q.department ?? 'Common',
        subject: q.subject ?? '',
        chapter: q.chapter ?? '',
        board: q.board ?? '',
        year: Number.isInteger(q.year) && q.year > 0 ? q.year : 0,
        questionText: q.questionText ?? '',
        options: Array.isArray(q.options) ? q.options : [],
        correctOptionIndex: typeof q.correctOptionIndex === 'number' ? q.correctOptionIndex : 0,
        explanation: q.explanation ?? '',
        sourceUrl: q.sourceUrl ?? '',
      }));

    if (permitted.length === 0) {
      return res.status(400).json({
        error: `No MCQ items matched permitted sourceUrl prefixes (${prefixes.join(', ')}). Per RESTART 27 guide Section 6, only own or permitted sources (not scraped third-party question banks) may be auto-pushed.`,
      });
    }

    const filePath = `incoming/${Date.now()}.json`;
    const ghRes = await fetch(`https://api.github.com/repos/${repo}/contents/${filePath}`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'BoardBank-BD',
      },
      body: JSON.stringify({
        message: `add ${permitted.length} permitted MCQs`,
        content: Buffer.from(JSON.stringify(permitted)).toString('base64'),
      }),
    });

    if (!ghRes.ok) {
      const errText = await ghRes.text();
      return res.status(ghRes.status).json({ error: `GitHub push failed: ${errText.slice(0, 300)}` });
    }

    return res.json({
      ok: true,
      repo,
      filePath,
      pushedCount: permitted.length,
    });
  } catch (err) {
    return res
      .status(500)
      .json({ error: err instanceof Error ? err.message : 'RESTART 27 push failed' });
  }
});

// Save extracted/edited questions to bank
app.post('/api/questions/save', (req, res) => {
  try {
    const items = req.body?.questions;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Provide a non-empty questions array.' });
    }
    const result = saveQuestions(items);
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save questions' });
  }
});

// Update single question
app.patch('/api/questions/:id', (req, res) => {
  try {
    const updated = updateQuestion(req.params.id, req.body ?? {});
    if (!updated) {
      return res.status(404).json({ error: 'Question not found' });
    }
    return res.json({ question: updated });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update question' });
  }
});

// Delete single question
app.delete('/api/questions/:id', (req, res) => {
  try {
    const deleted = deleteQuestion(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: 'Question not found' });
    }
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete question' });
  }
});

// Purge all non-Chorcha records so spreadsheet holds only Chorcha QB questions
app.post('/api/questions/chorcha-only', (_req, res) => {
  try {
    const result = keepOnlyChorchaQuestions();
    return res.json({ ...result, stats: getQuestionStats() });
  } catch (err) {
    return res
      .status(500)
      .json({ error: err instanceof Error ? err.message : 'Failed to filter Chorcha bank' });
  }
});

// Pipeline 1: Scrape any public URL
app.post('/api/scrape-url', async (req, res) => {
  try {
    const { url, hints, autoSave } = req.body ?? {};
    if (!url || typeof url !== 'string') {
      return res.status(400).json({ error: 'Please provide a valid URL to scrape.' });
    }

    const result = await scrapeUrlQuestions(url, hints);
    if (autoSave && result.questions.length > 0) {
      const saved = saveQuestions(result.questions);
      return res.json({ ...result, saved });
    }
    return res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'URL scraping failed';
    return res.status(400).json({ error: message });
  }
});

// Pipeline 2: Web Search Harvester (Google Search Grounding)
app.post('/api/harvest-search', async (req, res) => {
  try {
    const { level, subject, board, year, type, chapter, count, autoSave } = req.body ?? {};
    if (!level || !subject) {
      return res.status(400).json({ error: 'Category and Subject are required.' });
    }

    const result = await harvestFromWeb({
      level,
      subject,
      board: board || 'All Boards',
      year: Number(year) || 2024,
      type: type || 'BOTH',
      chapter,
      count: Number(count) || 5,
    });

    if (autoSave && result.questions.length > 0) {
      const saved = saveQuestions(result.questions);
      return res.json({ ...result, saved });
    }
    return res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Web harvest failed';
    return res.status(500).json({ error: message });
  }
});

// Pipeline 3: Raw Text / HTML / Image OCR Parser
app.post('/api/parse-raw', async (req, res) => {
  try {
    const { text, imageBase64, mimeType, hints, autoSave } = req.body ?? {};
    if (!text && !imageBase64) {
      return res.status(400).json({ error: 'Paste text/HTML or upload a question paper image.' });
    }

    const result = await parseRawContent({ text, imageBase64, mimeType, hints });
    if (autoSave && result.questions.length > 0) {
      const saved = saveQuestions(result.questions);
      return res.json({ ...result, saved });
    }
    return res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to parse input';
    return res.status(500).json({ error: message });
  }
});

// Pipeline 4: Multi-Page Website Crawler (SSE stream)
app.post('/api/crawl-site', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const sendEvent = (ev: CrawlEvent) => {
    res.write(`data: ${JSON.stringify(ev)}\n\n`);
  };

  try {
    const { startUrl, maxPages, hints } = req.body ?? {};
    if (!startUrl || typeof startUrl !== 'string') {
      sendEvent({ type: 'error', message: 'Please provide a valid starting URL.' });
      return res.end();
    }

    await crawlSiteMultiPage({ startUrl, maxPages: Number(maxPages) || 5, hints }, sendEvent);
  } catch (err) {
    sendEvent({
      type: 'error',
      message: err instanceof Error ? err.message : 'Site crawl failed',
    });
  }
  return res.end();
});

// Pipeline 5: Multi-Source External Web Discovery & Deep Crawl (SSE stream)
app.post('/api/deep-crawl', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const sendEvent = (ev: CrawlEvent) => {
    res.write(`data: ${JSON.stringify(ev)}\n\n`);
  };

  try {
    const { level, subject, board, year, type, customQuery, maxSites } = req.body ?? {};
    await deepCrawlWebSources(
      {
        level: level || 'HSC',
        subject: subject || 'Physics',
        board,
        year: year ? Number(year) : undefined,
        type: type || 'BOTH',
        customQuery,
        maxSites: Number(maxSites) || 5,
      },
      sendEvent
    );
  } catch (err) {
    sendEvent({
      type: 'error',
      message: err instanceof Error ? err.message : 'Deep web crawl failed',
    });
  }
  return res.end();
});

// Pipeline 6: External JSON / JSONL / CSV Dataset Importer
app.post('/api/import-feed', async (req, res) => {
  try {
    const { feedUrl, rawContent, records, defaultCategory, defaultSubject } = req.body ?? {};
    const result = await importDatasetFeed({
      feedUrl,
      rawContent,
      records: Array.isArray(records) ? records : undefined,
      defaultCategory: defaultCategory || 'HSC',
      defaultSubject: defaultSubject || 'General',
    });
    return res.json(result);
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Dataset import failed' });
  }
});

// Pipeline 7: One-Click All-Tracks Verified BD Source Collector (SSE stream)
app.post('/api/collect-all', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const sendEvent = (ev: CrawlEvent) => {
    res.write(`data: ${JSON.stringify(ev)}\n\n`);
  };

  try {
    const { categories, pagesPerTrack, includeOpenDatasets } = req.body ?? {};
    await collectAllVerifiedSources(
      {
        categories: Array.isArray(categories) ? categories : undefined,
        pagesPerTrack: Number(pagesPerTrack) || 4,
        includeOpenDatasets: Boolean(includeOpenDatasets),
      },
      sendEvent
    );
  } catch (err) {
    sendEvent({
      type: 'error',
      message: err instanceof Error ? err.message : 'Collection failed',
    });
  }
  return res.end();
});

// Pipeline 8: Open Dataset Multi-Batch Harvester (Hugging Face & GitHub CSVs via SSE)
app.post('/api/import-dataset-bulk', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const sendEvent = (ev: CrawlEvent) => {
    res.write(`data: ${JSON.stringify(ev)}\n\n`);
  };

  try {
    const { presetId, batches } = req.body ?? {};
    if (!presetId || typeof presetId !== 'string') {
      sendEvent({ type: 'error', message: 'Provide a valid open dataset presetId.' });
      return res.end();
    }
    await importOpenDatasetBulk(
      {
        presetId,
        batches: Number(batches) || 5,
      },
      sendEvent
    );
  } catch (err) {
    sendEvent({
      type: 'error',
      message: err instanceof Error ? err.message : 'Bulk dataset import failed',
    });
  }
  return res.end();
});

// Pipeline 9: Single 1-Click Mega Harvest (5,000 - 15,000+ organized unique questions via SSE)
app.post('/api/mega-harvest', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  const sendEvent = (ev: CrawlEvent) => {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(ev)}\n\n`);
    }
  };

  try {
    const { targetPreset, batches, departments, categories, includeBanglaMmluScience } =
      req.body ?? {};
    await megaHarvestAllSources(
      {
        targetPreset: (targetPreset as MegaHarvestPreset) || 'standard_5k',
        batches: Array.isArray(batches) ? batches : undefined,
        departments: Array.isArray(departments) ? departments : undefined,
        categories: Array.isArray(categories) ? categories : undefined,
        includeBanglaMmluScience: Boolean(includeBanglaMmluScience),
      },
      sendEvent,
      abortController.signal
    );
  } catch (err) {
    sendEvent({
      type: 'error',
      message: err instanceof Error ? err.message : 'Mega Harvest failed',
    });
  }
  if (!res.writableEnded) res.end();
});

// Pipeline 10: Chorcha Public Sitemap Harvester (410,000+ indexed /question/... pages via SSE)
app.post('/api/chorcha-harvest', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  const sendEvent = (ev: CrawlEvent) => {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(ev)}\n\n`);
    }
  };

  try {
    const { targetCount, keyword, scienceOnly } = req.body ?? {};
    await harvestChorchaPublicArchive(
      {
        targetCount: targetCount ? Number(targetCount) : 300,
        keyword: typeof keyword === 'string' ? keyword : undefined,
        scienceOnly: scienceOnly !== false,
      },
      sendEvent,
      abortController.signal
    );
  } catch (err) {
    sendEvent({
      type: 'error',
      message: err instanceof Error ? err.message : 'Chorcha harvest failed',
    });
  }
  if (!res.writableEnded) res.end();
});

// Background Chorcha Job API (runs detached on server even if browser/PC closes)
app.post('/api/chorcha-job/start', (req, res) => {
  try {
    const { targetCount, keyword, scienceOnly } = req.body ?? {};
    const status = startChorchaBackgroundJob({
      targetCount: targetCount ? Number(targetCount) : 500000,
      keyword: typeof keyword === 'string' ? keyword : undefined,
      scienceOnly: Boolean(scienceOnly),
    });
    return res.json(status);
  } catch (err) {
    return res
      .status(500)
      .json({ error: err instanceof Error ? err.message : 'Failed to start Chorcha job' });
  }
});

app.get('/api/chorcha-job/status', (_req, res) => {
  try {
    return res.json(getChorchaBackgroundJobStatus());
  } catch (err) {
    return res
      .status(500)
      .json({ error: err instanceof Error ? err.message : 'Failed to read Chorcha job status' });
  }
});

app.post('/api/chorcha-job/stop', (_req, res) => {
  try {
    return res.json(stopChorchaBackgroundJob());
  } catch (err) {
    return res
      .status(500)
      .json({ error: err instanceof Error ? err.message : 'Failed to stop Chorcha job' });
  }
});

// Educatum MCQ World live public catalog (groups -> subjects -> chapters + counts)
app.get('/api/educatum/catalog', async (req, res) => {
  try {
    const groupId = req.query.groupId ? Number(req.query.groupId) : undefined;
    const subjectId = req.query.subjectId ? Number(req.query.subjectId) : undefined;
    const catalog = await fetchEducatumCatalog({ groupId, subjectId });
    return res.json(catalog);
  } catch (err) {
    return res
      .status(502)
      .json({ error: err instanceof Error ? err.message : 'Failed to load Educatum catalog' });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BoardBank BD server running on http://localhost:${PORT}`);
    resumeChorchaBackgroundJobIfEnabled();
  });
}

startServer();
