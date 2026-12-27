import { inFrontOf, percentCopied, tally } from './installList.js';
import { inlineText } from './stageLabels.js';

/**
 * Everything the app says about installing programs, in both languages.
 *
 * The main process only ever tells codes: a stage, a reason, a `why`. What they
 * mean to the person at this PC, and what that person can do about it, is said
 * here (tests/page.test.cjs checks that no code is left without a sentence).
 */

const pick = (entry, lang) => (lang === 'ar' ? entry.ar : entry.en);

export const nameOf = (item, lang) => (lang === 'ar' && item.nameAr) || item.name;

/* ── One program: a word or two ───────────────────────────────────── */

const STAGES = {
  waiting: { en: 'Waiting', ar: 'في الانتظار' },
  copying: { en: 'Downloading', ar: 'جارٍ التنزيل' },
  ready: { en: 'Ready to install', ar: 'جاهز للتثبيت' },
  installing: { en: 'Installing', ar: 'جارٍ التثبيت' },
  open: { en: 'Open', ar: 'مفتوح' },
  attention: { en: 'Needs you', ar: 'يحتاج إليك' },
  done: { en: 'Installed', ar: 'تم التثبيت' },
  closed: { en: 'Closed too early', ar: 'أُغلق مبكراً' },
  failed: { en: 'Not installed', ar: 'لم يُثبَّت' },
  declined: { en: 'No permission', ar: 'لم يُمنح الإذن' },
  skipped: { en: 'Skipped', ar: 'تم تخطّيه' },
  stopped: { en: 'Stopped', ar: 'تم إيقافه' },
};

const PREPARING = { en: 'Preparing', ar: 'جارٍ التحضير' };
const STOPPING = { en: 'Stopping', ar: 'جارٍ الإيقاف' };
const SLOW = { en: 'Taking a long time', ar: 'يستغرق وقتاً طويلاً' };
const BUSY = { en: 'Waiting for Windows', ar: 'بانتظار ويندوز' };
const USED = { en: 'Finished', ar: 'انتهى' };
const ALREADY = { en: 'Already installed', ar: 'مثبّت من قبل' };
const RESTART = { en: 'Installed, needs a restart', ar: 'ثُبّت، ويلزم إعادة التشغيل' };

export function stageText(item, lang) {
  const { stage } = item;
  if (item.stopping) return pick(STOPPING, lang);
  if (stage === 'copying') {
    const percent = percentCopied(item);
    return percent > 0 ? `${pick(STAGES.copying, lang)} ${percent}%` : pick(STAGES.copying, lang);
  }
  if (stage === 'installing' && item.slow) return pick(SLOW, lang);
  if (stage === 'installing' && item.busy) return pick(BUSY, lang);
  if (stage === 'done') {
    if (item.by === 'person') return pick(USED, lang);
    if (item.restart) return pick(RESTART, lang);
    if (item.already) return pick(ALREADY, lang);
  }
  return pick(STAGES[stage], lang);
}

/**
 * The same for the program in front. It waits for nobody: its file is being
 * looked at, or its setup is about to start. That is over in no time, except
 * when an antivirus takes its time with a file it has never seen.
 */
export function frontText(item, lang) {
  const preparing = !item.stopping && (item.stage === 'waiting' || item.stage === 'ready');
  return preparing ? pick(PREPARING, lang) : stageText(item, lang);
}

/* ── One program: what happened, and what to do about it ──────────── */

