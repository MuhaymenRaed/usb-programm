import React, { useEffect, useMemo, useRef, useState } from 'react';
import AppIcon from './AppIcon.jsx';
import Toggle from './Toggle.jsx';
import { useLang } from '../context/LangContext.jsx';
import { useCatalog } from '../context/CatalogContext.jsx';
import { buildGroups, narrow } from '../lib/filter.js';
import { notChanged } from '../lib/directText.js';

/**
 * Which programs the app installs itself, for the whole library at once.
 *
 * The same switch is on the page of every program; this is for the admin who has
 * two hundred of them already and wants to decide in one go: everything, a whole
 * category, or one after the other.
 */
export default function DirectInstalls({ onClose }) {
  const { lang } = useLang();
  const { categories, apps, writable, setDirectInstall } = useCatalog();
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState(() => new Map()); // id → { on, change }, until the library says so too
  const [failed, setFailed] = useState([]);
  const boxRef = useRef(null);
  const ar = lang === 'ar';

  useEffect(() => {
    boxRef.current.focus({ preventScroll: true });
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const groups = useMemo(
    () => narrow(buildGroups({ categories, apps, query, lang, useSections: false }), (app) => app.canInstall),
    [categories, apps, query, lang],
  );

  const isOn = (app) => chosen.get(app.id)?.on ?? app.directInstall;
  const count = (list) => list.filter(isOn).length;

  const change = async (list, on) => {
    const ids = list.filter((app) => isOn(app) !== on).map((app) => app.id);
    const mine = Symbol('change'); // a switch may be pressed again before this is written
    setFailed([]);
    setChosen((current) => new Map([...current, ...ids.map((id) => [id, { on, change: mine }])]));
    const result = await setDirectInstall(ids, on);
    setChosen((current) => new Map([...current].filter(([, choice]) => choice.change !== mine)));
    setFailed(result?.failed || list.map(({ name }) => ({ name, reason: 'read-only' })));
  };

  const shown = groups.flatMap((group) => group.apps);
  const title = ar ? 'التثبيت المباشر' : 'Direct install';

  return (
    <>
      <div className="drawer-scrim" onClick={onClose} aria-hidden="true" />
      <aside className="drawer directs" role="dialog" aria-modal="true" aria-label={title} ref={boxRef} tabIndex={-1}>
        <header className="drawer__head">
          <div className="drawer__titles">
            <h2 className="drawer__title">{title}</h2>
            <p className="directs__intro">
              {ar
                ? 'ما تُشغّله هنا يثبّته التطبيق بنفسه، برنامجاً بعد آخر. وما سواه يُحفظ في مجلد التنزيلات.'
                : 'The app installs what is switched on here, one program after another. Everything else is saved to the Downloads folder.'}
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={ar ? 'إغلاق' : 'Close'}>
            <i className="ti ti-x" aria-hidden="true" />
          </button>
        </header>

        <div className="directs__bar">
          <div className="search directs__search">
            <i className="ti ti-search" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={ar ? 'ابحث عن برنامج' : 'Find a program'}
              aria-label={ar ? 'ابحث عن برنامج' : 'Find a program'}
              spellCheck="false"
            />
          </div>
          {shown.length > 0 && (
            <GroupSwitch
              name={query.trim() ? (ar ? 'النتائج' : 'Results') : (ar ? 'الكل' : 'All')}
              on={count(shown)}
              of={shown.length}
              onChange={(on) => change(shown, on)}
              disabled={!writable}
            />
          )}
        </div>

        {!writable && (
          <p className="direct__failed directs__note">
            {ar ? 'مجلد البرامج للقراءة فقط، لذا لا يمكن تغيير هذا الآن.' : 'The software folder is read-only, so this cannot be changed right now.'}
          </p>
        )}
        {failed.length > 0 && <p className="direct__failed directs__note" role="alert">{notChanged(failed, lang)}</p>}

        <div className="directs__list">
          {groups.map((group) => (
            <section className="directs__group" key={group.key}>
              <GroupSwitch
                name={group.title}
                on={count(group.apps)}
                of={group.apps.length}
                onChange={(on) => change(group.apps, on)}
                disabled={!writable}
              />
              {group.apps.map((app) => {
                const name = ar && app.nameAr ? app.nameAr : app.name;
                return (
                  <label className="directs__row" key={app.id}>
                    <AppIcon appId={app.id} name={app.name} offline={app.offline} size="sm" />
                    <bdi className="directs__name bidi">{name}</bdi>
                    <Toggle on={isOn(app)} onChange={(on) => change([app], on)} disabled={!writable} label={name} />
                  </label>
                );
              })}
            </section>
          ))}

          {groups.length === 0 && (
            <div className="empty">
              <p className="empty__title">
                {query.trim()
                  ? (ar ? 'لا يوجد برنامج بهذا الاسم' : 'No program with that name')
                  : (ar ? 'لا توجد برامج بعد' : 'No programs yet')}
              </p>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}

/** On once everything in the group is; switching it decides for all of them. */
function GroupSwitch({ name, on, of, onChange, disabled }) {
  const { lang } = useLang();
  const tally = lang === 'ar' ? `${on} من ${of}` : `${on} of ${of}`;
  return (
    <label className="directs__all">
      <span className="directs__groupname">{name}</span>
      <span className="directs__tally">{tally}</span>
      <Toggle on={on === of} mixed={on > 0 && on < of} onChange={onChange} disabled={disabled} label={`${name}, ${tally}`} />
    </label>
  );
}
