/**
 * A sensible description for an app that was added without one.
 *
 * Most software is dropped into the library as a bare installer, and an empty
 * detail panel reads like a bug. These lines are deliberately factual rather
 * than invented marketing copy: they say what the entry actually is (an
 * installer, a script, an archive) and which shelf it sits on, which is exactly
 * what a technician needs when scanning an unfamiliar drive.
 *
 * Anything the admin types in the Add Application form, or puts in `_app.json`
 * / `info.txt`, always wins over this.
 */

const BY_KIND = {
  install: {
    en: (category) => `${category} software, ready on this drive.`,
    ar: (category) => `برنامج ضمن فئة ${category} جاهز على هذا الفلاش.`,
  },
  run: {
    en: (category) => `${category} script — download it, then run it from your Downloads folder.`,
    ar: (category) => `أداة ضمن فئة ${category} — نزّلها ثم شغّلها من مجلد التنزيلات.`,
  },
  reveal: {
    en: (category) => `${category} archive — download it, then extract it.`,
    ar: (category) => `أرشيف مضغوط ضمن فئة ${category} — نزّله ثم فُكّ ضغطه.`,
  },
  copy: {
    en: (category) => `${category} files carried on this drive — download a copy and use them as they are.`,
    ar: (category) => `ملفات ضمن فئة ${category} محفوظة على هذا الفلاش — نزّل نسخة واستخدمها كما هي.`,
  },
};

/**
 * @param {object} app   Catalog entry ({ desc, descAr, kind, directInstall, categoryName })
 * @param {string} lang  'en' | 'ar'
 * @returns {string}
 */
export function describeApp(app, lang) {
  if (!app) return '';

  const ar = lang === 'ar';
  const own = ar ? app.descAr || app.desc : app.desc;
  if (own) return own;

  const category = (ar && app.categoryNameAr) || app.categoryName || (ar ? 'البرامج' : 'utility');
  // The others say how to use the file; a program the app opens itself needs none of it.
  const template = BY_KIND[app.directInstall ? 'install' : app.kind] || BY_KIND.install;
  return template[ar ? 'ar' : 'en'](category);
}

/**
 * The default text the Add Application form pre-fills for a new entry. It is
 * written to disk, so it only says what stays true: not whether the program is
 * installed directly or downloaded, which can be changed at any time.
 */
export function suggestDescription({ name, categoryName, kind = 'install' }, lang) {
  const ar = lang === 'ar';
  const label = categoryName || (ar ? 'البرامج' : 'utility');
  if (kind === 'reveal') {
    return ar
      ? `أرشيف ${name} ضمن فئة ${label} — نزّله ثم فُكّ ضغطه.`
      : `${name} archive — download it, then extract it.`;
  }
  if (kind === 'copy') {
    return ar
      ? `${name} — ملفات ضمن فئة ${label} محفوظة على هذا الفلاش، نزّلها كما هي.`
      : `${name} — ${label} files carried on this drive, ready to download as they are.`;
  }
  return ar
    ? `${name} — برنامج ضمن فئة ${label} جاهز على هذا الفلاش.`
    : `${name} — ${label} software, ready on this drive.`;
}
