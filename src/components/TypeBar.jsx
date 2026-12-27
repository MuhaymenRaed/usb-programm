import React, { useCallback, useMemo, useState } from 'react';
import { useLang } from '../context/LangContext.jsx';
import { useSelection, useSelectionCount } from '../context/SelectionContext.jsx';
import { moveWithArrows } from '../lib/arrowKeys.js';
import { countTypes, onlyType } from '../lib/filter.js';

const TYPES = [
  { value: 'all', en: 'All', ar: 'الكل' },
  { value: 'program', en: 'Programs', ar: 'البرامج' },
  { value: 'files', en: 'Folders & archives', ar: 'المجلدات والملفات المضغوطة' },
];

/** The button names what it takes. */
const SELECT = {
  all: { en: 'Select all', ar: 'تحديد الكل' },
  program: { en: 'Select all programs', ar: 'تحديد كل البرامج' },
  files: { en: 'Select all folders & archives', ar: 'تحديد كل المجلدات والملفات المضغوطة' },
};
const DESELECT = { en: 'Deselect all', ar: 'إلغاء تحديد الكل' };

/** When a search leaves nothing of the half that was chosen. */
const NOTHING = {
  program: { en: 'No programs among these', ar: 'لا توجد برامج هنا' },
  files: { en: 'No folders or archives among these', ar: 'لا توجد مجلدات أو ملفات مضغوطة هنا' },
};

/** The groups of a page, narrowed to one type, with what the bar needs to know. */
export function useTypes(everything) {
  const [type, setType] = useState('all');
  const counts = useMemo(() => countTypes(everything), [everything]);
  const groups = useMemo(() => onlyType(everything, type), [everything, type]);
  return { type, setType, counts, groups };
}

/**
 * The bar above the programs, on All software and in every category: programs,
 * or folders and archives, or both — and one button that takes everything the
 * page shows. Installers and loose files are used differently, so each half can
 * be taken whole.
 */
export default function TypeBar({ type, setType, counts, groups }) {
  const { lang } = useLang();
  const { setMany } = useSelection();
  const ar = lang === 'ar';

  const ids = useMemo(() => groups.flatMap((group) => group.ids), [groups]);
  const selected = useSelectionCount(ids);
  const all = ids.length > 0 && selected === ids.length;

  // One button, both directions: pressing it again undoes it.
  const toggleAll = useCallback(() => setMany(ids, !all), [setMany, ids, all]);

  if (counts.all === 0) return null;
  const word = (entry) => (ar ? entry.ar : entry.en);

  return (
    <div className="typebar">
      <div
        className="seg seg--three typebar__types"
        role="radiogroup"
        aria-label={ar ? 'نوع المحتوى' : 'Kind of content'}
        onKeyDown={moveWithArrows}
      >
        <span className="seg__pill" style={{ '--i': TYPES.findIndex(({ value }) => value === type) }} aria-hidden="true" />
        {TYPES.map((entry) => (
          <button
            key={entry.value}
            type="button"
            role="radio"
            aria-checked={type === entry.value}
            tabIndex={type === entry.value ? 0 : -1}
            className={`seg__btn${type === entry.value ? ' is-on' : ''}`}
            onClick={() => setType(entry.value)}
            disabled={counts[entry.value] === 0 && type !== entry.value}
          >
            {word(entry)}
            <span className="typebar__count">{counts[entry.value]}</span>
          </button>
        ))}
      </div>

      <span className="typebar__hint">
        {selected > 0
          ? (ar ? `${selected} من ${ids.length} محدَّد` : `${selected} of ${ids.length} selected`)
          : (ar ? 'اضغط على أي برنامج لتحديده' : 'Click any program to select it')}
      </span>

      {ids.length > 0 && (
        <button
          type="button"
          className={`btn btn--quiet${all ? ' is-on' : ''}`}
          onClick={toggleAll}
          aria-pressed={all}
        >
          <i className={`ti ${all ? 'ti-square-off' : 'ti-checkbox'}`} aria-hidden="true" />
          {word(all ? DESELECT : SELECT[type])}
        </button>
      )}
    </div>
  );
}

/** For the empty page: why it is empty, and the way back to everything. */
export function NothingOfType({ type, onShowAll }) {
  const { lang } = useLang();
  const ar = lang === 'ar';
  return (
    <div className="empty">
      <i className="ti ti-filter-off" aria-hidden="true" />
      <p className="empty__title">{ar ? NOTHING[type].ar : NOTHING[type].en}</p>
      <button type="button" className="btn btn--quiet empty__action" onClick={onShowAll}>
        {ar ? 'عرض الكل' : 'Show all'}
      </button>
    </div>
  );
}
