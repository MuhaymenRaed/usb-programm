import React, { useEffect, useState } from 'react';
import { useLang } from '../context/LangContext.jsx';

const HEADER_MAP = {
  sysinfo: ['navSysInfo', 'hdrSysInfoSub'],
  drivers: ['hdrDrivers', 'hdrDriversSub'],
  browsers: ['hdrBrowsers', 'hdrBrowsersSub'],
  testing: ['hdrTesting', 'hdrTestingSub'],
  tweaks: ['hdrTweaks', 'hdrTweaksSub'],
  utilities: ['hdrUtilities', 'hdrUtilitiesSub'],
  media: ['hdrMedia', 'hdrMediaSub'],
  settings: ['hdrSettings', 'hdrSettingsSub'],
  about: ['hdrAbout', 'hdrAboutSub']
};

export default function TopBar({ activeTab, searchQuery, setSearchQuery }) {
  const { t, lang } = useLang();
  const [titleKey, subKey] = HEADER_MAP[activeTab] || HEADER_MAP.drivers;

  // Mirror the Installation Manager's state for the header downloads button.
  const [dl, setDl] = useState({ count: 0, active: 0 });
  useEffect(() => {
    const onState = (e) => setDl(e.detail || { count: 0, active: 0 });
    window.addEventListener('sf:installer-state', onState);
    return () => window.removeEventListener('sf:installer-state', onState);
  }, []);

  const openInstaller = () => window.dispatchEvent(new CustomEvent('sf:installer-toggle'));

  return (
    <div className="main-header">
      <div style={{ flex: 1 }}>
        <div className="header-title">{t[titleKey]}</div>
        <div className="header-sub">{t[subKey]}</div>
      </div>

      <button
        className={`downloads-btn${dl.active > 0 ? ' downloads-btn--active' : ''}`}
        onClick={openInstaller}
        title={lang === 'ar' ? 'مدير التثبيت والتنزيلات' : 'Downloads & installs'}
        aria-label={lang === 'ar' ? 'مدير التثبيت والتنزيلات' : 'Downloads & installs'}
      >
        <i className="ti ti-download" aria-hidden="true"></i>
        {dl.active > 0 && <span className="downloads-btn__badge">{dl.active}</span>}
      </button>

      <div className="search-bar" role="search">
        <i className="ti ti-search" aria-hidden="true"></i>
        <input
          type="text"
          placeholder={t.searchPlaceholder}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          aria-label={t.searchPlaceholder}
        />
      </div>
    </div>
  );
}
