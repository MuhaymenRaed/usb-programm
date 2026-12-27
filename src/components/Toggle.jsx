import React from 'react';

/** `mixed`: it stands for several things and only some of them are on. Pressing it turns on the rest. */
export default function Toggle({ on, mixed = false, onChange, disabled, label }) {
  return (
    <button
      type="button"
      className={`toggle ${on ? 'on' : ''} ${mixed ? 'mixed' : ''} ${disabled ? 'disabled' : ''}`}
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => !disabled && onChange && onChange(!on)}
    ></button>
  );
}
