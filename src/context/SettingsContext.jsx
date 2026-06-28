import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';

/**
 * App-wide user preferences, persisted to localStorage so they survive
 * restarts. These are *real* settings with observable effects:
 *   notifications     — gates native OS notifications for download status
 *   nvmeOptimization  — applies/reverts a reversible SSD/NVMe link-power tweak
 */

const STORAGE_KEY = 'serviceFlash.settings';

const DEFAULTS = {
  notifications: true,
  nvmeOptimization: false,
};

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? { ...DEFAULTS, ...JSON.parse(raw) } : { ...DEFAULTS };
  } catch {
    return { ...DEFAULTS };
  }
}

const SettingsContext = createContext(null);

export function SettingsProvider({ children }) {
  const [settings, setSettings] = useState(loadSettings);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      /* storage unavailable — non-fatal */
    }
  }, [settings]);

  const setSetting = useCallback((key, value) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  }, []);

  return (
    <SettingsContext.Provider value={{ settings, setSetting }}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used within a SettingsProvider');
  return ctx;
}
