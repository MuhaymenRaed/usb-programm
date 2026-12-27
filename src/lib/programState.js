import { stageText } from './installText.js';
import { LOST, PENDING, percentCopied } from './installList.js';
import { ACTIVE_STAGES, downloadStatus } from './stageLabels.js';

/**
 * Where one program stands and what its button does — one answer for its place
 * in the list and for its page of details.
 *
 * Some programs are installed by the app itself, the others are saved to the
 * Downloads folder; the admin decides which. Either can be under way, so
 * whatever is running comes first, then how it ended.
 */

const ACTIONS = {
  install: { icon: 'ti-device-desktop-down', en: 'Install', ar: 'تثبيت' },
  run: { do: 'install', icon: 'ti-player-play', en: 'Run', ar: 'تشغيل' },
  again: { do: 'install', icon: 'ti-refresh', en: 'Install again', ar: 'تثبيت مجدداً' },
  retry: { icon: 'ti-refresh', en: 'Try again', ar: 'إعادة المحاولة' },
  skip: { icon: 'ti-x', en: 'Skip', ar: 'تخطّي' },
  watch: { icon: 'ti-eye', en: 'Show progress', ar: 'عرض التقدّم' },
  download: { icon: 'ti-download', en: 'Download', ar: 'تنزيل' },
  redownload: { do: 'download', icon: 'ti-refresh', en: 'Try again', ar: 'إعادة المحاولة' },
  cancel: { icon: 'ti-x', en: 'Cancel', ar: 'إلغاء' },
  reveal: { icon: 'ti-folder-open', en: 'Open file location', ar: 'فتح موقع الملف' },
};

/**
 * @param {object} options
 * @param {object} options.app         catalog entry
 * @param {object} [options.download]  its download, if there is one
 * @param {object} [options.install]   its place in the list of installs
 * @param {string} options.lang
 * @returns {{ state: 'idle'|'busy'|'done'|'error', percent: number, text: string,
 *             action: { do: string, icon: string, label: string } }}
 *          action.do: install | retry | skip | watch | download | cancel | reveal
 */
export function programState({ app, download, install, lang }) {
  const tell = (state, action, text = '', percent = 0) => {
    const { do: what = action, icon, en, ar } = ACTIONS[action];
    return { state, percent, text, action: { do: what, icon, label: lang === 'ar' ? ar : en } };
  };

  if (install && !install.over) {
    const text = stageText(install, lang);
    if (!PENDING.has(install.stage)) return tell('busy', 'watch', text, 100);
    const percent = install.stage === 'ready' ? 100 : (install.stage === 'copying' && percentCopied(install)) || 0;
    return tell('busy', 'skip', text, percent);
  }
  if (download && ACTIVE_STAGES.has(download.stage)) {
    return tell('busy', 'cancel', downloadStatus(download, lang), download.percent ?? 0);
  }

  if (install?.stage === 'done') return tell('done', app.directInstall ? 'again' : 'download', stageText(install, lang));
  if (install && LOST.has(install.stage)) return tell('error', 'retry', stageText(install, lang));

  // Saving a copy to Downloads as well does not take its own button away.
  if (app.directInstall) return tell('idle', app.kind === 'run' ? 'run' : 'install');
  if (download?.stage === 'done') return tell('done', 'reveal', downloadStatus(download, lang));
  if (download?.stage === 'error') return tell('error', 'redownload', downloadStatus(download, lang));
  return tell('idle', 'download');
}

/** What the one button under a selection does with it, and what it is called. */
export function takeAll(apps, lang) {
  const ar = lang === 'ar';
  const install = apps.filter((app) => app.directInstall);
  const download = apps.filter((app) => !app.directInstall);

  let label;
  if (install.length > 0 && download.length > 0) {
    label = ar ? `تثبيت ${install.length} وتنزيل ${download.length}` : `Install ${install.length}, download ${download.length}`;
  } else if (install.length > 0) {
    label = install.length === 1 ? (ar ? 'تثبيت' : 'Install') : (ar ? 'تثبيت الكل' : 'Install all');
  } else {
    label = download.length === 1 ? (ar ? 'تنزيل' : 'Download') : (ar ? 'تنزيل الكل' : 'Download all');
  }
  return { install, download, label, icon: ACTIONS[install.length > 0 ? 'install' : 'download'].icon };
}
