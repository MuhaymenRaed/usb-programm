import { useSyncExternalStore } from 'react';

/**
 * A tiny keyed external store.
 *
 * The catalog can run to several hundred rows, and both selection and download
 * progress change constantly. Holding either in React state would re-render
 * every row on every tick — checking one box would repaint the whole list, and
 * a download emitting ~20 progress events a second would do it continuously.
 *
 * So each key gets its own subscriber set: a row subscribes to *its* id and
 * re-renders only when that id changes. Aggregate consumers (the selection bar,
 * the downloads panel) subscribe to a version counter instead and read the whole
 * map during render.
 */
export function createKeyedStore() {
  const values = new Map();
  const keyListeners = new Map();
  const allListeners = new Set();
  let version = 0;

  function notify(key) {
    version += 1;
    const listeners = keyListeners.get(key);
    if (listeners) for (const fn of listeners) fn();
    for (const fn of allListeners) fn();
  }

  return {
    get: (key) => values.get(key),
    has: (key) => values.has(key),
    keys: () => Array.from(values.keys()),
    entries: () => Array.from(values.entries()),
    size: () => values.size,
    getVersion: () => version,

    set(key, value) {
      if (values.get(key) === value) return;
      values.set(key, value);
      notify(key);
    },

    delete(key) {
      if (!values.delete(key)) return;
      notify(key);
    },

    /** Replaces the whole map in one notification (batch add/clear). */
    replaceAll(entries) {
      const touched = new Set([...values.keys()]);
      values.clear();
      for (const [key, value] of entries) {
        values.set(key, value);
        touched.add(key);
      }
      version += 1;
      for (const key of touched) {
        const listeners = keyListeners.get(key);
        if (listeners) for (const fn of listeners) fn();
      }
      for (const fn of allListeners) fn();
    },

    subscribeKey(key, fn) {
      let listeners = keyListeners.get(key);
      if (!listeners) {
        listeners = new Set();
        keyListeners.set(key, listeners);
      }
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
        if (listeners.size === 0) keyListeners.delete(key);
      };
    },

    subscribeAll(fn) {
      allListeners.add(fn);
      return () => allListeners.delete(fn);
    },
  };
}

/** Subscribes a component to a single key. */
export function useStoreKey(store, key) {
  return useSyncExternalStore(
    (onChange) => store.subscribeKey(key, onChange),
    () => store.get(key),
  );
}

/** Subscribes a component to *any* change; read the store during render. */
export function useStoreVersion(store) {
  return useSyncExternalStore(
    (onChange) => store.subscribeAll(onChange),
    () => store.getVersion(),
  );
}
