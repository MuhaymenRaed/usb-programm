import React from 'react';

export default function Toggle({ on, onChange, disabled, label }) {
  return (
    <button
      className={`toggle ${on ? 'on' : ''} ${disabled ? 'disabled' : ''}`}
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => !disabled && onChange && onChange(!on)}
    ></button>
  );
}
