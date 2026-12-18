import React, { useMemo } from 'react';
import AppStream from '../AppStream.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { useCatalog } from '../../context/CatalogContext.jsx';
import { buildGroups } from '../../lib/filter.js';

/** One category, split into its sections, filtered by the search box. */
export default function CategoryTab({ categoryId, searchQuery = '', onInfo }) {
  const { lang } = useLang();
  const { categories, apps } = useCatalog();

  const groups = useMemo(
    () => buildGroups({ categories, apps, categoryId, query: searchQuery, lang }),
    [categories, apps, categoryId, searchQuery, lang],
  );

  // Headers always render, even for a single-section category: the header is
  // where the select-all control lives.
  return <AppStream groups={groups} onInfo={onInfo} resetKey={[categoryId, searchQuery]} />;
}
