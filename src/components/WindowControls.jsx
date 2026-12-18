import React, { useEffect, useState } from 'react';
import { useLang } from '../context/LangContext.jsx';

/**
 * Minimise / maximise / close for the frameless window.
 *
 * They live at the trailing end of the page header, which doubles as the
 * title bar (it is the drag region — see .topbar). One row of chrome instead
 * of a title bar stacked over a header that repeated the same brand.
 *
 * Renders nothing outside Electron, where there is no window to control.
 */
export default function WindowControls() {
  const { lang } = useLang();
  const wc = typeof window !== 'undefined' ? window.serviceFlash?.windowControls : null;
  const [isMax, setIsMax] = useState(false);

  useEffect(() => {
    if (!wc) return undefined;
    wc.isMaximized().then(setIsMax).catch(() => {});
    return wc.onMaximizeChange(setIsMax);
  }, [wc]);

  if (!wc) return null;

  const ar = lang === 'ar';
  const labels = {
    min: ar ? 'تصغير' : 'Minimize',
    max: isMax ? (ar ? 'استعادة' : 'Restore') : (ar ? 'تكبير' : 'Maximize'),
    close: ar ? 'إغلاق' : 'Close',
  };

  return (
    <div className="wc">
      <button type="button" className="wc__btn" onClick={() => wc.minimize()} aria-label={labels.min} title={labels.min}>
        <i className="ti ti-minus" aria-hidden="true" />
      </button>
      <button type="button" className="wc__btn" onClick={() => wc.maximizeToggle()} aria-label={labels.max} title={labels.max}>
        <i className={`ti ${isMax ? 'ti-copy' : 'ti-square'}`} aria-hidden="true" />
      </button>
      <button type="button" className="wc__btn wc__btn--close" onClick={() => wc.close()} aria-label={labels.close} title={labels.close}>
        <i className="ti ti-x" aria-hidden="true" />
      </button>
    </div>
  );
}

/** True when running inside the Electron shell (window controls exist). */
export const hasWindowControls = () =>
  typeof window !== 'undefined' && Boolean(window.serviceFlash?.windowControls);
