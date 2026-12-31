import React, { createContext, useContext, useState, useEffect } from 'react';
import { Language, translations } from '../i18n/translations';
import { BookAnalysis, TranslatedContent } from '../types/book';
import { getOrTranslateUrduContent, getCachedUrduContent } from '../utils/urduContentTranslator';

interface LanguageContextType {
  language: Language;
  contentLanguage: Language;
  setLanguage: (lang: Language) => void;
  toggleLanguage: () => void;
  isUrdu: boolean;
  t: typeof translations['en'];
  isTranslating: boolean;
  translateBook: (book: BookAnalysis) => Promise<TranslatedContent>;
  reducedMotion: boolean;
  toggleReducedMotion: () => void;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<Language>(() => {
    try {
      const saved = localStorage.getItem('wisdom_reader_content_lang');
      if (saved === 'ur' || saved === 'en') return saved;
    } catch {
      // ignore
    }
    return 'en';
  });

  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('wisdom_reader_reduced_motion');
      if (saved === 'true') return true;
      if (saved === 'false') return false;
      return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false;
    } catch {
      return false;
    }
  });

  const [isTranslating, setIsTranslating] = useState(false);

  const setLanguage = (lang: Language) => {
    setLanguageState(lang);
    try {
      localStorage.setItem('wisdom_reader_content_lang', lang);
    } catch {
      // ignore
    }
  };

  const toggleLanguage = () => {
    setLanguage(language === 'en' ? 'ur' : 'en');
  };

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

  // Switch document direction & typography cleanly when toggling Urdu / English
  useEffect(() => {
    const isUr = language === 'ur';
    document.documentElement.dir = isUr ? 'rtl' : 'ltr';
    document.documentElement.lang = isUr ? 'ur' : 'en';
    document.body.dir = isUr ? 'rtl' : 'ltr';
    document.body.classList.add('font-sans-ui');
    if (isUr) {
      document.body.classList.add('rtl-active');
    } else {
      document.body.classList.remove('rtl-active');
    }
  }, [language]);

  // Apply explicit reduced-motion class to root element
  useEffect(() => {
    if (reducedMotion) {
      document.documentElement.classList.add('reduce-motion');
    } else {
      document.documentElement.classList.remove('reduce-motion');
    }
  }, [reducedMotion]);

  const translateBook = async (book: BookAnalysis): Promise<TranslatedContent> => {
    const cached = getCachedUrduContent(book);
    if (cached) {
      return cached;
    }

    setIsTranslating(true);
    try {
      const translated = await getOrTranslateUrduContent(book);
      return translated;
    } finally {
      setIsTranslating(false);
    }
  };

  const value: LanguageContextType = {
    language,
    contentLanguage: language,
    setLanguage,
    toggleLanguage,
    isUrdu: language === 'ur',
    t: translations[language],
    isTranslating,
    translateBook,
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
