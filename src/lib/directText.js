/**
 * What the option "Install directly from the app" means, in the admin's words.
 *
 * Installing itself has its own words (lib/installText.js); this is about the
 * decision, wherever it is made: the Add form, the page of a program and the
 * list of all of them.
 */

import { inlineText } from './stageLabels.js';

const pick = (entry, lang) => (lang === 'ar' ? entry.ar : entry.en);

/* ── One program ──────────────────────────────────────────────────── */

const ON = {
  itself: {
    en: 'It installs by itself. Nobody has to press Next.',
    ar: 'يُثبَّت من تلقاء نفسه، ولا يحتاج أحد إلى ضغط «التالي».',
  },
  app: {
    en: 'Its setup always opens a window. The app goes through it and presses Next.',
    ar: 'يفتح مثبّته نافذة دائماً، فيمرّ التطبيق عليها ويضغط «التالي».',
  },
  person: {
    en: 'The app opens it, and the next program starts when it is closed.',
    ar: 'يفتحه التطبيق، ويبدأ البرنامج التالي عند إغلاقه.',
  },
  unknown: {
    en: 'The app installs it, one program after another, without anybody pressing Next.',
    ar: 'يثبّته التطبيق، برنامجاً بعد آخر، دون أن يضغط أحد «التالي».',
  },
};
const OFF = {
  en: 'Off: it is saved to the Downloads folder, to be opened from there.',
  ar: 'متوقف: يُحفظ في مجلد التنزيلات، ويُفتح من هناك.',
};
const NEVER = {
  en: 'Folders and compressed files cannot be installed, only downloaded.',
  ar: 'المجلدات والملفات المضغوطة لا تُثبَّت، بل تُنزَّل فقط.',
};

/**
 * @param {object} option
 * @param {boolean} option.on
 * @param {string|null} [option.by]  who would do the work (whoInstalls in
 *        electron/services/setup/setupType.js); null when there is nothing to
 *        install, undefined when nobody has looked yet
 */
export function directText({ on, by }, lang) {
  if (by === null) return pick(NEVER, lang);
  return pick(on ? ON[by] || ON.unknown : OFF, lang);
}

/* ── Several at once ──────────────────────────────────────────────── */

/** `direct` of `total` programs are switched on; `able` of them can be. */
export function directSummary({ direct, able, total }, lang) {
  const ar = lang === 'ar';
  if (able === 0) return pick(NEVER, lang);
  if (direct === 0) {
    return ar
      ? 'متوقف: تُحفظ كلها في مجلد التنزيلات، وتُفتح من هناك.'
      : 'Off: all of them are saved to the Downloads folder, to be opened from there.';
  }
  if (direct === total) {
    return ar
      ? 'يثبّتها التطبيق كلها، برنامجاً بعد آخر، دون أن يضغط أحد «التالي».'
      : 'The app installs all of them, one after another, without anybody pressing Next.';
  }
  const rest = total - direct;
  if (ar) return `يثبّت التطبيق ${direct} منها، ويُحفظ ${rest === 1 ? 'واحد' : `الباقي (${rest})`} في مجلد التنزيلات.`;
  return `The app installs ${direct} of them. The other ${rest === 1 ? 'one is' : `${rest} are`} saved to the Downloads folder.`;
}

/* ── When it could not be changed ─────────────────────────────────── */

const REASONS = {
  'read-only': { en: 'The software folder cannot be written to.', ar: 'لا يمكن الكتابة في مجلد البرامج.' },
  unreadable: { en: 'The file with its details is damaged.', ar: 'ملف التفاصيل تالف.' },
  gone: { en: 'It is not in the library any more.', ar: 'لم يعد موجوداً في المكتبة.' },
  'not-a-program': { en: 'It is not a program.', ar: 'هذا ليس برنامجاً.' },
};
const NAMED = 3;

/** `failed` as library.setDirectInstall returns it: [{ name, reason }]. '' when none. */
export function notChanged(failed, lang) {
  if (failed.length === 0) return '';
  const ar = lang === 'ar';
  const names = failed.slice(0, NAMED).map(({ name }) => inlineText(name)).join(ar ? '، ' : ', ');
  const more = failed.length - NAMED;
  const rest = more > 0 ? (ar ? ` و${more} غيرها` : ` and ${more} more`) : '';
  const why = pick(REASONS[failed[0].reason] || REASONS['read-only'], lang);
  return ar ? `لم يتغيّر: ${names}${rest}. ${why}` : `Not changed: ${names}${rest}. ${why}`;
}
