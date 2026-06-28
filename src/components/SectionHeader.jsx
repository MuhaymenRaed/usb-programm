import React from 'react';

export default function SectionHeader({ title }) {
  return (
    <div className="section-header">
      <div className="section-line"></div>
      <span className="section-title">{title}</span>
      <div className="section-line"></div>
    </div>
  );
}
