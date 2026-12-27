import React, { useMemo, useState, useCallback } from 'react';
import AppStream from '../AppStream.jsx';
import TypeBar, { NothingOfType, useTypes } from '../TypeBar.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { useCatalog } from '../../context/CatalogContext.jsx';
import { buildGroups } from '../../lib/filter.js';
import { useSideScroll } from '../../hooks/useSideScroll.js';

/**
 * Explore — every category in one continuous, infinitely scrolling stream.
 *
 * This is the "browse and grab as you go" surface: no paging, no tab hopping.
 * The chip row across the top narrows it to one category without leaving the
 * page, and the bar below that to programs, or to folders and archives.
 */
export default function ExploreTab({ searchQuery = '', onInfo }) {
  const { lang } = useLang();
  const { categories, apps, hasLibrary, loading } = useCatalog();
  const [filter, setFilter] = useState(null); // null = everything
  const chips = useSideScroll([categories.length, lang]);

  const everything = useMemo(
    () => buildGroups({ categories, apps, categoryId: filter, query: searchQuery, lang, useSections: false }),
    [categories, apps, filter, searchQuery, lang],
  );

  const types = useTypes(everything);
  const { type, setType, counts, groups } = types;

  // What "All" would show, whichever category is filtered right now.
  const allCount = useMemo(
    () => (filter === null
      ? counts.all
      : buildGroups({ categories, apps, query: searchQuery, lang, useSections: false })
        .reduce((sum, group) => sum + group.ids.length, 0)),
    [filter, counts.all, categories, apps, searchQuery, lang],
  );

  // Clicking an active chip clears the filter, so the chip row toggles between
  // "one category" and "everything" without a separate reset control.
  const toggleFilter = useCallback(
    (categoryId) => setFilter((current) => (current === categoryId ? null : categoryId)),
    [],
  );

  const ar = lang === 'ar';

  // First run after setup: the library folder exists but nothing is in it yet.
  // Point at the one screen that fixes that instead of an anonymous "no results".
  if (!hasLibrary && !loading) {
    return (
      <div className="empty empty--hero">
        <span className="empty__badge">
          <i className="ti ti-library-plus" aria-hidden="true" />
        </span>
        <p className="empty__title">{ar ? 'المكتبة فارغة' : 'The library is empty'}</p>
        <p className="empty__sub">
          {ar
            ? 'افتح صفحة المكتبة لإضافة أول برنامج، أو انسخ مجلدات البرامج مباشرة إلى مجلد software وسيظهر كل شيء هنا تلقائياً.'
            : 'Open the Library page to add your first app, or copy program folders straight into the software folder — either way they show up here on their own.'}
        </p>
        <button
          type="button"
          className="btn btn--primary btn--lg"
          onClick={() => window.dispatchEvent(new CustomEvent('sf:goto-tab', { detail: 'library' }))}
        >
          <i className="ti ti-plus" aria-hidden="true" />
          {ar ? 'إضافة برنامج' : 'Add an application'}
        </button>
      </div>
    );
  }

  return (
    <div className="explore">
      <div className={`chiprow${chips.className}`} ref={chips.ref} role="tablist" aria-label={ar ? 'الفئات' : 'Categories'}>
        <button
          type="button"
          className={`chip${filter === null ? ' is-active' : ''}`}
          onClick={() => setFilter(null)}
          role="tab"
          aria-selected={filter === null}
        >
          <i className="ti ti-layout-grid" aria-hidden="true" />
          {ar ? 'الكل' : 'All'}
          <span className="chip__count">{allCount}</span>
        </button>

        {categories.map((category) => (
          <button
            key={category.id}
            type="button"
            className={`chip${filter === category.id ? ' is-active' : ''}`}
            onClick={() => toggleFilter(category.id)}
            role="tab"
            aria-selected={filter === category.id}
          >
            <i className={`ti ${category.icon || 'ti-folder'}`} aria-hidden="true" />
            {lang === 'ar' && category.nameAr ? category.nameAr : category.name}
            <span className="chip__count">{category.ids.length}</span>
          </button>
        ))}
      </div>

      <TypeBar {...types} />

      {counts.all > 0 && groups.length === 0
        ? <NothingOfType type={type} onShowAll={() => setType('all')} />
        : <AppStream groups={groups} onInfo={onInfo} resetKey={[filter, type, searchQuery]} />}
    </div>
  );
}
