import React, { useEffect, useCallback, useState } from 'react';
import AppIcon from './AppIcon.jsx';
import { useLang } from '../context/LangContext.jsx';
import { useCatalog } from '../context/CatalogContext.jsx';
import { useDownloads, useDownloadStatus, ACTIVE_STAGES } from '../context/DownloadsContext.jsx';
import { useIsSelected, useSelection } from '../context/SelectionContext.jsx';
import { downloadStatus, inlineSize } from '../lib/stageLabels.js';
import { describeApp } from '../lib/describe.js';

/**
 * Detail drawer — what the info button on each row opens.
 *
 * Descriptions live here rather than on the row itself: the list stays a clean
 * scannable column of icons and names (which is how a technician actually
 * hunts for an app), and the prose is one click away when it's wanted.
 */
export default function AppDetail({ appId, onClose }) {
  const { lang } = useLang();
  const { getApp, rescan } = useCatalog();
  const { download, cancel, reveal } = useDownloads();
  const { toggle } = useSelection();
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);

  const app = appId ? getApp(appId) : null;
  const selected = useIsSelected(appId || '');
  const status = useDownloadStatus(appId || '');

  const handleKey = useCallback((event) => {
    if (event.key === 'Escape') onClose();
  }, [onClose]);

  useEffect(() => {
    if (!appId) return undefined;
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [appId, handleKey]);

  // Reset the confirm step when the drawer moves to a different app.
  useEffect(() => setConfirmRemove(false), [appId]);

  if (!app) return null;

  const name = lang === 'ar' && app.nameAr ? app.nameAr : app.name;
  const description = describeApp(app, lang);
  const ar = lang === 'ar';

  const stage = status?.stage;
  const busy = stage ? ACTIVE_STAGES.has(stage) : false;
  const failed = stage === 'error';
  const done = stage === 'done';

  const startDownload = () => download([{ appId: app.id, appName: app.name }]);

  // One button, whose job follows the download: start it, stop it, show it.
  const main = busy
    ? { icon: 'ti-x', label: ar ? 'إلغاء' : 'Cancel', run: () => cancel(app.id) }
    : done
      ? { icon: 'ti-folder-open', label: ar ? 'فتح موقع الملف' : 'Open file location', run: () => reveal(app.id) }
      : { icon: 'ti-download', label: ar ? 'تنزيل' : 'Download', run: startDownload };

  const handleRemove = async () => {
    setRemoving(true);
    const result = await window.serviceFlash?.library?.removeApp?.(app.id);
    setRemoving(false);
    if (result?.ok) {
      onClose();
      rescan();
    } else {
      setConfirmRemove(false);
    }
  };

  const facts = [
    app.version && { label: ar ? 'الإصدار' : 'Version', value: app.version },
    app.size > 0 && { label: ar ? 'الحجم' : 'Size', value: inlineSize(app.size) },
    {
      label: app.categoryNames?.length > 1 ? (ar ? 'الفئات' : 'Categories') : (ar ? 'الفئة' : 'Category'),
      value: app.categoryNames?.length ? app.categoryNames.join(' · ') : app.categoryName,
    },
    {
      label: ar ? 'المصدر' : 'Source',
      value: ar ? 'مكتبة البرامج — بدون إنترنت' : 'Software library — no internet needed',
    },
    app.kind === 'reveal' && {
      label: ar ? 'النوع' : 'Type',
      value: ar ? 'أرشيف مضغوط — نزّله ثم فُكّ ضغطه' : 'Archive — download it, then extract it',
    },
    app.kind === 'copy' && {
      label: ar ? 'النوع' : 'Type',
      value: ar
        ? 'ملفات جاهزة — تُنسخ إلى جهازك كما هي'
        : 'Ready-made files — copied to your PC as they are',
    },
    app.addedAt && {
      label: ar ? 'أُضيف في' : 'Added',
      value: new Date(app.addedAt).toLocaleDateString(ar ? 'ar' : undefined),
    },
  ].filter(Boolean);

  return (
    <>
      <div className="drawer-scrim" onClick={onClose} aria-hidden="true" />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={name}>
        <header className="drawer__head">
          <AppIcon appId={app.id} name={app.name} offline={app.offline} icon={app.icon} color={app.iconColor} size="lg" />
          <div className="drawer__titles">
            <h2 className="drawer__title">{name}</h2>
            <p className="drawer__subtitle">{app.categoryName}</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={ar ? 'إغلاق' : 'Close'}>
            <i className="ti ti-x" aria-hidden="true" />
          </button>
        </header>

        <div className="drawer__body">
          <p className="drawer__desc">{description}</p>

          <dl className="drawer__facts">
            {facts.map((fact) => (
              <div className="drawer__fact" key={fact.label}>
                <dt>{fact.label}</dt>
                <dd>{fact.value}</dd>
              </div>
            ))}
          </dl>

          {(busy || failed || done) && (
            <div className={`drawer__status drawer__status--${failed ? 'error' : done ? 'done' : 'busy'}`}>
              <i className={`ti ${failed ? 'ti-alert-triangle' : done ? 'ti-circle-check' : 'ti-loader-2 spin'}`} aria-hidden="true" />
              <span>{downloadStatus(status, lang)}</span>
            </div>
          )}

          <div className="drawer__tools">
            {done && (
              <button type="button" className="btn btn--quiet" onClick={startDownload}>
                <i className="ti ti-download" aria-hidden="true" />
                {ar ? 'تنزيل مجدداً' : 'Download again'}
              </button>
            )}

            <button
              type="button"
              className="btn btn--quiet"
              onClick={() => window.serviceFlash?.revealApp?.(app.id)}
            >
              <i className="ti ti-folder-open" aria-hidden="true" />
              {ar ? 'عرض في مجلد المكتبة' : 'Show in library folder'}
            </button>

            {app.removable && !confirmRemove && (
              <button type="button" className="btn btn--quiet btn--quiet-danger" onClick={() => setConfirmRemove(true)}>
                <i className="ti ti-trash" aria-hidden="true" />
                {ar ? 'حذف من المكتبة' : 'Remove from library'}
              </button>
            )}
          </div>

          {confirmRemove && (
            <div className="drawer__confirm">
              <p className="drawer__confirmmsg">
                {ar
                  ? `سيُحذف مجلد "${app.name}" وكل ملفاته من مجلد البرامج نهائياً.`
                  : `The "${app.name}" folder and everything in it will be permanently deleted from the software folder.`}
              </p>
              <div className="drawer__confirmactions">
                <button type="button" className="btn btn--ghost" onClick={() => setConfirmRemove(false)} disabled={removing}>
                  {ar ? 'تراجع' : 'Keep it'}
                </button>
                <button type="button" className="btn btn--danger" onClick={handleRemove} disabled={removing}>
                  <i className={`ti ${removing ? 'ti-loader-2 spin' : 'ti-trash'}`} aria-hidden="true" />
                  {ar ? 'حذف نهائي' : 'Delete'}
                </button>
              </div>
            </div>
          )}
        </div>

        <footer className="drawer__foot">
          <button type="button" className="btn btn--ghost" onClick={() => toggle(app.id)}>
            <i className={`ti ${selected ? 'ti-square-off' : 'ti-checkbox'}`} aria-hidden="true" />
            {selected ? (ar ? 'إلغاء التحديد' : 'Deselect') : (ar ? 'تحديد' : 'Select')}
          </button>
          <button type="button" className="btn btn--primary" onClick={main.run}>
            <i className={`ti ${main.icon}`} aria-hidden="true" />
            {main.label}
          </button>
        </footer>
      </aside>
    </>
  );
}
