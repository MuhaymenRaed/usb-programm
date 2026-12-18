import React, {
  createContext, useContext, useEffect, useMemo, useRef, useCallback, useSyncExternalStore,
} from 'react';
import { createKeyedStore, useStoreKey, useStoreVersion } from '../lib/keyedStore.js';
import { appsCount } from '../lib/count.js';
import { useSettings } from './SettingsContext.jsx';
import { useLang } from './LangContext.jsx';

/**
 * Download state for the whole app, held in one external store.
 *
 * There is exactly ONE progress listener for the entire UI. Rows subscribe to
 * their own id through the store, so a copy reporting progress for app A never
 * re-renders the other 400 rows.
 */

const DownloadsContext = createContext(null);

export const ACTIVE_STAGES = new Set(['queued', 'preparing', 'copying']);

const isActive = (item) => ACTIVE_STAGES.has(item.stage);

/** One alert for the whole batch — never one per program. */
function announce({ done, failed }, lang) {
  const ar = lang === 'ar';
  const title = failed === 0
    ? (ar ? 'اكتمل التنزيل' : 'Downloads finished')
    : (ar ? 'انتهى التنزيل مع أخطاء' : 'Downloads finished with errors');
  const saved = done > 0
    ? (ar ? `${appsCount(done, lang)} في مجلد التنزيلات` : `${appsCount(done, lang)} in your Downloads folder`)
    : null;
  const lost = failed > 0
    ? (ar ? `لم يكتمل: ${appsCount(failed, lang)}` : `${appsCount(failed, lang)} did not finish`)
    : null;
  window.serviceFlash?.notify?.({ title, body: [saved, lost].filter(Boolean).join(' · ') });
}

export function DownloadsProvider({ children }) {
  const { settings } = useSettings();
  const { lang } = useLang();

  const storeRef = useRef(null);
  if (!storeRef.current) storeRef.current = createKeyedStore();
  const store = storeRef.current;

  // Read through refs so the subscription is created once and never torn down
  // in the middle of a download.
  const notificationsRef = useRef(settings.notifications);
  const langRef = useRef(lang);
  useEffect(() => { notificationsRef.current = settings.notifications; }, [settings.notifications]);
  useEffect(() => { langRef.current = lang; }, [lang]);

  const batchRef = useRef({ done: 0, failed: 0 });

  useEffect(() => {
    const api = window.serviceFlash?.downloads;
    if (!api) return undefined;

    return api.onProgress((data) => {
      if (!data?.appId) return;
      const known = store.get(data.appId);
      store.set(data.appId, { ...data, appName: data.appName || known?.appName });

      if (data.stage === 'done') batchRef.current.done += 1;
      if (data.stage === 'error') batchRef.current.failed += 1;

      if (isActive(data) || store.entries().some(([, item]) => isActive(item))) return;
      const batch = batchRef.current;
      batchRef.current = { done: 0, failed: 0 };
      if (notificationsRef.current && batch.done + batch.failed > 0) announce(batch, langRef.current);
    });
  }, [store]);

  /** Copies programs into the Downloads folder: [{ appId, appName }, …]. */
  const download = useCallback((apps) => {
    for (const { appId, appName } of apps) {
      // Show intent immediately — the queue's own event lands a tick later.
      if (!isActive(store.get(appId) || {})) store.set(appId, { appId, appName, stage: 'queued', percent: 0 });
    }
    return window.serviceFlash?.downloads?.start(apps);
  }, [store]);

  const cancel = useCallback((appId) => (
    window.serviceFlash?.downloads?.cancel(appId, store.get(appId)?.appName)
  ), [store]);
  const cancelAll = useCallback(() => window.serviceFlash?.downloads?.cancelAll(), []);

  /** Opens Explorer on the downloaded file — or says that it is gone. */
  const reveal = useCallback(async (appId) => {
    const result = await window.serviceFlash?.downloads?.reveal(appId);
    const item = store.get(appId);
    if (result?.missing && item) store.set(appId, { ...item, stage: 'missing' });
  }, [store]);
  const openFolder = useCallback(() => window.serviceFlash?.downloads?.openFolder(), []);

  const dismiss = useCallback((appId) => store.delete(appId), [store]);
  const dismissFinished = useCallback(() => {
    store.replaceAll(store.entries().filter(([, item]) => isActive(item)));
  }, [store]);

  const value = useMemo(
    () => ({ store, download, cancel, cancelAll, reveal, openFolder, dismiss, dismissFinished }),
    [store, download, cancel, cancelAll, reveal, openFolder, dismiss, dismissFinished],
  );

  return <DownloadsContext.Provider value={value}>{children}</DownloadsContext.Provider>;
}

export function useDownloads() {
  const ctx = useContext(DownloadsContext);
  if (!ctx) throw new Error('useDownloads must be used within a DownloadsProvider');
  return ctx;
}

/** Live download state for one app — re-renders only this row. */
export function useDownloadStatus(appId) {
  const { store } = useDownloads();
  return useStoreKey(store, appId);
}

/** Whether anything is downloading — re-renders only when that changes. */
export function useDownloadsActive() {
  const { store } = useDownloads();
  return useSyncExternalStore(store.subscribeAll, () => store.entries().some(([, item]) => isActive(item)));
}

/** Every tracked download. For the panel and the header badge only. */
export function useAllDownloads() {
  const { store } = useDownloads();
  useStoreVersion(store);
  return store.entries().map(([, value]) => value);
}
