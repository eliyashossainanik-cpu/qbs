// Standalone Local Chorcha Public Sitemap Harvester (BoardBank-compatible JSON)
// Setup:   npm install cheerio
// Run:     node chorcha-local.mjs
// Filter:  node chorcha-local.mjs --keyword=ভেক্টর
//
// Saves directly to your PC disk every 10 questions with auto-resume on restart.
// Uses polite adaptive pacing & cooldown waits so it stays within public limits.

import fs from 'node:fs';
import path from 'node:path';
import * as cheerio from 'cheerio';

const OUT_FILE = path.resolve('chorcha-questions.json');
const VISITED_FILE = path.resolve('chorcha-visited.json');
const SITEMAP_CACHE_FILE = path.resolve('chorcha-sitemaps-cache.json');
const SITEMAP_INDICES = [5, 6, 7, 8, 9, 2, 3, 4, 1];
const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'bn-BD,bn;q=0.9,en-US;q=0.8,en;q=0.7',
};

const args = process.argv.slice(2);
const kwArg = args.find((a) => a.startsWith('--keyword='));
const KEYWORD = kwArg ? kwArg.slice('--keyword='.length).trim().toLowerCase() : '';

let stopping = false;
let spacingMs = 320;
let consecutiveSoftLimits = 0;
let cleanStreak = 0;

function readJsonSafe(file, fallback) {
  try {
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    // ignore corrupt file
  }
  return fallback;
}

function writeJsonAtomic(file, data) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data), 'utf8');
  fs.renameSync(tmp, file);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function cleanText($, el) {
  el.find('p, li, div').each((_, child) => {
    const $c = $(child);
    if ($c.children().length > 0) $c.append(' ');
  });
  return el.text().replace(/\u200B/g, '').replace(/\s+/g, ' ').trim();
}

function toAsciiDigits(str) {
  return str.replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
}

function inferYearAndLevel(badge) {
  const b = toAsciiDigits(badge || '').replace(/\s+/g, ' ').trim();
  let level = 'HSC';
  if (/(afmc|mbbs|bds|mat|dat|medical)/i.test(b)) level = 'Medical';
  else if (/(buet|ckruet|kuet|ruet|cuet|iut|butex|mist)/i.test(b)) level = 'Engineering';
  else if (/(^\s*du\b|ঢা\.?\s*বি)/i.test(b)) level = 'DU';
  else if (/(^\s*(?:ru|cu|ju)\b|রাবি|চবি|জাবি)/i.test(b)) level = 'RU_CU';
  else if (/(agri|bau|sau|pstu|কৃষি)/i.test(b)) level = 'Agri';
  else if (/(gst|sust|nstu|jnu|hstu|mbstu|pust|just|\bku\b|গুচ্ছ)/i.test(b)) level = 'GST';
  else if (/ssc|এসএসসি/i.test(b)) level = 'SSC';

  let year = 0;
  const fullYear = b.match(/\b(199\d|20[0-2]\d)\b/);
  if (fullYear) {
    year = Number(fullYear[1]);
  } else {
    const shortMatch = b.match(/\b(0\d|1\d|2[0-6])(?:\s*[-–/]\s*\d{2})?\b/);
    if (shortMatch) year = 2000 + Number(shortMatch[1]);
  }
  return { level, board: b || 'Chorcha Archive', year };
}

function extractCard(html, urlStr) {
  const $ = cheerio.load(html);
  const containers = $('.container[vt-name]');
  const $container = containers.length > 0 ? containers.last() : $('main').first();
  $container.find('.katex-mathml').remove();

  const topic = $container.find('> div').first().find('p').first().text().replace(/\s+/g, ' ').trim();
  const $card = $container.find('.md\\:col-span-2').first();
  if ($card.length === 0) return null;

  const tags = $card
    .find('.tag, span[class*="tag-"]')
    .map((_, el) => $(el).text().replace(/\s+/g, ' ').trim())
    .get()
    .filter(Boolean);
  const { level, board, year } = inferYearAndLevel(tags[0] || '');

  const $buttons = $card.find('button');
  if ($buttons.length >= 2) {
    const promptEl = $card.find('.qDybqa_card').first();
    const qText = cleanText($, promptEl).replace(/^[০-৯\d]+[.)।:\-\s]+/u, '').trim();
    if (!qText || qText.length < 6) return null;

    const options = [];
    let correctOptionIndex = -1;
    $buttons.each((idx, btnEl) => {
      const $btn = $(btnEl);
      const cls = $btn.attr('class') || '';
      const spanCls = $btn.find('span').first().attr('class') || '';
      if (cls.includes('#017A47') || spanCls.includes('#017A47')) {
        correctOptionIndex = idx;
      }
      const optCard = $btn.find('.qDybqa_card').first();
      const optText =
        optCard.length > 0
          ? cleanText($, optCard)
          : $btn.text().replace(/^[কখগঘA-D০-৯\d][.)।:\-\s]*/u, '').trim();
      if (optText) options.push(optText);
    });

    if (options.length >= 2 && correctOptionIndex >= 0 && correctOptionIndex < options.length) {
      while (options.length < 4) options.push('উপরের কোনোটিই নয়');
      return {
        level,
        type: 'MCQ',
        subject: '',
        chapter: topic || 'Chorcha Question Archive',
        board,
        year,
        question: qText,
        options: options.slice(0, 4),
        correctOptionIndex,
        sourceUrl: urlStr,
        sourceTitle: 'Chorcha Public Archive',
        verified: true,
      };
    }
  }
  return null;
}

