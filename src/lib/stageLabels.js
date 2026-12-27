/** Shared download vocabulary for the row, the downloads panel and the drawer. */

/** Not over yet. */
export const ACTIVE_STAGES = new Set(['queued', 'preparing', 'copying']);

const STAGE_LABEL = {
  queued: { en: 'Waiting', ar: 'في الانتظار' },
  preparing: { en: 'Preparing', ar: 'جارٍ التحضير' },
  copying: { en: 'Downloading', ar: 'جارٍ التنزيل' },
  done: { en: 'Downloaded', ar: 'تم التنزيل' },
  missing: { en: 'Moved or deleted', ar: 'نُقل الملف أو حُذف' },
  cancelled: { en: 'Cancelled', ar: 'أُلغي' },
  error: { en: 'Failed', ar: 'فشل التنزيل' },
};

export function stageLabel(stage, lang) {
  const entry = STAGE_LABEL[stage];
  if (!entry) return '';
  return lang === 'ar' ? entry.ar : entry.en;
}

/** Human-readable byte size. Returns '' for 0/unknown so it can be dropped. */
export function formatSize(bytes) {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(bytes < 10 * 1024 ** 2 ? 1 : 0)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

/**
 * The same, for use inside a sentence: wrapped in a left-to-right isolate, so
 * Arabic text around it does not turn "2.9 MB" into "MB 2.9".
 */
export function inlineSize(bytes) {
  const size = formatSize(bytes);
  return size && `\u2066${size}\u2069`;
}

/**
 * A name or a quote inside a sentence. It keeps its own direction: without this,
 * "Notepad++" reads "++Notepad" in the middle of an Arabic line.
 */
export const inlineText = (text) => `\u2068${text}\u2069`;

/** Why a download failed, as a sentence a technician can act on. */
function failureReason(raw, lang) {
  const message = String(raw || '').toLowerCase();
  const ar = lang === 'ar';

  if (/enospc|no space/.test(message))
    return ar ? 'لا توجد مساحة كافية على القرص.' : 'Not enough disk space.';
  if (/missing from the software folder|no longer in the library|enoent/.test(message))
    return ar ? 'الملف غير موجود في المكتبة — تأكد من توصيل الفلاش.' : 'The file is missing from the library — reconnect the USB drive.';
  if (/windows security|virus|unknown/.test(message))
    return ar ? 'منع أمان ويندوز هذا الملف — اسمح به ثم أعد المحاولة.' : 'Windows Security blocked this file — allow it, then try again.';
  if (/eperm|eacces|ebusy/.test(message))
    return ar ? 'منع ويندوز حفظ الملف في مجلد التنزيلات.' : 'Windows would not let the file be saved to Downloads.';
  return ar ? 'لم يكتمل التنزيل — أعد المحاولة.' : 'The download did not finish — try again.';
}

/** One line saying where a download stands: "12 MB / 101 MB · 12%". */
export function downloadStatus(item, lang) {
  if (item.stage === 'copying' && item.total > 0) {
    return `${formatSize(item.copied) || '0 B'} / ${formatSize(item.total)} · ${item.percent ?? 0}%`;
  }
  if (item.stage === 'done') {
    return [stageLabel('done', lang), inlineSize(item.total)].filter(Boolean).join(' · ');
  }
  if (item.stage === 'error') return failureReason(item.error, lang);
  return stageLabel(item.stage, lang);
}