const REASONS = {
  missing: {
    en: 'Its file is not in the library any more. Connect the USB drive again, then try again.',
    ar: 'ملفه لم يعد موجوداً في المكتبة. أعد توصيل الفلاش ثم أعد المحاولة.',
  },
  removed: {
    en: 'Windows Security or an antivirus removed its file. Allow it there, then try again.',
    ar: 'حذف أمان ويندوز أو مضاد الفيروسات ملفه. اسمح به هناك ثم أعد المحاولة.',
  },
  space: {
    en: 'There is not enough free space on the system drive.',
    ar: 'لا توجد مساحة كافية على قرص النظام.',
  },
  copy: {
    en: 'Its file could not be copied to this PC. Check the USB drive, then try again.',
    ar: 'تعذّر نسخ ملفه إلى هذا الحاسوب. تحقّق من الفلاش ثم أعد المحاولة.',
  },
  'not-a-program': {
    en: 'Windows cannot start this file. It may be damaged.',
    ar: 'لا يستطيع ويندوز تشغيل هذا الملف، وقد يكون تالفاً.',
  },
  'no-helper': {
    en: 'It could not be started with administrator rights. Try again, or start this app as administrator.',
    ar: 'تعذّر تشغيله بصلاحيات المسؤول. أعد المحاولة، أو شغّل هذا التطبيق كمسؤول.',
  },
  blocked: {
    en: 'Windows or an antivirus does not let it run on this PC.',
    ar: 'لا يسمح ويندوز أو مضاد الفيروسات بتشغيله على هذا الحاسوب.',
  },
  setup: {
    en: 'Its setup gave up. Open its window to see what it says.',
    ar: 'توقّف المثبّت قبل أن يكتمل. افتح نافذته لترى ما تقوله.',
  },
  damaged: {
    en: 'Its setup file is damaged or not complete. Add it to the library again.',
    ar: 'ملف التثبيت تالف أو غير مكتمل. أضفه إلى المكتبة من جديد.',
  },
  'wrong-pc': {
    en: 'It is not made for this PC, or not for this version of Windows.',
    ar: 'غير مخصّص لهذا الحاسوب أو لهذا الإصدار من ويندوز.',
  },
  'restart-first': {
    en: 'Windows has to restart before this can be installed.',
    ar: 'يجب إعادة تشغيل ويندوز قبل تثبيته.',
  },
  busy: {
    en: 'Another installation on this PC takes too long. Try again when it is over.',
    ar: 'هناك تثبيت آخر على هذا الحاسوب يستغرق وقتاً طويلاً. أعد المحاولة بعد انتهائه.',
  },
  lost: {
    en: 'The app lost sight of its setup. Check whether it is installed, then try again.',
    ar: 'فقد التطبيق متابعة المثبّت. تحقّق هل ثُبّت البرنامج، ثم أعد المحاولة.',
  },
  'cannot-start': {
    en: 'Windows could not start its setup.',
    ar: 'تعذّر على ويندوز تشغيل المثبّت.',
  },
  crashed: {
    en: 'Its setup crashed. Try again, or open its window.',
    ar: 'انهار المثبّت أثناء العمل. أعد المحاولة، أو افتح نافذته.',
  },
  ended: {
    en: 'Something ended its setup before it was through.',
    ar: 'أُنهي المثبّت قبل أن يكتمل عمله.',
  },
};
const UNKNOWN_REASON = {
  en: 'It did not install. Try again.',
  ar: 'لم يكتمل التثبيت. أعد المحاولة.',
};

const WHY = {
  installed: {
    en: 'It is on this PC already, and its setup asks whether to repair or remove it.',
    ar: 'موجود على هذا الحاسوب، ويسأل المثبّت هل تريد إصلاحه أم إزالته.',
  },
  question: { en: 'Its setup asks a question.', ar: 'يطرح المثبّت سؤالاً.' },
  message: { en: 'Its setup shows a message.', ar: 'يعرض المثبّت رسالة.' },
  offer: {
    en: 'Its setup offers something extra. Accept it or decline it.',
    ar: 'يعرض المثبّت شيئاً إضافياً. اقبله أو ارفضه.',
  },
  input: {
    en: 'Its setup wants something typed in, a serial number for example.',
    ar: 'يطلب المثبّت كتابة شيء، مثل الرقم التسلسلي.',
  },
  stuck: { en: 'Its setup does not get past this page.', ar: 'لا يتجاوز المثبّت هذه الصفحة.' },
  unknown: { en: 'Its setup waits for a click.', ar: 'ينتظر المثبّت نقرة منك.' },
};

const NOTES = {
  presses: {
    en: 'Its window opens, and the app presses Next for you.',
    ar: 'تظهر نافذته، ويضغط التطبيق «التالي» بدلاً منك.',
  },
  slow: {
    en: 'Nothing has moved for a while. It may be waiting for something.',
    ar: 'لا حركة منذ مدة، وقد يكون بانتظار شيء ما.',
  },
  busy: {
    en: 'Another installation is running on this PC. This one starts right after it.',
    ar: 'هناك تثبيت آخر يعمل على هذا الحاسوب، ويبدأ هذا بعده مباشرة.',
  },
  open: { en: 'It is open. Close it when you are done.', ar: 'إنه مفتوح. أغلقه عندما تنتهي منه.' },
  closed: {
    en: 'Its window was closed before it was installed.',
    ar: 'أُغلقت نافذته قبل أن يكتمل التثبيت.',
  },
  declined: {
    en: 'Windows asked for permission and the answer was No. Try again and choose Yes.',
    ar: 'طلب ويندوز الإذن وكانت الإجابة «لا». أعد المحاولة واختر «نعم».',
  },
  stopped: {
    en: 'It was stopped on the way, so parts of it may be installed.',
    ar: 'أُوقف في منتصف الطريق، وقد تكون أجزاء منه مثبّتة.',
  },
  restart: {
    en: 'Restart Windows to finish installing it.',
    ar: 'أعد تشغيل ويندوز لإكمال تثبيته.',
  },
  code: {
    en: 'It ended with a note of its own, which is usually harmless.',
    ar: 'انتهى بملاحظة خاصة به، وهي غالباً غير مهمة.',
  },
};

