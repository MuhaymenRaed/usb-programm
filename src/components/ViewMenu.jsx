import React, { useId, useRef } from 'react';
import { useLang } from '../context/LangContext.jsx';
import { VIEW_SHAPES, VIEW_SIZES } from '../context/SettingsContext.jsx';
import { useView } from '../hooks/useView.js';

const SHAPES = {
  icons: { icon: 'ti-layout-grid', en: 'Icons', ar: 'أيقونات' },
  circles: { icon: 'ti-circles', en: 'Circles', ar: 'دوائر' },
  honeycomb: { icon: 'ti-hexagons', en: 'Honeycomb', ar: 'خلية نحل' },
  cards: { icon: 'ti-list-details', en: 'Cards', ar: 'بطاقات' },
  list: { icon: 'ti-list', en: 'List', ar: 'قائمة' },
};

const SIZES = {
  small: { en: 'Small', ar: 'صغيرة' },
  medium: { en: 'Medium', ar: 'متوسطة' },
  large: { en: 'Large', ar: 'كبيرة' },
};

/** Arrow keys move inside a group of options, as in any set of radio buttons. */
function handleArrows(event) {
  const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown';
  const back = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
  if (!forward && !back) return;
  event.preventDefault();
  const options = [...event.currentTarget.querySelectorAll('[role="radio"]')];
  const rtl = document.documentElement.dir === 'rtl' && event.key.match(/Left|Right/);
  const step = forward === !rtl ? 1 : -1;
  const next = options[(options.indexOf(document.activeElement) + step + options.length) % options.length];
  next.focus();
  next.click();
}

/**
 * "View" — how programs are drawn and how large, the way Explorer's own View
 * menu works. The choice applies everywhere programs are listed and is kept for
 * the next time the app opens.
 *
 * A native popover: the browser closes it on Escape or a click elsewhere and
 * keeps it above everything, with no code of ours.
 */
export default function ViewMenu() {
  const { lang } = useLang();
  const { shape, size, setShape, setSize } = useView();
  const id = useId().replace(/:/g, '');
  const buttonRef = useRef(null);

  const ar = lang === 'ar';
  const label = ar ? 'العرض' : 'View';
  const text = (entry) => (ar ? entry.ar : entry.en);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="viewbtn"
        popovertarget={id}
        style={{ anchorName: `--${id}` }}
        title={ar ? 'شكل البرامج وحجمها' : 'Shape and size of the programs'}
      >
        <i className={`ti ${SHAPES[shape].icon}`} aria-hidden="true" />
        <span className="viewbtn__label">{label}</span>
        <i className="ti ti-chevron-down viewbtn__chevron" aria-hidden="true" />
      </button>

      <div id={id} popover="auto" className="viewmenu" style={{ positionAnchor: `--${id}` }}>
        <p className="viewmenu__label" id={`${id}-shape`}>{ar ? 'الشكل' : 'Shape'}</p>
        <div className="viewmenu__shapes" role="radiogroup" aria-labelledby={`${id}-shape`} onKeyDown={handleArrows}>
          {VIEW_SHAPES.map((key) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={shape === key}
              tabIndex={shape === key ? 0 : -1}
              className={`viewmenu__shape${shape === key ? ' is-on' : ''}`}
              onClick={() => setShape(key)}
            >
              <i className={`ti ${SHAPES[key].icon}`} aria-hidden="true" />
              <span>{text(SHAPES[key])}</span>
            </button>
          ))}
        </div>

        <p className="viewmenu__label" id={`${id}-size`}>{ar ? 'الحجم' : 'Size'}</p>
        <div
          className="seg seg--three"
          role="radiogroup"
          aria-labelledby={`${id}-size`}
          onKeyDown={handleArrows}
        >
          <span className="seg__pill" style={{ '--i': VIEW_SIZES.indexOf(size) }} aria-hidden="true" />
          {VIEW_SIZES.map((key) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={size === key}
              tabIndex={size === key ? 0 : -1}
              className={`seg__btn${size === key ? ' is-on' : ''}`}
              onClick={() => setSize(key)}
            >
              {text(SIZES[key])}
            </button>
          ))}
        </div>

        <p className="viewmenu__hint">
          {ar ? 'للتكبير والتصغير بسرعة: Ctrl مع عجلة الفأرة' : 'Quick resize: Ctrl + mouse wheel'}
        </p>
      </div>
    </>
  );
}
