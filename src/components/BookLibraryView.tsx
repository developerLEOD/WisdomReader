import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarRange,
  CheckSquare,
  Feather,
  Languages,
  Layers,
  PenTool,
  Plus,
  Search,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { BookAnalysis } from '../types/book';
import { UnifiedBookEntry } from '../types/wisdomNotes';
import { useLanguage } from '../context/LanguageContext';

interface BookLibraryViewProps {
  entries: UnifiedBookEntry[];
  activeBookKey?: string | null;
  onOpenBookModule: (entry: UnifiedBookEntry, module: 'studio' | 'blc' | 'wisdom') => void;
  onOpenImport: () => void;
  onDeleteBook?: (bookId: string) => void;
  onCombineBooks?: (selectedBooks: BookAnalysis[]) => void;
}

export const BookLibraryView: React.FC<BookLibraryViewProps> = ({
  entries,
  activeBookKey,
  onOpenBookModule,
  onOpenImport,
  onDeleteBook,
  onCombineBooks,
}) => {
  const { isUrdu, toggleLanguage, t } = useLanguage();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [selectedBookIds, setSelectedBookIds] = useState<string[]>([]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const categories = useMemo(() => {
    const set = new Set<string>();
    entries.forEach(e => {
      if (e.category) set.add(e.category);
    });
    return ['All', ...Array.from(set)];
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter(entry => {
      const matchesSearch =
        !q ||
        entry.title.toLowerCase().includes(q) ||
        entry.author.toLowerCase().includes(q) ||
        entry.analysis?.executiveSummary?.thesis?.toLowerCase().includes(q);
      const matchesCategory =
        selectedCategory === 'All' || entry.category === selectedCategory;
      return matchesSearch && matchesCategory;
    });
  }, [entries, searchQuery, selectedCategory]);

  const toggleBookSelection = (analysisId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedBookIds(prev =>
      prev.includes(analysisId) ? prev.filter(id => id !== analysisId) : [...prev, analysisId]
    );
  };

  const handleRunCombined = () => {
    if (selectedBookIds.length < 2 || !onCombineBooks) return;
    const selected = entries
      .map(e => e.analysis)
      .filter((b): b is BookAnalysis => Boolean(b && selectedBookIds.includes(b.id)));
    if (selected.length >= 2) {
      onCombineBooks(selected);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      {/* Minimal Monochrome Header */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-neutral-200">
        <div className="space-y-1">
          <h1 className="font-bold text-3xl sm:text-4xl tracking-tight text-black leading-tight">
            Library
          </h1>
          <p className="text-sm text-neutral-600 max-w-2xl">
            Select a book once to open its Analysis Studio, Planner, or Wisdom Notes.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {entries.length > 0 && (
            <button
              type="button"
              onClick={() => setMobileFiltersOpen(v => !v)}
              className="md:hidden min-h-[44px] px-3.5 rounded-lg border border-neutral-300 bg-white text-xs font-semibold text-black inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Search className="w-4 h-4" />
              <span>Filter</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenImport}
            className="min-h-[44px] px-4 rounded-lg bg-black hover:bg-neutral-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Upload Book</span>
          </button>
        </div>
      </section>

      {/* Search & Category Filter Strip */}
      {entries.length > 0 && (
        <div
          className={`${
            mobileFiltersOpen ? 'flex' : 'hidden md:flex'
          } flex-col md:flex-row gap-3 md:items-center justify-between`}
        >
          {categories.length > 1 ? (
            <div className="flex items-center gap-2 overflow-x-auto pb-1 md:pb-0 scrollbar-none touch-pan-x">
              <label className="sr-only" htmlFor="library-category-select">
                Category filter
              </label>
              <select
                id="library-category-select"
                value={selectedCategory}
                onChange={e => setSelectedCategory(e.target.value)}
                className="min-h-[44px] rounded-lg border border-neutral-300 bg-white px-3 text-xs font-semibold text-black focus:outline-none focus:border-black"
              >
                {categories.map(cat => (
                  <option key={cat} value={cat}>
                    {cat === 'All' ? t.allBooks : cat}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div />
          )}

          <div className="relative w-full md:w-80 shrink-0">
            <Search className="w-4 h-4 text-neutral-500 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="min-h-[44px] w-full bg-white border border-neutral-300 rounded-lg ps-9 pe-8 py-2 text-xs text-black placeholder-neutral-400 focus:outline-none focus:border-black transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear book search"
                className="absolute end-2 top-1/2 -translate-y-1/2 p-1.5 text-neutral-500 hover:text-black cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Multi-Book Combined Action Strip */}
      {selectedBookIds.length >= 2 && (
        <div className="bg-black text-white rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Layers className="w-5 h-5 text-white shrink-0" />
            <div className="min-w-0">
              <p className="font-bold text-base">
                {selectedBookIds.length} {t.selectedForCombined}
              </p>
              <p className="text-xs text-neutral-300 truncate">{t.selectedDesc}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSelectedBookIds([])}
              className="min-h-[44px] px-3 text-xs text-neutral-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>{t.btnClear}</span>
            </button>
            <button
              type="button"
              onClick={handleRunCombined}
              className="min-h-[44px] px-4 text-xs font-bold text-black bg-white hover:bg-neutral-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <span>Combine Books</span>
            </button>
          </div>
        </div>
      )}

      {/* Empty State */}
      {entries.length === 0 ? (
        <div className="border border-dashed border-neutral-300 bg-neutral-50 rounded-xl p-8 sm:p-12 text-center space-y-5">
          <BookOpen className="w-9 h-9 text-black mx-auto" />
          <div className="max-w-md mx-auto space-y-1.5">
            <h2 className="font-bold text-2xl text-black">
              {t.emptyLibraryTitle}
            </h2>
            <p className="text-sm text-neutral-600 leading-relaxed">
              Upload a manuscript once (PDF, EPUB, TXT, or Markdown) to study its chapters, plan a learning circle, and craft Wisdom Notes.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenImport}
            className="min-h-[44px] px-5 bg-black hover:bg-neutral-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            <span>{t.emptyLibraryBtn}</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredEntries.map(entry => {
            const analysis = entry.analysis;
            const isSelectedForCombine = Boolean(analysis && selectedBookIds.includes(analysis.id));
            const isCurrent = entry.bookKey === activeBookKey;

            const metaParts: string[] = [];
            if (entry.chapterCount) metaParts.push(`${entry.chapterCount} ch`);
            if (entry.sessionCount) metaParts.push(`${entry.sessionCount} sessions`);
            if (entry.wisdomPostCount) metaParts.push(`${entry.wisdomPostCount} notes`);
            if (metaParts.length === 0 && entry.wordCount) {
              metaParts.push(`${Math.round(entry.wordCount / 1000)}k words`);
            }

            return (
              <article
                key={entry.bookKey}
                onClick={() =>
                  onOpenBookModule(
                    entry,
                    entry.analysis ? 'studio' : entry.blcPlan ? 'blc' : 'wisdom'
                  )
                }
                className={`border rounded-xl p-5 bg-white flex flex-col justify-between gap-4 transition-colors cursor-pointer ${
                  isSelectedForCombine
                    ? 'border-black ring-1 ring-black'
                    : isCurrent
                    ? 'border-black'
                    : 'border-neutral-200 hover:border-black'
                }`}
              >
                <div className="space-y-3">
                  {/* Card Top Row */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div
                        dir="ltr"
                        className="w-10 h-14 rounded bg-black text-white shrink-0 flex flex-col items-center justify-center select-none"
                        aria-hidden="true"
                      >
                        <BookOpen className="w-4 h-4 text-white" />
                      </div>

                      <div className="min-w-0">
                        <h2 className="font-bold text-lg text-black leading-snug line-clamp-2">
                          {entry.title}
                        </h2>
                        <p className="text-xs text-neutral-500 mt-0.5 truncate">
                          {entry.author}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0 -mt-1 -me-1">
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          toggleLanguage();
                        }}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg hover:bg-neutral-100 text-neutral-500 hover:text-black cursor-pointer"
                        title={isUrdu ? 'Switch content to English' : 'Switch content to Urdu'}
                        aria-label="Toggle book language"
                      >
                        <Languages className="w-4 h-4" />
                      </button>

                      {analysis && (
                        <button
                          type="button"
                          onClick={e => toggleBookSelection(analysis.id, e)}
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg hover:bg-neutral-100 text-neutral-500 cursor-pointer"
                          title={isSelectedForCombine ? 'Deselect' : 'Select for combined analysis'}
                          aria-label="Select book for combined analysis"
                        >
                          {isSelectedForCombine ? (
                            <CheckSquare className="w-4 h-4 text-black" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      )}

                      {analysis && onDeleteBook && (
                        confirmDeleteId === analysis.id ? (
                          <div
                            onClick={e => e.stopPropagation()}
                            className="flex items-center gap-1 bg-neutral-100 border border-neutral-300 px-2 py-1 rounded-lg text-[11px]"
                          >
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                setConfirmDeleteId(null);
                                onDeleteBook(analysis.id);
                              }}
                              className="font-bold text-black px-1 cursor-pointer min-h-[32px]"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                setConfirmDeleteId(null);
                              }}
                              className="text-neutral-600 px-1 cursor-pointer min-h-[32px]"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              setConfirmDeleteId(analysis.id);
                            }}
                            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg hover:bg-neutral-100 text-neutral-400 hover:text-black cursor-pointer"
                            title="Remove analysis from library"
                            aria-label="Remove book"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  {analysis?.executiveSummary?.thesis && (
                    <p className="text-xs text-neutral-600 leading-relaxed line-clamp-3">
                      &ldquo;{analysis.executiveSummary.thesis}&rdquo;
                    </p>
                  )}

                  {metaParts.length > 0 && (
                    <p className="text-[11px] text-neutral-500 tabular-nums">
                      {metaParts.join(' · ')}
                    </p>
                  )}
                </div>

                {/* Quick-launch buttons */}
                <div
                  className="grid grid-cols-3 gap-2 pt-3 border-t border-neutral-200"
                  onClick={e => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => onOpenBookModule(entry, 'studio')}
                    className={`min-h-[44px] px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors border ${
                      entry.analysis
                        ? 'bg-neutral-100 hover:bg-neutral-200 text-black border-neutral-300'
                        : 'border-neutral-200 text-neutral-600 hover:border-black hover:text-black'
                    }`}
                  >
                    <PenTool className="w-3.5 h-3.5 shrink-0" />
                    <span>Analysis</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenBookModule(entry, 'blc')}
                    className={`min-h-[44px] px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors border ${
                      entry.blcPlan
                        ? 'bg-neutral-100 hover:bg-neutral-200 text-black border-neutral-300'
                        : 'border-neutral-200 text-neutral-600 hover:border-black hover:text-black'
                    }`}
                  >
                    <CalendarRange className="w-3.5 h-3.5 shrink-0" />
                    <span>Planner</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenBookModule(entry, 'wisdom')}
                    className={`min-h-[44px] px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors border ${
                      entry.wisdomDeck
                        ? 'bg-black hover:bg-neutral-800 text-white border-black'
                        : 'border-neutral-200 text-neutral-600 hover:border-black hover:text-black'
                    }`}
                  >
                    <Feather className="w-3.5 h-3.5 shrink-0" />
                    <span>Notes</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
