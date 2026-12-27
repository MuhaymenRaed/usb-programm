import { useEffect, useLayoutEffect, useRef } from 'react';

const isStill = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Rows that change places glide there instead of jumping: every child of the
 * list with a `data-id` is followed from where it was to where it is now. Only
 * `translate` is animated, which costs the browser no layout.
 */
export function useGlide(ref) {
  const places = useRef(new Map());

  useLayoutEffect(() => {
    const list = ref.current;
    const next = new Map();
    // A list that is not showing has no places to remember.
    if (list?.offsetParent) {
      const still = isStill();
      let place = 0; // added up, because a sticky row says where it is stuck
      for (const row of list.children) {
        const { id } = row.dataset;
        const before = places.current.get(id);
        next.set(id, place);
        if (before !== undefined && before !== place && !still) {
          row.animate(
            [{ translate: `0 ${before - place}px` }, { translate: '0 0' }],
            { duration: 380, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
          );
        }
        place += row.offsetHeight;
      }
    }
    places.current = next;
  });
}

/**
 * Keeps the row with this id, and what comes next, in sight. The list only moves
 * when it has to — and not while the pointer is over it, because then somebody
 * is reading it.
 */
export function useFollow(ref, id, open) {
  useEffect(() => {
    const list = ref.current;
    const row = open && id && list?.querySelector(`[data-id="${CSS.escape(id)}"]`);
    if (!row || list.matches(':hover')) return;
    const top = row.offsetTop - list.scrollTop;
    const next = row.nextElementSibling?.offsetHeight || 0;
    if (top >= 0 && top + row.offsetHeight + next <= list.clientHeight) return;
    list.scrollTo({
      top: row.offsetTop - (list.clientHeight - row.offsetHeight) / 2,
      behavior: isStill() ? 'auto' : 'smooth',
    });
  }, [ref, id, open]);
}
