import React from 'react';
import { useLang } from '../../context/LangContext.jsx';
import { useTheme } from '../../context/ThemeContext.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useCatalog } from '../../context/CatalogContext.jsx';
import SettingRow from '../SettingRow.jsx';
import LangSwitch from '../LangSwitch.jsx';
import ViewMenu from '../ViewMenu.jsx';
import UpdateSetting from '../UpdateSetting.jsx';
import { appsCount } from '../../lib/count.js';

/**
 * The build date, written out in the interface language: "14 December 2026",
 * or with the Iraqi month names ("14 كانون الأول 2026") in Arabic. Latin
 * digits in both, to match every other number in the interface.
 */
function formatBuildDate(lang) {
  try {
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-IQ-u-nu-latn' : 'en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date(`${__BUILD_DATE__}T12:00:00`));
  } catch {
    return __BUILD_DATE__;
  }
}

function Group({ title, area, children }) {
  return (
    <section className={`settings-group settings-group--${area}`}>
      <h3 className="settings-group-title">{title}</h3>
      <div className="settings-card">{children}</div>
    </section>
  );
}

export default function SettingsTab() {
  const { t, lang } = useLang();
  const { theme, toggleTheme } = useTheme();
  const { settings, setSetting } = useSettings();
  const { root, appCount, rescan } = useCatalog();
  const ar = lang === 'ar';

  return (
    <div className="settings">
      {/* One column on a narrow window; on a wide one, Appearance stands beside
          the library and About this app. */}
      <div className="settings__grid">
        <Group title={t.sgAppearance} area="appearance">
          <SettingRow
            icon="ti-moon"
            label={t.slDarkMode}
            desc={t.sdDarkMode}
            toggle={{ on: theme === 'dark', onChange: toggleTheme }}
          />

          <SettingRow
            icon="ti-sparkles"
            label={t.slBackground}
            desc={t.sdBackground}
            toggle={{
              on: settings.movingBackground,
              onChange: (value) => setSetting('movingBackground', value),
            }}
          />

          <SettingRow icon="ti-layout-grid" label={t.slView} desc={t.sdView}>
            <ViewMenu />
          </SettingRow>

          <SettingRow icon="ti-language" label={t.slLanguage} desc={t.sdLanguage}>
            <LangSwitch label={t.slLanguage} />
          </SettingRow>
        </Group>

        <Group title={ar ? 'مكتبة البرامج' : 'Software library'} area="library">
          <SettingRow
            icon="ti-folder"
            label={ar ? 'مجلد البرامج' : 'Software folder'}
            // The path is isolated, or Arabic would pull its last part and the
            // count into one left-to-right run.
            desc={root
              ? <><bdi className="bidi">{root}</bdi> · {appsCount(appCount, lang)}</>
              : (ar ? 'لم يُعثر على مجلد software بجانب البرنامج' : 'No software folder found next to the app')}
          >
            <div className="setting-actions">
              <button type="button" className="btn btn--quiet" onClick={() => window.serviceFlash?.openSoftwareFolder?.()}>
                <i className="ti ti-folder-open" aria-hidden="true" />
                {ar ? 'فتح' : 'Open'}
              </button>
              <button type="button" className="btn btn--quiet" onClick={() => rescan()}>
                <i className="ti ti-refresh" aria-hidden="true" />
                {ar ? 'إعادة فحص' : 'Rescan'}
              </button>
            </div>
          </SettingRow>

          <SettingRow
            icon="ti-bell"
            label={t.slNotifications}
            desc={t.sdNotifications}
            toggle={{
              on: settings.notifications,
              onChange: (value) => setSetting('notifications', value),
            }}
          />
        </Group>

        <Group title={t.sgAppInfo} area="info">
          <SettingRow icon="ti-tag" label={t.rowVersion}>
            <span className="ver-pill">{__APP_VERSION__}</span>
          </SettingRow>
          <UpdateSetting />
          <SettingRow icon="ti-calendar" label={t.rowBuildDate}>
            <span className="ver-pill">{formatBuildDate(lang)}</span>
          </SettingRow>
        </Group>
      </div>
    </div>
  );
}
