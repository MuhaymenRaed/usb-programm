import React from 'react';
import Toggle from './Toggle.jsx';
import { useLang } from '../context/LangContext.jsx';

/**
 * The admin's decision about a program: the app installs it itself, or it is
 * saved to the Downloads folder. The line below the switch says what that means
 * for this very program (lib/directText.js).
 */
export default function DirectOption({ on, mixed = false, onChange, text, disabled = false, several = false }) {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const label = several
    ? (ar ? 'تثبيتها مباشرة من التطبيق' : 'Install them directly from the app')
    : (ar ? 'تثبيته مباشرة من التطبيق' : 'Install directly from the app');

  return (
    <label className={`direct${on || mixed ? ' is-on' : ''}${disabled ? ' is-disabled' : ''}`}>
      <i className="ti ti-bolt" aria-hidden="true" />
      <span className="direct__words">
        <span className="direct__label">{label}</span>
        <span className="direct__text">{text}</span>
      </span>
      <Toggle on={on} mixed={mixed} onChange={onChange} disabled={disabled} label={label} />
    </label>
  );
}
