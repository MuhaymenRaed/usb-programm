import React, { useEffect, useState } from 'react';
import { useLang } from '../context/LangContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';

const NAV_ITEMS_SOFTWARE = [
  { id: 'sysinfo',   icon: 'ti-device-desktop-analytics', labelKey: 'navSysInfo' },
  { id: 'drivers',   icon: 'ti-cpu',                      labelKey: 'navDrivers' },
  { id: 'browsers',  icon: 'ti-world',                    labelKey: 'navBrowsers' },
  { id: 'testing',   icon: 'ti-gauge',                    labelKey: 'navTesting' },
  { id: 'tweaks',    icon: 'ti-adjustments',              labelKey: 'navTweaks' },
  { id: 'utilities', icon: 'ti-tool',                     labelKey: 'navUtilities' },
  { id: 'media',     icon: 'ti-palette',                  labelKey: 'navMedia' },
];

const NAV_ITEMS_SYSTEM = [
  { id: 'settings', icon: 'ti-settings',    labelKey: 'navSettings' },
  { id: 'about',    icon: 'ti-info-circle', labelKey: 'navAbout' }
];

export default function Sidebar({ activeTab, setActiveTab }) {
  const { t, lang, toggleLang } = useLang();
  const { theme, toggleTheme } = useTheme();
  const [usbConnected, setUsbConnected] = useState(true);

  useEffect(() => {
    if (window.serviceFlash) {
      window.serviceFlash.getUsbStatus().then((status) => {
        setUsbConnected(Boolean(status?.connected));
      });
    }
  }, []);

  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <div className="brand-logo">
          <div className="brand-logo-icon">
            <i className="ti ti-usb" aria-hidden="true"></i>
          </div>
          {t.appName}
        </div>
        <div className="brand-ar">{t.appNameAr}</div>
        <div className="brand-sub">{t.appSub}</div>
      </div>

      <div className={`usb-status ${usbConnected ? '' : 'disconnected'}`}>
        <i className="ti ti-usb usb-status-icon" aria-hidden="true"></i>
        <span>{usbConnected ? t.usbConnected : t.usbDisconnected}</span>
        <div className="usb-dot"></div>
      </div>

      <nav className="nav-section">
        <div className="nav-label">{t.navGroupSoftware}</div>
        {NAV_ITEMS_SOFTWARE.map((item) => (
          <button
            key={item.id}
            className={`nav-item ${activeTab === item.id ? 'active' : ''}`}
            onClick={() => setActiveTab(item.id)}
          >
            <i className={`ti ${item.icon}`} aria-hidden="true"></i>
            <span>{t[item.labelKey]}</span>
            {item.badge && <span className="nav-badge">{item.badge}</span>}
          </button>
        ))}

        <div className="nav-label" style={{ marginTop: 8 }}>
          {t.navGroupSystem}
        </div>
        {NAV_ITEMS_SYSTEM.map((item) => (
          <button
            key={item.id}
            className={`nav-item ${activeTab === item.id ? 'active' : ''}`}
            onClick={() => setActiveTab(item.id)}
          >
            <i className={`ti ${item.icon}`} aria-hidden="true"></i>
            <span>{t[item.labelKey]}</span>
          </button>
        ))}
      </nav>

      <div className="sidebar-footer">
        <div className="footer-controls">
          <button
            className={`ctrl-btn ${theme === 'dark' ? 'active' : ''}`}
            onClick={toggleTheme}
            title="Toggle theme"
            aria-label="Toggle theme"
          >
            <i className={`ti ${theme === 'dark' ? 'ti-moon' : 'ti-sun'}`} aria-hidden="true"></i>
          </button>
          <button
            className="ctrl-btn ctrl-lang-btn"
            onClick={toggleLang}
            title="Toggle language"
            aria-label="Toggle language"
          >
            {lang === 'en' ? 'ع' : 'EN'}
          </button>
        </div>
        <span className="footer-version">{t.version}</span>
      </div>
    </aside>
  );
}
