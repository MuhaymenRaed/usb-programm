import React, { useState } from 'react';
import { useLang } from '../../context/LangContext.jsx';
import { useTheme } from '../../context/ThemeContext.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import SettingRow from '../SettingRow.jsx';

export default function SettingsTab() {
  const { t, lang, setLang } = useLang();
  const { theme, toggleTheme } = useTheme();
  const { settings, setSetting } = useSettings();

  // 'idle' | 'applying' | 'applied' | 'reverted' | 'failed'
  const [nvmeStatus, setNvmeStatus] = useState('idle');

  const handleNvmeToggle = async (enabled) => {
    setSetting('nvmeOptimization', enabled);          // optimistic
    setNvmeStatus('applying');

    if (!window.serviceFlash?.setNvmeOptimization) {
      setNvmeStatus('failed');
      setSetting('nvmeOptimization', !enabled);       // revert — no backend
      return;
    }

    const res = await window.serviceFlash.setNvmeOptimization(enabled);
    if (res?.ok) {
      setNvmeStatus(enabled ? 'applied' : 'reverted');
    } else {
      setNvmeStatus('failed');
      setSetting('nvmeOptimization', !enabled);       // revert on failure
    }
  };

  const nvmeDesc = {
    applying: t.nvmeApplying,
    applied:  t.nvmeApplied,
    reverted: t.nvmeReverted,
    failed:   t.nvmeFailed,
  }[nvmeStatus] || t.sdNvme;

  return (
    <div>
      <div className="settings-group">
        <div className="settings-group-title">{t.sgAppearance}</div>

        <SettingRow
          icon="ti-moon"
          label={t.slDarkMode}
          desc={t.sdDarkMode}
          toggle={{ on: theme === 'dark', onChange: toggleTheme }}
        />

        <SettingRow icon="ti-language" label={t.slLanguage} desc={t.sdLanguage}>
          <select
            className="select-pill"
            value={lang}
            onChange={(e) => setLang(e.target.value)}
            aria-label={t.slLanguage}
          >
            <option value="en">English</option>
            <option value="ar">العربية</option>
          </select>
        </SettingRow>
      </div>

      <div className="settings-group">
        <div className="settings-group-title">{t.sgUsb}</div>

        <SettingRow
          icon="ti-usb"
          label={t.slDriveLock}
          desc={t.sdDriveLock}
          toggle={{ on: true, disabled: true }}
        />

        <SettingRow
          icon="ti-bell"
          label={t.slNotifications}
          desc={t.sdNotifications}
          toggle={{
            on: settings.notifications,
            onChange: (v) => setSetting('notifications', v),
          }}
        />

        <SettingRow
          icon="ti-rocket"
          label={t.slNvme}
          desc={nvmeDesc}
          toggle={{
            on: settings.nvmeOptimization,
            onChange: handleNvmeToggle,
            disabled: nvmeStatus === 'applying',
          }}
        />
      </div>

      <div className="settings-group">
        <div className="settings-group-title">{t.sgAppInfo}</div>

        <div className="setting-row">
          <div className="setting-icon-wrap">
            <i className="ti ti-tag" aria-hidden="true"></i>
          </div>
          <div className="setting-text">
            <div className="setting-label">{t.rowVersion}</div>
          </div>
          <span className="ver-pill">1.00</span>
        </div>

        <div className="setting-row">
          <div className="setting-icon-wrap">
            <i className="ti ti-calendar" aria-hidden="true"></i>
          </div>
          <div className="setting-text">
            <div className="setting-label">{t.rowBuildDate}</div>
          </div>
          <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{t.buildDateValue}</span>
        </div>
      </div>
    </div>
  );
}
