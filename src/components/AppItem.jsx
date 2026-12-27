import React, { memo, useCallback } from 'react';
import AppIcon from './AppIcon.jsx';
import { useLang } from '../context/LangContext.jsx';
import { useIsSelected, useSelection } from '../context/SelectionContext.jsx';
import { useProgram } from '../hooks/useProgram.js';
import { formatSize } from '../lib/stageLabels.js';
import { describeApp } from '../lib/describe.js';

/**
 * One program — the core unit of the whole UI.
 *
 * It is always the same five parts: a check mark, the icon on its plate, the
 * text, two buttons and (while something is under way) a progress line. Whether that
 * becomes an icon, a medallion, a honeycomb cell, a card or a row is decided in
 * CSS alone, from `data-shape` and `data-size` on the shelf around it. Nothing
 * is mounted or unmounted when the view changes, which is what lets programs
 * glide from one arrangement into the next.
 *
 * Clicking anywhere toggles selection, which is what makes picking fifteen
 * programs quick; the two buttons stop propagation so they stay precise. What
 * the main one does follows the program: it installs or downloads it, stops
 * that, and in the end shows where the file is (lib/programState.js).
 *
 * Every piece of live state comes from a keyed store, so this component only
 * re-renders when *its* program changes.
 */
function AppItem({ app, onInfo }) {
  const { lang } = useLang();
  const { toggle } = useSelection();
  const selected = useIsSelected(app.id);
  const { state, percent, text, action, run } = useProgram(app);
  const ar = lang === 'ar';

  const name = ar && app.nameAr ? app.nameAr : app.name;

  const handleToggle = useCallback(() => toggle(app.id), [toggle, app.id]);

  const handleAction = (event) => {
    event.stopPropagation();
    run();
  };

  const handleInfo = useCallback((event) => {
    event.stopPropagation();
    onInfo?.(app.id);
  }, [onInfo, app.id]);

  const handleKeyDown = useCallback((event) => {
    if (event.target !== event.currentTarget) return; // a button inside
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      toggle(app.id);
    }
  }, [toggle, app.id]);

  const facts = [
    app.version,
    formatSize(app.size),
    app.kind === 'reveal' ? (ar ? 'أرشيف' : 'Archive') : null,
    app.kind === 'copy' ? (ar ? 'ملفات' : 'Files') : null,
  ].filter(Boolean).join(' · ');

  const direct = app.directInstall && (ar ? 'يُثبَّت مباشرة من التطبيق' : 'Installs directly from the app');

  return (
    <div
      className={`app-item${selected ? ' is-selected' : ''}`}
      data-state={state}
      role="checkbox"
      aria-checked={selected}
      aria-label={name}
      // Small icons show only the name, and long names are cut short: the
      // tooltip always has the whole story, as it does in Explorer.
      title={[name, facts, direct, describeApp(app, lang)].filter(Boolean).join('\n')}
      tabIndex={0}
      onClick={handleToggle}
      onKeyDown={handleKeyDown}
    >
      <span className="app-item__check" aria-hidden="true">
        <i className="ti ti-check" />
      </span>

      <span className="app-item__plate">
        <AppIcon appId={app.id} name={app.name} offline={app.offline} icon={app.icon} color={app.iconColor} size="fit" />
        {state === 'busy' && (
          <span className="app-item__progress" style={{ '--p': percent }} aria-hidden="true" />
        )}
      </span>

      <span className="app-item__text">
        <span className="app-item__title">
          {/* Names mix scripts ("7-Zip", "install virtualdj لاصحاب الدي جي").
              Isolated, each is read in its own direction instead of being
              reordered by the interface around it. */}
          <bdi className="app-item__name bidi">{name}</bdi>
          {app.categoryIds?.length > 1 && (
            <span className="app-item__tag" title={app.categoryNames?.join(' · ')}>
              <i className="ti ti-stack-2" aria-hidden="true" />
              {app.categoryIds.length}
            </span>
          )}
        </span>
        {/* The small line doubles as the status line. */}
        <bdi className="app-item__meta bidi">
          {direct && state === 'idle' && <i className="ti ti-bolt app-item__direct" aria-hidden="true" />}
          {state === 'idle' ? facts : text}
        </bdi>
      </span>

      <span className="app-item__actions">
        <button
          type="button"
          className="app-item__btn"
          onClick={handleInfo}
          title={ar ? 'التفاصيل' : 'Details'}
          aria-label={ar ? 'التفاصيل' : 'Details'}
          tabIndex={-1}
        >
          <i className="ti ti-info-circle" aria-hidden="true" />
        </button>

        <button
          type="button"
          className="app-item__btn app-item__btn--main"
          onClick={handleAction}
          title={action.label}
          aria-label={action.label}
          tabIndex={-1}
        >
          <i className={`ti ${action.icon}`} aria-hidden="true" />
          <span className="app-item__btnlabel">{action.label}</span>
        </button>
      </span>
    </div>
  );
}

export default memo(AppItem);
