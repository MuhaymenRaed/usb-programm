import React, { useEffect, useState, memo } from 'react';
import { loadIcon, peekIcon } from '../lib/iconLoader.js';
import { appIdentity } from '../lib/appIdentity.js';

/**
 * An app's tile icon, resolved in three steps:
 *
 *   1. the real icon — a sidecar icon.png the admin chose, or the one baked
 *      into the installer, extracted by the Shell in the main process
 *   2. an explicit Tabler glyph, when the catalog names one
 *   3. a lettered tile built from the app's own name (see appIdentity)
 *
 * Step 3 renders instantly and step 1 fades in over it, so a long list never
 * shows empty squares while the Shell calls resolve — and an installer with no
 * icon at all still ends up with something recognisable rather than a blank.
 *
 * `size="fit"` fills the space the program view gives it. Pictures come in very
 * different resolutions, so the real one is passed on to CSS as `--natural`,
 * which keeps an old 32 px icon from being blown up into a blur.
 */
function AppIcon({ appId, name, offline, icon, color, size = 'md' }) {
  const [dataUrl, setDataUrl] = useState(() => (offline ? peekIcon(appId) ?? null : null));
  const [natural, setNatural] = useState(undefined);

  useEffect(() => {
    if (!offline) return undefined;

    const cached = peekIcon(appId);
    if (cached !== undefined) {
      setDataUrl(cached);
      return undefined;
    }

    let alive = true;
    loadIcon(appId).then((result) => {
      if (alive) setDataUrl(result);
    });
    return () => { alive = false; };
  }, [appId, offline]);

  if (dataUrl) {
    return (
      <span className={`app-icon app-icon--${size}`}>
        <img
          className="app-icon__img"
          src={dataUrl}
          alt=""
          draggable="false"
          decoding="async"
          style={natural ? { '--natural': natural } : undefined}
          onLoad={(event) => setNatural(event.currentTarget.naturalWidth)}
        />
      </span>
    );
  }

  if (icon) {
    return (
      <span
        className={`app-icon app-icon--${size}`}
        style={color ? { '--icon-tint': color } : undefined}
      >
        <i className={`ti ${icon} app-icon__glyph`} aria-hidden="true" />
      </span>
    );
  }

  const { initial, hue } = appIdentity(name || appId);
  return (
    <span
      className={`app-icon app-icon--${size} app-icon--letter`}
      style={{ '--avatar-h': hue }}
      aria-hidden="true"
    >
      {initial}
    </span>
  );
}

export default memo(AppIcon);
