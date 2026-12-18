import React, { createContext, useContext, useMemo, useRef, useCallback } from 'react';
import { createKeyedStore, useStoreKey, useStoreVersion } from '../lib/keyedStore.js';

/**
 * Multi-select across the whole catalog.
 *
 * Selection survives switching categories on purpose: the technician can pick
 * three drivers, two browsers and a media player, then download the lot in one
 * go. Backed by the keyed store so ticking one box repaints one row.
 */

const SelectionContext = createContext(null);

export function SelectionProvider({ children }) {
  const storeRef = useRef(null);
  if (!storeRef.current) storeRef.current = createKeyedStore();
  const store = storeRef.current;

  const toggle = useCallback((appId) => {
    if (store.has(appId)) store.delete(appId);
    else store.set(appId, true);
  }, [store]);

  const select = useCallback((appId) => store.set(appId, true), [store]);
  const deselect = useCallback((appId) => store.delete(appId), [store]);

  /** Select-all / clear-all for a category: one notification, not N. */
  const setMany = useCallback((appIds, selected) => {
    const next = new Map(store.entries());
    for (const id of appIds) {
      if (selected) next.set(id, true);
      else next.delete(id);
    }
    store.replaceAll(next);
  }, [store]);

  const clear = useCallback(() => store.replaceAll([]), [store]);

  const value = useMemo(
    () => ({ store, toggle, select, deselect, setMany, clear, getSelected: () => store.keys() }),
    [store, toggle, select, deselect, setMany, clear],
  );

  return <SelectionContext.Provider value={value}>{children}</SelectionContext.Provider>;
}

export function useSelection() {
  const ctx = useContext(SelectionContext);
  if (!ctx) throw new Error('useSelection must be used within a SelectionProvider');
  return ctx;
}

/** Whether one app is selected — re-renders only that row. */
export function useIsSelected(appId) {
  const { store } = useSelection();
  return Boolean(useStoreKey(store, appId));
}

/** The full selection. For the action bar and select-all checkboxes. */
export function useSelectedIds() {
  const { store } = useSelection();
  useStoreVersion(store);
  return store.keys();
}

/** Selected-count for a specific list of ids (drives the select-all state). */
export function useSelectionCount(ids) {
  const { store } = useSelection();
  useStoreVersion(store);
  let count = 0;
  for (const id of ids) if (store.has(id)) count += 1;
  return count;
}
