import React from 'react';
import Toggle from './Toggle.jsx';

export default function SettingRow({ icon, label, desc, toggle, children }) {
  return (
    <div className="setting-row">
      <div className="setting-icon-wrap">
        <i className={`ti ${icon}`} aria-hidden="true"></i>
      </div>
      <div className="setting-text">
        <div className="setting-label">{label}</div>
        {desc && <div className="setting-desc">{desc}</div>}
      </div>
      {toggle && <Toggle {...toggle} label={label} />}
      {children}
    </div>
  );
}
