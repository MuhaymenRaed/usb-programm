import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useTheme } from '../context/ThemeContext.jsx';
import { useSettings } from '../context/SettingsContext.jsx';
import { useCatalog } from '../context/CatalogContext.jsx';
import { useDownloadsActive } from '../context/DownloadsContext.jsx';
import { createSilk } from '../lib/silk.js';
import { sceneFor } from '../lib/scenes.js';

/**
 * The living background behind every section (see lib/silk.js for the idea).
 *
 * It answers the visitor, quietly: the pointer carries a lamp that brightens the
 * beam where it passes, a press sends one ring of light outwards, another
 * section brings its own colours, and while programs are downloading the light
 * moves a little faster — then settles with one last ring when they are done.
 *
 * And it knows when to keep still:
 *   · the setting is off, or Windows is set to "no animations"
 *   · another window is in front (nobody is looking, and the PC has work to do)
 *   · there is no graphics hardware to draw it, or it turns out to be slow
 *
 * Underneath the canvas lies a plain CSS gradient in the same colours, so in
 * every one of those cases the page still looks finished.
 */
const CALM = '(prefers-reduced-motion: reduce)';

function Backdrop({ section }) {
  const { theme } = useTheme();
  const { settings } = useSettings();
  const { categories } = useCatalog();
  const downloading = useDownloadsActive();

  const canvasRef = useRef(null);
  const silkRef = useRef(null);
  const wasDownloading = useRef(false);
  const [lit, setLit] = useState(false); // the canvas has something to show
  const [calm, setCalm] = useState(() => window.matchMedia(CALM).matches);
  const [slow, setSlow] = useState(false);

  const index = categories.findIndex((category) => category.id === section);
  const color = index >= 0 ? categories[index].color : null;
  const scene = useMemo(
    () => sceneFor(section, theme, index >= 0 ? { color, index } : undefined),
    [section, theme, index, color],
  );

  const moving = settings.movingBackground && !calm && !slow;

  useEffect(() => {
    const query = window.matchMedia(CALM);
    const onChange = () => setCalm(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  // The engine lives as long as the window. A moment after the first paint, so
  // compiling the shader never delays the app appearing.
  const firstScene = useRef(scene);
  firstScene.current = scene;
  useEffect(() => {
    const canvas = canvasRef.current;
    let silk = null;
    const timer = setTimeout(() => {
      try {
        silk = createSilk(canvas, {
          scene: firstScene.current,
          onReady: () => setLit(true),
          onLost: () => setLit(false),
          onSlow: () => setSlow(true),
        });
      } catch (err) {
        console.warn('[backdrop]', err.message);
      }
      silkRef.current = silk;
      window.dispatchEvent(new Event('sf:backdrop-ready'));
    }, 60);

    const observer = new ResizeObserver(() => silk?.resize());
    observer.observe(canvas);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      silk?.dispose();
      silkRef.current = null;
    };
  }, []);

  useEffect(() => {
    silkRef.current?.setScene(scene, { instant: !moving });
  }, [scene, moving]);

  // Pointer, presses, and when to rest.
  useEffect(() => {
    const silk = () => silkRef.current;
    if (!moving) {
      silk()?.rest();
      return undefined;
    }

    const wake = () => { if (document.hasFocus()) silk()?.play(); };
    const rest = () => silk()?.rest();
    const onMove = (event) => silk()?.point(event.clientX / window.innerWidth, event.clientY / window.innerHeight);
    const onLeave = () => silk()?.leave();
    const onPress = (event) => {
      if (event.button === 0) silk()?.ripple(event.clientX / window.innerWidth, event.clientY / window.innerHeight, 0.8);
    };

    wake();
    window.addEventListener('sf:backdrop-ready', wake);
    window.addEventListener('focus', wake);
    window.addEventListener('blur', rest);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onPress, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    return () => {
      window.removeEventListener('sf:backdrop-ready', wake);
      window.removeEventListener('focus', wake);
      window.removeEventListener('blur', rest);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onPress);
      document.documentElement.removeEventListener('pointerleave', onLeave);
    };
  }, [moving]);

  useEffect(() => {
    silkRef.current?.setPace(downloading ? 2 : 1);
    if (wasDownloading.current && !downloading) {
      const rtl = document.documentElement.dir === 'rtl';
      silkRef.current?.ripple(rtl ? 0.15 : 0.85, 0.8, 1.6); // from the downloads panel
    }
    wasDownloading.current = downloading;
  }, [downloading]);

  const [ground, tone, second, crest, light] = scene.colours;

  return (
    <div
      className="backdrop"
      style={{ '--b0': ground, '--b1': tone, '--b2': second, '--b3': crest, '--b4': light }}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className={`backdrop__silk${lit ? ' is-lit' : ''}`} />
    </div>
  );
}

export default memo(Backdrop);
