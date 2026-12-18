import React, { useCallback, useRef } from 'react';
import { useLang } from '../context/LangContext.jsx';

/**
 * Language picker — a segmented control, not a <select>.
 *
 * A native dropdown hands the choice to the OS: an unthemed white popup with a
 * system highlight colour, mispositioned in RTL, and one extra click for a
 * two-item list. Both languages fit side by side, so both are simply shown and
 * the choice costs a single click.
 *
 * Each option carries its own `lang`/`dir` so "العربية" always renders in its
 * own script direction regardless of the UI language, and the accent pill is a
 * single translated element rather than a background swap — that keeps the
 * label text from repainting while it moves.
 */
const OPTIONS = [
  { value: 'en', label: 'English', lang: 'en', dir: 'ltr' },
  { value: 'ar', label: 'العربية', lang: 'ar', dir: 'rtl' },
];

export default function LangSwitch({ label }) {
  const { lang, setLang } = useLang();
  const ref = useRef(null);

  const index = Math.max(0, OPTIONS.findIndex((option) => option.value === lang));

  // Arrow keys move between options, which is what a radiogroup is expected to
  // do; the roving tabindex below keeps the group a single tab stop.
  const handleKeyDown = useCallback((event) => {
    const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown';
    const back = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
    if (!forward && !back) return;
    event.preventDefault();
    const step = forward ? 1 : -1;
    const next = (index + step + OPTIONS.length) % OPTIONS.length;
    setLang(OPTIONS[next].value);
    ref.current?.querySelectorAll('button')[next]?.focus();
  }, [index, setLang]);

  return (
    <div
      className="seg"
      role="radiogroup"
      aria-label={label}
      ref={ref}
      onKeyDown={handleKeyDown}
    >
      {/* The moving pill. `--i` is the selected index; the transform is written
          in logical terms so it slides the correct way in RTL. */}
      <span className="seg__pill" style={{ '--i': index }} aria-hidden="true" />
      {OPTIONS.map((option, i) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={lang === option.value}
          tabIndex={i === index ? 0 : -1}
          className={`seg__btn${lang === option.value ? ' is-on' : ''}`}
          onClick={() => setLang(option.value)}
          lang={option.lang}
          dir={option.dir}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
