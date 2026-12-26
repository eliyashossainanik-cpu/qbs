import type { BatchLevel, Department, ExamCategory, QuestionItem } from '../src/types/question.ts';

const BANGLA_DIGIT_MAP: Record<string, string> = {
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

function asciiYearDigits(val: unknown): string {
  return String(val ?? '').replace(/[০-৯]/g, (d) => BANGLA_DIGIT_MAP[d] ?? d);
}

export function normalizeExamYear(rawYear: unknown, fallbackText = ''): number {
  const combinedFallback = asciiYearDigits(fallbackText);
  const fallbackFullMatch = combinedFallback.match(/\b(199\d|20[0-2]\d)\b/);
  const shortMatch = combinedFallback.match(
    /(?:'|’|\b(?:BUET|CKRUET|CUET|KUET|RUET|IUT|BUTEX|MIST|MAT|DAT|DU|RU|CU|JU|DB|RB|CB|CtgB|SB|JB|BB|DinB|MSB|MB)[-\s]*)(0\d|1\d|2[0-6])(?:\s*[-–/]\s*\d{2})?\b/i
  );

  const num = Number(rawYear);
  if (Number.isInteger(num) && num >= 1995 && num <= 2027) {
    // If existing year was default fallback 2024 but board/chapter explicitly names a specific year/session, trust the tag
    if (num === 2024) {
      if (fallbackFullMatch) return Number(fallbackFullMatch[1]);
      if (shortMatch) return 2000 + Number(shortMatch[1]);
    }
    return num;
  }

  const rawFullMatch = asciiYearDigits(rawYear).match(/\b(199\d|20[0-2]\d)\b/);
  if (rawFullMatch) return Number(rawFullMatch[1]);
  if (fallbackFullMatch) return Number(fallbackFullMatch[1]);
  if (shortMatch) return 2000 + Number(shortMatch[1]);

  if (rawYear === 0 || rawYear === '0' || /bangla-mmlu|chorcha archive/i.test(fallbackText)) {
    return 0;
  }

  return 2024;
}

export function normalizeSubjectName(
  rawSubject: string,
  level: ExamCategory,
  questionText = ''
): string {
  const s = rawSubject.normalize('NFC').replace(/\s+/g, ' ').trim();
  const lower = s.toLowerCase();

  // Explicit mixed/noisy placeholders MUST fall through to content classification
  const isNoisy =
    !s ||
    lower === 'general' ||
    lower === 'all subjects' ||
    lower.includes('&') && lower.includes(',') ||
    lower === 'biology & medical science' ||
    lower === 'biology, chemistry & physics' ||
    lower === 'bangla, english, science & gk' ||
    lower.includes('assistant programmer') ||
    lower.includes('question bank');

  if (!isNoisy) {
    // Standardize Physics variants
    if (
      lower.includes('physics 1st') ||
      lower.includes('physics-1st') ||
      lower.includes('পদার্থবিজ্ঞান ১ম') ||
      lower.includes('পদার্থ বিজ্ঞান ১ম')
    ) {
      return 'Physics 1st Paper (পদার্থবিজ্ঞান ১ম)';
    }
    if (
      lower.includes('physics 2nd') ||
      lower.includes('physics-2nd') ||
      lower.includes('পদার্থবিজ্ঞান ২য়') ||
      lower.includes('পদার্থ বিজ্ঞান ২য়') ||
      lower.includes('পদার্থবিজ্ঞান ২য়')
    ) {
      return 'Physics 2nd Paper (পদার্থবিজ্ঞান ২য়)';
    }
    if (
      lower === 'physics' ||
      lower.includes('পদার্থবিদ্যা') ||
      lower.includes('পদার্থবিজ্ঞান') ||
      lower.includes('পদার্থ বিজ্ঞান')
    ) {
      return 'Physics (পদার্থবিজ্ঞান)';
    }

    // Standardize Chemistry variants
    if (
      lower.includes('chemistry 1st') ||
      lower.includes('chemistry-1st') ||
      lower.includes('রসায়ন ১ম') ||
      lower.includes('রসায়ন ১ম')
    ) {
      return 'Chemistry 1st Paper (রসায়ন ১ম)';
    }
    if (
      lower.includes('chemistry 2nd') ||
      lower.includes('chemistry-2nd') ||
      lower.includes('রসায়ন ২য়') ||
      lower.includes('রসায়ন ২য়') ||
      lower.includes('রসায়ন ২য়')
    ) {
      return 'Chemistry 2nd Paper (রসায়ন ২য়)';
    }
    if (lower === 'chemistry' || lower.includes('রসায়ন') || lower.includes('রসায়ন')) {
      return 'Chemistry (রসায়ন)';
    }

    // Standardize Biology variants
    if (
      lower.includes('biology 1st') ||
      lower.includes('biology-1st') ||
      lower.includes('উদ্ভিদবিজ্ঞান') ||
      lower.includes('botany')
    ) {
      return 'Biology 1st Paper (উদ্ভিদবিজ্ঞান)';
    }
    if (
      lower.includes('biology 2nd') ||
      lower.includes('biology-2nd') ||
      lower.includes('প্রাণিবিজ্ঞান') ||
      lower.includes('zoology')
    ) {
      return 'Biology 2nd Paper (প্রাণিবিজ্ঞান)';
    }
    if (lower.includes('biology') || lower.includes('জীববিজ্ঞান')) {
      return 'Biology (জীববিজ্ঞান)';
    }

    // Standardize Math variants
    if (
      lower.includes('higher math 1st') ||
      lower.includes('higher maths 1st') ||
      lower.includes('higher-math-1st') ||
      lower.includes('উচ্চতর গণিত ১ম')
    ) {
      return 'Higher Math 1st Paper (উচ্চতর গণিত ১ম)';
    }
    if (
      lower.includes('higher math 2nd') ||
      lower.includes('higher maths 2nd') ||
      lower.includes('higher-math-2nd') ||
      lower.includes('উচ্চতর গণিত ২য়') ||
      lower.includes('উচ্চতর গণিত ২য়')
    ) {
      return 'Higher Math 2nd Paper (উচ্চতর গণিত ২য়)';
    }
    if (lower.includes('higher math') || lower.includes('higher-math') || lower.includes('উচ্চতর গণিত')) {
      return 'Higher Math (উচ্চতর গণিত)';
    }
    if (lower.includes('general math') || lower.includes('সাধারণ গণিত') || lower === 'mathematics' || lower === 'গণিত') {
      return 'General Math (সাধারণ গণিত)';
    }

    // Standardize ICT, Bangla, English
    if (lower === 'ict' || lower.includes('তথ্য ও যোগাযোগ প্রযুক্তি') || lower.includes('তথ্য ও যোগাযোগ')) {
      return 'ICT (তথ্য ও যোগাযোগ প্রযুক্তি)';
    }
    if (lower.includes('bangla 1st') || lower.includes('বাংলা ১ম')) {
      return 'Bangla 1st Paper (বাংলা ১ম পত্র)';
    }
    if (lower.includes('bangla 2nd') || lower.includes('বাংলা ২য়') || lower.includes('বাংলা ২য়')) {
      return 'Bangla 2nd Paper (বাংলা ২য় পত্র)';
    }
    if (lower === 'bangla' || lower === 'বাংলা' || lower.includes('বাংলা ভাষা')) {
      return 'Bangla (বাংলা)';
    }
    if (lower.includes('english 1st') || lower.includes('ইংরেজি ১ম')) {
      return 'English 1st Paper';
    }
    if (lower.includes('english 2nd') || lower.includes('ইংরেজি ২য়') || lower.includes('ইংরেজি ২য়')) {
      return 'English 2nd Paper';
    }
    if (lower === 'english' || lower.includes('english') || lower.includes('ইংরেজি')) {
      return 'English';
    }

    // Standardize Commerce subjects
    if (lower.includes('accounting 1st') || lower.includes('হিসাববিজ্ঞান ১ম')) {
      return 'Accounting 1st Paper (হিসাববিজ্ঞান ১ম)';
    }
    if (lower.includes('accounting 2nd') || lower.includes('হিসাববিজ্ঞান ২য়') || lower.includes('হিসাববিজ্ঞান ২য়')) {
      return 'Accounting 2nd Paper (হিসাববিজ্ঞান ২য়)';
    }
    if (lower.includes('accounting') || lower.includes('হিসাববিজ্ঞান')) {
      return 'Accounting (হিসাববিজ্ঞান)';
    }
    if (lower.includes('finance') || lower.includes('ফিন্যান্স') || lower.includes('ব্যাংকিং')) {
      return 'Finance & Banking (ফিন্যান্স ও ব্যাংকিং)';
    }
    if (lower.includes('business') || lower.includes('ব্যবসায়') || lower.includes('ব্যবসায়') || lower.includes('management')) {
      return 'Business Organization & Management (ব্যবসায় সংগঠন)';
    }

    // Standardize Arts / Humanities subjects
    if (lower.includes('economics 2nd') || lower.includes('অর্থনীতি ২য়') || lower.includes('অর্থনীতি দ্বিতীয়')) {
      return 'Economics 2nd Paper (অর্থনীতি ২য়)';
    }
    if (lower.includes('economics') || lower.includes('অর্থনীতি')) {
      return 'Economics (অর্থনীতি)';
    }
    if (lower.includes('civics') || lower.includes('পৌরনীতি')) {
      return 'Civics & Good Governance (পৌরনীতি ও সুশাসন)';
    }
    if (lower.includes('geography') || lower.includes('ভূগোল')) {
      return 'Geography (ভূগোল)';
    }
    if (lower.includes('history') || lower.includes('ইতিহাস')) {
      return 'History (ইতিহাস)';
    }
    if (
      lower.includes('bgs') ||
      lower.includes('global studies') ||
      lower.includes('বাংলাদেশ ও বিশ্বপরিচয়') ||
      lower.includes('বাংলাদেশ ও বিশ্বপরিচয়') ||
      lower.includes('বাওবি')
    ) {
      return 'Bangladesh & Global Studies (বাওবি)';
    }
    if (lower.includes('general science') || lower.includes('সাধারণ বিজ্ঞান')) {
      return 'General Science (সাধারণ বিজ্ঞান)';
    }
    if (lower.includes('religion') || lower.includes('ইসলাম') || lower.includes('ধর্ম')) {
      return 'Religion & Moral Studies (ধর্ম ও নৈতিক শিক্ষা)';
    }
    if (
      lower.includes('সাধারণ জ্ঞান') ||
      lower.includes('general knowledge') ||
      lower.includes('general-knowledge') ||
      lower.includes('bangladesh-affairs') ||
      lower === 'gk'
    ) {
      return 'General Knowledge (সাধারণ জ্ঞান)';
    }
    return s;
  }

  // Infer subject from question + options + explanation when upstream tag is missing / mixed
  const q = questionText.normalize('NFC').toLowerCase();

  const isPhysics =
    /(ভেক্টর|স্কেলার|ত্বরণ|বেগ|ভরবেগ|গতিসূত্র|নিউটন|তরঙ্গ|তরঙ্গদৈর্ঘ্য|বোরের|কোয়ান্টাম|কোয়ান্টাম|তড়িৎ|তড়িৎ|চৌম্বক|আলোক|প্রতিসরণ|প্রতিফলন|ব্যতিচার|অপবর্তন|এন্ট্রপি|(?<![\u0980-\u09FF])রোধ(?:ের|কে|ে|গুলো)?(?![\u0980-\u09FF])|তুল্য রোধ|আপেক্ষিক রোধ|ভোল্ট|অ্যাম্পিয়ার|অ্যাম্পিয়ার|ওহম|জুল|কিলোওয়াট|কিলোওয়াট|গতিশক্তি|বিভব শক্তি|ফোটন|তাপগতি|পর্যায়কাল|পর্যায়কাল|কম্পাঙ্ক|অভিকর্ষ|মহাকর্ষ|প্লবতা|সান্দ্রতা|পৃষ্ঠটান|ডায়োড|ডায়োড|ট্রানজিস্টর|অর্ধায়ু|অর্ধায়ু|নিউক্লীয়|নিউক্লিয়ার|প্রিজম|লেন্স|ঘর্ষণ|টর্ক|জড়তার ভ্রামক|কৌণিক ভরবেগ|তাপমাত্রা|ক্যালরি|কুলম্ব|ধারকত্ব|আপেক্ষিক তাপ|ক্ষমতা|কার্য|কাজ ও শক্তি|বলবিদ্যা|অভিকেন্দ্র|স্থিতিস্থাপক|ইয়াং|পয়সনের|গ্যাসের গতিতত্ত্ব|চাপ ও আয়তন|মুক্তিবেগ|কৃত্রিম উপগ্রহ|সরল দোলক|শব্দ তরঙ্গ|ডপলার|অর্ধপরিবাহী|রেকটিফায়ার|মাত্রা ও একক|\b(?:capacitance|inductance|resistance|alternating current|voltage|emf|ammeter|voltmeter|gravitational|acceleration due to gravity|velocity|momentum|torque|angular momentum|entropy|internal energy|thermodynamic|wavelength|diffraction|refraction|reflection|interference|photon|quantum|half-life|transistor|diode|prism|focal length|electric field|magnetic field|solenoid|ohm|joule|watt|coulomb|newton|dimensions of)\b)/i.test(
      q
    );
  const isChemistry =
    /(মোল|মোলারিটি|বিক্রিয়া|বিক্রিয়া|যোজ্যতা|পর্যায় সারণি|পর্যায় সারণি|জারণ|বিজারণ|অ্যালকেন|অ্যালকিন|অ্যালকাইন|অ্যালকোহল|অ্যালডিহাইড|কিটোন|কার্বক্সিলিক|বেনজিন|হাইড্রোকার্বন|ব্রনস্টেড|অম্ল|অ্যাসিড|এসিড|ক্ষার|ইলেকট্রন|পরমাণু|পারমাণবিক|আইসোটোপ|ক্যাথোড|অ্যানোড|তড়িৎদ্বার|তড়িৎদ্বার|দ্রবণ|দ্রাব্যতা|সমযোজী|আয়নিক|আয়নিক|হাইব্রিডাইজেশন|সংকরণ|বাফার|এনথালপি|পলিমার|ফ্যারাডে|অক্সিডেশন|রিডাকশন|জৈব যৌগ|ইথানল|মিথেন|তড়িৎবিশ্লেষণ|রাসায়নিক সাম্যাবস্থা|মোলার|লিমিটিং বিক্রিয়ক|অরবিটাল|পাউলি|হুন্ড|নাইট্রিক|সালফিউরিক|হ্যালোজেন|cuso4|h2so4|hcl|naoh|hno3|kmno4|k2cr2o7|nh3|ch4|co2|\b(?:ph|poh|kp|kc|molarity|molality|enthalpy|hybridization|oxidation|reduction|alkane|alkene|alkyne|benzene|hydrocarbon|isotope|electrode|cathode|anode|electrolyte|valence|orbital|buffer solution|ideal gas)\b)/i.test(
      q
    );
  const isBiology =
    /(মস্তিষ্ক|রক্ত|হৃৎপিণ্ড|হৃদপিন্ড|অস্থি|কশেরুকা|করোটিকা|বৃক্ক|নেফ্রন|কোষ|মাইটোসিস|মিয়োসিস|মিয়োসিস|ক্লোরোপ্লাস্ট|মাইটোকন্ড্রিয়া|মাইটোকন্ড্রিয়া|রাইবোজোম|লাইসোজোম|শালোকসংশ্লেষণ|সালোকসংশ্লেষণ|ক্রেবস চক্র|গ্লাইকোলাইসিস|ডিএনএ|আরএনএ|\b(?:dna|rna|photosynthesis|mitosis|meiosis|enzyme|hormone|chromosome|hemoglobin|chloroplast|mitochondria|ribosome|nephron|neuron|xylem|phloem|respiration|osmosis|transpiration|glycolysis|krebs cycle|insulin|thyroid|pituitary)\b|এনজাইম|হরমোন|ইনসুলিন|গ্লুকাগন|থাইরয়েড|থাইরয়েড|পিটুইটারি|হাইপোথ্যালামাস|স্নায়ু|স্নায়ু|ফুসফুস|প্লিওরা|পেরিকার্ডিয়াম|পেরিকার্ডিয়াম|যকৃত|লিভার|অগ্ন্যাশয়|অগ্ন্যাশয়|ভিটামিন|উদ্ভিদ|প্রাণী|শ্রেণিবিন্যাস|হিমোগ্লোবিন|লিউকোসাইট|অণুচক্রিকা|দাঁতের সংকেত|ভাইরাস|ব্যাকটেরিয়া|ব্যাকটেরিয়া|ছত্রাক|শৈবাল|ম্যালেরিয়া|হাইড্রা|ঘাসফড়িং|ঘাসফড়িং|রুই মাছ|জিন|ক্রোমোজোম|প্রস্বেদন|অভিস্রবণ|জাইলেম|ফ্লোয়েম|পরাগায়ন|হেপাটাইটিস|অ্যান্টিবডি|পিত্তরস|শ্বসন|ওমাটিডিয়া|প্লাজমিড|নগ্নবীজী|আবৃতবীজী)/i.test(
      q
    );
  const isMath =
    /(ম্যাট্রিক্স|নির্ণায়ক|নির্ণায়ক|সমাকলন|অন্তরীকরণ|ত্রিকোণমিতি|সমাধান কর|বৃত্তের সমীকরণ|সরলরেখা|পরাবৃত্ত|উপবৃত্ত|অধিবৃত্ত|জটিল সংখ্যা|বিন্যাস|সমাবেশ|সম্ভাব্যতা|রেখা দুইটি|লম্ব হলে|বহুপদী|ফাংশন|ডোমেন|রেঞ্জ|লগারিদম|সূচক|সমান্তর ধারা|গুণোত্তর ধারা|দ্বিপদী বিস্তৃতি|\b(?:sin|cos|tan|cot|sec|cosec|log|ln|integral|derivative|differential|matrix|determinant|parabola|ellipse|hyperbola|permutation|combination|probability|trigonometry|complex number|quadratic|polynomial|eigenvalue|eigenvector|limit)\b|dy\/dx)/i.test(
      q
    );
  const isIct =
    /(প্রোগ্রামিং|সি ভাষা|অক্টাল|বাইনারি|হেক্সাডেসিমাল|লজিক গেট|এইচটিএমএল|ডাটাবেস|ইন্টারনেট|ওয়েবপেজ|ওয়েবপেজ|টপোলজি|ব্যান্ডউইথ|রাউটার|মডেম|অ্যালগরিদম|ফ্লোচার্ট|তারহীন নেটওয়ার্ক|নেটওয়ার্কিং|কম্পিউটার নেটওয়ার্ক|বুলিয়ান|বুলিয়ান|\b(?:wlan|wpan|wwan|man|lan|wan|html|sql|cpu|ram|rom|tcp|http|octal|binary|hexadecimal|boolean|logic gate|flowchart|algorithm)\b)/i.test(
      q
    );
  const isEnglish =
    /\b(synonym|antonym|indirect speech|narration|passive|preposition|idiom|phrase|correct sentence|spelling|fill in the blank|verb|noun|adjective|adverb|pronoun|conjunction|clause|proverb|tense)\b/i.test(
      q
    );
  const isBangla =
    /(উপসর্গ|সমাস|সন্ধি|কারক|বিভক্তি|বাগধারা|ধ্বনি|বর্ণ|বানান|কোন ধরনের বাক্য|বাচ্য|প্রত্যয়|প্রত্যয়|তৎসম|তদ্ভব|সমার্থক শব্দ|বিপরীত শব্দ)/i.test(
      q
    );
  const isGk =
    /(মুক্তিযুদ্ধ|বঙ্গবন্ধু|ভাষা আন্দোলন|সংবিধান|বাংলাদেশের রাজধানী|জাতিসংঘ|সার্ক|নোবেল পুরস্কার|সেক্টর|পদ্মা সেতু|মেট্রোরেল|জাতীয় সংসদ|জাতীয় সংসদ|বিশ্বকাপ|অলিম্পিক)/i.test(
      q
    );

  if (level === 'Medical') {
    if (isEnglish) return 'English';
    if (isGk) return 'General Knowledge (সাধারণ জ্ঞান)';
    if (isBiology) return 'Biology (জীববিজ্ঞান)';
    if (isChemistry) return 'Chemistry (রসায়ন)';
    if (isPhysics) return 'Physics (পদার্থবিজ্ঞান)';
    // English-only medical questions often lack Bangla stems
    if (/^[a-z0-9\s.,;:'"?!\-()/%+=]+$/i.test(q.slice(0, 80))) {
      return 'English';
    }
    return 'General Knowledge (সাধারণ জ্ঞান)';
  }

  if (isPhysics) return 'Physics (পদার্থবিজ্ঞান)';
  if (isChemistry) return 'Chemistry (রসায়ন)';
  if (isBiology) return 'Biology (জীববিজ্ঞান)';
  if (isMath) return 'Higher Math (উচ্চতর গণিত)';
  if (isIct) return 'ICT (তথ্য ও যোগাযোগ প্রযুক্তি)';
  if (/(জাবেদা|খতিয়ান|খতিয়ান|রেওয়ামিল|নগদান বই|হিসাববিজ্ঞান|মালিকানা স্বত্ব|শেয়ার|শেয়ার|ঋণপত্র)/i.test(q)) {
    return 'Accounting (হিসাববিজ্ঞান)';
  }
  if (/(চাহিদা|যোগান|জিডিপি|মুদ্রাস্ফীতি|ব্যাংকিং|সুদের হার|বাজেট)/i.test(q)) {
    return 'Economics (অর্থনীতি)';
  }
  if (isBangla) return 'Bangla (বাংলা)';
  if (isEnglish) return 'English';
  if (isGk) return 'General Knowledge (সাধারণ জ্ঞান)';
  return 'General Knowledge (সাধারণ জ্ঞান)';
}

export function inferBatch(level: ExamCategory): BatchLevel {
  return level === 'SSC' ? 'SSC' : 'HSC';
}

export function inferDepartment(
  subject: string,
  level: ExamCategory,
  board = ''
): Department {
  const s = subject.toLowerCase();
  const b = board.toLowerCase();

  // Medical & Engineering admission exams are strictly Science-group tracks (even their GK & English sections)
  if (level === 'Medical' || level === 'Engineering') {
    return 'Science';
  }

  // Commerce subjects & units
  if (
    s.includes('accounting') ||
    s.includes('হিসাববিজ্ঞান') ||
    s.includes('finance') ||
    s.includes('ফিন্যান্স') ||
    s.includes('ব্যাংকিং') ||
    s.includes('বিমা') ||
    s.includes('উৎপাদন ব্যবস্থাপনা') ||
    s.includes('বিপণন') ||
    s.includes('marketing') ||
    s.includes('business') ||
    s.includes('ব্যবসায়') ||
    s.includes('ব্যবসায়') ||
    s.includes('management') ||
    b.includes('ga unit') ||
    b.includes('business') ||
    b.includes('c unit')
  ) {
    return 'Commerce';
  }

  // Arts / Humanities subjects & units
  if (
    s.includes('economics') ||
    s.includes('অর্থনীতি') ||
    s.includes('civics') ||
    s.includes('পৌরনীতি') ||
    s.includes('geography') ||
    s.includes('ভূগোল') ||
    s.includes('history') ||
    s.includes('ইতিহাস') ||
    s.includes('sociology') ||
    s.includes('সমাজবিজ্ঞান') ||
    s.includes('সমাজকর্ম') ||
    s.includes('social work') ||
    s.includes('logic') ||
    s.includes('যুক্তিবিদ্যা') ||
    s.includes('psychology') ||
    s.includes('মনোবিজ্ঞান') ||
    s.includes('agriculture') ||
    s.includes('কৃষিশিক্ষা') ||
    s.includes('home science') ||
    s.includes('গার্হস্থ্য') ||
    s.includes('statistics') ||
    s.includes('পরিসংখ্যান') ||
    s.includes('ইসলাম শিক্ষা') ||
    s.includes('global studies') ||
    s.includes('বাওবি') ||
    s.includes('general knowledge') ||
    s.includes('সাধারণ জ্ঞান') ||
    b.includes('kha') ||
    b.includes('humanities') ||
    b.includes('b unit')
  ) {
    return 'Arts';
  }

  // Common compulsory subjects (Bangla, English, ICT, General Math, Religion, General Science)
  if (
    s.includes('bangla') ||
    s.includes('বাংলা') ||
    s.includes('english') ||
    s.includes('ইংরেজি') ||
    s.includes('ict') ||
    s.includes('তথ্য ও যোগাযোগ') ||
    s.includes('general math') ||
    s.includes('সাধারণ গণিত') ||
    s.includes('religion') ||
    s.includes('ধর্ম') ||
    s.includes('general science') ||
    s.includes('সাধারণ বিজ্ঞান')
  ) {
    return 'Common';
  }

  // Science subjects & science admission tracks
  if (
    s.includes('physics') ||
    s.includes('পদার্থ') ||
    s.includes('chemistry') ||
    s.includes('রসায়ন') ||
    s.includes('রসায়ন') ||
    s.includes('biology') ||
    s.includes('জীববিজ্ঞান') ||
    s.includes('উদ্ভিদবিজ্ঞান') ||
    s.includes('প্রাণিবিজ্ঞান') ||
    s.includes('higher math') ||
    s.includes('উচ্চতর গণিত') ||
    level === 'Agri' ||
    b.includes('science') ||
    b.includes('ka') ||
    b.includes('a unit')
  ) {
    return 'Science';
  }

  return 'Common';
}

export function normalizeQuestionTaxonomy<
  T extends Omit<QuestionItem, 'id' | 'createdAt'> | QuestionItem
>(item: T): T & { batch: BatchLevel; department: Department } {
  const promptSample = [
    item.questionText || item.stem || item.writtenPrompt || '',
    ...(item.options ?? []),
    item.explanation ?? '',
    item.chapter ?? '',
  ]
    .filter(Boolean)
    .join(' ');
  const srcLow = (item.sourceUrl ?? '').toLowerCase();
  const rawSubject =
    (srcLow.includes('banglamedqa') && item.subject === 'Biology (জীববিজ্ঞান)') ||
    (srcLow.includes('bangla-mmlu') && item.subject === 'General Knowledge (সাধারণ জ্ঞান)')
      ? ''
      : item.subject;
  const year = normalizeExamYear(item.year, `${item.board} ${item.chapter}`);
  const subject = normalizeSubjectName(rawSubject, item.level, promptSample);
  const batch = item.batch || inferBatch(item.level);
  const validExplicitDept =
    item.department === 'Science' ||
    item.department === 'Arts' ||
    item.department === 'Commerce' ||
    item.department === 'Common'
      ? item.department
      : undefined;
  const department = validExplicitDept || inferDepartment(subject, item.level, item.board);

  const rawBoard = (item.board ?? '').trim();
  const board = /^(chorcha(\s+question|\s+cq)?\s+archive)$/i.test(rawBoard) ? '' : rawBoard;
  const rawChapter = (item.chapter ?? '').trim();
  const chapter = /^(chorcha(\s+question|\s+cq)?\s+archive)$/i.test(rawChapter) ? '' : rawChapter;

  return {
    ...item,
    board,
    chapter,
    year,
    subject,
    batch,
    department,
  } as T & { batch: BatchLevel; department: Department };
}

export function isHighQualityQuestion(
  q: Pick<
    QuestionItem,
    | 'type'
    | 'questionText'
    | 'stem'
    | 'writtenPrompt'
    | 'writtenAnswer'
    | 'options'
    | 'correctOptionIndex'
    | 'subQuestions'
    | 'sourceUrl'
  >
): boolean {
  const srcUrl = (q.sourceUrl ?? '').toLowerCase();
  // Block known synthetic / non-BD-exam corpora
  if (
    srcUrl.includes('hsc-biology-bangla-dataset') ||
    srcUrl.includes('obhyash.com') ||
    srcUrl.includes('banglammedbench.csv')
  ) {
    return false;
  }

  const body = (
    q.type === 'MCQ'
      ? q.questionText ?? ''
      : q.type === 'CQ'
        ? q.stem ?? ''
        : q.writtenPrompt ?? ''
  )
    .normalize('NFC')
    .trim();

  if (body.length < 10) return false;
  if (/<(div|p|span|script|style|table|tr|td|br|img)\b/i.test(body)) return false;

  // Block synthetic LLM reading-comprehension / textbook-chunk prompts
  if (
    /(নিম্নলিখিত অনুচ্ছেদ থেকে|এই তথ্যের ভিত্তিতে একটি সংক্ষিপ্ত প্রশ্ন|প্রেক্ষিতে নিচের অংশটির তাৎপর্য|নিচের অংশটির তাৎপর্য কী|অধ্যায়ের মূল ভিত্তি ও বোর্ড পরীক্ষায় সর্বাধিক জিজ্ঞাসিত|অধ্যায় ০\d:)/i.test(
      body
    )
  ) {
    return false;
  }

  // Block USMLE translated clinical doctor vignettes (not Bangladesh HSC/Medical admission)
  if (
    /(জরুরী বিভাগে আসেন|জরুরি বিভাগে আসেন|চিকিৎসার প্রথম ধাপ|পরবর্তী সর্বোত্তম পদক্ষেপ|সবচেয়ে সম্ভাব্য রোগ নির্ণয়)/i.test(
      body
    )
  ) {
    return false;
  }

  if (q.type === 'MCQ') {
    const opts = q.options ?? [];
    if (opts.length < 2) return false;
    if (opts.some((o) => !String(o ?? '').trim())) return false;
    // Block Obhyash boilerplate fake options
    if (
      opts.some((o) =>
        /(মান বৃদ্ধি পেলে ফলাফল অপরিবর্তিত|প্রথম উপাদানের প্রভাব দ্বিতীয় উপাদানের|বোর্ড অনুমোদিত আদর্শ কার্যপ্রণালী|সবগুলোই ভুল সিদ্ধান্ত|নির্দিষ্ট সীমার বাইরে নিয়মটি কার্যকর)/i.test(
          String(o)
        )
      )
    ) {
      return false;
    }
    if (
      q.correctOptionIndex == null ||
      q.correctOptionIndex < 0 ||
      q.correctOptionIndex >= opts.length
    ) {
      return false;
    }
  } else if (q.type === 'CQ') {
    if (!q.subQuestions || q.subQuestions.length < 2) return false;
  } else if (q.type === 'Written') {
    if (!(q.writtenAnswer ?? '').trim()) return false;
  }

  return true;
}

