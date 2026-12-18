import React, { useState, useEffect, useCallback, useRef, memo } from 'react';
import AppIcon from './AppIcon.jsx';
import { useLang } from '../context/LangContext.jsx';
import { useCatalog } from '../context/CatalogContext.jsx';
import { useDownloads, useAllDownloads, ACTIVE_STAGES } from '../context/DownloadsContext.jsx';
import { downloadStatus } from '../lib/stageLabels.js';
import { appsCount } from '../lib/count.js';

/**
 * Downloads — a floating, draggable, resizable window listing every waiting,
 * running and finished download.
 *
 * It opens when a download starts, and again when the last one finishes, so the
 * technician is always shown where the files went: each finished program has a
 * button that opens its location, and the footer opens the Downloads folder.
 * Finished programs stay listed until they are cleared.
 *
 * It reads the shared store rather than subscribing to IPC itself, so opening
 * or closing it never disturbs a running batch, and the rows in the catalog
 * stay in lockstep with the rows here.
 */

const CANCELLED_DISMISS_MS = 5000;
const SIZE = { w: 480, h: 440, min_w: 360, min_h: 260 };
const EV_TOGGLE = 'sf:downloads-toggle';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/** Bottom corner on the far side from the sidebar, in either direction. */
function initialGeometry() {
  const rtl = document.documentElement.dir === 'rtl';
  return {
    x: rtl ? 28 : Math.max(20, window.innerWidth - SIZE.w - 28),
    y: Math.max(64, window.innerHeight - SIZE.h - 28),
    w: SIZE.w,
    h: SIZE.h,
  };
}

