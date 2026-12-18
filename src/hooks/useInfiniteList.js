import { useEffect, useMemo, useRef, useState, useCallback } from 'react';

/**
 * Chunked infinite scroll.
 *
 * The Explore view can hold every app on the drive at once — several hundred
 * rows, each with an icon extracted through a Shell call. Mounting that in one
 * pass costs a visible freeze, so rows are revealed a chunk at a time as a
 * sentinel element scrolls into view.
 *
 * An IntersectionObserver (not a scroll handler) does the watching, so nothing
 * runs on the main thread between chunks. `rootMargin` loads the next chunk
 * before the sentinel is actually on screen, which makes the growth invisible.
 *
 * @param {Array}  items            The full list
 * @param {object} [options]
 * @param {number} [options.chunk=40]     Rows added per step
 * @param {number} [options.initial=60]   Rows rendered on first paint
 * @param {Array}  [options.resetKey=[]]  Values that restart the list (search…)
 * @returns {{ visible, sentinelRef, hasMore, total, shown, showAll }}
 */
export function useInfiniteList(items, { chunk = 40, initial = 60, resetKey = [] } = {}) {
  const [limit, setLimit] = useState(initial);
  const sentinelRef = useRef(null);

  // A new search or category starts the list over from the top.
  const key = JSON.stringify(resetKey);
  useEffect(() => {
    setLimit(initial);
  }, [key, initial]);

  const total = items.length;
  const hasMore = limit < total;

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore) return undefined;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          // rAF keeps the state update off the observer callback, so the list
          // grows on the next frame instead of mid-scroll.
          requestAnimationFrame(() => setLimit((current) => Math.min(current + chunk, total)));
        }
      },
      { rootMargin: '600px 0px' },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, chunk, total, limit]);

  const visible = useMemo(() => items.slice(0, limit), [items, limit]);
  const showAll = useCallback(() => setLimit(total), [total]);

  return { visible, sentinelRef, hasMore, total, shown: visible.length, showAll };
}
