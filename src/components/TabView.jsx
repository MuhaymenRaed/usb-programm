import React from 'react';
import { useLang } from '../context/LangContext.jsx';
import SectionHeader from './SectionHeader.jsx';
import AppCard from './AppCard.jsx';
import { APPS, LAYOUT } from '../data/catalog.js';

/**
 * Generic catalog-driven tab. Renders the sections defined in LAYOUT[tabKey],
 * pulling card metadata from APPS. Filters cards live by search query and
 * hides sections that end up empty.
 */
export default function TabView({ tabKey, searchQuery = '', searchAll = false }) {
  const { lang } = useLang();
  // searchAll → flatten every category so results span the whole catalog.
  const sections = searchAll ? Object.values(LAYOUT).flat() : (LAYOUT[tabKey] || []);
  const q = searchQuery.trim().toLowerCase();

  const matches = (id) => {
    const app = APPS[id];
    if (!app) return false;
    if (!q) return true;
    const haystack = `${app.name} ${app.desc || ''} ${app.descAr || ''}`.toLowerCase();
    return haystack.includes(q);
  };

  // De-duplicate ids across sections (an app may appear in more than one
  // category) so global search never renders the same card twice.
  const seen = new Set();
  const visibleSections = sections
    .map((sec) => ({
      ...sec,
      ids: sec.ids.filter((id) => {
        if (!matches(id) || seen.has(id)) return false;
        seen.add(id);
        return true;
      }),
    }))
    .filter((sec) => sec.ids.length > 0);

  if (visibleSections.length === 0) {
    return (
      <div className="tab-empty">
        <i className="ti ti-search-off" aria-hidden="true" />
        <span>{lang === 'ar' ? 'لا توجد نتائج مطابقة' : 'No matching apps'}</span>
      </div>
    );
  }

  return (
    <div>
      {visibleSections.map((sec, i) => {
        const title = typeof sec.title === 'string' ? sec.title : (sec.title[lang] || sec.title.en);
        return (
          <React.Fragment key={i}>
            <SectionHeader title={title} />
            <div className="card-grid">
              {sec.ids.map((id) => (
                <AppCard key={id} appId={id} {...APPS[id]} />
              ))}
            </div>
          </React.Fragment>
        );
      })}
    </div>
  );
}
