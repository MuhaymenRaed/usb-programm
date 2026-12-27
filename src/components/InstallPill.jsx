import React from 'react';
import { useLang } from '../context/LangContext.jsx';
import { useInstallList, useInstallWindowOpen, useInstalls } from '../context/InstallsContext.jsx';
import { inFrontOf, tally } from '../lib/installList.js';
import { pillText } from '../lib/installText.js';

/**
 * The install window, sent to the background: how far the list is, in the header
 * of every page. It says so when a program needs somebody, and how it ended when
 * it is over — and it is the way back.
 */
export default function InstallPill() {
  const { lang } = useLang();
  const list = useInstallList();
  const open = useInstallWindowOpen();
  const { show } = useInstalls();
  if (open || list.items.length === 0) return null;

  const { needsYou, lost } = tally(list.items);
  const calls = needsYou > 0 || inFrontOf(list).kind === 'asking';
  const look = calls ? 'call' : list.active ? 'busy' : lost > 0 ? 'lost' : 'done';

  return (
    <button
      type="button"
      className="instpill"
      data-look={look}
      onClick={show}
      title={lang === 'ar' ? 'عرض تثبيت البرامج' : 'Show the programs being installed'}
    >
      {look === 'busy'
        ? <span className="instpill__ring" aria-hidden="true" />
        : <i className={`ti ${calls ? 'ti-hand-click' : lost > 0 ? 'ti-alert-triangle' : 'ti-check'}`} aria-hidden="true" />}
      <span role="status">{pillText(list, lang)}</span>
    </button>
  );
}
