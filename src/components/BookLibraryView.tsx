import React, { useMemo, useState } from 'react';
import {
  CalendarRange,
  CheckSquare,
  Feather,
  Layers,
  Plus,
  Search,
  Sparkles,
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
  const { isUrdu, t } = useLanguage();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [selectedBookIds, setSelectedBookIds] = useState<string[]>([]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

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
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-6">
      {/* Compact Editorial Heading (books sit directly above the fold on mobile) */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E2D4C3]">
        <div className="space-y-1">
          <p className="text-[11px] font-sans-ui font-semibold uppercase tracking-[0.14em] text-[#8C5A2B]">
            One Book Workspace
          </p>
          <h1 className="font-serif-display font-bold text-3xl sm:text-4xl text-[#2A1E17] leading-tight">
            {entries.length > 0 ? 'Your Books' : 'Wisdom Reader'}
          </h1>
          <p className="text-sm font-serif-body text-[#6B5B4D] max-w-2xl">
            Manage each book in one place — Analysis Studio, BLC Planner, and Wisdom Notes.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenImport}
          className="min-h-[44px] px-4 rounded-lg bg-[#2A1E17] hover:bg-[#3D2C22] text-[#FBF7EE] text-xs font-sans-ui font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4 text-[#D4A373]" />
          <span>Upload &amp; Analyze Book</span>
        </button>
      </section>

      {/* Search & Category Strip */}
      {entries.length > 0 && (
        <div className="flex flex-col md:flex-row gap-3 md:items-center justify-between">
          {categories.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0 scrollbar-none touch-pan-x">
              {categories.map(cat => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`min-h-[38px] px-3 text-xs font-sans-ui font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selectedCategory === cat
                      ? 'bg-[#2A1E17] text-[#FBF7EE]'
                      : 'text-[#5E5043] hover:bg-[#F4EDE2] hover:text-[#2A1E17]'
                  }`}
                >
                  {cat === 'All' ? t.allBooks : cat}
                </button>
              ))}
            </div>
          )}

          <div className="relative w-full md:w-72 shrink-0">
            <Search
              className={`w-4 h-4 text-[#8C7A6B] absolute top-1/2 -translate-y-1/2 ${
                isUrdu ? 'right-3' : 'left-3'
              }`}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder={t.searchPlaceholder}
              className={`min-h-[42px] w-full bg-[#FBF7EE] border border-[#D8C8B4] rounded-lg py-1.5 text-xs font-sans-ui text-[#2A1E17] placeholder-[#9A8B7C] focus:outline-none focus:border-[#8C5A2B] transition-colors ${
                isUrdu ? 'pr-9 pl-3 text-right' : 'pl-9 pr-3 text-left'
              }`}
            />
          </div>
        </div>
      )}

      {/* Multi-Book Combined Action Strip */}
      {selectedBookIds.length >= 2 && (
        <div className="bg-[#2A1E17] text-[#FBF7EE] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Layers className="w-5 h-5 text-[#D4A373] shrink-0" />
            <div className="min-w-0">
              <p className="font-serif-display font-bold text-sm">
                {selectedBookIds.length} {t.selectedForCombined}
              </p>
              <p className="text-xs text-[#D8C8B4] truncate">{t.selectedDesc}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSelectedBookIds([])}
              className="min-h-[40px] px-3 text-xs text-[#D8C8B4] hover:text-[#FBF7EE] inline-flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>{t.btnClear}</span>
            </button>
            <button
              type="button"
              onClick={handleRunCombined}
              className="min-h-[40px] px-4 text-xs font-bold text-[#2A1E17] bg-[#D4A373] hover:bg-[#E2B789] rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Combine Books</span>
            </button>
          </div>
        </div>
      )}

      {/* Empty State */}
      {entries.length === 0 ? (
        <div className="border border-dashed border-[#D4C5B0] bg-[#F4EDE2]/50 rounded-xl p-8 sm:p-12 text-center space-y-5">
          <Upload className="w-9 h-9 text-[#8C5A2B] mx-auto" />
          <div className="max-w-md mx-auto space-y-1.5">
            <h2 className="font-serif-display font-bold text-2xl text-[#2A1E17]">
              {t.emptyLibraryTitle}
            </h2>
            <p className="text-sm font-sans-ui text-[#6B5B4D] leading-relaxed">
              Upload a book once (PDF, EPUB, TXT, or MD) to analyze chapters, plan Book Learning Circles, and generate Wisdom Notes.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenImport}
            className="min-h-[44px] px-5 bg-[#2A1E17] hover:bg-[#3D2C22] text-[#FBF7EE] text-xs font-sans-ui font-semibold rounded-lg inline-flex items-center gap-2 cursor-pointer"
          >
            <Upload className="w-4 h-4 text-[#D4A373]" />
            <span>{t.emptyLibraryBtn}</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {filteredEntries.map(entry => {
            const analysis = entry.analysis;
            const isSelectedForCombine = Boolean(analysis && selectedBookIds.includes(analysis.id));
            const isCurrent = entry.bookKey === activeBookKey;

            const metaParts: string[] = [];
            if (entry.chapterCount) metaParts.push(`${entry.chapterCount} ch`);
            if (entry.sessionCount) metaParts.push(`${entry.sessionCount} BLC sessions`);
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
                className={`border rounded-xl p-5 bg-[#FBF7EE] flex flex-col justify-between gap-4 transition-colors cursor-pointer ${
                  isSelectedForCombine
                    ? 'border-[#8C5A2B] ring-1 ring-[#8C5A2B]/40'
                    : isCurrent
                    ? 'border-[#8C5A2B]/70'
                    : 'border-[#E2D4C3] hover:border-[#8C5A2B]/70'
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-[11px] font-sans-ui text-[#8C5A2B] font-medium truncate">
                      {entry.category || 'Book Workspace'}
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0 -mt-1 -mr-1">
                      {analysis && (
                        <button
                          type="button"
                          onClick={e => toggleBookSelection(analysis.id, e)}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:bg-[#F4EDE2] text-[#8C7A6B] cursor-pointer"
                          title={isSelectedForCombine ? 'Deselect' : 'Select for combined analysis'}
                          aria-label="Select book for combined analysis"
                        >
                          {isSelectedForCombine ? (
                            <CheckSquare className="w-4 h-4 text-[#8C5A2B]" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      )}

                      {analysis && onDeleteBook && (
                        confirmDeleteId === analysis.id ? (
                          <div
                            onClick={e => e.stopPropagation()}
                            className="flex items-center gap-1 bg-red-50 border border-red-200 px-1.5 py-0.5 rounded-lg text-[11px]"
                          >
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                setConfirmDeleteId(null);
                                onDeleteBook(analysis.id);
                              }}
                              className="font-bold text-red-700 px-1 cursor-pointer"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                setConfirmDeleteId(null);
                              }}
                              className="text-[#5E5043] px-1 cursor-pointer"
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
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:bg-[#F4EDE2] text-[#9A8B7C] hover:text-red-700 cursor-pointer"
                            title="Remove analysis from library"
                            aria-label="Remove book"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  <div>
                    <h2 className="font-serif-display font-bold text-xl text-[#2A1E17] leading-snug line-clamp-2">
                      {entry.title}
                    </h2>
                    <p className="font-serif-body text-xs italic text-[#6B5B4D] mt-0.5">
                      {entry.author}
                    </p>
                  </div>

                  {analysis?.executiveSummary?.thesis && (
                    <p className="font-serif-body text-xs text-[#4A3B30] leading-relaxed line-clamp-3">
                      &ldquo;{analysis.executiveSummary.thesis}&rdquo;
                    </p>
                  )}

                  {metaParts.length > 0 && (
                    <p className="text-[11px] font-sans-ui text-[#7A6B5D] pt-0.5">
                      {metaParts.join(' · ')}
                    </p>
                  )}
                </div>

                {/* Unified 3-module quick actions */}
                <div
                  className="grid grid-cols-3 gap-1.5 pt-3 border-t border-[#E8DDCB]"
                  onClick={e => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => onOpenBookModule(entry, 'studio')}
                    className={`min-h-[40px] px-2 rounded-lg text-[11px] font-sans-ui font-medium inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
                      entry.analysis
                        ? 'bg-[#F4EDE2] hover:bg-[#E8DDCB] text-[#2A1E17]'
                        : 'border border-[#E2D4C3] text-[#7A6B5D] hover:border-[#8C5A2B] hover:text-[#2A1E17]'
                    }`}
                  >
                    <Sparkles className="w-3 h-3 text-[#8C5A2B] shrink-0" />
                    <span>Analysis</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenBookModule(entry, 'blc')}
                    className={`min-h-[40px] px-2 rounded-lg text-[11px] font-sans-ui font-medium inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
                      entry.blcPlan
                        ? 'bg-[#F4EDE2] hover:bg-[#E8DDCB] text-[#2A1E17]'
                        : 'border border-[#E2D4C3] text-[#7A6B5D] hover:border-[#8C5A2B] hover:text-[#2A1E17]'
                    }`}
                  >
                    <CalendarRange className="w-3 h-3 text-[#8C5A2B] shrink-0" />
                    <span>BLC</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenBookModule(entry, 'wisdom')}
                    className={`min-h-[40px] px-2 rounded-lg text-[11px] font-sans-ui font-medium inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
                      entry.wisdomDeck
                        ? 'bg-[#2A1E17] hover:bg-[#3D2C22] text-[#FBF7EE]'
                        : 'border border-[#E2D4C3] text-[#7A6B5D] hover:border-[#8C5A2B] hover:text-[#2A1E17]'
                    }`}
                  >
                    <Feather className={`w-3 h-3 shrink-0 ${entry.wisdomDeck ? 'text-[#D4A373]' : 'text-[#8C5A2B]'}`} />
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
