import { inlineSize } from './stageLabels.js';

/** Everything the app says about its own updates, in both languages. */

const pick = (entry, lang) => (lang === 'ar' ? entry.ar : entry.en);

/** What went wrong and what to do about it. The codes: electron/services/updates.js. */
const ERRORS = {
  offline: {
    en: 'No internet connection, or GitHub cannot be reached.',
    ar: 'لا يوجد اتصال بالإنترنت، أو تعذّر الوصول إلى GitHub.',
  },
  server: {
    en: 'GitHub is busy right now. Try again in a few minutes.',
    ar: 'خوادم GitHub مشغولة الآن. أعد المحاولة بعد دقائق.',
  },
  clock: {
    en: 'The date or time of this PC is wrong, so secure connections are refused. Correct it, then try again.',
    ar: 'تاريخ هذا الحاسوب أو وقته غير صحيح، لذلك تُرفض الاتصالات الآمنة. صحّحه ثم أعد المحاولة.',
  },
  'no-release': {
    en: 'No version has been published yet.',
    ar: 'لم يُنشر أي إصدار بعد.',
  },
  'bad-release': {
    en: 'The files of the new version are not complete on GitHub. Try again later.',
    ar: 'ملفات الإصدار الجديد غير مكتملة على GitHub. أعد المحاولة لاحقاً.',
  },
  corrupt: {
    en: 'The file arrived damaged and was deleted. Try again.',
    ar: 'وصل الملف تالفاً فحُذف. أعد المحاولة.',
  },
  untrusted: {
    en: 'The file is not signed by the publisher of this app, so it was not used.',
    ar: 'الملف غير موقّع من ناشر هذا البرنامج، لذلك لم يُستخدم.',
  },
  'disk-full': {
    en: 'There is not enough free space on the system drive.',
    ar: 'لا توجد مساحة كافية على قرص النظام.',
  },
  disk: {
    en: 'Windows would not let the file be saved.',
    ar: 'منع ويندوز حفظ الملف.',
  },
  interrupted: {
    en: 'The download stopped before it was complete.',
    ar: 'توقّف التنزيل قبل أن يكتمل.',
  },
  removed: {
    en: 'The downloaded file is gone — an antivirus may have removed it.',
    ar: 'اختفى الملف بعد تنزيله، وقد يكون مضاد الفيروسات هو من حذفه.',
  },
  blocked: {
    en: 'Windows would not start the setup — an antivirus may have blocked it.',
    ar: 'منع ويندوز تشغيل ملف التثبيت، وقد يكون مضاد الفيروسات هو السبب.',
  },
  'not-installed': {
    en: 'The installation was not completed, and the version you have still works. If Windows asks for permission, choose Yes.',
    ar: 'لم يكتمل التثبيت، وإصدارك الحالي ما زال يعمل. إذا طلب ويندوز الإذن فاختر نعم.',
  },
  unknown: {
    en: 'Something unexpected happened. Try again.',
    ar: 'حدث أمر غير متوقع. أعد المحاولة.',
  },
};

export const errorText = (error, lang) => pick(ERRORS[error?.code] || ERRORS.unknown, lang);

/** Why "Restart and install" has to wait. */
const BUSY = {
  installs: {
    en: 'Programs are still being installed. Let that finish first.',
    ar: 'ما زالت البرامج قيد التثبيت. انتظر حتى تكتمل.',
  },
  downloads: {
    en: 'Downloads are still running. Let them finish, or cancel them first.',
    ar: 'ما زالت التنزيلات جارية. انتظر اكتمالها أو ألغها أولاً.',
  },
  library: {
    en: 'Programs are still being added to the library. Let that finish first.',
    ar: 'ما زالت البرامج تُضاف إلى المكتبة. انتظر حتى تكتمل.',
  },
};

export const busyText = (reason, lang) => (BUSY[reason] ? pick(BUSY[reason], lang) : '');

const OFF = {
  dev: {
    en: 'Running from source — only the installed app updates itself',
    ar: 'يعمل من المصدر — التحديث يخص البرنامج المثبّت فقط',
  },
  unconfigured: {
    en: 'This build was made without an update address',
    ar: 'بُنيت هذه النسخة دون عنوان للتحديثات',
  },
  portable: {
    en: 'This copy runs from a folder — only the installed app updates itself',
    ar: 'هذه النسخة تعمل من مجلد — التحديث يخص البرنامج المثبّت فقط',
  },
};

/** "14:32" today, "16 December, 14:32" before that. */
function clock(ms, lang) {
  const at = new Date(ms);
  const today = at.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-IQ-u-nu-latn' : 'en-GB', {
    ...(today ? {} : { day: 'numeric', month: 'long' }),
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(at);
}

const checkedAt = (state, lang) => {
  if (!state.checkedAt) return '';
  const at = clock(state.checkedAt, lang);
  return lang === 'ar' ? `آخر فحص ${at}` : `last checked ${at}`;
};

/** "41 MB / 96 MB · 5.2 MB/s" */
export function transferText(state, lang) {
  const speed = inlineSize(state.speed);
  return [
    state.total > 0 ? `${inlineSize(state.transferred) || '0'} / ${inlineSize(state.total)}` : '',
    speed ? `${speed}${lang === 'ar' ? '/ث' : '/s'}` : '',
  ].filter(Boolean).join(' · ');
}

/** The headline of the card in the sidebar. */
export function updateTitle(state, lang) {
  const ar = lang === 'ar';
  const { version } = state;
  if (state.updatedFrom) return ar ? `تم التحديث إلى ${state.current}` : `Updated to ${state.current}`;
  switch (state.status) {
    case 'available': return ar ? `الإصدار ${version} متوفر` : `Version ${version} is available`;
    case 'downloading': return ar ? `تنزيل الإصدار ${version}` : `Downloading ${version}`;
    case 'ready': return ar ? `الإصدار ${version} جاهز` : `Version ${version} is ready`;
    case 'installing': return ar ? `تثبيت الإصدار ${version}` : `Installing ${version}`;
    case 'error': return state.error.step === 'install'
      ? (ar ? `لم يُثبَّت الإصدار ${version}` : `Version ${version} was not installed`)
      : (ar ? `لم يُنزَّل الإصدار ${version}` : `Version ${version} was not downloaded`);
    default: return '';
  }
}

/** One line for the Updates row in Settings. */
export function updateSummary(state, lang) {
  const ar = lang === 'ar';
  const { version } = state;
  if (state.checking) return ar ? 'جارٍ البحث عن إصدار جديد…' : 'Looking for a new version…';

  switch (state.status) {
    case 'off': return pick(OFF[state.off] || OFF.unconfigured, lang);
    case 'current':
      return [ar ? 'لديك أحدث إصدار' : 'You have the latest version', checkedAt(state, lang)].filter(Boolean).join(' · ');
    case 'available':
      return [updateTitle({ ...state, updatedFrom: null }, lang), inlineSize(state.size)].filter(Boolean).join(' · ');
    case 'downloading':
      return `${updateTitle(state, lang)} · ${state.percent}%`;
    case 'ready':
      return ar ? `الإصدار ${version} جاهز — أعد التشغيل لتثبيته` : `Version ${version} is ready — restart to install it`;
    case 'installing':
      return ar ? 'سيُفتح البرنامج من جديد وحده' : 'The app opens again by itself';
    case 'error': return errorText(state.error, lang);
    default:
      return [ar ? 'يُفحص تلقائياً عند توفر الإنترنت' : 'Checked automatically when there is internet', checkedAt(state, lang)]
        .filter(Boolean).join(' · ');
  }
}
