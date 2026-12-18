import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

/**
 * Updates of the app itself, as the main process sees them.
 *
 * There is nothing to work out here: every change arrives as one complete state
 * (electron/services/updates.js describes it). The page only says "go" — what is
 * downloaded and what is run is never decided on this side.
 */

const UpdatesContext = createContext(null);

export function UpdatesProvider({ children }) {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(null); // why the last "install" was refused

  useEffect(() => {
    const api = window.serviceFlash?.updates;
    if (!api) return undefined;

    let mounted = true;
    const stop = api.onState((next) => setState(next));
    // A change that arrives before the answer is newer than the answer.
    api.get().then((first) => {
      if (mounted) setState((known) => known ?? first);
    });
    return () => {
      mounted = false;
      stop();
    };
  }, []);

  // The reason lasts as long as the question does.
  useEffect(() => {
    if (state?.status !== 'ready') setBusy(null);
  }, [state?.status]);

  const install = useCallback(async () => {
    const result = await window.serviceFlash?.updates?.install();
    setBusy(result?.busy || null);
  }, []);

  const value = useMemo(() => {
    const api = window.serviceFlash?.updates;
    return {
      state,
      busy,
      check: () => api?.check(),
      download: () => api?.download(),
      cancel: () => api?.cancel(),
      later: () => api?.later(),
      install,
    };
  }, [state, busy, install]);

  return <UpdatesContext.Provider value={value}>{children}</UpdatesContext.Provider>;
}

export function useUpdates() {
  const ctx = useContext(UpdatesContext);
  if (!ctx) throw new Error('useUpdates must be used within an UpdatesProvider');
  return ctx;
}
