import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useLang } from '../context/LangContext.jsx';
import { useSettings } from '../context/SettingsContext.jsx';

const ACTIVE_STAGES = new Set(['fetching_manifest', 'downloading', 'verifying', 'installing']);
const TERMINAL_DISMISS = new Set(['done', 'cancelled']);

const STAGE_LABEL = {
  fetching_manifest: { en: 'Preparing…',   ar: 'جارٍ التحضير…' },
  downloading:       { en: 'Downloading…', ar: 'جارٍ التنزيل…' },
  verifying:         { en: 'Verifying…',   ar: 'جارٍ التحقق…'  },
  installing:        { en: 'Installing…',  ar: 'جارٍ التثبيت…' },
  done:              { en: 'Done',         ar: 'تم'            },
  cancelled:         { en: 'Cancelled',    ar: 'تم الإلغاء'    },
  error:             { en: 'Failed',       ar: 'فشل'           },
  paused:            { en: 'Paused',       ar: 'متوقّف مؤقتاً' },
};

const AUTO_DISMISS_MS = 4500;
const DEFAULT_W = 420;
const DEFAULT_H = 340;
const MIN_W = 320;
const MIN_H = 200;

// Event-bus channel shared with the header download button (TopBar):
//  • 'sf:installer-toggle' (in)  → open/close the window
//  • 'sf:installer-state'  (out) → { count, active } for the button badge
const EV_TOGGLE = 'sf:installer-toggle';
const EV_STATE  = 'sf:installer-state';

