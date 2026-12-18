import React, { useMemo } from 'react';
import AppItem from './AppItem.jsx';
import SectionHeader from './SectionHeader.jsx';
import { useLang } from '../context/LangContext.jsx';
import { useSettings } from '../context/SettingsContext.jsx';
import { useInfiniteList } from '../hooks/useInfiniteList.js';

/**
 * The one list renderer used everywhere — a single category, a search result,
 * or the whole library in the Explore view — in whichever view was chosen.
 *
 * Programs are revealed a chunk at a time *across* category boundaries:
 * scrolling past the end of Drivers pulls in Browsers without a paging control.
 * Select-all in a header still covers every app in that group, including ones
 * that haven't been rendered yet — the ids come from the group, not the DOM.
 *
 * @param {Array} groups  [{ key, title, ids, apps }]
 */
export default function AppStream({ groups, onInfo, resetKey = [] }) {
  const { lang } = useLang();
  const { settings } = useSettings();

  const everything = useMemo(() => groups.flatMap((group) => group.apps), [groups]);

  const { visible, sentinelRef, hasMore, total, shown } = useInfiniteList(everything, {
    resetKey,
    initial: 60,
    chunk: 40,
  });

  // Hand the visible programs back to their groups, in order. `start` is where
  // a group begins if everything is counted in one run, its heading included:
  // the honeycomb is laid out that way.
  const { shelves, cells } = useMemo(() => {
    let left = visible.length;
    let start = 0;
    const out = [];
    for (const group of groups) {
      if (left <= 0) break;
      if (group.apps.length === 0) continue;
      const apps = group.apps.slice(0, left);
      out.push({ group, apps, start });
      left -= apps.length;
      start += apps.length + 1;
    }
    return { shelves: out, cells: start };
  }, [groups, visible.length]);

  const ar = lang === 'ar';

  if (everything.length === 0) {
    return (
      <div className="empty">
        <i className="ti ti-search-off" aria-hidden="true" />
        <p className="empty__title">{ar ? 'لا توجد نتائج' : 'Nothing here'}</p>
        <p className="empty__sub">
          {ar ? 'جرّب كلمة بحث أخرى أو تصفّح فئة مختلفة.' : 'Try a different search term, or browse another category.'}
        </p>
      </div>
    );
  }

  return (
    <div className="stream" data-shape={settings.viewShape} data-size={settings.viewSize}>
      {/* The numbers are for styles/views.css, which does all of the layout. */}
      <div className="stream__body" style={{ '--cells': cells }}>
        {shelves.map(({ group, apps, start }) => (
          <section
            className="shelf"
            key={group.key}
            aria-label={group.title}
            style={{ '--count': group.apps.length, '--start': start }}
          >
            <SectionHeader title={group.title} icon={group.icon} ids={group.ids} count={group.apps.length} />
            <div className="shelf__items">
              {apps.map((app) => (
                <AppItem key={app.id} app={app} onInfo={onInfo} />
              ))}
            </div>
          </section>
        ))}
      </div>

      {hasMore && (
        <div className="stream__sentinel" ref={sentinelRef}>
          <i className="ti ti-loader-2 spin" aria-hidden="true" />
          <span>
            {shown} / {total}
          </span>
        </div>
      )}
    </div>
  );
}
