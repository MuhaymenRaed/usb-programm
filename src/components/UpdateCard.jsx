import React from 'react';
import { useLang } from '../context/LangContext.jsx';
import { useUpdates } from '../context/UpdatesContext.jsx';
import { busyText, errorText, transferText, updateTitle } from '../lib/updateText.js';
import UpdateNotes from './UpdateNotes.jsx';

const ICONS = {
  available: 'ti-sparkles',
  downloading: 'ti-download',
  ready: 'ti-circle-check',
  installing: 'ti-loader-2 spin',
  error: 'ti-alert-triangle',
};

/**
 * Is there something worth saying without being asked? A failed look for
 * updates is not: it is in Settings for whoever wants to know.
 */
export function hasUpdateNews(state) {
  if (!state) return false;
  if (state.updatedFrom) return true;
  if (state.status === 'error') return state.error.step !== 'check';
  if (state.status === 'available' || state.status === 'ready') return !state.later;
  return state.status === 'downloading' || state.status === 'installing';
}

/**
 * The update card: at the foot of the sidebar, beside the version number it is
 * about. It never covers the programs, never moves them, and does nothing until
 * one of its buttons is pressed.
 */
export default function UpdateCard() {
  const { lang } = useLang();
  const { state, busy, download, cancel, install, later } = useUpdates();
  if (!state) return null;

  const ar = lang === 'ar';
  const { status, percent } = state;
  const done = Boolean(state.updatedFrom);
  const kind = done ? 'updated' : status;

  const laterButton = (label) => (
    <button type="button" className="updcard__btn" onClick={later}>{label}</button>
  );
  const laterText = ar ? 'لاحقاً' : 'Later';

  return (
    <section className="updcard" data-kind={kind} aria-label={ar ? 'تحديث البرنامج' : 'App update'}>
      <div className="updcard__head">
        <i className={`ti ${done ? 'ti-circle-check' : ICONS[status]}`} aria-hidden="true" />
        <p className="updcard__title" role="status">{updateTitle(state, lang)}</p>
        {status === 'downloading' && !done && <span className="updcard__percent">{percent}%</span>}
        {done && (
          <button
            type="button"
            className="updcard__close"
            onClick={later}
            aria-label={ar ? 'إغلاق' : 'Close'}
            title={ar ? 'إغلاق' : 'Close'}
          >
            <i className="ti ti-x" aria-hidden="true" />
          </button>
        )}
      </div>

      {done && <UpdateNotes notes={state.notes} version={state.current} />}

      {!done && status === 'available' && (
        <>
          <UpdateNotes notes={state.notes} version={state.version} />
          <div className="updcard__row">
            <button type="button" className="updcard__btn updcard__btn--main" onClick={download}>
              {ar ? 'تحديث الآن' : 'Update now'}
            </button>
            {laterButton(laterText)}
          </div>
        </>
      )}

      {!done && status === 'downloading' && (
        <>
          <div
            className="updcard__bar"
            style={{ '--p': percent }}
            role="progressbar"
            aria-valuenow={percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={updateTitle(state, lang)}
          />
          <div className="updcard__row">
            <bdi className="updcard__meta bidi">{transferText(state, lang)}</bdi>
            <button type="button" className="updcard__btn" onClick={cancel}>{ar ? 'إلغاء' : 'Cancel'}</button>
          </div>
        </>
      )}

      {!done && status === 'ready' && (
        <>
          <p className={`updcard__text${busy ? ' is-warning' : ''}`} role={busy ? 'alert' : undefined}>
            {busy
              ? busyText(busy, lang)
              : (ar
                ? 'يُغلق البرنامج ويُحدَّث ثم يُفتح وحده خلال لحظات. برامجك وإعداداتك تبقى كما هي.'
                : 'The app closes, updates and opens again by itself in a moment. Your programs and settings stay as they are.')}
          </p>
          <div className="updcard__row">
            <button type="button" className="updcard__btn updcard__btn--main" onClick={install}>
              {ar ? 'إعادة التشغيل والتثبيت' : 'Restart and install'}
            </button>
            {laterButton(laterText)}
          </div>
        </>
      )}

      {!done && status === 'installing' && (
        <p className="updcard__text">{ar ? 'سيُفتح البرنامج من جديد وحده بعد لحظات.' : 'The app opens again by itself in a moment.'}</p>
      )}

      {!done && status === 'error' && (
        <>
          <p className="updcard__text">{errorText(state.error, lang)}</p>
          <div className="updcard__row">
            <button type="button" className="updcard__btn updcard__btn--main" onClick={download}>
              {ar ? 'إعادة المحاولة' : 'Try again'}
            </button>
            {laterButton(laterText)}
          </div>
        </>
      )}
    </section>
  );
}
