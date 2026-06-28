import React, { createContext, useContext, useEffect, useState } from 'react';
import { strings } from './strings.js';

const LangContext = createContext(null);

export function LangProvider({ children }) {
  const [lang, setLang] = useState(() => localStorage.getItem('sf-lang') || 'en');

  const dir = lang === 'ar' ? 'rtl' : 'ltr';

  useEffect(() => {
    document.documentElement.setAttribute('dir', dir);
    document.documentElement.setAttribute('lang', lang);
    localStorage.setItem('sf-lang', lang);
  }, [lang, dir]);

  const toggleLang = () => setLang((l) => (l === 'en' ? 'ar' : 'en'));
  const t = strings[lang];

  return (
    <LangContext.Provider value={{ lang, setLang, toggleLang, dir, t }}>
      {children}
    </LangContext.Provider>
  );
}

export function useLang() {
  const ctx = useContext(LangContext);
  if (!ctx) throw new Error('useLang must be used within LangProvider');
  return ctx;
}