async function loadSitemapUrls() {
  if (fs.existsSync(SITEMAP_CACHE_FILE)) {
    const cached = readJsonSafe(SITEMAP_CACHE_FILE, []);
    if (Array.isArray(cached) && cached.length > 0) {
      console.log(`Loaded ${cached.length.toLocaleString()} cached sitemap URLs.`);
      return cached;
    }
  }
  console.log('Downloading Chorcha public sitemap shards (takes ~30-60s once)...');
  const all = [];
  for (const idx of SITEMAP_INDICES) {
    try {
      const res = await fetch(`https://chorcha.net/sitemaps/sitemap/${idx}.xml`, {
        headers: HEADERS,
        signal: AbortSignal.timeout(35000),
      });
      if (!res.ok) continue;
      const xml = await res.text();
      let count = 0;
      for (const m of xml.matchAll(/<loc>(https:\/\/chorcha\.net\/question\/[^<]+)<\/loc>/g)) {
        all.push(m[1].trim());
        count++;
      }
      console.log(`  Shard ${idx}: ${count.toLocaleString()} URLs`);
    } catch (err) {
      console.warn(`  Shard ${idx} skipped:`, err.message);
    }
  }
  if (all.length > 0) writeJsonAtomic(SITEMAP_CACHE_FILE, all);
  return all;
}

async function main() {
  const existing = readJsonSafe(OUT_FILE, []);
  const visitedList = readJsonSafe(VISITED_FILE, []);
  const visited = new Set(visitedList);
  const seenKeys = new Set(existing.map((q) => q.sourceUrl || q.question));

  const saveProgress = () => {
    writeJsonAtomic(OUT_FILE, existing);
    writeJsonAtomic(VISITED_FILE, Array.from(visited));
  };

  process.on('SIGINT', () => {
    console.log('\nStopping safely & flushing to disk...');
    stopping = true;
  });

  const pool = await loadSitemapUrls();
  const queue = [];
  for (const u of pool) {
    if (visited.has(u)) continue;
    if (KEYWORD) {
      let dec = u;
      try {
        dec = decodeURIComponent(u);
      } catch {
        // keep raw
      }
      if (!dec.toLowerCase().includes(KEYWORD)) continue;
    }
    queue.push(u);
  }

  console.log(
    `Resuming: ${existing.length.toLocaleString()} saved | ${queue.length.toLocaleString()} remaining${KEYWORD ? ` (keyword: "${KEYWORD}")` : ''}.`
  );

  let unsaved = 0;
  let processed = 0;

  for (const url of queue) {
    if (stopping) break;
    await sleep(spacingMs);
    try {
      const res = await fetch(url, {
        headers: HEADERS,
        signal: AbortSignal.timeout(15000),
      });

      if (res.status === 429 || res.status === 503) {
        consecutiveSoftLimits++;
        cleanStreak = 0;
        spacingMs = Math.min(1400, Math.round(spacingMs * 1.35));
        if (consecutiveSoftLimits >= 6) {
          saveProgress();
          console.log(
            `Rate-limit pause — saved ${existing.length.toLocaleString()} total, waiting 60s...`
          );
          await sleep(60000);
          consecutiveSoftLimits = 0;
        } else {
          await sleep(3000);
        }
        continue;
      }

      if (!res.ok) {
        visited.add(url);
        processed++;
        continue;
      }

      const html = await res.text();
      if (html.includes('NEXT_HTTP_ERROR_FALLBACK') && !html.includes('qDybqa_card')) {
        consecutiveSoftLimits++;
        cleanStreak = 0;
        spacingMs = Math.min(1400, Math.round(spacingMs * 1.35));
        if (consecutiveSoftLimits >= 6) {
          saveProgress();
          console.log(
            `Soft cooldown — saved ${existing.length.toLocaleString()} total, waiting 60s...`
          );
          await sleep(60000);
          consecutiveSoftLimits = 0;
        } else {
          await sleep(2500);
        }
        continue;
      }

      consecutiveSoftLimits = 0;
      cleanStreak++;
      if (cleanStreak >= 50) {
        cleanStreak = 0;
        spacingMs = Math.max(260, spacingMs - 15);
      }

      const item = extractCard(html, url);
      visited.add(url);
      processed++;

      if (item && !seenKeys.has(item.sourceUrl) && !seenKeys.has(item.question)) {
        seenKeys.add(item.sourceUrl);
        seenKeys.add(item.question);
        existing.push(item);
        unsaved++;
      }

      if (unsaved >= 10 || processed % 30 === 0) {
        saveProgress();
        unsaved = 0;
        console.log(
          `[${processed.toLocaleString()}/${queue.length.toLocaleString()}] Saved total: ${existing.length.toLocaleString()} | pace: ${(1000 / spacingMs).toFixed(1)} req/s`
        );
      }
    } catch (err) {
      console.warn('Transient error, retrying later:', err.message);
      await sleep(2000);
    }
  }

  saveProgress();
  console.log(`Done! Saved ${existing.length.toLocaleString()} questions to ${OUT_FILE}`);
}

main();
