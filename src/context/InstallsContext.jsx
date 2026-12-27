import React, { createContext, useContext, useEffect, useMemo, useRef } from 'react';
import { createKeyedStore, useStoreKey } from '../lib/keyedStore.js';
import { isSettled, sameOr } from '../lib/installList.js';
import { explain, nameOf, summary } from '../lib/installText.js';
import { inlineText } from '../lib/stageLabels.js';
import { useSettings } from './SettingsContext.jsx';
import { useLang } from './LangContext.jsx';

/**
 * The programs the app installs itself, one after another.
 *
 * The list belongs to the main process (electron/services/installs.js), which
 * sends all of it whenever something changes. Here it is only kept — outside
 * React, like downloads, so that a program in the catalog follows itself and
 * four hundred others are not drawn again because one of them moved on.
 *
 *   programs   id → its item, with what was installed earlier in this session
 *   window     'list' → the whole list · 'open' → is the install window showing
 */

const InstallsContext = createContext(null);

const EMPTY = { active: false, asking: false, items: [] };

const notify = (title, body) => window.serviceFlash?.notify?.({ title, body });

function createInstalls() {
  const programs = createKeyedStore();
  const view = createKeyedStore();
  view.set('list', EMPTY);
  view.set('open', false);

  let opensNext = false; // the window opens with the new list, never on the old one

  const show = () => view.set('open', true);
  const hide = () => view.set('open', false);

  /** Asks for something that may begin a list, and shows the window if it does. */
  const begin = async (ask) => {
    opensNext = !view.get('list').active;
    const result = await ask(window.serviceFlash?.installs);
    if (!result?.ok) opensNext = false;
    return result;
  };

  return {
    programs,
    view,

    hear(state) {
      const items = state.items.map((item) => sameOr(programs.get(item.id), item));
      const listed = new Set(items.map(({ id }) => id));
      const earlier = programs.entries().filter(([id, { stage }]) => stage === 'done' && !listed.has(id));
      programs.replaceAll([...earlier, ...items.map((item) => [item.id, item])]);
      view.set('list', { ...state, items });

      if (items.length === 0) hide();
      else if (opensNext && state.active) {
        opensNext = false;
        show();
      }
    },

    hearProgress({ id, copied, total }) {
      const item = programs.get(id);
      if (item?.stage === 'copying') programs.set(id, { ...item, copied, total });
    },

    actions: {
      start: (ids) => begin((api) => api?.start(ids)),
      retry: (ids, options) => begin((api) => api?.retry(ids, options)),
      skip: (id) => window.serviceFlash?.installs?.skip(id),
      stopAll: () => window.serviceFlash?.installs?.stop(),
      release: (id) => window.serviceFlash?.installs?.release(id),
      showSetup: (id) => window.serviceFlash?.installs?.show(id),
      /** Puts a finished list away. One that is still running is only hidden. */
      clear: () => {
        hide();
        return window.serviceFlash?.installs?.clear();
      },
      show,
      hide,
    },
  };
}

export function InstallsProvider({ children }) {
  const { settings } = useSettings();
  const { lang } = useLang();

  const ref = useRef(null);
  if (!ref.current) ref.current = createInstalls();
  const { programs, view, hear, hearProgress, actions } = ref.current;

  // Read when something happens, so the subscription is made once and stays.
  const now = useRef({});
  now.current = { lang, notifications: settings.notifications };

  useEffect(() => {
    const api = window.serviceFlash?.installs;
    if (!api) return undefined;

    let settled = null; // unknown: what was over before the page came up is not news
    const called = new Set(); // programs somebody was already called for

    const listen = (state) => {
      hear(state);
      const { lang: language, notifications } = now.current;
      const watched = view.get('open') && document.hasFocus();
      const items = state.items;

      const before = settled;
      settled = isSettled(items);
      const over = items.filter((item) => item.over);
      if (settled && before === false && over.length > 0 && notifications && !watched) {
        const { title, text } = summary(over, language);
        notify(title, text);
      }

      for (const item of items) {
        if (item.stage !== 'attention') called.delete(item.id);
        else if (!called.has(item.id)) {
          called.add(item.id);
          if (notifications && !watched) {
            const name = inlineText(nameOf(item, language));
            notify(language === 'ar' ? `${name} يحتاج إليك` : `${name} needs you`, explain(item, language));
          }
        }
      }
    };

    let heard = false;
    const stopState = api.onState((state) => {
      heard = true;
      listen(state);
    });
    const stopProgress = api.onProgress(hearProgress);
    // A change that arrives before the answer is newer than the answer.
    api.get().then((state) => {
      if (!heard && state) listen(state);
    });
    return () => {
      stopState();
      stopProgress();
    };
  }, [hear, hearProgress, view]);

  const value = useMemo(() => ({ programs, view, ...actions }), [programs, view, actions]);

  return <InstallsContext.Provider value={value}>{children}</InstallsContext.Provider>;
}

/** What can be asked for: start, retry, skip, stopAll, release, showSetup, clear, show, hide. */
export function useInstalls() {
  const ctx = useContext(InstallsContext);
  if (!ctx) throw new Error('useInstalls must be used within an InstallsProvider');
  return ctx;
}

/** One program's place in the list — re-renders only for this program. */
export function useInstallStatus(appId) {
  return useStoreKey(useInstalls().programs, appId);
}

/** The whole list: { active, asking, items }. For the install window and its button. */
export function useInstallList() {
  return useStoreKey(useInstalls().view, 'list');
}

/** Whether the install window is showing. */
export function useInstallWindowOpen() {
  return useStoreKey(useInstalls().view, 'open');
}
