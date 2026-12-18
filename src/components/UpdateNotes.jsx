import React, { useId } from 'react';
import { useLang } from '../context/LangContext.jsx';

/**
 * "What's new" — the release notes of a version, in the interface language.
 *
 * Like the View menu, a native popover: the browser closes it on Escape or a
 * click elsewhere. The notes come from the internet, so they are only ever put
 * on the page as text.
 */
export default function UpdateNotes({ notes, version, className = 'updcard__link' }) {
  const { lang } = useLang();
  const id = useId().replace(/:/g, '');
  const ar = lang === 'ar';
  const lines = notes?.[ar ? 'ar' : 'en'];
  if (!lines?.length) return null;

  return (
    <>
      <button type="button" className={className} popovertarget={id} style={{ anchorName: `--${id}` }}>
        {ar ? 'ما الجديد' : 'What’s new'}
      </button>
      <div id={id} popover="auto" className="updnotes" style={{ positionAnchor: `--${id}` }}>
        <p className="updnotes__title">{ar ? `الجديد في ${version}` : `New in ${version}`}</p>
        <ul className="updnotes__list">
          {lines.map((line, i) => (
            <li key={i}><bdi>{line}</bdi></li>
          ))}
        </ul>
      </div>
    </>
  );
}
