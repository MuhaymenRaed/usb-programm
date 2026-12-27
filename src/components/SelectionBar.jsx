import React, { useMemo } from 'react';
import { useLang } from '../context/LangContext.jsx';
import { useCatalog } from '../context/CatalogContext.jsx';
import { useSelectedIds, useSelection } from '../context/SelectionContext.jsx';
import { useDownloads } from '../context/DownloadsContext.jsx';
import { useInstalls } from '../context/InstallsContext.jsx';
import { takeAll } from '../lib/programState.js';
import { inlineSize } from '../lib/stageLabels.js';

/**
 * Floating action bar — appears the moment anything is selected and is the
 * answer to "give me all of these at once instead of one by one". It has one
 * action, which says what it is about to do: programs the admin marked are
 * installed, everything else is saved to the Downloads folder.
 *
 * Hands the whole selection to the backend in a single call; the queue there
 * decides how many run concurrently, so a fifty-app batch is as safe as one.
 */
export default function SelectionBar() {
  const { lang } = useLang();
  const { getApp } = useCatalog();
  const { clear } = useSelection();
  const { download } = useDownloads();
  const { start } = useInstalls();

  const selectedIds = useSelectedIds();

  const { apps, totalSize } = useMemo(() => {
    const list = selectedIds.map(getApp).filter(Boolean);
    return {
      apps: list,
      totalSize: list.reduce((sum, app) => sum + (app.size || 0), 0),
    };
  }, [selectedIds, getApp]);

  if (apps.length === 0) return null;

  const ar = lang === 'ar';
  const sizeLabel = inlineSize(totalSize);

  const take = takeAll(apps, lang);

  const handleTake = () => {
    if (take.install.length > 0) start(take.install.map((app) => app.id));
    if (take.download.length > 0) download(take.download.map((app) => ({ appId: app.id, appName: app.name })));
    clear();
  };

  return (
    <div className="selbar" role="region" aria-label={ar ? 'العناصر المحددة' : 'Selected apps'}>
      <div className="selbar__count">
        <span className="selbar__num">{apps.length}</span>
        <span className="selbar__label">
          {ar ? 'برنامج محدَّد' : apps.length === 1 ? 'app selected' : 'apps selected'}
          {sizeLabel ? ` · ${sizeLabel}` : ''}
        </span>
      </div>

      {/* Isolated so a list of Latin app names isn't reordered in the Arabic
          UI; .bidi keeps that isolation from moving the box. */}
      <bdi className="selbar__names bidi" aria-hidden="true">
        {apps.slice(0, 3).map((app) => app.name).join(' · ')}
        {apps.length > 3 ? ` +${apps.length - 3}` : ''}
      </bdi>

      <button type="button" className="btn btn--ghost" onClick={clear}>
        {ar ? 'مسح' : 'Clear'}
      </button>

      <button type="button" className="btn btn--primary" onClick={handleTake}>
        <i className={`ti ${take.icon}`} aria-hidden="true" />
        {take.label}
      </button>
    </div>
  );
}
