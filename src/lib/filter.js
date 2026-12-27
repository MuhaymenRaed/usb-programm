/**
 * Search + grouping helpers shared by the category views and Explore.
 *
 * Search is deliberately forgiving: it matches the English name, the Arabic
 * name, both descriptions and the category, and it ignores case, punctuation
 * and Arabic diacritics — a technician typing "vlc" or "فلاش" should not have
 * to think about how the entry was spelled on the drive.
 */

const ARABIC_DIACRITICS = /[ً-ٰٟ]/g;

export function normalize(value) {
  return String(value || '')
    .toLowerCase()
    .replace(ARABIC_DIACRITICS, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Pre-computes the searchable text for one app. */
function haystack(app) {
  if (app._hay === undefined) {
    // Cached on the object: the catalog is rebuilt whenever apps change, so a
    // stale value can't outlive its app.
    Object.defineProperty(app, '_hay', {
      value: normalize([app.name, app.nameAr, app.desc, app.descAr, app.categoryName].filter(Boolean).join(' ')),
      enumerable: false,
      configurable: true,
    });
  }
  return app._hay;
}

/**
 * Matches when every whitespace-separated term appears somewhere in the app —
 * so "chrome google" finds Google Chrome just as "google chrome" does.
 */
export function matchesQuery(app, terms) {
  if (terms.length === 0) return true;
  const hay = haystack(app);
  return terms.every((term) => hay.includes(term));
}

export function queryTerms(query) {
  const normalized = normalize(query);
  return normalized ? normalized.split(' ').filter(Boolean) : [];
}

/**
 * Builds the render groups for a category, or for the whole library.
 *
 * @param {object}   options
 * @param {Array}    options.categories  Catalog categories
 * @param {Map}      options.apps        id → app
 * @param {string}   [options.categoryId] Restrict to one category (else: all)
 * @param {string}   [options.query]      Search text
 * @param {string}   options.lang
 * @param {boolean}  [options.useSections=true] Split a category into sections
 * @returns {Array} [{ key, title, icon, categoryId, ids, apps }]
 */
export function buildGroups({ categories, apps, categoryId, query = '', lang, useSections = true }) {
  const terms = queryTerms(query);
  const scope = categoryId ? categories.filter((category) => category.id === categoryId) : categories;
  const groups = [];
  const seen = new Set();

  for (const category of scope) {
    const categoryTitle = lang === 'ar' && category.nameAr ? category.nameAr : category.name;
    // A single category shows its own sections; the whole-library view keeps
    // one group per category, otherwise the stream turns into a wall of tiny
    // headings.
    const sections = useSections && categoryId
      ? category.sections
      : [{ title: category.name, titleAr: category.nameAr, ids: category.ids }];

    for (const section of sections) {
      const title = lang === 'ar' && section.titleAr ? section.titleAr : section.title;
      const list = [];

      for (const id of section.ids) {
        // De-duplicate: an app may be listed in more than one section.
        if (seen.has(id)) continue;
        const app = apps.get(id);
        if (!app || !matchesQuery(app, terms)) continue;
        seen.add(id);
        list.push(app);
      }

      if (list.length > 0) {
        groups.push({
          key: `${category.id}:${section.title}`,
          title: sections.length === 1 ? categoryTitle : title,
          icon: category.icon,
          categoryId: category.id,
          ids: list.map((app) => app.id),
          apps: list,
        });
      }
    }
  }

  return groups;
}

/** How many programs, and how many folders and archives, these groups hold. */
export function countTypes(groups) {
  const counts = { all: 0, program: 0, files: 0 };
  for (const { apps } of groups) {
    for (const app of apps) {
      counts.all += 1;
      counts[app.group] += 1;
    }
  }
  return counts;
}

/** The groups that buildGroups made, with only the apps that `keep` says yes to. */
export function narrow(groups, keep) {
  return groups
    .map((group) => {
      const apps = group.apps.filter(keep);
      return { ...group, apps, ids: apps.map((app) => app.id) };
    })
    .filter((group) => group.apps.length > 0);
}

/**
 * Only the programs ('program'), or only the folders and archives ('files').
 * What an app counts as is decided once, by the scanner
 * (electron/services/offlineCatalog.js).
 */
export function onlyType(groups, type) {
  return type === 'all' ? groups : narrow(groups, (app) => app.group === type);
}
