import React, { createContext, useContext, useState, useEffect } from 'react';
import { translations } from '../i18n/translations';

interface LanguageContextType {
  isUrdu: boolean;
  t: typeof translations['en'];
  reducedMotion: boolean;
  toggleReducedMotion: () => void;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    try {
      return localStorage.getItem('wisdom_reader_reduced_motion') === 'true';
    } catch {
      return false;
    }
  });

  const toggleReducedMotion = () => {
    setReducedMotion(prev => {
      const next = !prev;
      try {
        localStorage.setItem('wisdom_reader_reduced_motion', String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  useEffect(() => {
    document.documentElement.dir = 'ltr';
    document.documentElement.lang = 'en';
    document.body.dir = 'ltr';
    document.body.classList.add('font-sans-ui');
    document.body.classList.remove('rtl-active');
  }, []);

  useEffect(() => {
    if (reducedMotion) {
      document.documentElement.classList.add('reduce-motion');
    } else {
      document.documentElement.classList.remove('reduce-motion');
    }
  }, [reducedMotion]);

  const value: LanguageContextType = {
    isUrdu: false,
    t: translations.en,
    reducedMotion,
    toggleReducedMotion,
  };

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
};

export const useLanguage = (): LanguageContextType => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
};
