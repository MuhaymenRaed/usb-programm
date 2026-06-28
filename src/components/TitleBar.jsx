import React, { useEffect, useState } from 'react';
import { useLang } from '../context/LangContext.jsx';

/**
 * Custom themed title bar for the frameless Electron window.
 * The whole bar is a drag region (-webkit-app-region: drag); the brand and
 * window controls opt out so they stay interactive. Falls back to a plain
 * brand strip (no controls) when not running inside Electron.
 */
export default function TitleBar() {
  const { t } = useLang();
  const wc = typeof window !== 'undefined' ? window.serviceFlash?.windowControls : null;
  const [isMax, setIsMax] = useState(false);

  useEffect(() => {
    if (!wc) return;
    wc.isMaximized().then(setIsMax).catch(() => {});
    return wc.onMaximizeChange(setIsMax);
  }, [wc]);

  return (
    <header className="titlebar">
      <div className="titlebar-brand">
        <span className="titlebar-logo">
          <i className="ti ti-bolt" aria-hidden="true" />
        </span>
        <span className="titlebar-title">{t.appName}</span>
        <span className="titlebar-sep" aria-hidden="true">•</span>
        <span className="titlebar-sub">{t.appSub}</span>
      </div>

      <div className="titlebar-spacer" />

      {wc && (
        <div className="titlebar-controls">
          <button className="tb-btn" onClick={() => wc.minimize()} aria-label="Minimize" title="Minimize">
            <i className="ti ti-minus" aria-hidden="true" />
          </button>
          <button className="tb-btn" onClick={() => wc.maximizeToggle()} aria-label="Maximize" title={isMax ? 'Restore' : 'Maximize'}>
            <i className={`ti ${isMax ? 'ti-copy' : 'ti-square'}`} aria-hidden="true" />
          </button>
          <button className="tb-btn tb-btn--close" onClick={() => wc.close()} aria-label="Close" title="Close">
            <i className="ti ti-x" aria-hidden="true" />
          </button>
        </div>
      )}
    </header>
  );
}
