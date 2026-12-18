import React, { memo, useCallback } from 'react';
import { useLang } from '../context/LangContext.jsx';
import { useSelection, useSelectionCount } from '../context/SelectionContext.jsx';

/**
 * Section header with a tri-state select-all box (empty · mixed · full).
 *
 * This is the "check a whole category" control — one click selects every app
 * under the heading, which the action bar can then download as a single batch.
 * Shared by the per-category view and the Explore stream so the two behave
 * identically.
 *
 * It stays in reach while its section scrolls by: in place it is plain text on
 * the page, and once it sticks to the top it becomes a small floating pill. In
 * the honeycomb it is a cell like any other, filled with gold.
 */
function SectionHeader({ title, icon, count, ids }) {
  const { lang } = useLang();
  const { setMany } = useSelection();

  const selectedCount = useSelectionCount(ids);
  const all = selectedCount > 0 && selectedCount === ids.length;
  const some = selectedCount > 0 && !all;
  const ar = lang === 'ar';

  const handleToggleAll = useCallback(() => setMany(ids, !all), [setMany, ids, all]);

  return (
    <header className="cat-head">
      <div className="cat-head__pill">
        <button
          type="button"
          className={`cat-head__check${all ? ' is-all' : ''}${some ? ' is-some' : ''}`}
          onClick={handleToggleAll}
          aria-label={all ? (ar ? 'إلغاء تحديد الكل' : 'Deselect all') : (ar ? 'تحديد الكل' : 'Select all')}
          title={all
            ? (ar ? 'إلغاء تحديد الكل في هذا القسم' : 'Deselect all in this section')
            : (ar ? 'تحديد كل البرامج في هذا القسم' : 'Select every app in this section')}
        >
          <i className={`ti ${some ? 'ti-minus' : 'ti-check'}`} aria-hidden="true" />
        </button>

        <i className={`cat-head__icon ti ${icon || 'ti-folder'}`} aria-hidden="true" />
        <h2 className="cat-head__title" title={title}>{title}</h2>
        <span className="cat-head__count">{count ?? ids.length}</span>

        {selectedCount > 0 && (
          <span className="cat-head__selected">
            {selectedCount} {ar ? 'محدَّد' : 'selected'}
          </span>
        )}
      </div>
    </header>
  );
}

export default memo(SectionHeader);
