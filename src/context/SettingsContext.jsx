import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';

/**
 * App-wide user preferences, persisted to localStorage so they survive
 * restarts and updates. These are *real* settings with observable effects:
 *
 *   notifications     a desktop alert when downloads or installs finish
 *   movingBackground  the living background moves (off: it holds still)
 *   viewShape         how programs are drawn: icons, circles, honeycomb…
 *   viewSize          small, medium or large
 */

const STORAGE_KEY = 'serviceFlash.settings';

export const VIEW_SHAPES = ['icons', 'circles', 'honeycomb', 'cards', 'list'];
export const VIEW_SIZES = ['small', 'medium', 'large'];

const DEFAULTS = {
  notifications: true,
  movingBackground: true,
  viewShape: 'icons',
  viewSize: 'medium',
};

/**
 * Only known settings, each with a value that still exists. A choice saved by
 * another version of the app must never leave a page that draws nothing.
 */
function clean(saved) {
  const next = { ...DEFAULTS };
  for (const key of ['notifications', 'movingBackground']) {
    if (typeof saved?.[key] === 'boolean') next[key] = saved[key];
  }
  if (VIEW_SHAPES.includes(saved?.viewShape)) next.viewShape = saved.viewShape;
  if (VIEW_SIZES.includes(saved?.viewSize)) next.viewSize = saved.viewSize;
  return next;
}

function loadSettings() {
  try {
    return clean(JSON.parse(localStorage.getItem(STORAGE_KEY)));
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
