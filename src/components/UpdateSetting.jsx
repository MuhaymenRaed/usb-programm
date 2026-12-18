import React from 'react';
import { useLang } from '../context/LangContext.jsx';
import { useUpdates } from '../context/UpdatesContext.jsx';
import { busyText, updateSummary } from '../lib/updateText.js';
import SettingRow from './SettingRow.jsx';
import UpdateNotes from './UpdateNotes.jsx';

/** The Updates row in Settings: where things stand, and the next step. */
export default function UpdateSetting() {
  const { t, lang } = useLang();
  const { state, busy, check, download, cancel, install } = useUpdates();
  if (!state) return null;

  const ar = lang === 'ar';
  const { status, error, checking } = state;

  let action = null;
  if (status === 'available') action = { label: ar ? 'تحديث الآن' : 'Update now', icon: 'ti-download', run: download };
  else if (status === 'downloading') action = { label: ar ? 'إلغاء' : 'Cancel', icon: 'ti-x', run: cancel };
  else if (status === 'ready') action = { label: ar ? 'إعادة التشغيل والتثبيت' : 'Restart and install', icon: 'ti-refresh', run: install };
  else if (status === 'error' && error.step !== 'check') action = { label: ar ? 'إعادة المحاولة' : 'Try again', icon: 'ti-refresh', run: download };
  else if (status !== 'off' && status !== 'installing') action = { label: ar ? 'فحص الآن' : 'Check now', icon: 'ti-refresh', run: check };

  return (
    <SettingRow
      icon="ti-cloud-download"
      label={t.slUpdates}
      desc={busy ? busyText(busy, lang) : updateSummary(state, lang)}
    >
      {action && (
        <div className="setting-actions">
          {status === 'available' && (
            <UpdateNotes notes={state.notes} version={state.version} className="btn btn--quiet" />
          )}
          <button type="button" className="btn btn--quiet" onClick={action.run} disabled={checking}>
            <i className={`ti ${checking ? 'ti-loader-2 spin' : action.icon}`} aria-hidden="true" />
            {action.label}
          </button>
        </div>
      )}
    </SettingRow>
  );
}