export default function DownloadsPanel() {
  const { lang } = useLang();
  const { getApp } = useCatalog();
  const { download, cancel, cancelAll, reveal, openFolder, dismiss, dismissFinished } = useDownloads();
  const items = useAllDownloads();

  const [open, setOpen] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [geom, setGeom] = useState(initialGeometry);

  const dragRef = useRef(null);
  const movedRef = useRef(false);
  const timersRef = useRef(new Map());
  const seenRef = useRef(new Set());
  const wasActiveRef = useRef(false);

  const ar = lang === 'ar';
  const active = items.filter((item) => ACTIVE_STAGES.has(item.stage));
  const done = items.filter((item) => item.stage === 'done');
  const failed = items.filter((item) => item.stage === 'error');

  // Open on genuinely new activity — a progress tick for something already
  // being tracked must never re-open a window the user just minimised — and
  // once more when the batch is over, to show where everything went.
  useEffect(() => {
    let fresh = false;
    for (const item of items) {
      if (!ACTIVE_STAGES.has(item.stage)) seenRef.current.delete(item.appId);
      else if (!seenRef.current.has(item.appId)) {
        seenRef.current.add(item.appId);
        fresh = true;
      }
    }
    const finished = wasActiveRef.current && active.length === 0 && done.length + failed.length > 0;
    wasActiveRef.current = active.length > 0;
    if (finished) setConfirmClose(false);
    if (fresh || finished) setOpen(true);
  }, [items, active.length, done.length, failed.length]);

  // Only cancelled rows clear themselves. Finished ones are the point of the
  // list and stay until the technician clears them.
  useEffect(() => {
    const timers = timersRef.current;
    for (const { appId, stage } of items) {
      if (stage === 'cancelled' && !timers.has(appId)) {
        timers.set(appId, setTimeout(() => {
          timers.delete(appId);
          dismiss(appId);
        }, CANCELLED_DISMISS_MS));
      } else if (stage !== 'cancelled' && timers.has(appId)) {
        clearTimeout(timers.get(appId));
        timers.delete(appId);
      }
    }
  }, [items, dismiss]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => timers.forEach((timer) => clearTimeout(timer));
  }, []);

  useEffect(() => {
    const onToggle = () => setOpen((value) => !value);
    window.addEventListener(EV_TOGGLE, onToggle);
    return () => window.removeEventListener(EV_TOGGLE, onToggle);
  }, []);

  // Keep the panel on screen: back to its corner until it has been moved by
  // hand, and after that wherever it was put, clamped to the window.
  useEffect(() => {
    const fit = () =>
      setGeom((current) => {
        const base = movedRef.current ? current : initialGeometry();
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const w = clamp(base.w, Math.min(SIZE.min_w, vw - 16), vw - 16);
        const h = clamp(base.h, Math.min(SIZE.min_h, vh - 72), vh - 72);
        return { w, h, x: clamp(base.x, 8, vw - w - 8), y: clamp(base.y, 64, vh - h - 8) };
      });
    if (open) fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [open, lang]);

  const handleCloseRequest = useCallback(() => {
    if (active.length > 0) setConfirmClose(true);
    else setOpen(false);
  }, [active.length]);

  const handleConfirmCancelAll = useCallback(() => {
    cancelAll();
    setConfirmClose(false);
  }, [cancelAll]);

  /* ── Drag & resize ──────────────────────────────────────────────── */

  const startDrag = (mode) => (event) => {
    if (maximized || event.target.closest('button')) return;
    const rtl = document.documentElement.dir === 'rtl';
    dragRef.current = { mode, rtl, sx: event.clientX, sy: event.clientY, ...geom };
    event.preventDefault();
    event.stopPropagation();
  };

  useEffect(() => {
    const onMove = (event) => {
      const drag = dragRef.current;
      if (!drag) return;
      movedRef.current = true;
      const dx = event.clientX - drag.sx;
      const dy = event.clientY - drag.sy;
      setGeom((current) => {
        if (drag.mode === 'move') {
          return {
            ...current,
            x: clamp(drag.x + dx, 0, window.innerWidth - current.w),
            y: clamp(drag.y + dy, 64, window.innerHeight - 48),
          };
        }
        const h = clamp(drag.h + dy, SIZE.min_h, window.innerHeight - current.y - 8);
        // The handle sits in the trailing corner: in Arabic that is the left
        // one, so the panel grows leftwards and its right edge stays put.
        if (drag.rtl) {
          const right = drag.x + drag.w;
          const w = clamp(drag.w - dx, SIZE.min_w, right - 8);
          return { ...current, x: right - w, w, h };
        }
        return { ...current, w: clamp(drag.w + dx, SIZE.min_w, window.innerWidth - current.x - 8), h };
      });
    };
    const onUp = () => { dragRef.current = null; };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  if (!open) return null;

  const style = maximized
    ? { left: 12, top: 68, width: 'calc(100vw - 24px)', height: 'calc(100vh - 80px)' }
    : { left: geom.x, top: geom.y, width: geom.w, height: geom.h };

  const title = ar ? 'التنزيلات' : 'Downloads';

  let summary = null;
  if (active.length > 0) {
    const tracked = active.length + done.length + failed.length;
    summary = ar
      ? `اكتمل ${done.length} من ${tracked} — تُحفظ في مجلد التنزيلات`
      : `${done.length} of ${tracked} downloaded — saving to your Downloads folder`;
  } else if (done.length > 0 || failed.length > 0) {
    summary = [
      done.length > 0 && (ar
        ? `تم التنزيل: ${appsCount(done.length, lang)} في مجلد التنزيلات`
        : `${appsCount(done.length, lang)} downloaded to your Downloads folder`),
      failed.length > 0 && (ar
        ? `لم يكتمل: ${appsCount(failed.length, lang)}`
        : `${appsCount(failed.length, lang)} did not finish`),
    ].filter(Boolean).join(' · ');
  }
  const mood = active.length > 0 ? 'busy' : failed.length > 0 ? 'error' : 'done';

  return (
    <div className={`dlpanel${maximized ? ' is-max' : ''}`} style={style} role="dialog" aria-label={title}>
      <div className="dlpanel__bar" onMouseDown={startDrag('move')} style={{ cursor: maximized ? 'default' : 'move' }}>
        <i className="ti ti-download dlpanel__baricon" aria-hidden="true" />
        <span className="dlpanel__title">{title}</span>
        {active.length > 0 && <span className="dlpanel__count">{active.length}</span>}

        <div className="dlpanel__barbtns">
          <button type="button" className="dlpanel__iconbtn" onClick={() => setMaximized((value) => !value)} title={maximized ? (ar ? 'استعادة' : 'Restore') : (ar ? 'تكبير' : 'Maximize')}>
            <i className={`ti ${maximized ? 'ti-arrows-minimize' : 'ti-arrows-maximize'}`} aria-hidden="true" />
          </button>
          <button type="button" className="dlpanel__iconbtn" onClick={() => setOpen(false)} title={ar ? 'تصغير' : 'Minimize'}>
            <i className="ti ti-minus" aria-hidden="true" />
          </button>
          <button type="button" className="dlpanel__iconbtn dlpanel__iconbtn--close" onClick={handleCloseRequest} title={ar ? 'إغلاق' : 'Close'}>
            <i className="ti ti-x" aria-hidden="true" />
          </button>
        </div>
      </div>

      {summary && (
        <p className="dlpanel__summary" data-state={mood} role="status">
          <i className={`ti ${mood === 'busy' ? 'ti-loader-2 spin' : mood === 'error' ? 'ti-alert-triangle' : 'ti-circle-check'}`} aria-hidden="true" />
          <span>{summary}</span>
        </p>
      )}

      {items.length === 0 ? (
        <div className="dlpanel__empty">
          <i className="ti ti-download" aria-hidden="true" />
          <span>{ar ? 'لا توجد تنزيلات بعد' : 'No downloads yet'}</span>
        </div>
      ) : (
        <div className="dlpanel__list">
          {items.map((item) => (
            <DownloadRow
              key={item.appId}
              item={item}
              app={getApp(item.appId)}
              lang={lang}
              onCancel={cancel}
              onRetry={download}
              onReveal={reveal}
              onDismiss={dismiss}
            />
          ))}
        </div>
      )}

      <div className="dlpanel__foot">
        {items.length > active.length && (
          <button type="button" className="btn btn--ghost" onClick={dismissFinished}>
            {ar ? 'مسح القائمة' : 'Clear list'}
          </button>
        )}
        <button type="button" className="btn btn--primary" onClick={openFolder}>
          <i className="ti ti-folder-open" aria-hidden="true" />
          {ar ? 'فتح مجلد التنزيلات' : 'Open Downloads folder'}
        </button>
      </div>

      {!maximized && <div className="dlpanel__resize" onMouseDown={startDrag('resize')} aria-hidden="true" />}

      {confirmClose && active.length > 0 && (
        <div className="dlpanel__confirm" role="alertdialog" aria-modal="true">
          <div className="dlpanel__confirmbox">
            <i className="ti ti-alert-triangle" aria-hidden="true" />
            <p className="dlpanel__confirmtitle">{ar ? 'إلغاء كل التنزيلات؟' : 'Cancel all downloads?'}</p>
            <p className="dlpanel__confirmmsg">
              {ar
                ? 'ستتوقف التنزيلات الجارية والمنتظرة. ما اكتمل منها يبقى في مجلد التنزيلات.'
                : 'Running and waiting downloads will stop. Finished ones stay in your Downloads folder.'}
            </p>
            <div className="dlpanel__confirmactions">
              <button type="button" className="btn btn--ghost" onClick={() => setConfirmClose(false)}>
                {ar ? 'متابعة التنزيل' : 'Keep downloading'}
              </button>
              <button type="button" className="btn btn--danger" onClick={handleConfirmCancelAll}>
                {ar ? 'إلغاء الكل' : 'Cancel all'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const DownloadRow = memo(function DownloadRow({ item, app, lang, onCancel, onRetry, onReveal, onDismiss }) {
  const { appId, appName, stage, percent } = item;
  const ar = lang === 'ar';

  const busy = ACTIVE_STAGES.has(stage);
  const done = stage === 'done';
  const retry = stage === 'error' || stage === 'missing';

  const name = (ar && app?.nameAr) || app?.name || appName || appId;
  const status = downloadStatus(item, lang);
  const retryLabel = stage === 'missing' ? (ar ? 'تنزيل مجدداً' : 'Download again') : (ar ? 'إعادة المحاولة' : 'Try again');

  return (
    <div className="dlrow" data-state={busy ? 'busy' : stage}>
      <AppIcon appId={appId} name={app?.name || appName} offline icon={app?.icon} color={app?.iconColor} />

      <span className="dlrow__body">
        <span className="dlrow__name">
          <bdi className="dlrow__label">{name}</bdi>
          {app?.version && <bdi className="dlrow__version">{app.version}</bdi>}
        </span>
        {/* Isolated: "12.4 MB / 88 MB" would be reordered by an RTL paragraph. */}
        <bdi className="dlrow__detail bidi" title={item.fileName || status}>
          {done && <i className="ti ti-circle-check" aria-hidden="true" />}
          {status}
        </bdi>
        {busy && stage !== 'queued' && (
          <span className="dlrow__track">
            <span className="dlrow__fill" style={{ width: `${percent ?? 0}%` }} />
          </span>
        )}
      </span>

      {done && (
        <button type="button" className="btn btn--quiet" onClick={() => onReveal(appId)}>
          <i className="ti ti-folder-open" aria-hidden="true" />
          {ar ? 'فتح موقع الملف' : 'Open file location'}
        </button>
      )}
      {retry && (
        <button type="button" className="btn btn--quiet" onClick={() => onRetry([{ appId, appName }])}>
          <i className="ti ti-refresh" aria-hidden="true" />
          {retryLabel}
        </button>
      )}
      {busy ? (
        <button type="button" className="dlrow__btn dlrow__btn--danger" onClick={() => onCancel(appId)} title={ar ? 'إلغاء' : 'Cancel'} aria-label={ar ? 'إلغاء' : 'Cancel'}>
          <i className="ti ti-x" aria-hidden="true" />
        </button>
      ) : (
        <button type="button" className="dlrow__btn" onClick={() => onDismiss(appId)} title={ar ? 'إزالة من القائمة' : 'Remove from list'} aria-label={ar ? 'إزالة من القائمة' : 'Remove from list'}>
          <i className="ti ti-x" aria-hidden="true" />
        </button>
      )}
    </div>
  );
});
