import React, { useMemo, useState, useCallback } from 'react';
import AppStream from '../AppStream.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { useCatalog } from '../../context/CatalogContext.jsx';
import { useSelection, useSelectionCount } from '../../context/SelectionContext.jsx';
import { buildGroups } from '../../lib/filter.js';
import { useSideScroll } from '../../hooks/useSideScroll.js';
import { appsCount } from '../../lib/count.js';

/**
 * Explore — every category in one continuous, infinitely scrolling stream.
 *
 * This is the "browse and grab as you go" surface: no paging, no tab hopping.
 * The chip row across the top jumps to a category without leaving the page, and
 * a filter narrows the stream to a subset when the whole library is too much.
 */
export default function ExploreTab({ searchQuery = '', onInfo }) {
  const { lang } = useLang();
  const { categories, apps, hasLibrary, loading } = useCatalog();
  const { setMany } = useSelection();
  const [filter, setFilter] = useState(null); // null = everything
  const chips = useSideScroll([categories.length, lang]);

  const groups = useMemo(
    () => buildGroups({ categories, apps, categoryId: filter, query: searchQuery, lang, useSections: false }),
    [categories, apps, filter, searchQuery, lang],
  );

  const visibleIds = useMemo(() => groups.flatMap((group) => group.ids), [groups]);

  // What "All" would show, whichever category is filtered right now.
  const allCount = useMemo(
    () => (filter === null
      ? visibleIds.length
      : buildGroups({ categories, apps, query: searchQuery, lang, useSections: false })
        .reduce((sum, group) => sum + group.ids.length, 0)),
    [filter, visibleIds.length, categories, apps, searchQuery, lang],
  );

  // One button, both directions: pressing it again undoes it. Anything else
  // leaves the only way to clear a 400-app selection buried in the action bar.
  const selectedShown = useSelectionCount(visibleIds);
  const allShownSelected = visibleIds.length > 0 && selectedShown === visibleIds.length;

  const toggleAllShown = useCallback(
    () => setMany(visibleIds, !allShownSelected),
    [setMany, visibleIds, allShownSelected],
  );

  // Clicking an active chip clears the filter, so the chip row toggles between
  // "one category" and "everything" without a separate reset control.
  const toggleFilter = useCallback(
    (categoryId) => setFilter((current) => (current === categoryId ? null : categoryId)),
    [],
  );

  const ar = lang === 'ar';
  const totalShown = visibleIds.length;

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

      {totalShown > 0 && (
        <div className="explore__bar">
          <span className="explore__hint">
            {selectedShown > 0
              ? (ar
                ? `${selectedShown} من ${totalShown} محدَّد`
                : `${selectedShown} of ${totalShown} selected`)
              : (ar
                ? `${appsCount(totalShown, lang)} — اضغط على أي برنامج لتحديده`
                : `${appsCount(totalShown, lang)} — click any program to select it`)}
          </span>
          <button
            type="button"
            className={`btn btn--quiet${allShownSelected ? ' is-on' : ''}`}
            onClick={toggleAllShown}
            aria-pressed={allShownSelected}
          >
            <i className={`ti ${allShownSelected ? 'ti-square-off' : 'ti-checkbox'}`} aria-hidden="true" />
            {allShownSelected
              ? (ar ? 'إلغاء تحديد الكل' : 'Deselect all')
              : (ar ? 'تحديد الكل' : 'Select all')}
          </button>
        </div>
      )}

      <AppStream groups={groups} onInfo={onInfo} resetKey={[filter, searchQuery]} />
    </div>
  );
}