/** Raw backend error → clear, localized message. */
function friendlyError(raw, lang) {
  const m = (raw || '').toLowerCase();
  const ar = lang === 'ar';
  if (/cancel/.test(m))
    return ar ? 'تم إلغاء العملية من قِبلك.' : 'Cancelled by you.';
  if (/enotfound|eai_again|getaddrinfo|no available/.test(m))
    return ar ? 'لا يوجد اتصال بالإنترنت — تحقّق من الشبكة وأعد المحاولة.' : 'No internet connection — check your network and retry.';
  if (/econnreset|socket hang up|etimedout|network|timeout/.test(m))
    return ar ? 'انقطع الاتصال أثناء التنزيل — أعد المحاولة.' : 'Connection dropped during download — please retry.';
  if (/403|forbidden|blocked/.test(m))
    return ar ? 'المصدر رفض الطلب مؤقتاً — جرّب لاحقاً.' : 'The source refused the request — try again later.';
  if (/1603|eacces|administrator|access is denied|denied/.test(m))
    return ar ? 'يحتاج صلاحيات المسؤول — شغّل التطبيق كمسؤول.' : 'Needs administrator rights — run the app as administrator.';
  if (/no download source|not configured/.test(m))
    return ar ? 'لا يوجد مصدر تنزيل لهذا البرنامج.' : 'No download source for this app.';
  if (/disk|enospc|space/.test(m))
    return ar ? 'لا توجد مساحة كافية على القرص.' : 'Not enough disk space.';
  return raw || (ar ? 'حدث خطأ غير متوقع.' : 'An unexpected error occurred.');
}

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export default function InstallProgressPanel() {
  const { lang } = useLang();
  const { settings } = useSettings();
  const [items, setItems]   = useState(new Map());
  const [paused, setPaused] = useState(new Set());
  const [open, setOpen]         = useState(false);   // window visible (else docked to header button)
  const [maximized, setMaximized] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false); // "cancel all?" guard on X

  const [geom, setGeom] = useState(() => ({
    x: Math.max(20, (typeof window !== 'undefined' ? window.innerWidth : 1180) - DEFAULT_W - 24),
    y: Math.max(60, (typeof window !== 'undefined' ? window.innerHeight : 740) - DEFAULT_H - 24),
    w: DEFAULT_W,
    h: DEFAULT_H,
  }));

  const dismissTimers = useRef(new Map());
  const notifiedRef   = useRef(new Set());
  const lastStageRef  = useRef(new Map());   // appId → last stage seen (controls auto-open)
  const suppressedRef = useRef(new Set());   // appIds whose trailing cancel events to ignore
  const dragRef       = useRef(null);
  const notificationsRef = useRef(settings.notifications);
  useEffect(() => { notificationsRef.current = settings.notifications; }, [settings.notifications]);

  // ── Subscribe to install progress ───────────────────────────────────────
  useEffect(() => {
    if (!window.serviceFlash?.onInstallProgress) return;
    const cleanup = window.serviceFlash.onInstallProgress((data) => {
      const { appId, stage } = data;

      // After closing via "cancel all", the backend still emits a trailing
      // 'cancelled' event per app. Ignore those so the window doesn't re-open
      // and the rows don't reappear. A genuinely new install (active stage)
      // clears the suppression.
      if (suppressedRef.current.has(appId)) {
        if (ACTIVE_STAGES.has(stage)) suppressedRef.current.delete(appId);
        else return;
      }

      setItems(prev => new Map(prev).set(appId, data));

      // Only auto-open the window on NEW activity — a fresh download, or a
      // retry after a previous one finished/failed. Plain progress ticks of an
      // already-tracked download must NOT re-open it, or the user can never
      // minimize while a download is running.
      const prevStage = lastStageRef.current.get(appId);
      const isNewActivity = !prevStage ||
        (ACTIVE_STAGES.has(stage) && (prevStage === 'done' || prevStage === 'error' || prevStage === 'cancelled'));
      lastStageRef.current.set(appId, stage);
      if (isNewActivity) setOpen(true);

      if (ACTIVE_STAGES.has(stage)) notifiedRef.current.delete(appId);
      if (stage === 'done' || stage === 'error' || stage === 'cancelled') {
        setPaused(prev => { if (!prev.has(appId)) return prev; const n = new Set(prev); n.delete(appId); return n; });
      }
      if ((stage === 'done' || stage === 'error') &&
          notificationsRef.current && !notifiedRef.current.has(appId)) {
        notifiedRef.current.add(appId);
        window.serviceFlash?.notify?.({
          title: data.appName || 'Service Flash',
          body: stage === 'error' ? friendlyError(data.message, lang) : (data.message || 'Done'),
        });
      }
      if (TERMINAL_DISMISS.has(stage)) {
        const existing = dismissTimers.current.get(appId);
        if (existing) clearTimeout(existing);
        dismissTimers.current.set(appId, setTimeout(() => dismissItem(appId), AUTO_DISMISS_MS));
      }
    });
    return () => { cleanup(); dismissTimers.current.forEach(t => clearTimeout(t)); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  // ── Header button bus: broadcast state, accept toggle ───────────────────
  useEffect(() => {
    const active = Array.from(items.values()).filter(i => ACTIVE_STAGES.has(i.stage)).length;
    window.dispatchEvent(new CustomEvent(EV_STATE, { detail: { count: items.size, active } }));
  }, [items]);

  useEffect(() => {
    const onToggle = () => setOpen(o => !o);
    window.addEventListener(EV_TOGGLE, onToggle);
    return () => window.removeEventListener(EV_TOGGLE, onToggle);
  }, []);

  const dismissItem = useCallback((appId) => {
    const t = dismissTimers.current.get(appId);
    if (t) { clearTimeout(t); dismissTimers.current.delete(appId); }
    lastStageRef.current.delete(appId);
    setItems(prev => { const next = new Map(prev); next.delete(appId); return next; });
  }, []);

  const handleCancel = useCallback((appId) => { window.serviceFlash?.cancelInstall(appId); }, []);
  const handlePause  = useCallback((appId) => {
    window.serviceFlash?.pauseInstall?.(appId);
    setPaused(prev => new Set(prev).add(appId));
  }, []);
  const handleResume = useCallback((appId) => {
    window.serviceFlash?.resumeInstall?.(appId);
    setPaused(prev => { const n = new Set(prev); n.delete(appId); return n; });
  }, []);
  const handleDismissAll = useCallback(() => {
    dismissTimers.current.forEach(t => clearTimeout(t));
    dismissTimers.current.clear();
    lastStageRef.current.clear();
    setItems(new Map());
    setPaused(new Set());
    setConfirmClose(false);
    setOpen(false);
  }, []);

  // X button: if anything is still running/paused, ask before cancelling them
  // (avoids losing a download to a mis-click). Otherwise just close.
  const handleCloseRequest = useCallback(() => {
    const hasActive = Array.from(items.values()).some(i => ACTIVE_STAGES.has(i.stage));
    if (hasActive) setConfirmClose(true);
    else handleDismissAll();
  }, [items, handleDismissAll]);

  // Confirmed: cancel every running/paused backend install, then clear & close
  // immediately. Suppress the trailing 'cancelled' events so the window stays
  // shut instead of popping back open to show the cancellation.
  const handleConfirmCancelAll = useCallback(() => {
    for (const it of items.values()) {
      if (ACTIVE_STAGES.has(it.stage)) {
        suppressedRef.current.add(it.appId);
        window.serviceFlash?.cancelInstall?.(it.appId);
      }
    }
    handleDismissAll();
  }, [items, handleDismissAll]);

  // ── Drag (header) & resize (corner) ─────────────────────────────────────
  const onDragStart = useCallback((e) => {
    if (maximized || e.target.closest('button')) return;
    dragRef.current = { mode: 'move', sx: e.clientX, sy: e.clientY, ...geom };
    e.preventDefault();
  }, [geom, maximized]);

  const onResizeStart = useCallback((e) => {
    if (maximized) return;
    dragRef.current = { mode: 'resize', sx: e.clientX, sy: e.clientY, ...geom };
    e.preventDefault(); e.stopPropagation();
  }, [geom, maximized]);

  useEffect(() => {
    const onMove = (e) => {
      const d = dragRef.current;
      if (!d) return;
      const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
      if (d.mode === 'move') {
        setGeom(g => ({ ...g,
          x: clamp(d.x + dx, 0, window.innerWidth - g.w),
          y: clamp(d.y + dy, 40, window.innerHeight - 44) }));
      } else {
        setGeom(g => ({ ...g,
          w: clamp(d.w + dx, MIN_W, window.innerWidth  - g.x - 8),
          h: clamp(d.h + dy, MIN_H, window.innerHeight - g.y - 8) }));
      }
    };
    const onUp = () => { dragRef.current = null; };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
  }, []);

  if (!open) return null;

  const itemList = Array.from(items.values());
  const activeCount = itemList.filter(i => ACTIVE_STAGES.has(i.stage)).length;

  const style = maximized
    ? { left: 8, top: 46, width: 'calc(100vw - 16px)', height: 'calc(100vh - 54px)' }
    : { left: geom.x, top: geom.y, width: geom.w, height: geom.h };

  return (
    <div className={`install-modal${maximized ? ' install-modal--max' : ''}`} style={style} role="dialog" aria-label="Installation manager">
      <div className="install-modal__bar" onMouseDown={onDragStart} style={{ cursor: maximized ? 'default' : 'move' }}>
        <div className="install-modal__titlewrap">
          <i className="ti ti-package install-modal__titleicon" aria-hidden="true" />
          <span className="install-modal__title">{lang === 'ar' ? 'مدير التثبيت' : 'Installation Manager'}</span>
          {activeCount > 0 && <span className="install-modal__count">{activeCount}</span>}
        </div>
        <div className="install-modal__barbtns">
          <button className="install-modal__iconbtn" onClick={() => setMaximized(m => !m)}
            aria-label={maximized ? 'Restore' : 'Maximize'} title={maximized ? (lang === 'ar' ? 'استعادة' : 'Restore') : (lang === 'ar' ? 'ملء الشاشة' : 'Fullscreen')}>
            <i className={`ti ${maximized ? 'ti-arrows-minimize' : 'ti-arrows-maximize'}`} />
          </button>
          <button className="install-modal__iconbtn" onClick={() => setOpen(false)}
            aria-label="Minimize" title={lang === 'ar' ? 'تصغير' : 'Minimize'}>
            <i className="ti ti-minus" />
          </button>
          <button className="install-modal__iconbtn install-modal__iconbtn--close" onClick={handleCloseRequest}
            aria-label="Close" title={lang === 'ar' ? 'إغلاق' : 'Close'}>
            <i className="ti ti-x" />
          </button>
        </div>
      </div>

      {itemList.length === 0 ? (
        <div className="install-modal__empty">
          <i className="ti ti-download" aria-hidden="true" />
          <span>{lang === 'ar' ? 'لا توجد عمليات تنزيل حالياً' : 'No downloads right now'}</span>
        </div>
      ) : (
        <div className="install-modal__list">
          {itemList.map(item => (
            <InstallItem
              key={item.appId}
              item={item}
              lang={lang}
              isPaused={paused.has(item.appId)}
              onCancel={handleCancel}
              onPause={handlePause}
              onResume={handleResume}
              onDismiss={dismissItem}
            />
          ))}
        </div>
      )}

      {!maximized && (
        <div className="install-modal__resize" onMouseDown={onResizeStart} aria-hidden="true">
          <i className="ti ti-grip-diagonal" />
        </div>
      )}

      {confirmClose && (
        <div className="install-modal__confirm" role="alertdialog" aria-modal="true">
          <div className="install-modal__confirm-box">
            <div className="install-modal__confirm-icon"><i className="ti ti-alert-triangle" /></div>
            <div className="install-modal__confirm-title">
              {lang === 'ar' ? 'إلغاء جميع العمليات؟' : 'Cancel all downloads?'}
            </div>
            <div className="install-modal__confirm-msg">
              {lang === 'ar'
                ? 'سيؤدي الإغلاق إلى إيقاف وإلغاء كل عمليات التنزيل والتثبيت الجارية أو المتوقّفة مؤقتاً.'
                : 'Closing will stop and cancel every running or paused download.'}
            </div>
            <div className="install-modal__confirm-actions">
              <button className="install-modal__confirm-btn install-modal__confirm-btn--ghost"
                onClick={() => setConfirmClose(false)}>
                {lang === 'ar' ? 'متابعة التنزيل' : 'Keep downloading'}
              </button>
              <button className="install-modal__confirm-btn install-modal__confirm-btn--danger"
                onClick={handleConfirmCancelAll}>
                {lang === 'ar' ? 'نعم، إلغاء الكل' : 'Yes, cancel all'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Single install row ──────────────────────────────────────────────────────
function InstallItem({ item, lang, isPaused, onCancel, onPause, onResume, onDismiss }) {
  const { appId, appName, stage, percent, message, pausable } = item;

  const isActive    = ACTIVE_STAGES.has(stage);
  const isDone      = stage === 'done';
  const isError     = stage === 'error';
  const isCancelled = stage === 'cancelled';

  const effectiveStage = isActive && isPaused ? 'paused' : stage;
  const stageEntry = STAGE_LABEL[effectiveStage];
  const stageText  = stageEntry ? stageEntry[lang === 'ar' ? 'ar' : 'en'] : stage;

  let statusIcon = isPaused ? 'ti-player-pause' : 'ti-loader-2 spin';
  if (isDone)      statusIcon = 'ti-circle-check';
  if (isError)     statusIcon = 'ti-alert-triangle';
  if (isCancelled) statusIcon = 'ti-ban';

  const iconClass = [
    'install-item__status-icon',
    isDone      ? 'install-item__status-icon--done'      : '',
    isError     ? 'install-item__status-icon--error'     : '',
    isCancelled ? 'install-item__status-icon--cancelled' : '',
    isPaused    ? 'install-item__status-icon--paused'    : '',
  ].filter(Boolean).join(' ');

  const subText = isError ? friendlyError(message, lang)
    : isActive ? message : (message || stageText);

  return (
    <div className={`install-item${isDone ? ' install-item--done' : ''}${isError ? ' install-item--error' : ''}`}>
      <div className={iconClass}>
        <i className={`ti ${statusIcon}`} aria-hidden="true" />
      </div>

      <div className="install-item__body">
        <div className="install-item__row1">
          <span className="install-item__name">{appName || appId}</span>
          <span className="install-item__stage">{stageText}</span>
        </div>
        <div className="install-item__sub" title={subText}>{subText}</div>
        {(isActive || isDone) && (
          <div className={`install-item__track${isPaused ? ' install-item__track--paused' : ''}`}>
            <div
              className={`install-item__fill${isDone ? ' install-item__fill--done' : ''}${isPaused ? ' install-item__fill--paused' : ''}`}
              style={{ width: `${percent ?? 0}%` }}
            />
          </div>
        )}
      </div>

      <div className="install-item__actions">
        {isActive ? (
          <>
            {pausable && (
              isPaused ? (
                <button className="install-item__btn install-item__btn--resume" onClick={() => onResume(appId)} title={lang === 'ar' ? 'استئناف' : 'Resume'}>
                  <i className="ti ti-player-play" />
                </button>
              ) : (
                <button className="install-item__btn install-item__btn--pause" onClick={() => onPause(appId)} title={lang === 'ar' ? 'إيقاف مؤقت' : 'Pause'}>
                  <i className="ti ti-player-pause" />
                </button>
              )
            )}
            <button className="install-item__btn install-item__btn--cancel" onClick={() => onCancel(appId)} title={lang === 'ar' ? 'إلغاء' : 'Cancel'}>
              <i className="ti ti-x" />
            </button>
          </>
        ) : (
          <button className="install-item__btn install-item__btn--dismiss" onClick={() => onDismiss(appId)} title={lang === 'ar' ? 'إخفاء' : 'Dismiss'}>
            <i className="ti ti-x" />
          </button>
        )}
      </div>
    </div>
  );
}
