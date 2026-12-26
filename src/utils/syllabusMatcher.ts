import { R27_SYLLABUS_SUBJECTS, type SyllabusSubjectEntry } from './syllabusData';

export interface SyllabusMatch {
  subjectId: string;
  subjectName: string;
  paper: string;
  level: 'hsc' | 'ssc';
  chapterNum: number;
  chapterName: string;
  score: number;
  crossSubject: boolean;
}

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

function toAsciiDigits(input: string): string {
  return input.replace(/[০-৯]/g, (d) => BN_TO_EN_DIGITS[d] ?? d);
}

/**
 * Canonical Bangla spelling normalization for reliable matching across NFC/NFD,
 * য-ফলা/নুকতা (য়/য়, ড়/ড়, ঢ়/ঢ়), vowel length (ি/ী, ু/ূ), ণ/ন, ৎ/ত, and punctuation.
 */
export function normalizeBanglaLoose(raw: string): string {
  return toAsciiDigits(String(raw ?? ''))
    .normalize('NFC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    // Unify decomposed/precomposed nukta forms
    .replace(/\u09AF\u09BC/g, 'য়')
    .replace(/\u09A1\u09BC/g, 'ড়')
    .replace(/\u09A2\u09BC/g, 'ঢ়')
    // Common Bangla spelling variations in scraped exam banks
    .replace(/ী/g, 'ি')
    .replace(/ূ/g, 'ু')
    .replace(/ণ/g, 'ন')
    .replace(/ৎ/g, 'ত')
    .replace(/ং/g, 'ঙ')
    .replace(/ঁ/g, '')
    .replace(/্য/g, '্য')
    .replace(/অ্যা/g, 'আ')
    .replace(/অ্য/g, 'এ')
    .replace(/য/g, 'য়')
    .replace(/ষ/g, 'স')
    .replace(/শ/g, 'স')
    .replace(/[.,।?!:;'"“”‘’()[\]{}–—\-_/\\&+*=|<>~`^%$#@]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function compactKey(loose: string): string {
  return loose.replace(/\s+/g, '');
}

const GENERIC_SKIP_PHRASES = new Set(
  [
    'সাধারণ বিজ্ঞান',
    'সাধারণ জ্ঞান',
    '১ম পত্র',
    '২য় পত্র',
    '২য় পত্র',
    '1st paper',
    '2nd paper',
    'paper 1',
    'paper 2',
    'পরিচিতি',
    'প্রকারভেদ',
    'ধারণা',
    'বৈশিষ্ট্য',
    'ব্যবহার',
    'গুরুত্ব',
    'উদাহরণ',
    'অনুশীলন',
    'মূল পাঠ',
    'সৃজনশীল',
    'সৃজনশীল অনুশীলন',
    'mcq অনুশীলন',
    'উদাহরণ ও প্রমাণ',
    'অনুশীলনী',
    'গাণিতিক সমস্যা',
    'নিয়ম ও ধারণা',
    'চিত্র ও সংজ্ঞা',
    'ব্যবহারিক',
    'rules',
    'practice',
    'model test',
    'lesson 1',
    'lesson 2',
    'lesson 3',
    'lesson 4',
    'lesson 5',
    'গদ্য অংশ',
    'কবিতা অংশ',
    'অন্যান্য',
    'বিভিন্ন',
    'সমস্যা',
    'প্রশ্ন',
    'ভূমিকা',
    'উপসংহার',
    'তালিকা',
    'ব্যাখ্যা',
    'পরিচয়',
    'সারাংশ',
    'শ্রেণিবিভাগ',
    'উৎপত্তি ও বিকাশ',
    'গঠন',
    'কার্যক্রম',
    'প্রয়োগ',
    'আলোচনা',
    'গতিশীলতা',
    'বিষয়বস্তু',
    'বিষয়াবলি',
    'পরিসংখ্যান',
    'প্রাকৃতিক',
  ].map((s) => normalizeBanglaLoose(s))
);

const STOP_TOKENS = new Set(
  [
    'ও',
    'এবং',
    'এর',
    'বা',
    'থেকে',
    'হতে',
    'নিয়ে',
    'সম্পর্কে',
    'সম্পর্কিত',
    'সংক্রান্ত',
    'মাধ্যমে',
    'জন্য',
    'উপর',
    'ওপর',
    'করে',
    'করা',
    'হয়',
    'বিভিন্ন',
    'প্রাথমিক',
    'সাধারণ',
    'পরিচিতি',
    'প্রকারভেদ',
    'শ্রেণিবিভাগ',
    'ধারণা',
    'মৌলিক',
    'বৈশিষ্ট্য',
    'ব্যবহার',
    'গুরুত্ব',
    'আলোচনা',
    'প্রয়োগ',
    'পদ্ধতি',
    'নিয়ম',
    'সূত্র',
    'নীতি',
    'সমস্যা',
    'সমস্যাবলি',
    'গাণিতিক',
    'বিষয়',
    'বিষয়ক',
    'বিষয়াবলি',
    'বিষয়বস্তু',
    'তত্ত্ব',
    'অংশ',
    'অধ্যায়',
    'পত্র',
    'গদ্য',
    'কবিতা',
    'উপন্যাস',
    'নাটক',
    'unit',
    'lesson',
    'paper',
    'part',
    'chapter',
    'and',
    'the',
    'for',
    'with',
    'from',
    'of',
    'in',
    'to',
    'on',
    'by',
    'as',
    'or',
    'all',
    'some',
    'basic',
    'introduction',
    'uses',
    'special',
  ].map((s) => normalizeBanglaLoose(s))
);

function tokenize(loose: string): string[] {
  return loose
    .split(' ')
    .filter((tok) => tok.length >= 2 && !STOP_TOKENS.has(tok) && !/^\d+$/.test(tok));
}

interface IndexedPhrase {
  entry: SyllabusSubjectEntry;
  chapterNum: number;
  chapterName: string;
  loose: string;
  compact: string;
  tokens: string[];
  kind: 'chapter' | 'topic' | 'segment';
}

interface IndexedChapter {
  entry: SyllabusSubjectEntry;
  chapterNum: number;
  chapterName: string;
  tokenSet: Set<string>;
}

const SUBJECT_MAP = new Map<string, SyllabusSubjectEntry>();
const ALL_PHRASES: IndexedPhrase[] = [];
const PHRASES_BY_SUBJECT = new Map<string, IndexedPhrase[]>();
const CHAPTERS_BY_SUBJECT = new Map<string, IndexedChapter[]>();
const EXACT_LOOSE_INDEX = new Map<string, IndexedPhrase[]>();
const EXACT_COMPACT_INDEX = new Map<string, IndexedPhrase[]>();

function pushPhrase(item: IndexedPhrase) {
  if (!item.loose || item.loose.length < 3) return;
  if (GENERIC_SKIP_PHRASES.has(item.loose)) return;
  // Skip bare short English tokens like "i", "p", "h"
  if (/^[a-z0-9]{1,2}$/.test(item.compact)) return;

  ALL_PHRASES.push(item);

  const bySub = PHRASES_BY_SUBJECT.get(item.entry.id);
  if (bySub) bySub.push(item);
  else PHRASES_BY_SUBJECT.set(item.entry.id, [item]);

  const byLoose = EXACT_LOOSE_INDEX.get(item.loose);
  if (byLoose) byLoose.push(item);
  else EXACT_LOOSE_INDEX.set(item.loose, [item]);

  const byCompact = EXACT_COMPACT_INDEX.get(item.compact);
  if (byCompact) byCompact.push(item);
  else EXACT_COMPACT_INDEX.set(item.compact, [item]);
}

function splitSegments(raw: string): string[] {
  return raw
    .split(/[:–—,|/()]+/)
    .map((p) => p.replace(/^(গদ্য|কবিতা|উপন্যাস|নাটক|সহপাঠ|unit\s*\d+)\s*/i, '').trim())
    .filter((p) => p.length >= 4);
}

// Build index once at module load (< 5ms for 57 subjects)
(function buildIndex() {
  for (const entry of R27_SYLLABUS_SUBJECTS) {
    SUBJECT_MAP.set(entry.id, entry);
    const chList: IndexedChapter[] = [];

    entry.ch.forEach((chObj, idx) => {
      const chapterNum = idx + 1;
      const chapterName = chObj.name;
      const chLoose = normalizeBanglaLoose(chapterName);
      const chCompact = compactKey(chLoose);
      const chTokens = tokenize(chLoose);
      const tokenSet = new Set<string>(chTokens);

      pushPhrase({
        entry,
        chapterNum,
        chapterName,
        loose: chLoose,
        compact: chCompact,
        tokens: chTokens,
        kind: 'chapter',
      });

      for (const seg of splitSegments(chapterName)) {
        const sLoose = normalizeBanglaLoose(seg);
        const sTokens = tokenize(sLoose);
        for (const t of sTokens) tokenSet.add(t);
        if (sLoose !== chLoose && sLoose.length >= 4) {
          pushPhrase({
            entry,
            chapterNum,
            chapterName,
            loose: sLoose,
            compact: compactKey(sLoose),
            tokens: sTokens,
            kind: 'segment',
          });
        }
      }

      for (const topic of chObj.topics) {
        const tLoose = normalizeBanglaLoose(topic);
        const tTokens = tokenize(tLoose);
        for (const t of tTokens) tokenSet.add(t);
        if (tLoose.length >= 4) {
          pushPhrase({
            entry,
            chapterNum,
            chapterName,
            loose: tLoose,
            compact: compactKey(tLoose),
            tokens: tTokens,
            kind: 'topic',
          });
        }
        for (const seg of splitSegments(topic)) {
          const segLoose = normalizeBanglaLoose(seg);
          const segTokens = tokenize(segLoose);
          if (segLoose !== tLoose && segLoose.length >= 4) {
            pushPhrase({
              entry,
              chapterNum,
              chapterName,
              loose: segLoose,
              compact: compactKey(segLoose),
              tokens: segTokens,
              kind: 'segment',
            });
          }
        }
      }

      chList.push({ entry, chapterNum, chapterName, tokenSet });
    });

    CHAPTERS_BY_SUBJECT.set(entry.id, chList);
  }
})();

export function normalizeLevelForSyllabus(levelRaw?: string): 'hsc' | 'ssc' {
  const l = String(levelRaw ?? '').trim().toLowerCase();
  if (l === 'ssc' || l === '9-10' || l === 'dakhil') return 'ssc';
  return 'hsc';
}

/**
 * Maps a raw BoardBank subject label (e.g. "Physics (পদার্থবিজ্ঞান)", "che1", "অর্থনীতি ২য় পত্র")
 * to its official RESTART 27 candidate subject IDs.
 */
export function getCandidateSubjectIds(subjectRaw?: string, levelRaw?: string): string[] {
  const raw = toAsciiDigits(String(subjectRaw ?? '')).trim().toLowerCase();
  if (!raw) return [];

  // Direct exact R27 ID
  if (SUBJECT_MAP.has(raw)) return [raw];

  const isSSC = normalizeLevelForSyllabus(levelRaw) === 'ssc' || /\bssc\b|এসএসসি/.test(raw);
  const isFirst = /\b(1st|1|i)\b|১ম/.test(raw);
  const isSecond = /\b(2nd|2|ii)\b|২য়|২য়/.test(raw);
  const pickPaper = (p1: string, p2: string) =>
    isSecond ? [p2] : isFirst ? [p1] : [p1, p2];

  if (/(physics|পদার্থ)/.test(raw)) return isSSC ? ['sphy'] : pickPaper('phy1', 'phy2');
  if (/(chem|রসায়ন|রসায়ন)/.test(raw)) return isSSC ? ['sche'] : pickPaper('che1', 'che2');
  if (/(bio|জীব|botany|zoology|উদ্ভিদ|প্রাণী)/.test(raw))
    return isSSC ? ['sbio'] : pickPaper('bio1', 'bio2');
  if (/(general\s*math|সাধারণ\s*গণিত|\bsgm\b)/.test(raw)) return ['sgm'];
  if (/(higher\s*math|উচ্চতর\s*গণিত|\bhm\b|math|গণিত)/.test(raw))
    return isSSC ? ['shm', 'sgm'] : pickPaper('hm1', 'hm2');
  if (/(ict|তথ্য)/.test(raw)) return isSSC ? ['sict'] : ['ict'];
  if (/(bangla|বাংলা)/.test(raw)) return isSSC ? pickPaper('sbn1', 'sbn2') : pickPaper('bn1', 'bn2');
  if (/(english|ইংরেজি)/.test(raw)) return isSSC ? pickPaper('sen1', 'sen2') : pickPaper('en1', 'en2');

  // Arts (ar-1..26)
  if (/(economics|অর্থনীতি)/.test(raw)) return pickPaper('ar-1', 'ar-2');
  if (/(islamic\s*history|ইসলামের ইতিহাস)/.test(raw)) return pickPaper('ar-7', 'ar-8');
  if (/(islam|ইসলাম শিক্ষা)/.test(raw)) return pickPaper('ar-5', 'ar-6');
  if (/(history|ইতিহাস)/.test(raw)) return pickPaper('ar-3', 'ar-4');
  if (/(agriculture|কৃষিশিক্ষা|কৃষি)/.test(raw)) return pickPaper('ar-9', 'ar-10');
  if (/(home\s*science|গার্হস্থ্য)/.test(raw)) return pickPaper('ar-11', 'ar-12');
  if (/(statistics|পরিসংখ্যান)/.test(raw)) return pickPaper('ar-13', 'ar-14');
  if (/(civics|পৌরনীতি)/.test(raw)) return pickPaper('ar-15', 'ar-16');
  if (/(geography|ভূগোল)/.test(raw)) return pickPaper('ar-17', 'ar-18');
  if (/(psychology|মনোবিজ্ঞান)/.test(raw)) return pickPaper('ar-19', 'ar-20');
  if (/(logic|যুক্তিবিদ্যা)/.test(raw)) return pickPaper('ar-21', 'ar-22');
  if (/(social\s*work|সমাজকর্ম)/.test(raw)) return pickPaper('ar-23', 'ar-24');
  if (/(sociology|সমাজবিজ্ঞান)/.test(raw)) return pickPaper('ar-25', 'ar-26');

  // Commerce (cm-1..8)
  if (/(production|marketing|উৎপাদন ব্যবস্থাপনা|বিপণন)/.test(raw)) return pickPaper('cm-1', 'cm-2');
  if (/(finance|banking|insurance|ফিন্যান্স|ব্যাংকিং|বিমা)/.test(raw)) return pickPaper('cm-3', 'cm-4');
  if (/(management|business\s*org|ব্যবসায় সংগঠন|ব্যবসায় সংগঠন|ব্যবস্থাপনা)/.test(raw))
    return pickPaper('cm-5', 'cm-6');
  if (/(accounting|হিসাব)/.test(raw)) return pickPaper('cm-7', 'cm-8');

  return [];
}

/**
 * Extra concise high-signal aliases for scraped HSC/SSC/Admission chapter labels that
 * abbreviate or phrase an official RESTART 27 chapter/topic differently.
 */
interface SyllabusAlias {
  subjectId: string;
  chapterNum: number;
  pattern: RegExp;
}

const SYLLABUS_ALIASES: SyllabusAlias[] = [
  // Physics 1st/2nd
  { subjectId: 'phy1', chapterNum: 1, pattern: /(ভার্নিয়|স্ক্রু\s*গজ|মাত্রা\s*সমীকরণ|পরিমাপের\s*ত্রুটি)/i },
  { subjectId: 'phy1', chapterNum: 2, pattern: /(ভেক্টর|ডট\s*গুণন|ক্রস\s*গুণন|লব্ধি|কার্ল|ডাইভারজেন্স|গ্রেডিয়|গ্রেডিয়)/i },
  { subjectId: 'phy1', chapterNum: 3, pattern: /(গতি\s*বিষয়|গতির\s*সূত্র|গতিবিদ্যা|প্রাস|প্রক্ষিপ্ত|কৌণিক\s*গতি|পড়ন্ত\s*বস্তু|পড়ন্ত\s*বস্তু)/i },
  { subjectId: 'phy1', chapterNum: 4, pattern: /(নিউটন|বলবিদ্যা|জড়তার\s*ভ্রামক|জড়তার\s*ভ্রামক|কৌণিক\s*ভরবেগ|সংঘর্ষ|ঘর্ষণ|রাস্তার\s*ব্যাংকিং|টর্ক)/i },
  { subjectId: 'phy1', chapterNum: 5, pattern: /(কাজ[\s,]+শক্তি|গতিশক্তি|বিভব\s*শক্তি|কর্মদক্ষতা|ক্ষমতা)/i },
  { subjectId: 'phy1', chapterNum: 6, pattern: /(মহাকর্ষ|অভিকর্ষ|কেপলার|মুক্তিবেগ|উপগ্রহ)/i },
  { subjectId: 'phy1', chapterNum: 7, pattern: /(গাঠনিক\s*ধর্ম|স্থিতিস্থাপকতা|ইয়ং|ইয়ং|পয়সন|পয়সন|পৃষ্ঠটান|সান্দ্রতা|স্টোকস|হুকের\s*সূত্র)/i },
  { subjectId: 'phy1', chapterNum: 8, pattern: /(পর্যাবৃত্ত|সরল\s*ছন্দিত|সরল\s*দোলক|স্প্রিং)/i },
  { subjectId: 'phy1', chapterNum: 9, pattern: /(তরঙ্গ|শব্দের\s*বেগ|ডপলার|বীট|স্থির\s*তরঙ্গ|শব্দের\s*তীব্রতা)/i },
  { subjectId: 'phy1', chapterNum: 10, pattern: /(আদর্শ\s*গ্যাস|গ্যাসের\s*গতিতত্ত্ব|শিশিরাঙ্ক|আর্দ্রতা|বয়েল|বয়েল|চার্লস)/i },
  { subjectId: 'phy2', chapterNum: 1, pattern: /(তাপগতিবিদ্যা|কার্নো|এনট্রপি|রুদ্ধতাপী|সমোষ্ণ|রেফ্রিজারেটর|তাপমাত্রা\s*পরিমাপ)/i },
  { subjectId: 'phy2', chapterNum: 2, pattern: /(স্থির\s*তড়ি|স্থির\s*তড়ি|কুলম্ব|ধারক|তড়িৎ\s*বিভব|তড়িৎ\s*বিভব|গাউসের\s*সূত্র|ডাই.?ইলেকট্রিক)/i },
  { subjectId: 'phy2', chapterNum: 3, pattern: /(চল\s*তড়ি|চল\s*তড়ি|ওহম|কির্শফ|কার্শফ|হুইটস্টোন|শান্ট|মিটার\s*ব্রিজ|রোধের|তুল্য\s*রোধ|পটেনশিওমিটার|অ্যামিটার|ভোল্টমিটার|ফিউজ|কিলোওয়াট|কিলোওয়াট)/i },
  { subjectId: 'phy2', chapterNum: 4, pattern: /(চৌম্বক\s*ক্রিয়া|চৌম্বক\s*ক্রিয়া|চুম্বকত্ব|আম্পিয়ার|অ্যাম্পিয়ার|বিয়োঁ|বিয়োঁ|লরেঞ্জ\s*বল|হল\s*প্রভাব|হল\s*ক্রিয়া|হিস্টেরেসিস)/i },
  { subjectId: 'phy2', chapterNum: 5, pattern: /(তাড়িতচৌম্বক\s*আবেশ|তড়িৎচৌম্বকীয়\s*আবেশ|ফ্যারাডে|লেঞ্জের|ট্রান্সফরম|স্বকীয়\s*আবেশ|স্বকীয়\s*আবেশ|পরিবর্তী\s*প্রবাহ|ডায়নামো)/i },
  { subjectId: 'phy2', chapterNum: 6, pattern: /(জ্যামিতিক\s*আলোক|লেন্স|দর্পণ|প্রিজম|প্রতিসরণ|প্রতিফলন|পূর্ণ\s*অভ্যন্তরীণ|অণুবীক্ষণ|দূরবীক্ষণ|চোখের\s*ত্রুটি)/i },
  { subjectId: 'phy2', chapterNum: 7, pattern: /(ভৌত\s*আলোক|ব্যতিচার|অপবর্তন|সমবর্তন|পোলার|তরঙ্গমুখ|হাইগেনস|দ্বিচির)/i },
  { subjectId: 'phy2', chapterNum: 8, pattern: /(আধুনিক\s*পদার্থ|আপেক্ষিকতা|ফটোতড়ি|আলোক\s*তড়ি|আলোক\s*তড়ি|কম্পটন|ডি.?ব্রগলি|কৃষ্ণ\s*বস্তু|হাইজেনবার্গ|সময়\s*সম্প্রসার|দৈর্ঘ্য\s*সংকোচন|ভর\s*বৃদ্ধি|এক্স.?রে)/i },
  { subjectId: 'phy2', chapterNum: 9, pattern: /(পরমাণুর\s*মডেল|নিউক্লিয়|নিউক্লিয়|তেজস্ক্রিয়|তেজস্ক্রিয়|ক্ষয়\s*সূত্র|অর্ধায়ু|অর্ধায়ু|গড়\s*আয়ু|ফিশন|ফিউশন|ভরত্রুটি|রাদারফোর্ড|বোর)/i },
  { subjectId: 'phy2', chapterNum: 10, pattern: /(সেমিকন্ডাক্টর|অর্ধপরিবাহী|ট্রানজিস্টর|ডায়োড|ডায়োড|রেকটিফায়|রেক্টিফায়|অ্যামপ্লিফায়|p-n\s*জাংশন|পি-এন)/i },
  { subjectId: 'phy2', chapterNum: 11, pattern: /(জ্যোতির্বিজ্ঞান|মহাবিশ্ব|ব্ল্যাক\s*হোল|কৃষ্ণগহ্বর|বিগ\s*ব্যাং|ছায়াপথ|ছায়াপথ|নক্ষত্র|সুপারনোভা)/i },

  // Chemistry 1st/2nd
  { subjectId: 'che1', chapterNum: 1, pattern: /(ল্যাবরেটরি|বুরেট|পিপেট|কাচের\s*যন্ত্র|ক্যালিব্রেশন)/i },
  { subjectId: 'che1', chapterNum: 2, pattern: /(গুণগত\s*রসায়|গুণগত\s*রসায়|দ্রাব্যতা|কোয়ান্টাম|কোয়ান্টাম|অরবিটাল|হুন্ডের|পাউলি|আউফবাউ|আয়ন\s*শনাক্ত|শিখা\s*পরীক্ষা|সিক্ত\s*পরীক্ষা|রিডবার্গ|ক্রোমাটোগ্রাফি)/i },
  { subjectId: 'che1', chapterNum: 3, pattern: /(পর্যায়\s*সারণ|পর্যায়\s*সারণ|পর্যায়বৃত্ত|পর্যায়বৃত্ত|রাসায়নিক\s*বন্ধন|রাসায়নিক\s*বন্ধন|সমযোজী|আয়নন|আয়নিকরণ|ইলেকট্রন\s*আসক্তি|তড়িৎ\s*ঋণাত্মক|পোলারায়ন|পোলারায়ন|ফাজান|সংকরায়ন|সংকরায়ন|হাইড্রোজেন\s*বন্ধন|ভ্যানডার)/i },
  { subjectId: 'che1', chapterNum: 4, pattern: /(রাসায়নিক\s*পরিবর্তন|সাম্যাবস্থা|লা.?শাতেলিয়|লা.?শাতেলিয়|kp|kc|বাফার|বিক্রিয়ার\s*হার|প্রভাবক|সক্রিয়ণ\s*শক্তি|আরহেনিয়াস|হেসের\s*সূত্র|অম্ল.?ক্ষার|ph\s|poh)/i },
  { subjectId: 'che1', chapterNum: 5, pattern: /(কর্মমুখী\s*রসায়|কর্মমুখী\s*রসায়|খাদ্য\s*নিরাপত্তা|খাদ্য\s*সংরক্ষণ|ভিনেগার|টয়লেট্রিজ|টয়লেট্রিজ|প্রিজারভেটিভ|কলয়েড|সাসপেনশন)/i },
  { subjectId: 'che2', chapterNum: 1, pattern: /(পরিবেশ\s*রসায়|পরিবেশ\s*রসায়|বায়ুমণ্ডল|বায়ুমণ্ডল|গ্রাহাম|ডাল্টন|বাস্তব\s*গ্যাস|গ্রিন\s*হাউস|এসিড\s*বৃষ্টি|অম্লীয়\s*ও\s*ক্ষারীয়\s*মাটি|bod|cod|tds)/i },
  { subjectId: 'che2', chapterNum: 2, pattern: /(জৈব\s*রসায়|জৈব\s*রসায়|জৈব\s*যৌগ|হাইড্রোকার্বন|অ্যালকেন|অ্যালকিন|অ্যালকাইন|বেনজিন|টলুইন|ফেনল|সমাণুতা|কার্যকরী\s*মূলক|অ্যালকোহল|অ্যালডিহাইড|কিটোন|কার্বক্সিলিক|কার্বোক্সিলিক|অ্যামিন|অ্যানিলিন|ইলেকট্রোফাইল|নিউক্লিওফাইল|sn1|sn2|পলিমার)/i },
  { subjectId: 'che2', chapterNum: 3, pattern: /(পরিমাণগত\s*রসায়|পরিমাণগত\s*রসায়|টাইট্রেশন|মোলারিটি|মোলালিটি|নরমালিটি|জারণ.?বিজারণ|নির্দেশক|বিয়ার.?ল্যাম্বার্ট|বিয়ার.?ল্যাম্বার্ট|আয়োডিমিতি|আয়োডিমিতি|মোলের\s*ধারণা)/i },
  { subjectId: 'che2', chapterNum: 4, pattern: /(তড়িৎ\s*রসায়|তড়িৎ\s*রসায়|ফ্যারাডে|নার্নস্ট|তড়িৎদ্বার|তড়িৎদ্বার|গ্যালভানিক|কোষ\s*বিভব|ব্যাটারি|ফুয়েল\s*সেল|ফুয়েল\s*সেল|তড়িৎ\s*বিশ্লেষণ)/i },
  { subjectId: 'che2', chapterNum: 5, pattern: /(অর্থনৈতিক\s*রসায়|অর্থনৈতিক\s*রসায়|ইউরিয়া|ইউরিয়া|সিমেন্ট|কাচ|কাগজ|চামড়া|চামড়া|পেট্রোলিয়াম|খনিজ\s*সম্পদ)/i },

  // Biology 1st/2nd
  { subjectId: 'bio1', chapterNum: 1, pattern: /(কোষ\s*প্রাচীর|কোষঝিল্লি|প্রোটোপ্লাস্ট|প্লাস্টিড|গলজি|এন্ডোপ্লাজমিক|লাইসোজোম|রাইবোজোম|রাইবোসোম|সেন্ট্রিওল|কোষগহ্বর|মাইটোকন্ড্রিয়|ক্লোরোপ্লাস্ট|নিউক্লিয়াস|ক্রোমোজোম|ক্রোমোসোম|নিউক্লিক\s*এসিড|\bdna\b|\brna\b|রেপ্লিকেশন|ট্রান্সক্রিপশন|ট্রান্সলেশন)/i },
  { subjectId: 'bio1', chapterNum: 2, pattern: /(কোষ\s*বিভাজন|কোষচক্র|মাইটোসিস|মায়োসিস|মিয়োসিস|অ্যামাইটোসিস|ক্রসিং\s*ওভার)/i },
  { subjectId: 'bio1', chapterNum: 3, pattern: /(কোষ\s*রসায়ন|কার্বোহাইড্রেট|অ্যামিনো\s*এসিড|প্রোটিন|লিপিড|এনজাইম)/i },
  { subjectId: 'bio1', chapterNum: 4, pattern: /(অণুজীব|ভাইরাস|ব্যাকটেরিয়া|ব্যাকটেরিয়া|ম্যালেরিয়া|প্লাজমোডিয়াম)/i },
  { subjectId: 'bio1', chapterNum: 5, pattern: /(শৈবাল|ছত্রাক|লাইকেন|ulothrix|agaricus)/i },
  { subjectId: 'bio1', chapterNum: 6, pattern: /(ব্রায়োফাইটা|টেরিডোফাইটা|riccia|pteris|মস|ফার্ন|জনুক্রম)/i },
  { subjectId: 'bio1', chapterNum: 7, pattern: /(নগ্নবীজী|আবৃতবীজী|cycas|সাইকাস|poaceae|malvaceae|পুষ্পসংকেত)/i },
  { subjectId: 'bio1', chapterNum: 8, pattern: /(ভাজক\s*টিস্যু|স্থায়ী\s*টিস্যু|টিস্যুতন্ত্র|জাইলেম|ফ্লোয়েম|পত্ররন্ধ্র)/i },
  { subjectId: 'bio1', chapterNum: 9, pattern: /(উদ্ভিদ\s*শারীরতত্ত্ব|খনিজ\s*লবণ\s*শোষণ|প্রস্বেদন|সালোকসংশ্লেষণ|সবাত\s*শ্বসন|অবাত\s*শ্বসন|গ্লাইকোলাইসিস|ক্রেবস)/i },
  { subjectId: 'bio1', chapterNum: 10, pattern: /(উদ্ভিদ\s*প্রজনন|উদ্ভিদের\s*অযৌন|পরাগায়ন|দ্বিনিষেক|অপুংজনি|বহুভ্রূণতা)/i },
  { subjectId: 'bio1', chapterNum: 11, pattern: /(জীবপ্রযুক্তি|টিস্যু\s*কালচার|রিকম্বিনেন্ট|প্লাজমিড|জিনোম|বায়োইনফরমেটিক্স|\bgmo\b)/i },
  { subjectId: 'bio1', chapterNum: 12, pattern: /(উদ্ভিদের\s*অভিযোজন|বাস্তুতন্ত্র|বাস্তুসংস্থান|জীববৈচিত্র্য)/i },
  { subjectId: 'bio2', chapterNum: 1, pattern: /(প্রাণীর\s*বিভিন্নতা|শ্রেণিবিন্যাস|কর্ডাটা|মেরুদণ্ডী|vertebrata|vertibrata|আর্থ্রোপোডা|মলাস্কা|পরিফেরা|নিডারিয়া)/i },
  { subjectId: 'bio2', chapterNum: 2, pattern: /(হাইড্রা|ঘাসফড়ি|ঘাসফড়ি|রুই\s*মাছ|ওমাটিডিয়াম|নেমাটোসিস্ট)/i },
  { subjectId: 'bio2', chapterNum: 3, pattern: /(পরিপাক|শোষণ|যকৃত|অগ্ন্যাশয়|লালাগ্রন্থি|পাকস্থলী|পিত্তরস|ভিলাই)/i },
  { subjectId: 'bio2', chapterNum: 4, pattern: /(রক্ত|হৃৎপিণ্ড|হৃদচক্র|হৃদস্পন্দন|সঞ্চালন|লসিকা|হিমোগ্লোবিন)/i },
  { subjectId: 'bio2', chapterNum: 5, pattern: /(শ্বসন|শ্বাসক্রিয়া|ফুসফুস|অ্যালভিওলাই|গ্যাসীয়\s*বিনিময়)/i },
  { subjectId: 'bio2', chapterNum: 6, pattern: /(বর্জ্য|বৃক্ক|নেফ্রন|ডায়ালাইসিস|মূত্র|রেচন|অসমোরেগুলেশন)/i },
  { subjectId: 'bio2', chapterNum: 7, pattern: /(চলন|কঙ্কাল|অস্থিসন্ধি|পেশি|তরুণাস্থি|হ্যাভারসিয়ান)/i },
  { subjectId: 'bio2', chapterNum: 8, pattern: /(সমন্বয়|স্নায়ুতন্ত্র|স্নায়ুতন্ত্র|নিউরন|মস্তিষ্ক|হরমোন|অন্তঃক্ষরা|পিটুইটারি|থাইরয়েড|ইনসুলিন)/i },
  { subjectId: 'bio2', chapterNum: 9, pattern: /(ধারাবাহিকতা|প্রজননতন্ত্র|শুক্রাণু|ডিম্বাণু|গ্যামেটোজেনেসিস|ভ্রূণ|অমরা|প্লাসেন্টা)/i },
  { subjectId: 'bio2', chapterNum: 10, pattern: /(প্রতিরক্ষা|অ্যান্টিজেন|অ্যান্টিবডি|ইমিউনিটি|লিম্ফোসাইট|ম্যাক্রোফেজ|ভ্যাকসিন|টিকা)/i },
  { subjectId: 'bio2', chapterNum: 11, pattern: /(জিনতত্ত্ব|বিবর্তন|মেন্ডেল|জিনোটাইপ|ফিনোটাইপ|এপিস্ট্যাসিস|বংশগতি|ডারউইন)/i },
  { subjectId: 'bio2', chapterNum: 12, pattern: /(প্রাণীর\s*আচরণ|সহজাত\s*আচরণ|প্রতিবর্ত\s*ক্রিয়া|ট্যাক্সিস)/i },

  // Higher Math 1st/2nd
  { subjectId: 'hm1', chapterNum: 1, pattern: /(ম্যাট্রিক্স|নির্ণায়ক|নির্ণায়ক|ক্রেমার)/i },
  { subjectId: 'hm1', chapterNum: 3, pattern: /(সরলরেখা|ছেদকারী\s*রেখা|কার্তেসীয়|পোলার\s*স্থানাঙ্ক|সঞ্চারপথ|রেখা\s*ও\s*কোণ)/i },
  { subjectId: 'hm1', chapterNum: 4, pattern: /(বৃত্তের|সাধারণ\s*জ্যা|স্পর্শক\s*ও\s*অভিলম্ব)/i },
  { subjectId: 'hm1', chapterNum: 5, pattern: /(বিন্যাস|সমাবেশ|ফ্যাক্টোরিয়াল|factorial)/i },
  { subjectId: 'hm1', chapterNum: 6, pattern: /(ত্রিকোণমিতিক\s*অনুপাত|রেডিয়ান|ডিগ্রি\s*ও\s*রেডিয়ান)/i },
  { subjectId: 'hm1', chapterNum: 7, pattern: /(সংযুক্ত\s*কোণ|ত্রিকোণমিতিক\s*সূত্রাবলি|ত্রিভুজের\s*সূত্রাবলী|ত্রিকোণমিতি|সাইন\s*সূত্র|কোসাইন\s*সূত্র)/i },
  { subjectId: 'hm1', chapterNum: 8, pattern: /(ফাংশন|ডোমেন|রেঞ্জ|অন্বয়)/i },
  { subjectId: 'hm1', chapterNum: 9, pattern: /(অন্তরীকরণ|লিমিট|অন্তরজ)/i },
  { subjectId: 'hm1', chapterNum: 10, pattern: /(যোগজীকরণ|যোজিতকরণ|সমাকলন|যোগজ)/i },
  { subjectId: 'hm2', chapterNum: 1, pattern: /(বাস্তব\s*সংখ্যা|অসমতা|পরমমান)/i },
  { subjectId: 'hm2', chapterNum: 2, pattern: /(যোগাশ্রয়ী|যোগাশ্রয়ী|রৈখিক\s*প্রোগ্রাম)/i },
  { subjectId: 'hm2', chapterNum: 3, pattern: /(জটিল\s*সংখ্যা|আর্গুমেন্ট|মডুলাস|এককের\s*ঘনমূল)/i },
  { subjectId: 'hm2', chapterNum: 4, pattern: /(বহুপদী|দ্বিঘাত\s*সমীকরণ|নিশ্চায়ক|পৃথায়ক)/i },
  { subjectId: 'hm2', chapterNum: 5, pattern: /(দ্বিপদী\s*বিস্তৃতি|প্যাসকেল|সমান্তর\s*ও\s*গুনোত্তর\s*ধারা|অসীম\s*ধারা|সসীম\s*ধারা)/i },
  { subjectId: 'hm2', chapterNum: 6, pattern: /(কণিক|কনিক|পরাবৃত্ত|উপবৃত্ত|অধিবৃত্ত)/i },
  { subjectId: 'hm2', chapterNum: 7, pattern: /(বিপরীত\s*ত্রিকোণমিতি|ত্রিকোণমিতিক\s*সমীকরণ)/i },
  { subjectId: 'hm2', chapterNum: 8, pattern: /(স্থিতিবিদ্যা|ল্যামির\s*সূত্র|লামির\s*সূত্র|সমবিন্দু\s*বল)/i },
  { subjectId: 'hm2', chapterNum: 9, pattern: /(বস্তুকণার\s*গতি|প্রক্ষেপক|পাল্লা|বিচরণকাল)/i },
  { subjectId: 'hm2', chapterNum: 10, pattern: /(সম্ভাব্যতা|সম্ভাবনা|বিস্তার\s*পরিমাপ|ভেদাঙ্ক|পরিমিত\s*ব্যবধান)/i },

  // ICT
  { subjectId: 'ict', chapterNum: 1, pattern: /(বিশ্বগ্রাম|global\s*village|ভার্চুয়াল|ভার্চুয়াল|বায়োমেট্রিক|বায়োমেট্রিক|ক্রায়োসার্জার|ন্যানোটেকনোলজি|রোবোটিক|রোবটিক|কৃত্রিম\s*বুদ্ধিমত্তা|টেলিমেডিসিন|বিশ্ব\s*ও\s*বাংলাদেশ\s*প্রেক্ষিত|দৈনন্দিন\s*জীবনে\s*কম্পিউটার|কম্পিউটারের\s*ইতিহাস|কম্পিউটারের\s*গঠন|তথ্য\s*ও\s*যোগাযোগ\s*প্রযুক্তি\s*এবং\s*আমাদের\s*বাংলাদেশ)/i },
  { subjectId: 'ict', chapterNum: 2, pattern: /(কমিউনিকেশন\s*সিস্টেম|নেটওয়ার্ক|নেটওয়ার্ক|টপোলজি|ব্যান্ডউইথ|ফাইবার\s*অপটিক|রাউটার|মডেম|ব্লুটুথ|ওয়াইফাই|ওয়াইফাই|মোবাইল|ডেটা\s*ট্রান্সমিশন|ইন্টারনেট\s*ও\s*ওয়েব|কম্পিউটার\s*রক্ষণাবেক্ষণ|সাইবার\s*নিরাপত্তা)/i },
  { subjectId: 'ict', chapterNum: 3, pattern: /(সংখ্যা\s*পদ্ধতি|বাইনারি|অক্টাল|হেক্সাডেসিমেল|ডিজিটাল\s*ডিভাইস|লজিক\s*গেট|লজিক\s*গেইট|বুলিয়ান|বুলিয়ান|এনকোডার|ডিকোডার|অ্যাডার|রেজিস্টার|ফ্লিপ.?ফ্লপ|ইউনিকোড|আসকি|ascii)/i },
  { subjectId: 'ict', chapterNum: 4, pattern: /(ওয়েব\s*ডিজাইন|ওয়েব\s*ডিজাইন|\bhtml\b|\bcss\b|হাইপারলিংক|ওয়েবসাইট|ওয়েবসাইট|হোস্টিং|ডোমেইন)/i },
  { subjectId: 'ict', chapterNum: 5, pattern: /(প্রোগ্রামিং|অ্যালগরিদম|আলগরিদম|ফ্লোচার্ট|কম্পাইলার|ইন্টারপ্রেটার|লুপ|অ্যারে)/i },
  { subjectId: 'ict', chapterNum: 6, pattern: /(ডেটাবেজ|ডাটাবেজ|ডেটাবেস|ডাটাবেস|\bsql\b|\bdbms\b|প্রাইমারি\s*কী|ফরেন\s*কী|কুয়েরি|রিলেশনাল|এনক্রিপশন)/i },

  // Bangla 2nd Paper & common grammar
  { subjectId: 'bn2', chapterNum: 1, pattern: /(উচ্চারণ|ধ্বনি\s*ও\s*বর্ণ|ধ্বনিতত্ত্ব)/i },
  { subjectId: 'bn2', chapterNum: 2, pattern: /(বানান|ণ.?ত্ব|ষ.?ত্ব)/i },
  { subjectId: 'bn2', chapterNum: 3, pattern: /(শব্দশ্রেণি|পদ\s*প্রকরণ)/i },
  { subjectId: 'bn2', chapterNum: 4, pattern: /(শব্দগঠন|উপসর্গ|প্রত্যয়|প্রত্যয়|সমাস|সন্ধি|কারক\s*ও\s*বিভক্তি)/i },
  { subjectId: 'bn2', chapterNum: 5, pattern: /(বাক্যতত্ত্ব|বাক্যান্তর|বাচ্য\s*ও\s*উক্তি|বাক্য\s*প্রকরণ)/i },
  { subjectId: 'bn2', chapterNum: 6, pattern: /(বাক্যশুদ্ধি|প্রয়োগ.?অপপ্রয়োগ|বাগধারা|প্রবাদ\s*প্রবচন|বিপরীত\s*শব্দ|সমার্থক\s*শব্দ|এক\s*কথায়\s*প্রকাশ)/i },
  { subjectId: 'bn2', chapterNum: 7, pattern: /(পারিভাষিক\s*শব্দ|অনুবাদ|translation)/i },

  // SSC General Math specific common topics
  { subjectId: 'sgm', chapterNum: 6, pattern: /(রেখা[,\s]+কোণ|জ্যামিতি|ত্রিভুজ)/i },
  { subjectId: 'sgm', chapterNum: 11, pattern: /(অনুপাত.?সমানুপাত|বীজগাণিতিক\s*অনুপাত)/i },
  { subjectId: 'sgm', chapterNum: 16, pattern: /(পরিমিতি)/i },
  { subjectId: 'sgm', chapterNum: 17, pattern: /(পরিসংখ্যান)/i },

  // Economics / Finance / Accounting
  { subjectId: 'ar-1', chapterNum: 2, pattern: /(চাহিদা|যোগান|উপযোগ|ভোক্তা)/i },
  { subjectId: 'ar-1', chapterNum: 3, pattern: /(উৎপাদন\s*ব্যয়|উৎপাদন\s*ব্যয়)/i },
  { subjectId: 'ar-1', chapterNum: 8, pattern: /(খাজনা)/i },
  { subjectId: 'ar-1', chapterNum: 9, pattern: /(\bgdp\b|জিডিপি|জাতীয়\s*আয়|জাতীয়\s*আয়)/i },
  { subjectId: 'ar-2', chapterNum: 7, pattern: /(মুদ্রাস্ফীতি)/i },
  { subjectId: 'ar-2', chapterNum: 3, pattern: /(ক্ষুদ্র\s*ও\s*মাঝারি\s*শিল্প)/i },
  { subjectId: 'cm-4', chapterNum: 1, pattern: /(ব্যাংকিং\s*এর\s*ইতিহাস|ব্যাংকিং\s*ব্যবসায়|ব্যাংক\s*ব্যবস্থা)/i },
  { subjectId: 'cm-4', chapterNum: 9, pattern: /(ই.?ব্যাংকিং|ইলেকট্রনিক\s*ব্যাংকিং|আধুনিক\s*ব্যাংকিং|ইসলামি\s*ব্যাংকিং)/i },
  { subjectId: 'cm-7', chapterNum: 2, pattern: /(জাবেদা|খতিয়ান|খতিয়ান|নগদান\s*বই)/i },
  { subjectId: 'cm-7', chapterNum: 3, pattern: /(ব্যাংক\s*সমন্বয়|ব্যাংক\s*সমন্বয়|গড়মিল\s*ও\s*বিবরণী)/i },
  { subjectId: 'cm-7', chapterNum: 4, pattern: /(রেওয়ামিল|রেওয়ামিল)/i },
  { subjectId: 'cm-7', chapterNum: 5, pattern: /(হিসাববিজ্ঞানের\s*নীতি)/i },
  { subjectId: 'cm-7', chapterNum: 9, pattern: /(আর্থিক\s*অবস্থার\s*বিবরণী|আর্থিক\s*বিবরণী)/i },
  { subjectId: 'cm-8', chapterNum: 4, pattern: /(শেয়ার|শেয়ার|যৌথ\s*মূলধনী\s*কোম্পানি|প্রাইভেট\s*ও\s*পাবলিক\s*লি|বন্ড|ঋণপত্র)/i },
  { subjectId: 'cm-3', chapterNum: 7, pattern: /(বন্ড.*ব্যয়|বন্ড.*ব্যয়|মূলধন\s*ব্যয়|মূলধন\s*ব্যয়)/i },
  { subjectId: 'ar-4', chapterNum: 9, pattern: /(বর্ণবাদ\s*বিরোধী|বর্ণবাদবিরোধী)/i },
  { subjectId: 'ar-4', chapterNum: 7, pattern: /(স্নায়ুযুদ্ধ|স্নায়ুযুদ্ধ|স্নায়ু\s*যুদ্ধ|স্নায়ু\s*যুদ্ধ)/i },
  { subjectId: 'ar-15', chapterNum: 4, pattern: /(ই.?গভর্নেন্স)/i },
  { subjectId: 'ar-23', chapterNum: 6, pattern: /(সমাজকর্ম\s*পদ্ধতি|ঐতিহ্যগত\s*সমাজকল্যাণ)/i },
  { subjectId: 'ar-26', chapterNum: 4, pattern: /(নৃগোষ্ঠী)/i },
  { subjectId: 'ar-20', chapterNum: 1, pattern: /(বুদ্ধি\s*অভীক্ষা)/i },
  { subjectId: 'ar-22', chapterNum: 7, pattern: /(শ্রেণীকরণ|শ্রেণিকরণ)/i },
  { subjectId: 'cm-2', chapterNum: 3, pattern: /(বাজার\s*বিভক্তিকরণ)/i },
  { subjectId: 'cm-2', chapterNum: 1, pattern: /(গুদামজাতকরণ|প্রমিতকরণ|পর্যায়িতকরণ|বিপণনের\s*মৌলিক)/i },
  { subjectId: 'ar-6', chapterNum: 2, pattern: /(সূরা\s*আল\s*বাকারা|কুরআন|কোরআন)/i },

  // High-frequency exact syllabus gaps
  { subjectId: 'phy1', chapterNum: 3, pattern: /(সময়[,\s]*দূরত্ব\s*ও\s*গতিবেগ|সময়[,\s]*দূরত্ব\s*ও\s*গতিবেগ)/i },
  { subjectId: 'phy2', chapterNum: 3, pattern: /(^|\s)(রোধ)(\s|$)/i },
  { subjectId: 'phy2', chapterNum: 7, pattern: /(ইয়াং\s*এর\s*পরীক্ষা|ইয়ং\s*এর\s*পরীক্ষা)/i },
  { subjectId: 'bio1', chapterNum: 8, pattern: /(একবীজপত্রী|দ্বিবীজপত্রী)/i },
  { subjectId: 'bio1', chapterNum: 10, pattern: /(যৌন\s*জনন|নিষেকের\s*পরিণতি)/i },
  { subjectId: 'bio1', chapterNum: 11, pattern: /(রিকম্বিন্যান্ট\s*ডিএনএ)/i },
  { subjectId: 'bn2', chapterNum: 4, pattern: /(^|\s)(কারক)(\s|$|,)/i },
  { subjectId: 'bn2', chapterNum: 6, pattern: /(প্রয়োগ\s*-?\s*অপপ্রয়োগ|প্রয়োগ\s*-?\s*অপপ্রয়োগ|বাক্য\s*শুদ্ধীকরণ)/i },
  { subjectId: 'ict', chapterNum: 2, pattern: /(ইন্টারনেট\s*ও\s*ওয়েব|ইন্টারনেট\s*ও\s*ওয়েব|ওয়ারলেস\s*কমিউনিকেশন|ওয়ারলেস\s*কমিউনিকেশন)/i },
  { subjectId: 'ict', chapterNum: 5, pattern: /(উচ্চস্তরের\s*ভাষা)/i },
  { subjectId: 'cm-7', chapterNum: 1, pattern: /(হিসাববিজ্ঞানের\s*পরিচিতি)/i },
  { subjectId: 'cm-7', chapterNum: 9, pattern: /(মালিকানা\s*স্বত্ব)/i },
  { subjectId: 'cm-8', chapterNum: 5, pattern: /(সংরক্ষিত\s*আয়\s*বিবরণী|সংরক্ষিত\s*আয়\s*বিবরণী)/i },
  { subjectId: 'cm-3', chapterNum: 7, pattern: /(ইক্যুইটির\s*ব্যয়|ইক্যুইটির\s*ব্যয়|স্টকের\s*ব্যয়|স্টকের\s*ব্যয়)/i },
  { subjectId: 'cm-4', chapterNum: 1, pattern: /(ব্যাংকিং\s*ব্যবসায়ের\s*প্রকারভেদ|ব্যাংকিং\s*ব্যবসায়ের\s*প্রকারভেদ)/i },
  { subjectId: 'ar-1', chapterNum: 1, pattern: /(ধনতান্ত্রিক\s*অর্থ\s*ব্যবস্থা)/i },
  { subjectId: 'ar-1', chapterNum: 2, pattern: /(ভারসাম্য\s*কি)/i },
  { subjectId: 'ar-4', chapterNum: 6, pattern: /(^|\s)(জাতিসংঘ)(\s|$)/i },
  { subjectId: 'ar-4', chapterNum: 9, pattern: /(বর্ণবাদের\s*ধারণা)/i },

  // Spelling & missing high-frequency aliases (ICT, Physics, Biology, Bangla, Chemistry, Commerce, Arts)
  { subjectId: 'ict', chapterNum: 2, pattern: /(ইন্টারনেট\s*ও\s*ওয়েব|ইন্টারনেট\s*ও\s*ওয়েব|ইন্টারনেট\s*সংক্রান্ত|ওয়ারলেস\s*কমিউনিকেশন|ওয়ারলেস\s*কমিউনিকেশন)/i },
  { subjectId: 'ict', chapterNum: 3, pattern: /(হেক্সাডেসিম্যাল|হেক্সাডেসিমাল|সংখ্যা\s*পদ্ধতির\s*রূপান্তর|বাইনারি\s*যোগ|পরিপূরক)/i },
  { subjectId: 'ict', chapterNum: 4, pattern: /(অনলাইন\s*ব্যবসা|ই.?কমার্স|ওয়েবপেজ|ওয়েবপেজ|ওয়েব\s*পেজ)/i },
  { subjectId: 'phy1', chapterNum: 3, pattern: /(^|\s)(গতি|সরণ|ত্বরণ|মুক্তভাবে\s*পড়ন্ত)(\s|$|,)/i },
  { subjectId: 'phy1', chapterNum: 4, pattern: /(^|\s)(বল|বলের\s*ঘাত|ভরবেগ)(\s|$|,)/i },
  { subjectId: 'phy1', chapterNum: 10, pattern: /(আদ্রতা|আর্দ্রতা|শিশিরাংক|শিশিরাঙ্ক|হাইগ্রোমিটার|গ্যাস\s*সূত্রাবলি|গড়বর্গ|মূল\s*গড়বর্গ|গ্যাসের\s*গতিতত্ত|গ্যাসের\s*অণুর)/i },
  { subjectId: 'phy2', chapterNum: 1, pattern: /(তাপীয়\s*সূত্র|তাপীয়\s*সূত্র)/i },
  { subjectId: 'phy2', chapterNum: 3, pattern: /(চল\s*বিদ্যুৎ|চল\s*বিদ্যুত)/i },
  { subjectId: 'phy2', chapterNum: 4, pattern: /(স্থায়ী\s*ও\s*অস্থায়ী\s*চৌম্বক|স্থায়ী\s*ও\s*অস্থায়ী\s*চৌম্বক|চৌম্বক\s*ক্ষেত্র|চৌম্বকত্ব|চুম্বক)/i },
  { subjectId: 'phy2', chapterNum: 9, pattern: /(ব্যাসার্ধ.*ইলেক্ট্রন|ইলেক্ট্রনের\s*শক্তি|বোর\s*কক্ষপথ)/i },
  { subjectId: 'che1', chapterNum: 4, pattern: /(প্রশমন\s*বিক্রিয়া|প্রশমন\s*বিক্রিয়া|প্রশমন\s*তাপ|∆h|Δh)/i },
  { subjectId: 'bio1', chapterNum: 1, pattern: /(প্লাজমামেমব্রেন|সাইটোপ্লাজম|সেন্ট্রিওল|কোষ\s*অঙ্গাণু)/i },
  { subjectId: 'bio1', chapterNum: 2, pattern: /(ক্রোসিং\s*ওভার)/i },
  { subjectId: 'bio1', chapterNum: 4, pattern: /(ম্যালেরি)/i },
  { subjectId: 'bio1', chapterNum: 8, pattern: /(উদ্ভিদ\s*টিস্যু|ভাজক\s*টিস্যু)/i },
  { subjectId: 'bio1', chapterNum: 11, pattern: /(জিন\s*ও\s*জেনেটিক\s*কোড|জেনেটিক\s*কোড)/i },
  { subjectId: 'bio1', chapterNum: 12, pattern: /(অভিযোজন|জলজ.*মরুজ)/i },
  { subjectId: 'bio2', chapterNum: 5, pattern: /(ফুসফুস|ট্রাকিয়া|ট্রাকিয়া|শ্বাসনালি|শ্বাসতন্ত্র)/i },
  { subjectId: 'bio2', chapterNum: 7, pattern: /(^|\s)(অস্থি|অস্থিসন্ধি|তরুনাস্থি|তরুণাস্থি)(\s|$|,|র)|ডোরাকাটা\s*পেশি|পেশি\s*টিস্যু/i },
  { subjectId: 'bio2', chapterNum: 8, pattern: /(করটিক\s*স্নায়ু|করোটিক\s*স্নায়ু)/i },
  { subjectId: 'hm2', chapterNum: 5, pattern: /(গুণোত্তর\s*ধারা|গুনোত্তর\s*ধারা|সমান্তর\s*ধারা)/i },
  { subjectId: 'sbn1', chapterNum: 4, pattern: /(বহিপীর|নাটকঃ?\s*বহিপীর)/i },
  { subjectId: 'bn1', chapterNum: 26, pattern: /(ঘসেটি\s*বেগম|মীরজাফর|লুৎফুন্নেসা|মোহনলাল|পলাশীর\s*যুদ্ধ)/i },
  { subjectId: 'bn2', chapterNum: 3, pattern: /(শব্দভান্ডার|শব্দের\s*শ্রেণিবিভাগ|দ্বিরুক্তি|ধাতু|তৎসম|তদ্ভব)/i },
  { subjectId: 'bn2', chapterNum: 5, pattern: /(সরল.*জটিল.*যৌগিক\s*বাক্য)/i },
  { subjectId: 'bn2', chapterNum: 6, pattern: /(সমার্থক|প্রতিশব্দ)/i },
  { subjectId: 'ar-1', chapterNum: 1, pattern: /(জাতীয়\s*সম্পদ\s*ও\s*অর্থনৈতিক|জাতীয়\s*সম্পদ\s*ও\s*অর্থনৈতিক)/i },
  { subjectId: 'ar-1', chapterNum: 2, pattern: /(আপেক্ষক)/i },
  { subjectId: 'ar-1', chapterNum: 8, pattern: /(^|\s)(ভূমি)(\s|$)/i },
  { subjectId: 'ar-1', chapterNum: 10, pattern: /(মুদ্রার\s*পরিমান\s*তত্ত্ব|মুদ্রার\s*পরিমাণ\s*তত্ত্ব)/i },
  { subjectId: 'ar-2', chapterNum: 2, pattern: /(কৃষির\s*কাঠামো)/i },
  { subjectId: 'ar-2', chapterNum: 9, pattern: /(সরকারের\s*আয়ের\s*উৎস|সরকারের\s*আয়ের\s*উৎস|সরকারি\s*ঋন|সরকারি\s*ঋণ|বাজেটের\s*শ্রেণিবিভাগ)/i },
  { subjectId: 'ar-3', chapterNum: 3, pattern: /(বঙ্গভঙ্গ|তিতুমীর|নওয়াব\s*আব্দুল\s*লতিফ|নওয়াব\s*আব্দুল\s*লতিফ)/i },
  { subjectId: 'ar-3', chapterNum: 4, pattern: /(ভাষা\s*আন্দোলন|বায়ান্নর\s*ভাষা)/i },
  { subjectId: 'ar-4', chapterNum: 6, pattern: /(জাতিসংঘের\s*কার্যকলাপ)/i },
  { subjectId: 'ar-4', chapterNum: 9, pattern: /(বর্ণবাদের\s*ইতিহাস)/i },
  { subjectId: 'ar-5', chapterNum: 2, pattern: /(ইবাদত|হজ|আখলাক|হামিদাহ|যামিমাহ|ধর্মীয়\s*আচার|ধর্মীয়\s*আচার)/i },
  { subjectId: 'ar-5', chapterNum: 5, pattern: /(ইসলামি\s*অর্থ\s*ব্যবস্থা)/i },
  { subjectId: 'ar-6', chapterNum: 4, pattern: /(ইজমা|কিয়াস|কিয়াস)/i },
  { subjectId: 'ar-9', chapterNum: 1, pattern: /(কৃষি\s*উপকরণ)/i },
  { subjectId: 'ar-10', chapterNum: 1, pattern: /(চিংড়ী\s*চাষ|চিংড়ি\s*চাষ|মাৎস্য)/i },
  { subjectId: 'ar-10', chapterNum: 3, pattern: /(গরু.*মহিষ.*ছাগল|পশু\s*পালন)/i },
  { subjectId: 'ar-15', chapterNum: 5, pattern: /(মানবাধিকার\s*কমিশন|মানবাধিকার)/i },
  { subjectId: 'ar-15', chapterNum: 7, pattern: /(বিচার\s*বিভাগের\s*স্বাধীনতা)/i },
  { subjectId: 'ar-15', chapterNum: 8, pattern: /(জনমতের\s*ধারনা|জনমতের\s*ধারণা|জনমত)/i },
  { subjectId: 'ar-15', chapterNum: 10, pattern: /(জাতি\s*ও\s*জাতীয়তা|জাতি\s*ও\s*জাতীয়তা)/i },
  { subjectId: 'ar-16', chapterNum: 2, pattern: /(১৯৭০\s*এর\s*নির্বাচন|অসহযোগ\s*আন্দোলন)/i },
  { subjectId: 'ar-16', chapterNum: 5, pattern: /(বাংলাদেশ\s*সরকারের\s*বিভিন্ন\s*অঙ্গ)/i },
  { subjectId: 'ar-16', chapterNum: 6, pattern: /(ইউনিয়ন\s*পরিষদ|ইউনিয়ন\s*পরিষদ|স্থানীয়\s*শাসন)/i },
  { subjectId: 'ar-22', chapterNum: 1, pattern: /(সংজ্ঞার\s*প্রকৃতি)/i },
  { subjectId: 'ar-22', chapterNum: 5, pattern: /(কার্যকরণ\s*নীতি|কার্যকারণ)/i },
  { subjectId: 'ar-24', chapterNum: 6, pattern: /(গ্রামীন\s*সমাজসেবা|গ্রামীণ\s*সমাজসেবা)/i },
  { subjectId: 'ar-24', chapterNum: 7, pattern: /(ইউসেপ)/i },
  { subjectId: 'ar-24', chapterNum: 8, pattern: /(ইউএনডিপি|undp)/i },
  { subjectId: 'ar-25', chapterNum: 7, pattern: /(সামাজিকীকরণ)/i },
  { subjectId: 'ar-26', chapterNum: 6, pattern: /(গ্রাম\s*ও\s*শহুরে\s*সমাজ)/i },
  { subjectId: 'ar-26', chapterNum: 7, pattern: /(বিবাহের\s*ধরণ|বিবাহের\s*ধরন)/i },
  { subjectId: 'cm-1', chapterNum: 6, pattern: /(পণ্য\s*বা\s*সেবা\s*ডিজাইন|পণ্য\s*ডিজাইন)/i },
  { subjectId: 'cm-1', chapterNum: 10, pattern: /(লে.?আউট)/i },
  { subjectId: 'cm-2', chapterNum: 1, pattern: /(ক্রেতাকেন্দ্রিকতা)/i },
  { subjectId: 'cm-2', chapterNum: 5, pattern: /(ভোগ্য\s*পণ্য)/i },
  { subjectId: 'cm-2', chapterNum: 7, pattern: /(খুচরা\s*ব্যবসায়|খুচরা\s*ব্যবসায়)/i },
  { subjectId: 'cm-2', chapterNum: 8, pattern: /(বিক্রয়\s*প্রসার|বিক্রয়\s*প্রসার|বিজ্ঞাপন|প্রত্যক্ষ\s*বিপণন)/i },
  { subjectId: 'cm-3', chapterNum: 3, pattern: /(সুদের\s*হার|বিধি\s*৭২|বিধি\s*৬৯|নামিক\s*ও\s*কার্যকর)/i },
  { subjectId: 'cm-3', chapterNum: 7, pattern: /(ytc|তলব\s*সময়\s*পর্যন্ত\s*আয়ের\s*হার)/i },
  { subjectId: 'cm-3', chapterNum: 9, pattern: /(পোর্টফোলিও\s*ঝুঁকি|ঝুঁকি\s*ও\s*অনিশ্চয়তা|ঝুঁকি\s*ও\s*অনিশ্চয়তা)/i },
  { subjectId: 'cm-4', chapterNum: 2, pattern: /(তালিকাভুক্ত\s*ব্যাংক)/i },
  { subjectId: 'cm-4', chapterNum: 6, pattern: /(বাহক\s*চেক|হুকুম\s*চেক|দাগকাটা\s*চেক)/i },
  { subjectId: 'cm-4', chapterNum: 10, pattern: /(বিমা\s*ব্যবসার\s*মূলনীতি|বিমা\s*সম্পর্কে)/i },
  { subjectId: 'cm-5', chapterNum: 5, pattern: /(স্মারকলিপি|পরিমেলবন্ধ|সংঘস্মারক|উপবিধি)/i },
  { subjectId: 'cm-5', chapterNum: 12, pattern: /(সামাজিক\s*দায়বদ্ধতা|সামাজিক\s*দায়বদ্ধতা)/i },
  { subjectId: 'cm-6', chapterNum: 1, pattern: /(ব্যবস্থাপনার\s*বিভিন্ন\s*স্তর)/i },
  { subjectId: 'cm-6', chapterNum: 3, pattern: /(পরিকল্পনার\s*প্রকারভেদ)/i },
  { subjectId: 'cm-6', chapterNum: 5, pattern: /(^|\s)(প্রশিক্ষণ)(\s|$)/i },
  { subjectId: 'cm-7', chapterNum: 1, pattern: /(হিসাব\s*বিজ্ঞানের\s*ধারনা|দুতরফা\s*দাখিলা|দু.?তরফা\s*দাখিলা)/i },
  { subjectId: 'cm-7', chapterNum: 8, pattern: /(সরলরৈখিক\s*পদ্ধতি|অবচয়|অবচয়)/i },
  { subjectId: 'cm-7', chapterNum: 9, pattern: /(একধাপ\s*ও\s*বহুধাপ\s*আয়|বহুধাপ\s*আয়\s*বিবরণী|আয়\s*বিবরনী|আয়\s*বিবরণী)/i },
  { subjectId: 'cm-8', chapterNum: 2, pattern: /(লাভ\s*লোকসান\s*আবন্টন|আবণ্টন\s*হিসাব)/i },
  { subjectId: 'cm-8', chapterNum: 8, pattern: /(fifo|আগের\s*মাল\s*আগের\s*ছাড়া)/i },

  // English / LaTeX Higher Math, Physics, Chemistry, Biology, ICT rules (for English-medium & LaTeX MCQs)
  { subjectId: 'hm1', chapterNum: 9, pattern: /(\\lim\s*_|\blimit\b|\bd\/dx\b|\\frac\{d|\\frac\{\\partial|\bderivative\b|\bdifferentiat|\bantiderivative|\bmaxima\b|\bminima\b)/i },
  { subjectId: 'hm1', chapterNum: 10, pattern: /(\\int\b|\\int_|\bintegral\b|\bintegrat|\barea under the curve\b|\bdefinite integral\b)/i },
  { subjectId: 'hm1', chapterNum: 1, pattern: /(\\begin\{(?:b|p|v|B)?matrix\}|\bdeterminant\b|\binverse matrix\b|\bmatrices\b|\bmatrix\b)/i },
  { subjectId: 'hm1', chapterNum: 3, pattern: /(\bstraight line\b|\bcentroid\b|\bperpendicular distance\b|\bdistance between two points\b|\blocus\b|\by\s*=\s*mx\s*\+|\bslope of the line\b)/i },
  { subjectId: 'hm1', chapterNum: 4, pattern: /(\bequation of the circle\b|\bcenter of the circle\b|\bradius of the circle\b|\bchord of the circle\b|\bx\^\{?2\}?\s*\+\s*y\^\{?2\}?)/i },
  { subjectId: 'hm1', chapterNum: 5, pattern: /(\bpermutation\b|\bcombination\b|\bfactorial\b|\\binom|\^n[PC]_r|\b[PC]\(\s*n\s*,\s*r\s*\))/i },
  { subjectId: 'hm2', chapterNum: 7, pattern: /(\\sin\^\{?-1\}?|\\cos\^\{?-1\}?|\\tan\^\{?-1\}?|\barcsin\b|\barccos\b|\barctan\b|\binverse trigonometric\b)/i },
  { subjectId: 'hm1', chapterNum: 6, pattern: /(\\sin\b|\\cos\b|\\tan\b|\\cot\b|\\sec\b|\\csc\b|\btrigonometr|\bradian\b)/i },
  { subjectId: 'hm1', chapterNum: 8, pattern: /(\bdomain of\b|\brange of\b|\bcomposite function\b|\binverse function\b|\bone-to-one function\b)/i },
  { subjectId: 'hm2', chapterNum: 1, pattern: /(\binequalit|\breal number|\babsolute value\b|\bmodulus\s*\|)/i },
  { subjectId: 'hm2', chapterNum: 2, pattern: /(\blinear programming\b|\bobjective function\b|\bfeasible region\b)/i },
  { subjectId: 'hm2', chapterNum: 3, pattern: /(\bcomplex number\b|\bimaginary\b|\\omega\b|\bcomplex conjugate\b|\bcube roots? of unity\b)/i },
  { subjectId: 'hm2', chapterNum: 4, pattern: /(\bpolynomial\b|\bquadratic equation\b|\bdiscriminant\b|\broots of the equation\b|\bcubic equation\b|\\alpha\s*\+\s*\\beta)/i },
  { subjectId: 'hm2', chapterNum: 5, pattern: /(\bbinomial expansion\b|\bbinomial theorem\b|\bmiddle term\b|\bindependent of x\b|\bcoefficient of x\^)/i },
  { subjectId: 'hm2', chapterNum: 6, pattern: /(\bparabola\b|\bellipse\b|\bhyperbola\b|\beccentricity\b|\bdirectrix\b|\blatus rectum\b|\bconic\b)/i },
  { subjectId: 'hm2', chapterNum: 8, pattern: /(\blami'?s theorem\b|\bresultant force\b|\bcenter of gravity\b|\bstatics\b|\bequilibrium of forces\b)/i },
  { subjectId: 'hm2', chapterNum: 9, pattern: /(\bprojectile\b|\btime of flight\b|\bmaximum height\b|\bhorizontal range\b|\buniform acceleration\b)/i },
  { subjectId: 'hm2', chapterNum: 10, pattern: /(\bprobability\b|\bvariance\b|\bstandard deviation\b|\bdispersion\b|\bthrown at random\b|\bpair of dice\b)/i },
  { subjectId: 'phy1', chapterNum: 2, pattern: /(\\vec\{|\\hat\{[ijk]\}|\bdot product\b|\bcross product\b|\bdivergence\b|\bgradient\b)/i },
  { subjectId: 'phy1', chapterNum: 4, pattern: /(\bnewton'?s\s+(?:first|second|third)?\s*law|\bmomentum\b|\bimpulse\b|\bmoment of inertia\b|\bcentripetal force\b|\bfriction\b)/i },
  { subjectId: 'phy1', chapterNum: 5, pattern: /(\bkinetic energy\b|\bpotential energy\b|\bwork-energy\b|\bwork done\b|\bhorsepower\b)/i },
  { subjectId: 'phy1', chapterNum: 6, pattern: /(\bescape velocity\b|\bgravitation|\bkepler\b|\borbital velocity\b|\bsatellite\b)/i },
  { subjectId: 'phy1', chapterNum: 7, pattern: /(\byoung'?s modulus\b|\bpoisson'?s ratio\b|\bviscosity\b|\bsurface tension\b|\bcapillary\b|\bhooke'?s law\b)/i },
  { subjectId: 'phy1', chapterNum: 8, pattern: /(\bsimple harmonic\b|\bsimple pendulum\b|\bspring constant\b|\btime period\b|\boscillation\b)/i },
  { subjectId: 'phy1', chapterNum: 9, pattern: /(আল্ট্রাসনোগ্রাফি|আল্ট্রাসাউন্ড|\bultrason|\bwavelength\b|\bdecibel\b|\bdoppler\b|\bstanding wave\b)/i },
  { subjectId: 'phy1', chapterNum: 10, pattern: /(\bideal gas\b|\bboyle'?s law\b|\bcharles'?s? law\b|\bdew point\b|\brelative humidity\b|\brms velocity\b)/i },
  { subjectId: 'phy2', chapterNum: 1, pattern: /(\bentropy\b|\bcarnot\b|\bthermodynamic|\badiabatic\b|\bisothermal\b|\bheat engine\b)/i },
  { subjectId: 'phy2', chapterNum: 2, pattern: /(\bcoulomb'?s law\b|\bcapacitance\b|\bcapacitor\b|\bdielectric\b|\belectric dipole\b|\bgauss'?s? law\b)/i },
  { subjectId: 'phy2', chapterNum: 3, pattern: /(\bohm'?s law\b|\bkirchhoff\b|\bwheatstone\b|\bresistance\b|\belectric current\b|\bkilowatt-hour\b)/i },
  { subjectId: 'phy2', chapterNum: 4, pattern: /(\bmagnetic field\b|\blorentz force\b|\bbiot-savart\b|\bampere'?s law\b|\bhall effect\b)/i },
  { subjectId: 'phy2', chapterNum: 5, pattern: /(\bfaraday'?s law\b|\blenz'?s law\b|\btransformer\b|\bmagnetic flux\b|\bself.?inductance\b)/i },
  { subjectId: 'phy2', chapterNum: 6, pattern: /(\brefractive index\b|\bfocal length\b|\bconvex lens\b|\bconcave lens\b|\bprism\b|\bmagnification\b|\bmyopia\b)/i },
  { subjectId: 'phy2', chapterNum: 7, pattern: /(\byoung'?s double slit\b|\bdiffraction\b|\bpolarization\b|\binterference of light\b|\bhuygens\b)/i },
  { subjectId: 'phy2', chapterNum: 8, pattern: /(\bphotoelectric\b|\bcompton\b|\bde broglie\b|\bheisenberg\b|\bx-ray\b|\brelativity\b|\bblack body\b)/i },
  { subjectId: 'phy2', chapterNum: 9, pattern: /(\bhalf-life\b|\bradioactiv|\bnuclear fission\b|\bnuclear fusion\b|\bbinding energy\b|\bbohr model\b)/i },
  { subjectId: 'phy2', chapterNum: 10, pattern: /(\bsemiconductor\b|\bp-n junction\b|\btransistor\b|\brectifier\b|\blogic gate\b|\bdiode\b|\bboolean\b)/i },
  { subjectId: 'che1', chapterNum: 2, pattern: /(\bquantum number\b|\baufbau\b|\bpauli exclusion\b|\bhund'?s rule\b|\bsolubility product\b|\bflame test\b)/i },
  { subjectId: 'che1', chapterNum: 3, pattern: /(\bhybridization\b|\belectronegativ|\bionization energy\b|\bfajan\b|\bhydrogen bond\b|\bperiodic table\b)/i },
  { subjectId: 'che1', chapterNum: 4, pattern: /(\bbuffer solution\b|\ble chatelier\b|\barrhenius\b|\bactivation energy\b|\bequilibrium constant\b|\b(?:K_p|K_c)\b)/i },
  { subjectId: 'che2', chapterNum: 1, pattern: /(\bgreenhouse\b|\bacid rain\b|\bgraham'?s law\b|\bvan der waals\b|\b(?:BOD|COD|TDS)\b)/i },
  { subjectId: 'che2', chapterNum: 2, pattern: /(\balkane\b|\balkene\b|\balkyne\b|\bbenzene\b|\bphenol\b|\baldehyde\b|\bketone\b|\bcarboxylic\b|\biupac\b|\bisomer\b|\bSN[12]\b|\bmarkovnikov\b)/i },
  { subjectId: 'che2', chapterNum: 3, pattern: /(\bmolarity\b|\bmolality\b|\bnormality\b|\btitration\b|\boxidation number\b|\bppm\b|\bredox\b|\bbeer-lambert\b)/i },
  { subjectId: 'che2', chapterNum: 4, pattern: /(\bgalvanic\b|\bnernst\b|\belectrolysis\b|\belectrode potential\b|\bfuel cell\b)/i },
  { subjectId: 'ict', chapterNum: 3, pattern: /(\bhexadecimal\b|\boctal\b|\bbinary\b|\bde morgan\b|\bflip.?flop\b|\btruth table\b|\b2'?s complement\b)/i },
  { subjectId: 'ict', chapterNum: 4, pattern: /(\bhtml\b|\bhyperlink\b|\bweb\s*page\b|\bcss\b|\btable\s*tag\b)/i },
  { subjectId: 'ict', chapterNum: 5, pattern: /(\bc\s*programming\b|\balgorithm\b|\bflowchart\b|\bfor\s*loop\b|\bwhile\s*loop\b|\bprintf\b|\bscanf\b)/i },
  { subjectId: 'ict', chapterNum: 6, pattern: /(\bsql\b|\bprimary key\b|\bforeign key\b|\brdbms\b|\bdatabase\b|\bnormalization\b)/i },
];

function makeMatch(
  entry: SyllabusSubjectEntry,
  chapterNum: number,
  score: number,
  crossSubject: boolean
): SyllabusMatch {
  const chapterName = entry.ch[chapterNum - 1]?.name ?? '';
  return {
    subjectId: entry.id,
    subjectName: entry.name,
    paper: entry.paper,
    level: entry.level,
    chapterNum,
    chapterName,
    score,
    crossSubject,
  };
}

function scorePhrases(
  phrases: IndexedPhrase[],
  qLoose: string,
  qCompact: string,
  qTokens: string[],
  qTokenSet: Set<string>,
  preferredLevel: 'hsc' | 'ssc',
  crossSubject: boolean
): SyllabusMatch | null {
  let best: SyllabusMatch | null = null;
  const consider = (entry: SyllabusSubjectEntry, chapterNum: number, score: number) => {
    // Prefer matching level slightly
    const levelBoost = entry.level === preferredLevel ? 2 : 0;
    const total = score + levelBoost;
    if (!best || total > best.score) {
      best = makeMatch(entry, chapterNum, total, crossSubject);
    }
  };

  for (const p of phrases) {
    // Exact matches
    if (p.loose === qLoose || p.compact === qCompact) {
      const base = p.kind === 'chapter' ? 100 : p.kind === 'topic' ? 96 : 92;
      consider(p.entry, p.chapterNum, base);
      continue;
    }

    // Substring phrase match (require at least 5 chars to avoid accidental tiny hits)
    if (p.compact.length >= 5 && qCompact.includes(p.compact)) {
      const bonus = Math.min(20, Math.floor(p.compact.length * 1.2));
      const kindBonus = p.kind === 'chapter' ? 6 : p.kind === 'topic' ? 3 : 0;
      consider(p.entry, p.chapterNum, 68 + bonus + kindBonus);
      continue;
    }
    if (qCompact.length >= 5 && p.compact.includes(qCompact)) {
      const ratio = qCompact.length / p.compact.length;
      if (ratio >= 0.45) {
        const bonus = Math.min(18, Math.floor(ratio * 18));
        const kindBonus = p.kind === 'chapter' ? 6 : p.kind === 'topic' ? 3 : 0;
        consider(p.entry, p.chapterNum, 64 + bonus + kindBonus);
        continue;
      }
    }

    // Token overlap
    if (qTokens.length >= 2 && p.tokens.length >= 2) {
      let hits = 0;
      for (const t of p.tokens) {
        if (qTokenSet.has(t)) hits++;
      }
      if (hits >= 2) {
        const recall = hits / p.tokens.length;
        const precision = hits / qTokens.length;
        const f1 = (2 * recall * precision) / (recall + precision);
        if (f1 >= 0.45) {
          const kindBonus = p.kind === 'chapter' ? 6 : 0;
          consider(p.entry, p.chapterNum, Math.round(52 + f1 * 34 + kindBonus));
        }
      }
    }
  }

  return best;
}

const MATCH_CACHE = new Map<string, SyllabusMatch | null>();

/**
 * Resolves an unnumbered (or numbered) chapter/topic string against the 57 official
 * RESTART 27 syllabus subjects (`hsc-sci`, `hsc-extra`, `ssc-sci`).
 */
export function resolveSyllabusMatch(
  chapterRaw: unknown,
  subjectRaw?: string,
  levelRaw?: string
): SyllabusMatch | null {
  const raw = toAsciiDigits(String(chapterRaw ?? '')).trim();
  if (!raw) return null;

  const preferredLevel = normalizeLevelForSyllabus(levelRaw);
  const subjKey = String(subjectRaw ?? '').trim().toLowerCase();
  const cacheKey = `${preferredLevel}|${subjKey}|${raw}`;
  if (MATCH_CACHE.has(cacheKey)) {
    return MATCH_CACHE.get(cacheKey) ?? null;
  }

  const qLoose = normalizeBanglaLoose(raw);
  if (!qLoose || qLoose.length < 2 || GENERIC_SKIP_PHRASES.has(qLoose)) {
    MATCH_CACHE.set(cacheKey, null);
    return null;
  }

  const qCompact = compactKey(qLoose);
  const qTokens = tokenize(qLoose);
  const qTokenSet = new Set<string>(qTokens);
  const candidateIds = getCandidateSubjectIds(subjectRaw, levelRaw);
  const candidateSet = new Set<string>(candidateIds);

  let result: SyllabusMatch | null = null;

  // 1) Fast exact lookup in candidate subjects
  const exactHits = [
    ...(EXACT_LOOSE_INDEX.get(qLoose) ?? []),
    ...(EXACT_COMPACT_INDEX.get(qCompact) ?? []),
  ];
  if (exactHits.length > 0) {
    const sameSubj = exactHits.find(
      (h) => candidateSet.has(h.entry.id) && h.entry.level === preferredLevel
    ) ?? exactHits.find((h) => candidateSet.has(h.entry.id));
    if (sameSubj) {
      result = makeMatch(sameSubj.entry, sameSubj.chapterNum, 102, false);
    } else if (candidateIds.length === 0) {
      const lvlHit = exactHits.find((h) => h.entry.level === preferredLevel) ?? exactHits[0];
      result = makeMatch(lvlHit.entry, lvlHit.chapterNum, 98, true);
    }
  }

  // 2) Same-subject alias check
  if (!result && candidateIds.length > 0) {
    for (const alias of SYLLABUS_ALIASES) {
      if (!candidateSet.has(alias.subjectId)) continue;
      if (alias.pattern.test(raw)) {
        const entry = SUBJECT_MAP.get(alias.subjectId);
        if (entry) {
          result = makeMatch(entry, alias.chapterNum, 94, false);
          break;
        }
      }
    }
  }

  // 3) Same-subject phrase & token scoring
  if (!result && candidateIds.length > 0) {
    const candPhrases: IndexedPhrase[] = [];
    for (const id of candidateIds) {
      const list = PHRASES_BY_SUBJECT.get(id);
      if (list) candPhrases.push(...list);
    }
    const candMatch = scorePhrases(
      candPhrases,
      qLoose,
      qCompact,
      qTokens,
      qTokenSet,
      preferredLevel,
      false
    );
    if (candMatch && candMatch.score >= 54) {
      result = candMatch;
    }
  }

  // 4) Cross-subject exact match (recovers mis-tagged Arts/Commerce/SSC/Bangla items & GK!)
  if (!result && exactHits.length > 0) {
    const bestExact =
      exactHits.find((h) => h.entry.level === preferredLevel && h.kind === 'chapter') ??
      exactHits.find((h) => h.entry.level === preferredLevel) ??
      exactHits[0];
    if (bestExact && bestExact.compact.length >= 4) {
      result = makeMatch(bestExact.entry, bestExact.chapterNum, 92, true);
    }
  }

  // 5) Cross-subject alias match
  if (!result) {
    for (const alias of SYLLABUS_ALIASES) {
      if (alias.pattern.test(raw)) {
        const entry = SUBJECT_MAP.get(alias.subjectId);
        if (entry) {
          result = makeMatch(entry, alias.chapterNum, 84, !candidateSet.has(entry.id));
          break;
        }
      }
    }
  }

  // 6) Cross-subject phrase scoring (higher threshold for precision)
  if (!result && qCompact.length >= 5) {
    const globalMatch = scorePhrases(
      ALL_PHRASES,
      qLoose,
      qCompact,
      qTokens,
      qTokenSet,
      preferredLevel,
      true
    );
    if (globalMatch && globalMatch.score >= 74) {
      result = globalMatch;
    }
  }

  // Keep cache bounded
  if (MATCH_CACHE.size > 40000) MATCH_CACHE.clear();
  MATCH_CACHE.set(cacheKey, result);
  return result;
}

/**
 * Returns the official RESTART 27 chapter title(s) for a given subject and parent chapter number.
 * Combines 1st/2nd paper names when the BoardBank subject spans both papers (e.g. "Physics").
 */
export function getOfficialChapterNames(
  subjectRaw: string | undefined,
  chapterNum: number,
  levelRaw?: string
): string[] {
  if (!subjectRaw || chapterNum < 1) return [];
  const ids = getCandidateSubjectIds(subjectRaw, levelRaw);
  const names: string[] = [];
  for (const id of ids) {
    const entry = SUBJECT_MAP.get(id);
    const ch = entry?.ch[chapterNum - 1];
    if (ch?.name) {
      const tag = ids.length > 1 && entry?.paper ? `${entry.paper}: ${ch.name}` : ch.name;
      if (!names.includes(tag)) names.push(tag);
    }
  }
  return names;
}

/**
 * Classifies a question into its official RESTART 27 subject + chapter using:
 * 1) the chapter/topic tag first, then
 * 2) questionText + options fallback whenever chapter is empty, generic
 *    (e.g. "সাধারণ বিজ্ঞান", "১ম", "২য়", "ব্যকরণ অংশ"), or unmatched.
 */
export function resolveQuestionSyllabus(
  questionText: unknown,
  options: unknown,
  chapterRaw: unknown,
  subjectRaw?: string,
  levelRaw?: string
): SyllabusMatch | null {
  const chMatch = resolveSyllabusMatch(chapterRaw, subjectRaw, levelRaw);
  if (chMatch) return chMatch;

  const qStr = toAsciiDigits(String(questionText ?? '')).trim();
  const optStr = Array.isArray(options)
    ? options.slice(0, 4).map((o) => String(o ?? '')).join(' ')
    : '';
  const combined = `${qStr} ${optStr}`.trim();
  if (combined.length < 4) return null;

  const candidateIds = getCandidateSubjectIds(subjectRaw, levelRaw);
  const candidateSet = new Set<string>(candidateIds);

  // 1) High-precision same-subject alias scan on question text
  if (candidateIds.length > 0) {
    for (const alias of SYLLABUS_ALIASES) {
      if (!candidateSet.has(alias.subjectId)) continue;
      if (alias.pattern.test(combined)) {
        const entry = SUBJECT_MAP.get(alias.subjectId);
        if (entry) return makeMatch(entry, alias.chapterNum, 82, false);
      }
    }
  }

  // 2) Cross-subject high-precision alias scan on question text
  for (const alias of SYLLABUS_ALIASES) {
    if (alias.pattern.test(combined)) {
      const entry = SUBJECT_MAP.get(alias.subjectId);
      if (entry) return makeMatch(entry, alias.chapterNum, 74, !candidateSet.has(entry.id));
    }
  }

  // 3) Token/phrase scan on question text for candidate subjects (only when strong match)
  const qLoose = normalizeBanglaLoose(combined);
  if (qLoose.length < 6) return null;
  const qCompact = compactKey(qLoose);
  const qTokens = tokenize(qLoose);
  const qTokenSet = new Set<string>(qTokens);
  const preferredLevel = normalizeLevelForSyllabus(levelRaw);

  if (candidateIds.length > 0) {
    const candPhrases: IndexedPhrase[] = [];
    for (const id of candidateIds) {
      const list = PHRASES_BY_SUBJECT.get(id);
      if (list) candPhrases.push(...list);
    }
    const candMatch = scorePhrases(
      candPhrases,
      qLoose,
      qCompact,
      qTokens,
      qTokenSet,
      preferredLevel,
      false
    );
    if (candMatch && candMatch.score >= 68) return candMatch;
  }

  return null;
}

/**
 * Structured auto-chapters for General Knowledge (gk), which has no chapter list
 * in the academic 57-subject syllabus. Keeps every GK question cleanly grouped.
 */
export const GK_AUTO_CHAPTER_NAMES: Record<number, string> = {
  1: 'বাংলাদেশ বিষয়াবলি ও ইতিহাস',
  2: 'আন্তর্জাতিক বিষয়াবলি ও সংস্থা',
  3: 'ভূগোল, পরিবেশ ও দুর্যোগ',
  4: 'অর্থনীতি ও উন্নয়ন',
  5: 'সাধারণ বিজ্ঞান ও স্বাস্থ্য',
  6: 'তথ্যপ্রযুক্তি ও কম্পিউটার',
  7: 'বাংলা ও বিশ্ব সাহিত্য-সংস্কৃতি',
  8: 'খেলাধুলা ও সাম্প্রতিক বিষয়াবলি',
};

const GK_AUTO_RULES: Array<{ chapterNum: number; pattern: RegExp }> = [
  { chapterNum: 1, pattern: /(বাংলাদেশ|বাংলাদেশে|বাংলাদেশের|বঙ্গবন্ধু|শেখ\s*মুজিব|মুক্তিযুদ্ধ|স্বাধীনতা|১৯৫২|১৯৭১|১৯৬৯|১৯৭০|১৯৪৭|সংবিধান|সংসদ|প্রধানমন্ত্রী|রাষ্ট্রপতি|ঢাকা|চট্টগ্রাম|রাজশাহী|সিলেট|খুলনা|বরিশাল|রংপুর|ময়মনসিংহ|ময়মনসিংহ|পদ্মা|মেঘনা|যমুনা|সুন্দরবন|জাতীয়|জাতীয়|জেলা|বিভাগ|উপজেলা|শহীদ|বীরশ্রেষ্ঠ|বীর\s*শ্রেষ্ঠ|প্রত্যাবর্তন|ভাষা\s*আন্দোলন|মন্ত্রণালয়)/i },
  { chapterNum: 2, pattern: /(জাতিসংঘ|বিশ্ব\s*স্বাস্থ্য|কোভিড|মহামারি|মহামারী|বিশ্বব্যাংক|আইএমএফ|ইউনেস্কো|ইউনিসেফ|ন্যাটো|সার্ক|আসিয়ান|আসিয়ান|ওআইসি|কমনওয়েলথ|জি.?২০|জি.?৭|রাজধানী|মুদ্রা|সদর\s*দপ্তর|সদর\s*দফতর|সম্মেলন|চুক্তি|সংস্থা|আন্তর্জাতিক|বিশ্বযুদ্ধ|মহাদেশ|\bWHO\b|\bUN\b|\bUNESCO\b|\bUNICEF\b|\bNATO\b|\bIMF\b|\bSAARC\b|\bOIC\b|\bBRICS\b|\bASEAN\b)/i },
  { chapterNum: 8, pattern: /(ক্রিকেট|ফুটবল|অলিম্পিক|ফিফা|বিশ্বকাপ|আইসিসি|ব্যাডমিন্টন|টেনিস|হকি|কাবাডি|গোল|মেডেল|স্বর্ণপদক|চ্যাম্পিয়ন|চ্যাম্পিয়ন|রানার্সআপ|টুর্নামেন্ট|খেলোয়াড়|খেলোয়াড়|সাম্প্রতিক|\bFIFA\b|\bICC\b|\bODI\b|\bT20\b)/i },
  { chapterNum: 7, pattern: /(উপন্যাস|কবিতা|কাব্য|নাটক|ছোটগল্প|রবীন্দ্রনাথ|নজরুল|সুকান্ত|শরৎচন্দ্র|বঙ্কিম|জীবনানন্দ|জসীমউদ্দীন|মাইকেল|কবি|লেখক|সাহিত্য|নোবেল|পুরস্কার|চলচ্চিত্র|চিত্রকলা|সংস্কৃতি|ভাস্কর্য|সংগীত|একাডেমি|গ্রন্থ|প্রবন্ধ|রচনা|অনুবাদ)/i },
  { chapterNum: 6, pattern: /(কম্পিউটার|ইন্টারনেট|সফটওয়্যার|সফটওয়্যার|হার্ডওয়্যার|হার্ডওয়্যার|ইমেইল|ই-মেইল|ওয়েবসাইট|ওয়েবসাইট|ভাইরাস|ডাটাবেস|ডেটাবেস|প্রোগ্রামিং|কৃত্রিম\s*বুদ্ধিমত্তা|রোবট|সার্ভার|ব্রাউজার|অপারেটিং\s*সিস্টেম|মাইক্রোসফট|গুগল|ফেসবুক|ডিজিটাল|সিম|মোবাইল|স্যাটেলাইট)/i },
  { chapterNum: 5, pattern: /(আল্ট্রাসোনোগ্রাফি|আল্ট্রাসনোগ্রাফি|ভিটামিন|রোগ|টিকা|রক্ত|হৃৎপিণ্ড|হৃদপিণ্ড|হরমোন|প্রোটিন|কার্বোহাইড্রেট|ফুসফুস|বৃক্ক|কিডনি|মস্তিষ্ক|চোখ|কান|অক্সিজেন|নাইট্রোজেন|কার্বন|হাইড্রোজেন|অণু|পরমাণু|আলো|শব্দ|বিদ্যুৎ|চুম্বক|তাপ|বল|শক্তি|কোষ|উদ্ভিদ|প্রাণী|ব্যাকটেরিয়া|ভাইরাস|ডাক্তার|চিকিৎসা|স্বাস্থ্য|সাধারণ\s*বিজ্ঞান|পানি|এসিড|ক্ষার|লবণ)/i },
  { chapterNum: 3, pattern: /(ভূমিকম্প|জলবায়ু|জলবায়ু|আবহাওয়া|আবহাওয়া|সমুদ্র|মহাসাগর|প্রণালী|প্রণালি|অক্ষাংশ|দ্রাঘিমা|বায়ুমণ্ডল|বায়ুমণ্ডল|বনভূমি|মরুভূমি|আগ্নেয়গিরি|পর্বত|নদী|দ্বীপ|বদ্বীপ|সৌরজগৎ|গ্রহ|নক্ষত্র|সূর্য|চাঁদ|দুর্যোগ|ঘূর্ণিঝড়|বন্যা|ভূগোল|পরিবেশ|ওজোন|গ্রিনহাউস)/i },
  { chapterNum: 4, pattern: /(বাজেট|ব্যাংক|মুদ্রাস্ফীতি|জিডিপি|রাজস্ব|বাণিজ্য|আমদানি|রপ্তানি|কৃষি|শিল্প|জীবনযাত্রার\s*মান|দারিদ্র্য|অর্থনীতি|অর্থনৈতিক|আয়|আয়|কর|শুল্ক|শেয়ার|শেয়ার|মুদ্রা|উন্নয়ন|উন্নয়ন|জনসংখ্যা|আদমশুমারি|মাথাপিছু|\bGDP\b|\bGNP\b|\bVAT\b)/i },
];

export function classifyGkAutoChapter(
  questionText: string,
  options: string[],
  rawChapter: string
): { chapterNum: number; chapterName: string } | null {
  const hay = `${rawChapter} ${questionText} ${options.slice(0, 4).join(' ')}`.trim();
  if (hay.length < 3) return null;
  for (const rule of GK_AUTO_RULES) {
    if (rule.pattern.test(hay)) {
      return {
        chapterNum: rule.chapterNum,
        chapterName: GK_AUTO_CHAPTER_NAMES[rule.chapterNum] ?? '',
      };
    }
  }
  return null;
}

