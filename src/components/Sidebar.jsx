import React, { useId, useState } from 'react';
import { useLang } from '../context/LangContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import { useCatalog } from '../context/CatalogContext.jsx';
import { useUpdates } from '../context/UpdatesContext.jsx';
import { useMediaQuery } from '../hooks/useMediaQuery.js';
import UpdateCard, { hasUpdateNews } from './UpdateCard.jsx';
import { APP_ICON } from '../lib/brand.js';
import { appsCount } from '../lib/count.js';

const SYSTEM_ITEMS = [
  { id: 'library', icon: 'ti-library-plus', labelKey: 'navLibrary' },
  { id: 'sysinfo', icon: 'ti-device-desktop-analytics', labelKey: 'navSysInfo' },
  { id: 'settings', icon: 'ti-settings', labelKey: 'navSettings' },
  { id: 'about', icon: 'ti-info-circle', labelKey: 'navAbout' },
];

/**
 * The app's own updates, at the foot of the sidebar. On a narrow window the
 * sidebar is a rail of icons with no room for a card, so there it waits behind
 * one of them.
 */
function SidebarUpdate() {
  const { lang } = useLang();
  const { state } = useUpdates();
  const rail = useMediaQuery('(max-width: 980px)');
  const id = useId().replace(/:/g, '');

  if (!hasUpdateNews(state)) return null;
  if (!rail) return <UpdateCard />;

  const label = lang === 'ar' ? 'تحديث البرنامج' : 'App update';
  return (
    <>
      <button
        type="button"
        className="icon-btn updrail"
        popovertarget={id}
        style={{ anchorName: `--${id}` }}
        title={label}
        aria-label={label}
      >
        <i className="ti ti-sparkles" aria-hidden="true" />
      </button>
      <div id={id} popover="auto" className="updpop" style={{ positionAnchor: `--${id}` }}>
        <UpdateCard />
      </div>
    </>
  );
}

/**
 * Navigation. Categories are not hard-coded — they come from whatever the scan
 * found in the software folder. Add a folder to the drive, or an app through
 * the Library page, and it appears here.
 *
 * Every item carries a `title`, because on a narrow window the rail collapses
 * to icons only and the tooltip is then the label.
 */
export default function Sidebar({ activeTab, setActiveTab }) {
  const { t, lang, toggleLang } = useLang();
  const { theme, toggleTheme } = useTheme();
  const { categories, appCount, hasLibrary, rescan, loading } = useCatalog();
  const { state: update } = useUpdates();
  const [rescanning, setRescanning] = useState(false);

  const ar = lang === 'ar';

  const handleRescan = async () => {
    setRescanning(true);
    try {
      await rescan();
    } finally {
      setRescanning(false);
    }
  };

  const allLabel = ar ? 'كل البرامج' : 'All software';

  // After "Later" the card is gone, but the version is still on offer: then the
  // version number says so, for whoever looks.
  const waiting = update?.later ? update.version : null;

  return (
    <aside className="sidebar">
      <div className="sidebar__brand">
        {/* The portrait in its gold ring — the very image on the taskbar. */}
        <img className="sidebar__logo" src={APP_ICON} alt="" draggable="false" />
        {/* The Arabic wordmark leads, as on the shop sign; it carries its own
            lang/dir so it is shaped correctly in the English interface too. */}
        <span className="sidebar__names">
          <bdi className="sidebar__name" lang="ar" dir="rtl">{t.appNameAr}</bdi>
          <span className="sidebar__sub" lang="en" dir="ltr">{t.appName}</span>
        </span>
      </div>

      <button
        type="button"
        className={`drive${hasLibrary ? ' is-ready' : ''}`}
        onClick={handleRescan}
        title={ar ? 'إعادة فحص مجلد البرامج' : 'Rescan the software folder'}
      >
        <i className={`ti ${rescanning || loading ? 'ti-loader-2 spin' : 'ti-circle-filled'} drive__icon`} aria-hidden="true" />
        <span className="drive__text">
          {hasLibrary ? (
            <>
              <span className="drive__title">{appsCount(appCount, lang)}</span>
              <span className="drive__meta">{ar ? 'جاهزة دون إنترنت' : 'ready offline'}</span>
            </>
          ) : (
            <span className="drive__meta">{ar ? 'المكتبة فارغة' : 'The library is empty'}</span>
          )}
        </span>
        <i className="ti ti-refresh drive__refresh" aria-hidden="true" />
      </button>

      <nav className="nav" aria-label={ar ? 'التنقل' : 'Navigation'}>
        <button
          type="button"
          className={`nav__item nav__item--wide${activeTab === 'explore' ? ' is-active' : ''}`}
          onClick={() => setActiveTab('explore')}
          title={allLabel}
          aria-current={activeTab === 'explore' ? 'page' : undefined}
        >
          <i className="ti ti-layout-grid" aria-hidden="true" />
          <span>{allLabel}</span>
          <span className="nav__badge">{appCount}</span>
        </button>

        <div className="nav__label">{ar ? 'الفئات' : 'Categories'}</div>
        <div className="nav__scroll">
          {categories.map((category) => {
            const label = ar && category.nameAr ? category.nameAr : category.name;
            return (
              <button
                key={category.id}
                type="button"
                className={`nav__item${activeTab === category.id ? ' is-active' : ''}`}
                onClick={() => setActiveTab(category.id)}
                style={category.color ? { '--nav-tint': category.color } : undefined}
                title={label}
                aria-current={activeTab === category.id ? 'page' : undefined}
              >
                <i className={`ti ${category.icon || 'ti-folder'}`} aria-hidden="true" />
                <span>{label}</span>
                <span className="nav__badge">{category.ids.length}</span>
              </button>
            );
          })}
          {categories.length === 0 && !loading && (
            <p className="nav__empty">{ar ? 'لا توجد فئات بعد' : 'No categories yet'}</p>
          )}
        </div>

        <div className="nav__label">{t.navGroupSystem}</div>
        {SYSTEM_ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`nav__item${activeTab === item.id ? ' is-active' : ''}`}
            onClick={() => setActiveTab(item.id)}
            title={t[item.labelKey]}
            aria-current={activeTab === item.id ? 'page' : undefined}
          >
            <i className={`ti ${item.icon}`} aria-hidden="true" />
            <span>{t[item.labelKey]}</span>
          </button>
        ))}
      </nav>

      <SidebarUpdate />

      <div className="sidebar__foot">
        <button
          type="button"
          className="icon-btn"
          onClick={toggleTheme}
          title={theme === 'dark' ? (ar ? 'المظهر الفاتح' : 'Light theme') : (ar ? 'المظهر الداكن' : 'Dark theme')}
          aria-label={ar ? 'تبديل المظهر' : 'Toggle theme'}
        >
          <i className={`ti ${theme === 'dark' ? 'ti-sun' : 'ti-moon'}`} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="icon-btn icon-btn--text"
          onClick={toggleLang}
          title={lang === 'en' ? 'العربية' : 'English'}
          aria-label={ar ? 'تغيير اللغة' : 'Change language'}
          lang={lang === 'en' ? 'ar' : 'en'}
        >
          {lang === 'en' ? 'ع' : 'EN'}
        </button>
        {waiting ? (
          <button
            type="button"
            className="sidebar__version sidebar__version--new"
            onClick={() => setActiveTab('settings')}
            title={ar ? `الإصدار ${waiting} متوفر` : `Version ${waiting} is available`}
          >
            <i className="ti ti-sparkles" aria-hidden="true" />
            {waiting}
          </button>
        ) : (
          <span className="sidebar__version">{t.version}</span>
        )}
      </div>
    </aside>
  );
}