/** The code goes in brackets: it means nothing to most, and everything to some. */
const withCode = (text, { code }, lang) => (
  Number.isInteger(code) ? `${text} (${lang === 'ar' ? 'الرمز' : 'code'} ${code})` : text
);

/** A sentence or two about one program, or '' when there is nothing to say. */
export function explain(item, lang) {
  switch (item.stage) {
    case 'installing':
      if (item.slow) return pick(NOTES.slow, lang);
      if (item.busy) return pick(NOTES.busy, lang);
      return item.by === 'app' ? pick(NOTES.presses, lang) : '';
    case 'open': return pick(NOTES.open, lang);
    case 'attention': {
      const text = pick(WHY[item.why] || WHY.unknown, lang);
      if (!item.text) return text;
      const said = inlineText(item.text);
      return `${text} ${lang === 'ar' ? `«${said}»` : `“${said}”`}`;
    }
    case 'failed': return withCode(pick(REASONS[item.reason] || UNKNOWN_REASON, lang), item, lang);
    case 'closed': return pick(NOTES.closed, lang);
    case 'declined': return pick(NOTES.declined, lang);
    case 'stopped': return pick(NOTES.stopped, lang);
    case 'done':
      if (item.restart) return pick(NOTES.restart, lang);
      return item.code ? withCode(pick(NOTES.code, lang), item, lang) : '';
    default: return '';
  }
}

/** Could a person get further at the setup's own window? */
const BETTER_BY_HAND = new Set(['setup', 'crashed', 'ended']);

export function canOpenByHand({ by, stage, reason }) {
  if (by === 'person') return false; // that is how it was opened
  return stage === 'closed' || (stage === 'failed' && BETTER_BY_HAND.has(reason));
}

/* ── The whole list ───────────────────────────────────────────────── */

/** What came of a list that is over: a headline and a line below it. */
export function summary(items, lang) {
  const ar = lang === 'ar';
  const { total, done, lost, left, stopped, restart } = tally(items);
  const skipped = left - stopped;
  const asked = total - left;
  // A tool that was opened and closed again is through, but nobody installed it.
  const used = items.some(({ stage, by }) => stage === 'done' && by === 'person');

  let title;
  if (done === 0) {
    title = ar ? 'لم يُثبَّت شيء' : 'Nothing was installed';
  } else if (total === 1) {
    const name = inlineText(nameOf(items[0], lang));
    if (used) title = ar ? `انتهى ${name}` : `${name} is finished`;
    else title = ar ? `تم تثبيت ${name}` : `${name} is installed`;
  } else if (done < asked) {
    if (used) title = ar ? `اكتمل ${done} من ${asked}` : `${done} of ${asked} are done`;
    else title = ar ? `ثُبّت ${done} من ${asked}` : `${done} of ${asked} are installed`;
  } else if (used) {
    title = ar ? `اكتملت كلها (${done})` : `All ${done} are done`;
  } else {
    title = ar ? `ثُبّتت كلها (${done})` : `All ${done} are installed`;
  }

  const text = [
    lost > 0 && done > 0 && (ar ? `لم يُثبَّت ${lost}.` : `${lost} did not install.`),
    skipped > 0 && (ar ? `تُخطّي ${skipped}.` : `${skipped} skipped.`),
    stopped > 0 && (ar ? `أُوقف ${stopped}.` : `${stopped} stopped.`),
    restart > 0 && (ar ? 'أعد تشغيل ويندوز لإكمال التثبيت.' : 'Restart Windows to finish.'),
  ].filter(Boolean).join(' ');

  return { title, text };
}

/** The few words on the button that brings the install window back. */
export function pillText(state, lang) {
  const ar = lang === 'ar';
  const { total, over, needsYou, done, lost } = tally(state.items);
  if (needsYou > 0) return pick(STAGES.attention, lang);
  if (state.active) {
    const { kind, item } = inFrontOf(state);
    if (kind === 'asking') return pick(STAGES.attention, lang);
    if (total === 1) return frontText(item, lang);
    return ar ? `${over} من ${total}` : `${over} of ${total}`;
  }
  if (lost > 0) return ar ? `لم يُثبَّت ${lost}` : `${lost} not installed`;
  return ar ? `ثُبّت ${done}` : `${done} installed`;
}

/** 0:09 · 1:24 · 1:02:05 */
export function clockText(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const two = (n) => String(n).padStart(2, '0');
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}
