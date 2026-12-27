import React, { useEffect, useState } from 'react';
import AppIcon from './AppIcon.jsx';
import DirectOption from './DirectOption.jsx';
import { useLang } from '../context/LangContext.jsx';
import { useCatalog } from '../context/CatalogContext.jsx';
import { useDownloads, useDownloadStatus } from '../context/DownloadsContext.jsx';
import { useInstallStatus } from '../context/InstallsContext.jsx';
import { useIsSelected, useSelection } from '../context/SelectionContext.jsx';
import { useProgram } from '../hooks/useProgram.js';
import { inlineSize } from '../lib/stageLabels.js';
import { describeApp } from '../lib/describe.js';
import { directText, notChanged } from '../lib/directText.js';
import { explain } from '../lib/installText.js';

/**
 * Detail drawer — what the info button on each row opens.
 *
 * Descriptions live here rather than on the row itself: the list stays a clean
 * scannable column of icons and names (which is how a technician actually
 * hunts for an app), and the prose is one click away when it's wanted.
 */
export default function AppDetail({ appId, onClose }) {
  const { getApp } = useCatalog();
  const app = getApp(appId);
  // Keyed: what was asked about one program is not asked about the next.
  return app && <Drawer key={app.id} app={app} onClose={onClose} />;
}

/** These open the install window, which takes the drawer's place. */
const LEADS_AWAY = new Set(['install', 'retry', 'watch']);

const STATUS_ICONS = { busy: 'ti-loader-2 spin', done: 'ti-circle-check', error: 'ti-alert-triangle' };

function Drawer({ app, onClose }) {
  const { lang } = useLang();
  const { rescan } = useCatalog();
  const { toggle } = useSelection();
  const selected = useIsSelected(app.id);
  const program = useProgram(app);
  const installed = useInstallStatus(app.id);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const ar = lang === 'ar';
  const name = ar && app.nameAr ? app.nameAr : app.name;
  const more = installed && explain(installed, lang);

  const handleMain = () => {
    program.run();
    if (LEADS_AWAY.has(program.action.do)) onClose();
  };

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
          <p className="drawer__desc">{describeApp(app, lang)}</p>

          {program.state !== 'idle' && (
            <div className={`drawer__status drawer__status--${program.state}`}>
              <i className={`ti ${STATUS_ICONS[program.state]}`} aria-hidden="true" />
              <span>
                {program.text}
                {more && <span className="drawer__statusmore">{more}</span>}
              </span>
            </div>
          )}

          <dl className="drawer__facts">
            {facts.map((fact) => (
              <div className="drawer__fact" key={fact.label}>
                <dt>{fact.label}</dt>
                <dd>{fact.value}</dd>
              </div>
            ))}
          </dl>

          {app.canInstall && <DirectSetting app={app} />}

          <div className="drawer__tools">
            <SavedCopy app={app} />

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
          <button type="button" className="btn btn--primary" onClick={handleMain}>
            <i className={`ti ${program.action.icon}`} aria-hidden="true" />
            {program.action.label}
          </button>
        </footer>
      </aside>
    </>
  );
}

/**
 * The copy in the Downloads folder. For most programs that is what the main
 * button is about, so here is only what it no longer offers once there is one. A
 * program the app installs can be saved there as well.
 */
function SavedCopy({ app }) {
  const { lang } = useLang();
  const { download, reveal } = useDownloads();
  const saved = useDownloadStatus(app.id)?.stage === 'done';
  const ar = lang === 'ar';

  if (app.directInstall && saved) {
    return (
      <button type="button" className="btn btn--quiet" onClick={() => reveal(app.id)}>
        <i className="ti ti-folder-open" aria-hidden="true" />
        {ar ? 'فتح موقع الملف' : 'Open file location'}
      </button>
    );
  }
  if (!app.directInstall && !saved) return null;
  return (
    <button type="button" className="btn btn--quiet" onClick={() => download([{ appId: app.id, appName: app.name }])}>
      <i className="ti ti-download" aria-hidden="true" />
      {saved ? (ar ? 'تنزيل مجدداً' : 'Download again') : (ar ? 'حفظ في التنزيلات' : 'Save to Downloads')}
    </button>
  );
}

/** The admin's switch, for a program that is in the library already. */
function DirectSetting({ app }) {
  const { lang } = useLang();
  const { writable, setDirectInstall } = useCatalog();
  const [by, setBy] = useState(undefined); // who would install it
  const [chosen, setChosen] = useState(null); // until the library says so too
  const [failed, setFailed] = useState([]);

  useEffect(() => {
    let alive = true;
    window.serviceFlash?.library?.whoInstalls?.(app.id).then((who) => {
      if (alive) setBy(who ?? undefined);
    });
    return () => { alive = false; };
  }, [app.id]);

  const on = chosen ?? app.directInstall;

  const change = async (next) => {
    setChosen(next);
    setFailed([]);
    const result = await setDirectInstall([app.id], next);
    setChosen(null);
    setFailed(result?.failed || [{ name: app.name, reason: 'read-only' }]);
  };

  return (
    <div>
      <DirectOption on={on} onChange={change} text={directText({ on, by }, lang)} disabled={!writable} />
      {failed.length > 0 && <p className="direct__failed" role="alert">{notChanged(failed, lang)}</p>}
    </div>
  );
}
