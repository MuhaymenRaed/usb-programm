import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * A one-line row that scrolls sideways — the category chips on Explore.
 *
 * A desktop mouse wheel only scrolls vertically, so a vertical wheel turn is
 * translated into a sideways scroll while the pointer is over the row (and
 * only while the row can actually move, so the page still scrolls otherwise).
 * It also reports which ends have chips hidden behind them, so the row can
 * fade exactly those edges and never a row that fits.
 *
 * Chromium reports scrollLeft as 0 at the start and *negative* towards the end
 * in a right-to-left row, so every computation works on its absolute value.
 */
export function useSideScroll(deps = []) {
  const ref = useRef(null);
  const [edges, setEdges] = useState({ start: false, end: false });

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    const pos = Math.abs(el.scrollLeft);
    const next = { start: pos > 2, end: max - pos > 2 };
    setEdges((current) => (current.start === next.start && current.end === next.end ? current : next));
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;

    const onWheel = (event) => {
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return; // a trackpad already scrolls sideways
      if (el.scrollWidth <= el.clientWidth) return;
      const rtl = getComputedStyle(el).direction === 'rtl';
      const before = el.scrollLeft;
      el.scrollLeft += (rtl ? -1 : 1) * event.deltaY;
      if (el.scrollLeft !== before) event.preventDefault();
    };

    const observer = new ResizeObserver(measure);
    observer.observe(el);
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('scroll', measure, { passive: true });
    measure();

    return () => {
      observer.disconnect();
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('scroll', measure);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measure, ...deps]);

  const className = `${edges.start ? ' has-more-start' : ''}${edges.end ? ' has-more-end' : ''}`;
  return { ref, className };
}
