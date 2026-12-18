import { useCallback, useEffect } from 'react';
import { useSettings, VIEW_SIZES } from '../context/SettingsContext.jsx';
import { rearrange } from '../lib/morph.js';

/** The chosen view, and the two ways to change it. Both are remembered. */
export function useView() {
  const { settings, setSetting } = useSettings();
  const { viewShape: shape, viewSize: size } = settings;

  const setShape = useCallback((next) => {
    if (next !== shape) rearrange(() => setSetting('viewShape', next));
  }, [shape, setSetting]);

  const setSize = useCallback((next) => {
    if (next !== size) rearrange(() => setSetting('viewSize', next));
  }, [size, setSetting]);

  return { shape, size, setShape, setSize };
}

/**
 * Ctrl + mouse wheel over the programs makes them larger or smaller, as it does
 * in Explorer. One step per turn, however fine the wheel reports it.
 */
export function useWheelSize(areaRef, enabled) {
  const { size, setSize } = useView();

  useEffect(() => {
    const area = areaRef.current;
    if (!area || !enabled) return undefined;
    let turned = 0;
    let last = 0;

    const onWheel = (event) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      if (event.timeStamp - last > 400) turned = 0;
      last = event.timeStamp;
      turned += event.deltaY;
      if (Math.abs(turned) < 60) return;
      const step = VIEW_SIZES.indexOf(size) + (turned < 0 ? 1 : -1);
      turned = 0;
      if (VIEW_SIZES[step]) setSize(VIEW_SIZES[step]);
    };
    area.addEventListener('wheel', onWheel, { passive: false });
    return () => area.removeEventListener('wheel', onWheel);
  }, [areaRef, enabled, size, setSize]);
}
