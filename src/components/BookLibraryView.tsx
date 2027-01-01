import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CalendarRange,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Feather,
  Languages,
  Layers,
  PenTool,
  Search,
  Square,
  Trash2,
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

const CARD_POSE_CLASSES = [
  '-rotate-[5.5deg] translate-y-2',
  '-rotate-[2deg] -translate-y-1',
  '-rotate-[0.8deg] translate-y-1.5',
  'rotate-[4.5deg] -translate-y-1',
];

const CARD_ENTRY_ROTATE_DEG = [10, 8, 12, 14];

export const BookLibraryView: React.FC<BookLibraryViewProps> = ({
  entries,
  activeBookKey,
  onOpenBookModule,
  onOpenImport,
  onDeleteBook,
  onCombineBooks,
}) => {
  const { isUrdu, toggleLanguage, t, reducedMotion } = useLanguage();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [selectedBookIds, setSelectedBookIds] = useState<string[]>([]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Scroll choreography state
  const stageRef = useRef<HTMLDivElement | null>(null);
  const carouselRef = useRef<HTMLDivElement | null>(null);
  const [showCardsPhase, setShowCardsPhase] = useState(false);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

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

  // Listen to scroll/touch/viewport changes to swap EXPLORE THE LIBRARY -> overlapping fanned book deck
  useEffect(() => {
    if (entries.length === 0) {
      setShowCardsPhase(false);
      return;
    }

    let rafId: number | null = null;

    const computeProgress = () => {
      rafId = null;
      const el = stageRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const viewportHeight = window.visualViewport?.height || window.innerHeight;
      const headerOffset = window.innerWidth >= 768 ? 64 : 56;
      const scrollable = Math.max(1, el.offsetHeight - (viewportHeight - headerOffset));
      const scrolled = Math.max(0, Math.min(scrollable, headerOffset - rect.top));
      const progress = scrolled / scrollable;
      const shouldShow = progress >= 0.08 || scrolled >= 42;
      setShowCardsPhase(prev => {
        if (prev && !shouldShow && carouselRef.current) {
          carouselRef.current.scrollTo({ left: 0, behavior: 'auto' });
        }
        return shouldShow;
      });
    };

    const scheduleUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(computeProgress);
    };

    computeProgress();
    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    document.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('touchmove', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate, { passive: true });
    window.visualViewport?.addEventListener('resize', scheduleUpdate);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', scheduleUpdate);
      document.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('touchmove', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
      window.visualViewport?.removeEventListener('resize', scheduleUpdate);
    };
  }, [entries.length]);

  // Track horizontal overflow on the book deck
  useEffect(() => {
    const el = carouselRef.current;
    if (!el) return;

    const updateOverflow = () => {
      setCanScrollLeft(el.scrollLeft > 8);
      setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 8);
    };

    updateOverflow();
    el.addEventListener('scroll', updateOverflow, { passive: true });
    window.addEventListener('resize', updateOverflow, { passive: true });
    return () => {
      el.removeEventListener('scroll', updateOverflow);
      window.removeEventListener('resize', updateOverflow);
    };
  }, [filteredEntries.length, showCardsPhase]);

  const scrollToCards = () => {
    const el = stageRef.current;
    if (!el) return;
    const viewportHeight = window.visualViewport?.height || window.innerHeight;
    const headerOffset = window.innerWidth >= 768 ? 64 : 56;
    const targetTop =
      window.scrollY +
      el.getBoundingClientRect().top -
      headerOffset +
      Math.max(1, el.offsetHeight - (viewportHeight - headerOffset)) * 0.45;
    window.scrollTo({ top: targetTop, behavior: reducedMotion ? 'auto' : 'smooth' });
  };

  const scrollToHero = () => {
    window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
  };

  const panCarousel = (direction: -1 | 1) => {
    const el = carouselRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * 340, behavior: reducedMotion ? 'auto' : 'smooth' });
  };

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

  const activeFilterCount =
    (searchQuery.trim() ? 1 : 0) + (selectedCategory !== 'All' ? 1 : 0);

  // Empty Library: Pure Reference 1 Hero Stage
  if (entries.length === 0) {
    return (
      <section className="min-h-[calc(100vh-7.5rem)] md:min-h-[calc(100vh-6rem)] bg-white dark:bg-black flex flex-col items-center justify-center px-4 sm:px-8 py-12">
        <div className="relative inline-block max-w-full -rotate-[2.5deg]">
          <h1 className="text-center font-black uppercase text-black dark:text-white tracking-[-0.055em] leading-[0.86] select-none text-[13vw] sm:text-[10.5vw] lg:text-[9.5vw] xl:text-[128px]">
            <span className="block">EXPLORE THE</span>
            <span className="block">LIBRARY</span>
          </h1>

          <button
            type="button"
            onClick={onOpenImport}
            className="absolute right-0 sm:right-2 md:right-4 bottom-0 translate-y-[65%] sm:translate-y-[38%] min-h-[44px] px-6 sm:px-7 py-2.5 sm:py-3 rounded-full bg-[#F7F04C] hover:bg-[#FCF65E] text-black border border-black/15 shadow-[0_10px_28px_-8px_rgba(0,0,0,0.28)] dark:shadow-[0_10px_30px_-8px_rgba(247,240,76,0.3)] text-xs sm:text-sm font-bold uppercase tracking-[-0.015em] whitespace-nowrap cursor-pointer rotate-[2.5deg] hover:scale-[1.04] active:scale-[0.97] transition-transform duration-200"
          >
            UPLOAD A BOOK
          </button>
        </div>

        <p className="mt-20 sm:mt-16 text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 text-center max-w-sm">
          Upload a PDF, EPUB, TXT, or Markdown book to start analyzing, planning circles, and saving notes.
        </p>
      </section>
    );
  }

  return (
    <div
      ref={stageRef}
      dir="ltr"
      className="relative w-full h-[160dvh] sm:h-[180vh] md:h-[195vh] bg-white dark:bg-black"
    >
      {/* Sticky full-viewport stage keeping Header untouched */}
      <div className="sticky top-14 md:top-16 h-[calc(100dvh-3.5rem)] min-h-[460px] md:h-[calc(100vh-4rem)] w-full overflow-hidden flex items-center justify-center bg-white dark:bg-black">
        {/* LAYER 1: Reference 1 — EXPLORE THE LIBRARY */}
        <div
          aria-hidden={showCardsPhase}
          style={{
            opacity: showCardsPhase ? 0 : 1,
            transform: showCardsPhase
              ? reducedMotion
                ? 'rotate(-2.5deg)'
                : 'rotate(-5deg) translate3d(0px, -48px, 0px) scale(0.92)'
              : 'rotate(-2.5deg) translate3d(0px, 0px, 0px) scale(1)',
            filter: showCardsPhase && !reducedMotion ? 'blur(8px)' : 'blur(0px)',
          }}
          className={`animated-text absolute inset-0 flex flex-col items-center justify-center px-4 sm:px-8 ${
            showCardsPhase ? 'pointer-events-none' : 'pointer-events-auto'
          }`}
        >
          <div className="relative inline-block max-w-full">
            <h1
              onClick={scrollToCards}
              className="text-center font-black uppercase text-black dark:text-white tracking-[-0.055em] leading-[0.86] select-none cursor-pointer text-[13vw] sm:text-[10.5vw] lg:text-[9.5vw] xl:text-[128px]"
            >
              <span className="block">EXPLORE THE</span>
              <span className="block">LIBRARY</span>
            </h1>

            <button
              type="button"
              onClick={onOpenImport}
              className="absolute right-0 sm:right-2 md:right-4 bottom-0 translate-y-[65%] sm:translate-y-[38%] min-h-[44px] px-6 sm:px-7 py-2.5 sm:py-3 rounded-full bg-[#F7F04C] hover:bg-[#FCF65E] text-black border border-black/15 shadow-[0_10px_28px_-8px_rgba(0,0,0,0.28)] dark:shadow-[0_10px_30px_-8px_rgba(247,240,76,0.3)] text-xs sm:text-sm font-bold uppercase tracking-[-0.015em] whitespace-nowrap cursor-pointer rotate-[2.5deg] hover:scale-[1.04] active:scale-[0.97] transition-transform duration-200"
            >
              UPLOAD A BOOK
            </button>
          </div>

          <button
            type="button"
            onClick={scrollToCards}
            className="absolute bottom-[84px] md:bottom-8 inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 dark:text-neutral-400 hover:text-black dark:hover:text-white transition-colors cursor-pointer min-h-[44px] px-3"
          >
            <span>Scroll to view {entries.length} {entries.length === 1 ? 'book' : 'books'}</span>
            <ArrowDown className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* LAYER 2: Reference 2 — Overlapping Alternating Yellow & Black Book Deck */}
        <div
          aria-hidden={!showCardsPhase}
          className={`absolute inset-0 flex flex-col items-center justify-center pt-4 pb-[84px] md:pb-8 ${
            showCardsPhase ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
          {/* Multi-Book Combined Action Strip (when 2+ selected) */}
          {selectedBookIds.length >= 2 && (
            <div
              style={{
                opacity: showCardsPhase ? 1 : 0,
                transform: showCardsPhase ? 'translate3d(0,0,0)' : 'translate3d(0,-16px,0)',
              }}
              className="animated-text mb-3 sm:mb-4 mx-4 px-4 py-2.5 rounded-full bg-black dark:bg-white text-white dark:text-black flex items-center gap-3 shadow-lg z-40"
            >
              <Layers className="w-4 h-4 shrink-0" />
              <span className="text-xs font-semibold tabular-nums whitespace-nowrap">
                {selectedBookIds.length} selected
              </span>
              <button
                type="button"
                onClick={() => setSelectedBookIds([])}
                className="text-xs text-white/75 dark:text-black/75 hover:text-white dark:hover:text-black cursor-pointer"
              >
                {t.btnClear}
              </button>
              <button
                type="button"
                onClick={handleRunCombined}
                className="min-h-[34px] px-3.5 rounded-full bg-[#F7F04C] hover:bg-[#FCF65E] text-black text-xs font-bold whitespace-nowrap cursor-pointer"
              >
                Combine
              </button>
            </div>
          )}

          {/* Optional Search & Category Filter Bar */}
          {filtersOpen && (
            <div className="mb-3 sm:mb-4 mx-4 w-[min(560px,calc(100vw-32px))] flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-2.5 rounded-2xl bg-white/95 dark:bg-neutral-950/95 backdrop-blur-md border border-black dark:border-white/30 shadow-lg z-40">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-neutral-500 dark:text-neutral-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder={t.searchPlaceholder}
                  className="min-h-[40px] w-full bg-white dark:bg-black border border-black/20 dark:border-white/25 rounded-lg ps-9 pe-8 py-1.5 text-xs text-black dark:text-white placeholder-neutral-400 focus:outline-none focus:border-black dark:focus:border-[#F7F04C]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear book search"
                    className="absolute end-1.5 top-1/2 -translate-y-1/2 p-1 text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {categories.length > 1 && (
                <select
                  aria-label="Category filter"
                  value={selectedCategory}
                  onChange={e => setSelectedCategory(e.target.value)}
                  className="min-h-[40px] rounded-lg border border-black/20 dark:border-white/25 bg-white dark:bg-black px-3 text-xs font-semibold text-black dark:text-white focus:outline-none"
                >
                  {categories.map(cat => (
                    <option key={cat} value={cat}>
                      {cat === 'All' ? t.allBooks : cat}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={() => setFiltersOpen(false)}
                aria-label="Close filter"
                className="min-h-[40px] min-w-[40px] rounded-lg border border-black/15 dark:border-white/20 flex items-center justify-center text-black dark:text-white hover:bg-neutral-100 dark:hover:bg-neutral-900 cursor-pointer shrink-0 self-end sm:self-auto"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Overlapping Alternating Fanned Cards Deck */}
          <div className="relative w-full flex items-center justify-center">
            {canScrollLeft && showCardsPhase && (
              <button
                type="button"
                onClick={() => panCarousel(-1)}
                aria-label="Previous books"
                className="hidden md:flex absolute left-4 z-40 min-h-[44px] min-w-[44px] rounded-full bg-white/90 dark:bg-black/90 border border-black dark:border-white/40 text-black dark:text-white items-center justify-center shadow-lg hover:bg-[#F7F04C] hover:text-black cursor-pointer transition-colors"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}

            <div
              ref={carouselRef}
              className="w-full overflow-x-auto scrollbar-none touch-pan-x snap-x snap-mandatory md:snap-none px-6 sm:px-10 md:px-14 py-8 sm:py-12"
            >
              {filteredEntries.length === 0 ? (
                <div className="text-center py-12 space-y-2">
                  <p className="text-sm font-semibold text-black dark:text-white">
                    No books match your search.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSelectedCategory('All');
                    }}
                    className="min-h-[40px] px-4 rounded-full border border-black dark:border-white text-xs font-semibold text-black dark:text-white cursor-pointer"
                  >
                    Clear filter
                  </button>
                </div>
              ) : (
                <div
                  className={`flex flex-nowrap items-center ${
                    filteredEntries.length <= 4 ? 'md:justify-center' : 'justify-start'
                  } w-max min-w-full mx-auto`}
                >
                  {filteredEntries.map((entry, idx) => {
                    const analysis = entry.analysis;
                    const isSelectedForCombine = Boolean(
                      analysis && selectedBookIds.includes(analysis.id)
                    );
                    const isCurrent = entry.bookKey === activeBookKey;
                    const isYellow = idx % 2 === 0;
                    const poseClass = CARD_POSE_CLASSES[idx % CARD_POSE_CLASSES.length];
                    const entryDeg = CARD_ENTRY_ROTATE_DEG[idx % CARD_ENTRY_ROTATE_DEG.length];

                    const metaParts: string[] = [];
                    if (entry.chapterCount) metaParts.push(`${entry.chapterCount} ch`);
                    if (entry.sessionCount) metaParts.push(`${entry.sessionCount} sessions`);
                    if (entry.wisdomPostCount) metaParts.push(`${entry.wisdomPostCount} notes`);
                    if (metaParts.length === 0 && entry.wordCount) {
                      metaParts.push(`${Math.round(entry.wordCount / 1000)}k words`);
                    }

                    const enterDelay = showCardsPhase
                      ? `${Math.min(idx * 85, 480)}ms`
                      : `${Math.max(0, (3 - Math.min(idx, 3)) * 40)}ms`;
                    const enterOffsetPx = 110 + Math.min(idx, 4) * 55;

                    return (
                      <div
                        key={entry.bookKey}
                        style={{
                          transitionDelay: enterDelay,
                          zIndex: idx + 1,
                          opacity: showCardsPhase ? 1 : 0,
                          transform: showCardsPhase
                            ? 'translate3d(0px, 0px, 0px) rotate(0deg) scale(1)'
                            : reducedMotion
                            ? 'translate3d(0px, 0px, 0px)'
                            : `translate3d(${enterOffsetPx}px, 24px, 0px) rotate(${entryDeg}deg) scale(0.92)`,
                        }}
                        className={`animated-text relative shrink-0 snap-center first:ml-0 ${
                          idx === 0 ? '' : '-ml-5 sm:-ml-8 lg:-ml-11'
                        } hover:z-40 focus-within:z-40`}
                      >
                        <article
                          onClick={() =>
                            onOpenBookModule(
                              entry,
                              entry.analysis ? 'studio' : entry.blcPlan ? 'blc' : 'wisdom'
                            )
                          }
                          className={`group w-[268px] sm:w-[295px] lg:w-[320px] min-h-[245px] sm:min-h-[268px] p-5 sm:p-6 flex flex-col justify-between gap-4 cursor-pointer select-none transition-all duration-300 ease-[cubic-bezier(0.1,1.21,0.74,0.95)] ${poseClass} hover:rotate-0 hover:-translate-y-4 hover:scale-[1.04] active:rotate-0 active:scale-[0.98] focus-within:rotate-0 focus-within:-translate-y-4 ${
                            isYellow
                              ? 'bg-[#F7F04C] text-black border border-black/15 shadow-[0_18px_40px_-14px_rgba(0,0,0,0.32)]'
                              : 'bg-black dark:bg-white text-white dark:text-black border border-black dark:border-white shadow-[0_18px_40px_-14px_rgba(0,0,0,0.45)] dark:shadow-[0_18px_40px_-14px_rgba(255,255,255,0.16)]'
                          } ${
                            isSelectedForCombine
                              ? 'ring-3 ring-black dark:ring-[#F7F04C] ring-offset-2 ring-offset-white dark:ring-offset-black'
                              : isCurrent
                              ? 'ring-2 ring-black/40 dark:ring-[#F7F04C]'
                              : ''
                          }`}
                        >
                          {/* Top Row: Title + Controls */}
                          <div className="space-y-2.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <h2 className="font-black text-xl sm:text-2xl tracking-[-0.03em] leading-[1.05] line-clamp-3">
                                  {entry.title}
                                </h2>
                                <p
                                  className={`text-xs font-medium mt-1.5 truncate ${
                                    isYellow
                                      ? 'text-black/70'
                                      : 'text-white/70 dark:text-black/70'
                                  }`}
                                >
                                  {entry.author}
                                </p>
                              </div>

                              {/* Subtle Action Icons */}
                              <div
                                className="flex items-center gap-0.5 shrink-0 -mt-1 -me-1"
                                onClick={e => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={toggleLanguage}
                                  title={
                                    isUrdu ? 'Switch content to English' : 'Switch content to Urdu'
                                  }
                                  aria-label="Toggle book language"
                                  className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full cursor-pointer transition-colors ${
                                    isYellow
                                      ? 'hover:bg-black/10 text-black/75 hover:text-black'
                                      : 'hover:bg-white/15 dark:hover:bg-black/10 text-white/75 dark:text-black/75 hover:text-white dark:hover:text-black'
                                  }`}
                                >
                                  <Languages className="w-3.5 h-3.5" />
                                </button>

                                {analysis && (
                                  <button
                                    type="button"
                                    onClick={e => toggleBookSelection(analysis.id, e)}
                                    title={
                                      isSelectedForCombine
                                        ? 'Deselect'
                                        : 'Select for combined analysis'
                                    }
                                    aria-label="Select book for combined analysis"
                                    className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full cursor-pointer transition-colors ${
                                      isYellow
                                        ? 'hover:bg-black/10 text-black/75 hover:text-black'
                                        : 'hover:bg-white/15 dark:hover:bg-black/10 text-white/75 dark:text-black/75 hover:text-white dark:hover:text-black'
                                    }`}
                                  >
                                    {isSelectedForCombine ? (
                                      <CheckSquare className="w-3.5 h-3.5" />
                                    ) : (
                                      <Square className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                )}

                                {analysis && onDeleteBook && (
                                  confirmDeleteId === analysis.id ? (
                                    <div className="flex items-center gap-1 px-2 py-1 rounded-full bg-white text-black border border-black text-[10px]">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setConfirmDeleteId(null);
                                          onDeleteBook(analysis.id);
                                        }}
                                        className="font-bold cursor-pointer px-1"
                                      >
                                        Del
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteId(null)}
                                        className="text-neutral-600 cursor-pointer px-1"
                                      >
                                        No
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(analysis.id)}
                                      title="Remove analysis from library"
                                      aria-label="Remove book"
                                      className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full cursor-pointer transition-colors ${
                                        isYellow
                                          ? 'hover:bg-black/10 text-black/70 hover:text-black'
                                          : 'hover:bg-white/15 dark:hover:bg-black/10 text-white/70 dark:text-black/70 hover:text-white dark:hover:text-black'
                                      }`}
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )
                                )}
                              </div>
                            </div>

                            {metaParts.length > 0 && (
                              <p
                                className={`text-[11px] font-medium tabular-nums ${
                                  isYellow
                                    ? 'text-black/65'
                                    : 'text-white/65 dark:text-black/65'
                                }`}
                              >
                                {metaParts.join(' · ')}
                              </p>
                            )}
                          </div>

                          {/* Bottom Row: Quick-launch modules */}
                          <div
                            className={`grid grid-cols-3 gap-1.5 pt-3 border-t ${
                              isYellow
                                ? 'border-black/20'
                                : 'border-white/20 dark:border-black/20'
                            }`}
                            onClick={e => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => onOpenBookModule(entry, 'studio')}
                              className={`min-h-[38px] px-1.5 rounded text-[11px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer transition-colors border ${
                                isYellow
                                  ? entry.analysis
                                    ? 'bg-black text-[#F7F04C] border-black hover:bg-neutral-800'
                                    : 'bg-black/5 text-black border-black/20 hover:bg-black hover:text-[#F7F04C]'
                                  : entry.analysis
                                  ? 'bg-[#F7F04C] text-black border-[#F7F04C] hover:bg-[#FCF65E] dark:bg-black dark:text-[#F7F04C] dark:border-black'
                                  : 'bg-white/10 text-white border-white/20 hover:bg-[#F7F04C] hover:text-black dark:bg-black/5 dark:text-black dark:border-black/20 dark:hover:bg-black dark:hover:text-white'
                              }`}
                            >
                              <PenTool className="w-3 h-3 shrink-0" />
                              <span>Study</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => onOpenBookModule(entry, 'blc')}
                              className={`min-h-[38px] px-1.5 rounded text-[11px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer transition-colors border ${
                                isYellow
                                  ? entry.blcPlan
                                    ? 'bg-black text-[#F7F04C] border-black hover:bg-neutral-800'
                                    : 'bg-black/5 text-black border-black/20 hover:bg-black hover:text-[#F7F04C]'
                                  : entry.blcPlan
                                  ? 'bg-[#F7F04C] text-black border-[#F7F04C] hover:bg-[#FCF65E] dark:bg-black dark:text-[#F7F04C] dark:border-black'
                                  : 'bg-white/10 text-white border-white/20 hover:bg-[#F7F04C] hover:text-black dark:bg-black/5 dark:text-black dark:border-black/20 dark:hover:bg-black dark:hover:text-white'
                              }`}
                            >
                              <CalendarRange className="w-3 h-3 shrink-0" />
                              <span>Plan</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => onOpenBookModule(entry, 'wisdom')}
                              className={`min-h-[38px] px-1.5 rounded text-[11px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer transition-colors border ${
                                isYellow
                                  ? entry.wisdomDeck
                                    ? 'bg-black text-[#F7F04C] border-black hover:bg-neutral-800'
                                    : 'bg-black/5 text-black border-black/20 hover:bg-black hover:text-[#F7F04C]'
                                  : entry.wisdomDeck
                                  ? 'bg-[#F7F04C] text-black border-[#F7F04C] hover:bg-[#FCF65E] dark:bg-black dark:text-[#F7F04C] dark:border-black'
                                  : 'bg-white/10 text-white border-white/20 hover:bg-[#F7F04C] hover:text-black dark:bg-black/5 dark:text-black dark:border-black/20 dark:hover:bg-black dark:hover:text-white'
                              }`}
                            >
                              <Feather className="w-3 h-3 shrink-0" />
                              <span>Notes</span>
                            </button>
                          </div>
                        </article>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {canScrollRight && showCardsPhase && (
              <button
                type="button"
                onClick={() => panCarousel(1)}
                aria-label="Next books"
                className="hidden md:flex absolute right-4 z-40 min-h-[44px] min-w-[44px] rounded-full bg-white/90 dark:bg-black/90 border border-black dark:border-white/40 text-black dark:text-white items-center justify-center shadow-lg hover:bg-[#F7F04C] hover:text-black cursor-pointer transition-colors"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* Reference 2 Bottom Centered Yellow Pill + Minimal Search & Back-to-Top Controls */}
          <div
            style={{
              transitionDelay: showCardsPhase ? '240ms' : '0ms',
              opacity: showCardsPhase ? 1 : 0,
              transform: showCardsPhase
                ? 'translate3d(0px, 0px, 0px) scale(1)'
                : 'translate3d(0px, 28px, 0px) scale(0.92)',
              filter: showCardsPhase || reducedMotion ? 'blur(0px)' : 'blur(4px)',
            }}
            className="animated-text mt-3 sm:mt-5 flex items-center justify-center gap-2.5 px-4"
          >
            <button
              type="button"
              onClick={scrollToHero}
              aria-label="Scroll back to top"
              title="Back to top"
              className="min-h-[44px] min-w-[44px] rounded-full border border-black/20 dark:border-white/25 bg-white dark:bg-black hover:border-black dark:hover:border-white text-black dark:text-white flex items-center justify-center cursor-pointer transition-colors"
            >
              <ArrowUp className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onOpenImport}
              className="min-h-[46px] px-7 py-3 rounded-full bg-[#F7F04C] hover:bg-[#FCF65E] text-black border border-black/15 shadow-[0_10px_28px_-8px_rgba(0,0,0,0.25)] dark:shadow-[0_10px_30px_-8px_rgba(247,240,76,0.28)] text-xs sm:text-sm font-bold uppercase tracking-[-0.015em] whitespace-nowrap cursor-pointer hover:scale-[1.03] active:scale-[0.97] transition-transform duration-200"
            >
              UPLOAD A BOOK
            </button>

            <button
              type="button"
              onClick={() => setFiltersOpen(v => !v)}
              aria-label="Search or filter books"
              title="Search or filter"
              className={`min-h-[44px] min-w-[44px] rounded-full border flex items-center justify-center cursor-pointer transition-colors ${
                filtersOpen || activeFilterCount > 0
                  ? 'bg-black dark:bg-white text-white dark:text-black border-black dark:border-white'
                  : 'bg-white dark:bg-black text-black dark:text-white border-black/20 dark:border-white/25 hover:border-black dark:hover:border-white'
              }`}
            >
              <Search className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
