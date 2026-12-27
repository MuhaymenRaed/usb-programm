import React, { useRef, useEffect } from 'react';
import { useLang } from '../context/LangContext.jsx';
import { useCatalog } from '../context/CatalogContext.jsx';
import { useAllDownloads } from '../context/DownloadsContext.jsx';
import { ACTIVE_STAGES } from '../lib/stageLabels.js';
import WindowControls, { hasWindowControls } from './WindowControls.jsx';
import ViewMenu from './ViewMenu.jsx';
import InstallPill from './InstallPill.jsx';

const STATIC_TITLES = {
  explore: { en: 'All software', ar: 'كل البرامج' },
  library: { en: 'Library', ar: 'المكتبة' },
  sysinfo: { en: 'Device info', ar: 'معلومات الجهاز' },
  settings: { en: 'Settings', ar: 'الإعدادات' },
  about: { en: 'About', ar: 'من نحن' },
};

const STATIC_SUBS = {
  explore: { en: 'Pick programs, then install or download them', ar: 'حدّد ما تشاء، ثم ثبّتها أو نزّلها دفعة واحدة' },
  library: { en: 'Add software to this drive and file it into categories', ar: 'أضف البرامج إلى الفلاش ونظّمها في فئات' },
  sysinfo: { en: 'Hardware and operating system of this PC', ar: 'عتاد هذا الحاسوب ونظام تشغيله' },
  settings: { en: 'How the app looks and behaves', ar: 'مظهر التطبيق وسلوكه' },
  about: { en: 'Who we are and how to reach us', ar: 'من نحن وكيف تتواصل معنا' },
};

/**
 * The page header — and, in the frameless window, the title bar too: the
 * whole row is a drag region, with the window controls at its trailing end.
 */
export default function TopBar({ activeTab, searchQuery, setSearchQuery, isSearching, searchable = true }) {
  const { lang } = useLang();
  const { getCategory } = useCatalog();
  const downloads = useAllDownloads();
  const inputRef = useRef(null);

  const ar = lang === 'ar';
  const active = downloads.filter((item) => ACTIVE_STAGES.has(item.stage)).length;

  // Ctrl+F and "/" focus the search box — the fastest way to find one app in a
  // library of several hundred. Escape inside it clears and leaves it.
  useEffect(() => {
    if (!searchable) return undefined;
    const onKeyDown = (event) => {
      const typingElsewhere = /^(INPUT|TEXTAREA)$/.test(event.target.tagName);
      const shortcut = (event.key === 'f' && (event.ctrlKey || event.metaKey)) || (event.key === '/' && !typingElsewhere);
      if (!shortcut) return;
      event.preventDefault();
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [searchable]);

  const handleSearchKey = (event) => {
    if (event.key !== 'Escape') return;
    if (searchQuery) setSearchQuery('');
    else event.currentTarget.blur();
  };

  const category = getCategory(activeTab);
  let title;
  let subtitle;

  if (isSearching) {
    title = ar ? 'نتائج البحث' : 'Search results';
    subtitle = ar ? `البحث في كل الفئات عن "${searchQuery}"` : `Searching every category for “${searchQuery}”`;
  } else if (category) {
    title = ar && category.nameAr ? category.nameAr : category.name;
    subtitle = (ar && category.descAr) || category.desc ||
      (ar ? 'متوفّر على الفلاش — دون إنترنت' : 'On this drive — no internet needed');
  } else {
    title = STATIC_TITLES[activeTab]?.[ar ? 'ar' : 'en'] || '';
    subtitle = STATIC_SUBS[activeTab]?.[ar ? 'ar' : 'en'] || '';
  }

  return (
    <header className={`topbar${hasWindowControls() ? '' : ' topbar--web'}`}>
      <div className="topbar__titles">
        <h2 className="topbar__title">{title}</h2>
        {subtitle && <p className="topbar__sub">{subtitle}</p>}
      </div>

      {searchable && (
        <div className="search">
          <i className="ti ti-search" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            placeholder={ar ? 'ابحث في كل البرامج' : 'Search all software'}
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            onKeyDown={handleSearchKey}
            aria-label={ar ? 'بحث' : 'Search'}
            spellCheck="false"
          />
          {searchQuery ? (
            <button type="button" className="search__clear" onClick={() => setSearchQuery('')} aria-label={ar ? 'مسح' : 'Clear'}>
              <i className="ti ti-x" aria-hidden="true" />
            </button>
          ) : (
            <kbd className="search__kbd" aria-hidden="true">Ctrl F</kbd>
          )}
        </div>
      )}

      {searchable && <ViewMenu />}

      <InstallPill />

      <button
        type="button"
        className={`icon-btn icon-btn--badge${active > 0 ? ' is-active' : ''}`}
        onClick={() => window.dispatchEvent(new CustomEvent('sf:downloads-toggle'))}
        title={ar ? 'التنزيلات' : 'Downloads'}
        aria-label={ar ? 'التنزيلات' : 'Downloads'}
      >
        <i className="ti ti-download" aria-hidden="true" />
        {active > 0 && <span className="icon-btn__badge">{active}</span>}
      </button>

      <WindowControls />
    </header>
  );
}
