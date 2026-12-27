import React, { useMemo } from 'react';
import AppStream from '../AppStream.jsx';
import TypeBar, { NothingOfType, useTypes } from '../TypeBar.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { useCatalog } from '../../context/CatalogContext.jsx';
import { buildGroups } from '../../lib/filter.js';

/** One category, split into its sections, filtered by the search box. */
export default function CategoryTab({ categoryId, searchQuery = '', onInfo }) {
  const { lang } = useLang();
  const { categories, apps } = useCatalog();

  const everything = useMemo(
    () => buildGroups({ categories, apps, categoryId, query: searchQuery, lang }),
    [categories, apps, categoryId, searchQuery, lang],
  );
  const types = useTypes(everything);
  const { type, setType, counts, groups } = types;

  // Headers always render, even for a single-section category: the header is
  // where the select-all control of a section lives.
  return (
    <div className="explore">
      <TypeBar {...types} />
      {counts.all > 0 && groups.length === 0
        ? <NothingOfType type={type} onShowAll={() => setType('all')} />
        : <AppStream groups={groups} onInfo={onInfo} resetKey={[categoryId, type, searchQuery]} />}
    </div>
  );
}
