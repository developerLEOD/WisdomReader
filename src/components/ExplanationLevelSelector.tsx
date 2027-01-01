import React from 'react';
import { ExplanationLevel, EXPLANATION_LEVELS } from '../types/book';
import { Layers, Sparkles, BookOpen, Flame, Compass } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

interface ExplanationLevelSelectorProps {
  selectedLevel: ExplanationLevel;
  onChange: (level: ExplanationLevel) => void;
  compact?: boolean;
  disabled?: boolean;
}

export const ExplanationLevelSelector: React.FC<ExplanationLevelSelectorProps> = ({
  selectedLevel,
  onChange,
  compact = false,
  disabled = false,
}) => {
  const { isUrdu, t } = useLanguage();

  const getLevelIcon = (level: ExplanationLevel) => {
    switch (level) {
      case 1:
        return <Compass className="w-4 h-4 shrink-0" />;
      case 2:
        return <BookOpen className="w-4 h-4 shrink-0" />;
      case 3:
        return <Sparkles className="w-4 h-4 shrink-0" />;
      case 4:
        return <Flame className="w-4 h-4 shrink-0" />;
      default:
        return <Layers className="w-4 h-4 shrink-0" />;
    }
  };

  const getLevelInfo = (level: ExplanationLevel) => {
    const defaultItem = EXPLANATION_LEVELS.find(l => l.level === level);
    const localized = t.explanationLevels?.[level];
    if (localized) {
      return {
        name: localized.name,
        badge: localized.badge,
        tagline: localized.tagline,
        desc: localized.desc,
      };
    }
    return {
      name: defaultItem?.name || `Level ${level}`,
      badge: defaultItem?.badgeLabel || `Level ${level}`,
      tagline: defaultItem?.tagline || '',
      desc: defaultItem?.description || '',
    };
  };

  if (compact) {
    return (
      <div className="flex items-center gap-1 bg-neutral-100 dark:bg-neutral-900 p-1 rounded-xl border border-neutral-200 dark:border-neutral-800">
        {EXPLANATION_LEVELS.map(item => {
          const isSelected = selectedLevel === item.level;
          const info = getLevelInfo(item.level);
          return (
            <button
              key={item.level}
              type="button"
              disabled={disabled}
              onClick={() => onChange(item.level)}
              title={`${info.name}: ${info.desc}`}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all ${
                isSelected
                  ? 'bg-black dark:bg-white text-white dark:text-black'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white hover:bg-neutral-200/70 dark:hover:bg-neutral-800/70'
              } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
            >
              {getLevelIcon(item.level)}
              <span>L{item.level}</span>
            </button>
          );
        })}
      </div>
    );
  }

  const activeInfo = getLevelInfo(selectedLevel);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className="text-xs font-medium text-black dark:text-white flex items-center gap-1.5">
          <Layers className="w-4 h-4 text-black dark:text-white" />
          <span>{t.depthOfExplanation}</span>
        </label>
        <span className="text-[11px] text-neutral-600 dark:text-neutral-400 font-medium">
          {activeInfo.tagline}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {EXPLANATION_LEVELS.map(item => {
          const isSelected = selectedLevel === item.level;
          const info = getLevelInfo(item.level);

          return (
            <div
              key={item.level}
              onClick={() => !disabled && onChange(item.level)}
              className={`p-3 rounded-xl border transition-all text-left flex items-start gap-3 cursor-pointer ${
                isSelected
                  ? 'bg-black dark:bg-white border-black dark:border-white text-white dark:text-black'
                  : 'bg-white dark:bg-black border-neutral-200 dark:border-neutral-800 text-black dark:text-white hover:border-black dark:hover:border-white'
              } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
            >
              <div className={`p-2 rounded-lg shrink-0 mt-0.5 ${
                isSelected ? 'bg-white/15 dark:bg-black/15 text-white dark:text-black' : 'bg-neutral-100 dark:bg-neutral-900 text-black dark:text-white'
              }`}>
                {getLevelIcon(item.level)}
              </div>

              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center justify-between gap-1">
                  <span className={`font-bold text-xs ${
                    isSelected ? 'text-white dark:text-black' : 'text-black dark:text-white'
                  }`}>
                    {info.name}
                  </span>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                    isSelected ? 'bg-white/20 dark:bg-black/15 text-white dark:text-black' : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400'
                  }`}>
                    {info.tagline}
                  </span>
                </div>
                <p className={`text-[11px] leading-relaxed line-clamp-2 ${
                  isSelected ? 'text-neutral-300 dark:text-neutral-700' : 'text-neutral-600 dark:text-neutral-400'
                }`}>
                  {info.desc}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
