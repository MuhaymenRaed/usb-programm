import React, { useState, useEffect, useCallback } from 'react';
import { useLang } from '../context/LangContext.jsx';

const ACTIVE_STAGES = new Set(['fetching_manifest', 'downloading', 'verifying', 'installing']);

export default function AppCard({ icon, iconColor, iconBg, name, version, desc, descAr, action = 'install', appId }) {
  const { t, lang } = useLang();
  const description = lang === 'ar' ? (descAr || desc) : desc;

  // stage: idle | busy | done | error | cancelled
  const [stage, setStage] = useState('idle');

  useEffect(() => {
    if (!appId || !window.serviceFlash?.onInstallProgress) return;

    const cleanup = window.serviceFlash.onInstallProgress((data) => {
      if (data.appId !== appId) return;
      setStage(ACTIVE_STAGES.has(data.stage) ? 'busy' : data.stage); // done | error | cancelled
    });

    return cleanup;
  }, [appId]);

  const isBusy      = stage === 'busy';
  const isDone      = stage === 'done';
  const isError     = stage === 'error';
  const isCancelled = stage === 'cancelled';

  const handleClick = useCallback(() => {
    if (isBusy) return;
    // Clicking a finished card resets it
    if (isDone || isError || isCancelled) {
      setStage('idle');
      return;
    }
    window.serviceFlash?.downloadAndInstall(appId || name, name);
  }, [isBusy, isDone, isError, isCancelled, appId, name]);

  // Action button icon
  let actionIcon = action === 'launch' ? 'ti-player-play' : 'ti-download';
  if (isBusy)      actionIcon = 'ti-loader-2';
  if (isDone)      actionIcon = 'ti-check';
  if (isError)     actionIcon = 'ti-alert-circle';
  if (isCancelled) actionIcon = 'ti-ban';

  const cardClass = [
    'app-card',
    isBusy  ? 'app-card--busy'  : '',
    isDone  ? 'app-card--done'  : '',
    isError ? 'app-card--error' : '',
  ].filter(Boolean).join(' ');

  return (
    <div className={cardClass} onClick={handleClick} role="button" tabIndex={0}>
      <div
        className="card-icon"
        style={iconColor ? { color: iconColor, background: iconBg } : undefined}
      >
        <i className={`ti ${icon}`} aria-hidden="true" />
      </div>

      <div className="card-name">{name}</div>
      {description && <div className="card-desc">{description}</div>}
      <div className="card-ver">{version}</div>

      <button
        className="card-action"
        aria-label={action === 'launch' ? t.launch : t.install}
        tabIndex={-1}
      >
        <i className={`ti ${actionIcon}${isBusy ? ' spin' : ''}`} aria-hidden="true" />
      </button>
    </div>
  );
}
