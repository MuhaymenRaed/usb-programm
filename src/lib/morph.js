import { flushSync } from 'react-dom';

/**
 * Changes how programs are arranged and lets each one glide from its old place
 * and size to the new one.
 *
 * The animation belongs to the scrolling area, not to the page: the moving
 * pieces are clipped by it and never slide over the header, and everything else
 * — the background included — stays live while it runs. Only programs that can
 * be seen take part, so a library of hundreds costs no more than a screenful.
 *
 * Halfway down a long library, the program at the top of the screen is still at
 * the top of the screen afterwards.
 *
 * @param {() => void} change  the state update that rearranges the programs
 */
export function rearrange(change) {
  const area = document.getElementById('content-scroll');
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!area) {
    change();
    return;
  }

  const apply = () => {
    const edge = area.getBoundingClientRect().top;
    const first = area.scrollTop > 0
      && [...area.querySelectorAll('.app-item')].find((item) => item.getBoundingClientRect().top >= edge);
    const before = first ? first.getBoundingClientRect().top : 0;
    flushSync(change);
    if (first) area.scrollTop += first.getBoundingClientRect().top - before;
  };

  if (!area.startViewTransition || still) {
    apply();
    return;
  }

  const name = () => {
    const { top, bottom } = area.getBoundingClientRect();
    const seen = [];
    for (const item of area.querySelectorAll('.app-item')) {
      const box = item.getBoundingClientRect();
      if (box.bottom > top && box.top < bottom) {
        item.style.viewTransitionName = 'match-element';
        seen.push(item);
      }
    }
    return seen;
  };

  const named = new Set(name());
  const transition = area.startViewTransition(() => {
    apply();
    for (const item of name()) named.add(item);
  });
  transition.finished
    .catch(() => {})
    .finally(() => {
      for (const item of named) item.style.viewTransitionName = '';
    });
}
