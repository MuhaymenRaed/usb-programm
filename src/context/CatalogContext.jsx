import React, { createContext, useContext, useEffect, useMemo, useState, useCallback, useRef } from 'react';
import { clearIconCache } from '../lib/iconLoader.js';

/**
 * The single source of truth for what the app can offer.
 *
 * There is exactly one source: the `software/` library folder, scanned in the
 * main process. Nothing is hard-coded and nothing is downloaded — if it is not
 * in the folder, it is not in the app. That is what makes this usable on a
 * machine that has never had an internet connection.
 *
 * The folder is also watched, so a program copied in from Explorer appears
 * without anyone pressing Rescan.
 *
 * Shape:
 *   categories:    [{ id, name, nameAr, desc, icon, color, sections, ids }]
 *   allCategories: every shelf including empty ones — for the Add form
 *   apps:          Map<id, App>
 *   App:           { id, name, nameAr, desc, descAr, version, icon, iconColor,
 *                    kind, group, canInstall, directInstall, size, categoryId,
 *                    categoryName, categoryIds, categoryNames, managed, removable }
 *   group:         'program' or 'files' (a folder or an archive)
 *   directInstall: the app installs it, instead of saving it to Downloads
 */

const CatalogContext = createContext(null);

const EMPTY = { ok: false, root: null, writable: false, categories: [], allCategories: [], appCount: 0 };

export function CatalogProvider({ children }) {
  const [raw, setRaw] = useState(EMPTY);
  const [loading, setLoading] = useState(true);
  const loadingRef = useRef(false);
  const queuedRef = useRef(false);

  const load = useCallback(async (force = false) => {
    if (!window.serviceFlash?.getCatalog) {
      setLoading(false);
      return;
    }

    // Only one scan runs at a time. A request that arrives mid-scan is
    // remembered rather than dropped: copying a folder in from Explorer fires
    // while the previous refresh is still in flight, and silently discarding it
    // is exactly how an app ends up "needing a restart" to show up.
    if (loadingRef.current) {
      queuedRef.current = true;
      return;
    }

    loadingRef.current = true;
    setLoading(true);

    // A forced rescan means the folder changed: an app may have been replaced
    // with a new build, so memoised icons are no longer trustworthy.
    if (force) clearIconCache();
    try {
      const result = await window.serviceFlash.getCatalog({ force });
      setRaw(result || EMPTY);
    } catch {
      setRaw(EMPTY);
    } finally {
      loadingRef.current = false;
      setLoading(false);
      if (queuedRef.current) {
        queuedRef.current = false;
        load(true);
      }
    }
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  // Someone copied a folder into software/ in Explorer, or the Library
  // dashboard just wrote to it — pick the change up on our own.
  useEffect(() => {
    if (!window.serviceFlash?.onCatalogChanged) return undefined;
    return window.serviceFlash.onCatalogChanged(() => load(true));
  }, [load]);

  const value = useMemo(() => {
    const apps = new Map();
    const categories = [];

    for (const category of raw.categories || []) {
      const ids = category.apps.map((entry) => entry.id);
      categories.push({
        id: category.id,
        name: category.name,
        nameAr: category.nameAr || null,
        desc: category.desc || null,
        descAr: category.descAr || null,
        icon: category.icon || 'ti-folder',
        color: category.color || null,
        sections: [{ title: category.name, titleAr: category.nameAr, ids }],
        ids,
      });
    }

    // Names for the categories an app appears under. Built once here rather
    // than looked up per row: the detail drawer needs them, and a row must
    // never pay for a scan of the whole category list.
    const nameById = new Map((raw.allCategories || []).map((c) => [c.id, c]));

    for (const category of raw.categories || []) {
      for (const entry of category.apps) {
        // A multi-category app is listed under each of its shelves, but it is
        // one app with one id — index it once, from its home shelf.
        if (apps.has(entry.id)) continue;
        const home = nameById.get(entry.categoryId);
        apps.set(entry.id, {
          id: entry.id,
          name: entry.name,
          nameAr: entry.nameAr || null,
          desc: entry.desc || null,
          descAr: entry.descAr || null,
          version: entry.version || null,
          icon: null, // no glyph: AppIcon falls back to a lettered tile
          iconColor: null,
          offline: true,
          kind: entry.kind,
          group: entry.group === 'program' ? 'program' : 'files',
          canInstall: entry.canInstall === true,
          directInstall: entry.directInstall === true,
          size: entry.size || 0,
          managed: entry.managed === true,
          removable: entry.removable === true,
          addedAt: entry.addedAt || null,
          categoryId: entry.categoryId,
          categoryName: home?.name || category.name,
          categoryNameAr: home?.nameAr || null,
          categoryIds: entry.categoryIds || [entry.categoryId],
          categoryNames: (entry.categoryIds || [entry.categoryId])
            .map((id) => nameById.get(id)?.name)
            .filter(Boolean),
        });
      }
    }

    return {
      loading,
      ready: raw.ok === true,
      categories,
      allCategories: raw.allCategories || [],
      apps,
      appCount: apps.size,
      root: raw.root || null,
      // Assume writable until told otherwise: a stale `false` during the very
      // first scan would greet the admin with a read-only warning on a folder
      // that is perfectly fine.
      writable: raw.writable !== false,
      error: raw.error || null,
      skipped: raw.skipped || [],
      hasLibrary: categories.length > 0,
      rescan: () => load(true),
      /**
       * Has the app install these programs itself, or saves them to Downloads
       * again. Resolves with { ok, changed, failed: [{ name, reason }] } once the
       * list says so too.
       */
      setDirectInstall: async (ids, on) => {
        const result = await window.serviceFlash?.library?.setDirectInstall?.(ids, on);
        await load(false); // main has just read the folder again; icons are the same
        return result;
      },
      getApp: (id) => apps.get(id) || null,
      getCategory: (id) => categories.find((category) => category.id === id) || null,
    };
  }, [raw, loading, load]);

  return <CatalogContext.Provider value={value}>{children}</CatalogContext.Provider>;
}

export function useCatalog() {
  const ctx = useContext(CatalogContext);
  if (!ctx) throw new Error('useCatalog must be used within a CatalogProvider');
  return ctx;
}
