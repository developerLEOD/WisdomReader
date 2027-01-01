import React, { useState } from 'react';
import { ModernRemedy, ModernRemedySlide, BookAnalysis } from '../types/book';
import { 
  Sparkles, 
  ChevronLeft, 
  ChevronRight, 
  Copy, 
  Check, 
  Share2, 
  HelpCircle, 
  Lightbulb, 
  Layers, 
  BookOpen, 
  Flame, 
  Search,
  MessageSquare,
  ShieldCheck,
  CheckCircle2,
  Edit3,
  RotateCw,
  BookMarked,
  User,
  Users,
  Building2,
  Target
} from 'lucide-react';
import { 
  generateTwlCircleAttribution, 
  containsTwlCircleAttribution, 
  TWL_CIRCLE_TEMPLATES 
} from '../utils/twlCircleAttribution';
import { useLanguage } from '../context/LanguageContext';
import { translateParagraphToUrdu } from '../utils/urduContentTranslator';
import { fetchWithRetry } from '../utils/fetchWithRetry';

interface ModernRemediesViewProps {
  book: BookAnalysis;
  onUpdateBook?: (updatedBook: BookAnalysis) => void;
}

export const ModernRemediesView: React.FC<ModernRemediesViewProps> = ({ book, onUpdateBook }) => {
  const { isUrdu, t } = useLanguage();
  const remedies = book.modernRemedies || [];
  const [selectedRemedyId, setSelectedRemedyId] = useState<string>(remedies[0]?.id || '');
  const [activeSlideIndex, setActiveSlideIndex] = useState<number>(0);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'carousel' | 'analytical'>('carousel');
  const [copiedSlide, setCopiedSlide] = useState<boolean>(false);
  const [copiedDeck, setCopiedDeck] = useState<boolean>(false);

  // Book Name management state
  const [isEditingBookTitle, setIsEditingBookTitle] = useState<boolean>(false);
  const [editedBookTitle, setEditedBookTitle] = useState<string>(book.title);
  const [remedyBookTitle, setRemedyBookTitle] = useState<string>(book.title);
  const [variationCycleCount, setVariationCycleCount] = useState<number>(1);
  
  // Custom remedy query state
  const [customQuery, setCustomQuery] = useState<string>('');
  const [isExtracting, setIsExtracting] = useState<boolean>(false);
  const [extractError, setExtractError] = useState<string | null>(null);



  const activeRemedy = remedies.find(r => r.id === selectedRemedyId) || remedies[0];

  // Unique categories
  const categories = ['all', ...Array.from(new Set(remedies.map(r => r.category)))];

  const filteredRemedies = remedies.filter(r => {
    if (selectedCategory === 'all') return true;
    return r.category === selectedCategory;
  });

  const handleNextSlide = () => {
    if (!activeRemedy) return;
    if (activeSlideIndex < activeRemedy.slides.length - 1) {
      setActiveSlideIndex(prev => prev + 1);
    } else {
      setActiveSlideIndex(0); // loop back
    }
  };

  const handlePrevSlide = () => {
    if (!activeRemedy) return;
    if (activeSlideIndex > 0) {
      setActiveSlideIndex(prev => prev - 1);
    } else {
      setActiveSlideIndex(activeRemedy.slides.length - 1);
    }
  };

  const handleSaveBookTitle = () => {
    const newTitle = editedBookTitle.trim();
    if (!newTitle) return;

    setIsEditingBookTitle(false);
    setRemedyBookTitle(newTitle);

    if (onUpdateBook) {
      const updatedBook: BookAnalysis = {
        ...book,
        title: newTitle,
        modernRemedies: (book.modernRemedies || []).map(rem => ({
          ...rem,
          slides: rem.slides.map(slide => {
            if (containsTwlCircleAttribution(slide.content)) {
              // Update book name in circle attribution slide
              return {
                ...slide,
                content: generateTwlCircleAttribution(newTitle, slide.content, 0)
              };
            }
            return slide;
          })
        }))
      };
      onUpdateBook(updatedBook);
    }
  };

  const handleCycleSlideAttribution = () => {
    if (!activeRemedy || !activeRemedy.slides[activeSlideIndex]) return;
    const currentSlide = activeRemedy.slides[activeSlideIndex];
    const nextSeed = variationCycleCount + 1;
    setVariationCycleCount(nextSeed);

    // Extract core insight or use existing content
    let rawInsight = currentSlide.content;
    const circleMatch = rawInsight.match(/(?:learned that|realized that|clear that|discovered that|takeaway was that|recognized that|principle:\s*|uncovered that|lesson was that)\s*(.*)/i);
    if (circleMatch && circleMatch[1]) {
      rawInsight = circleMatch[1].trim();
    }

    const updatedContent = generateTwlCircleAttribution(book.title, rawInsight, nextSeed);

    const updatedSlides = activeRemedy.slides.map((s, idx) => 
      idx === activeSlideIndex ? { ...s, title: 'TWL Circle Reflection', content: updatedContent } : s
    );

    const updatedRemedies = remedies.map(r => 
      r.id === activeRemedy.id ? { ...r, slides: updatedSlides } : r
    );

    if (onUpdateBook) {
      onUpdateBook({
        ...book,
        modernRemedies: updatedRemedies
      });
    }
  };

  const handleEmbedCircleAttribution = (slideIndexToUpdate: number) => {
    if (!activeRemedy || !activeRemedy.slides[slideIndexToUpdate]) return;
    const targetSlide = activeRemedy.slides[slideIndexToUpdate];
    const nextSeed = variationCycleCount + 1;
    setVariationCycleCount(nextSeed);

    const newContent = generateTwlCircleAttribution(book.title, targetSlide.content, nextSeed);

    const updatedSlides = activeRemedy.slides.map((s, idx) => 
      idx === slideIndexToUpdate ? { ...s, title: 'TWL Circle Reflection', content: newContent } : s
    );

    const updatedRemedies = remedies.map(r => 
      r.id === activeRemedy.id ? { ...r, slides: updatedSlides } : r
    );

    if (onUpdateBook) {
      onUpdateBook({
        ...book,
        modernRemedies: updatedRemedies
      });
    }
  };

  const handleCopyCurrentSlide = () => {
    if (!activeRemedy || !activeRemedy.slides[activeSlideIndex]) return;
    const currentSlide = activeRemedy.slides[activeSlideIndex];
    let textToCopy = `[Slide ${currentSlide.slideNumber}/${activeRemedy.slides.length}: ${currentSlide.title}]\n\n${currentSlide.content}`;
    
    if (currentSlide.actionableSteps && currentSlide.actionableSteps.length > 0) {
      textToCopy += `\n\nSpecific Actionable Steps:\n` + currentSlide.actionableSteps.map((s, i) => `${i + 1}. ${s}`).join('\n');
    }

    textToCopy += `\n\n— From "${book.title}" by ${book.author} · The Wisdom Lounge`;
    
    navigator.clipboard.writeText(textToCopy);
    setCopiedSlide(true);
    setTimeout(() => setCopiedSlide(false), 2000);
  };

  const handleCopyFullDeck = () => {
    if (!activeRemedy) return;
    let fullText = `${activeRemedy.problemTitle}\n\n`;
    fullText += `Question: ${activeRemedy.questionHook}\n`;
    if (activeRemedy.misconceptionStatement) {
      fullText += `Clarifying Misconception: ${activeRemedy.misconceptionStatement}\n`;
    }

    if (activeRemedy.levelsOfIntervention) {
      fullText += `\n--- LEVELS OF INTERVENTION ---\n\n`;
      fullText += `1. Individual Level: ${activeRemedy.levelsOfIntervention.individual.title}\n`;
      activeRemedy.levelsOfIntervention.individual.actions.forEach((a) => {
        fullText += `   - ${a}\n`;
      });
      fullText += `   Mechanism: ${activeRemedy.levelsOfIntervention.individual.mechanism}\n\n`;

      fullText += `2. Community Level: ${activeRemedy.levelsOfIntervention.community.title}\n`;
      activeRemedy.levelsOfIntervention.community.actions.forEach((a) => {
        fullText += `   - ${a}\n`;
      });
      fullText += `   Mechanism: ${activeRemedy.levelsOfIntervention.community.mechanism}\n\n`;

      fullText += `3. Institutional Level: ${activeRemedy.levelsOfIntervention.institutional.title}\n`;
      activeRemedy.levelsOfIntervention.institutional.actions.forEach((a) => {
        fullText += `   - ${a}\n`;
      });
      fullText += `   Mechanism: ${activeRemedy.levelsOfIntervention.institutional.mechanism}\n\n`;
    }

    fullText += `\n--- CAROUSEL SLIDES (${activeRemedy.slides.length} Slides) ---\n\n`;

    activeRemedy.slides.forEach(slide => {
      fullText += `[Slide ${slide.slideNumber}/${activeRemedy.slides.length}] ${slide.title}\n${slide.content}\n`;
      if (slide.actionableSteps && slide.actionableSteps.length > 0) {
        fullText += `Actionable Steps:\n` + slide.actionableSteps.map((s, i) => `  ${i + 1}. ${s}`).join('\n') + `\n`;
      }
      fullText += `\n`;
    });

    fullText += `Source: "${book.title}" by ${book.author}\nFormulated in study circles convened by The Wisdom Lounge (TWL).`;

    navigator.clipboard.writeText(fullText);
    setCopiedDeck(true);
    setTimeout(() => setCopiedDeck(false), 2000);
  };

  const handleExtractCustomRemedy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customQuery.trim() || isExtracting) return;

    setIsExtracting(true);
    setExtractError(null);

    const targetTitle = remedyBookTitle.trim() || book.title;

    try {
      const response = await fetchWithRetry('/api/extract-remedies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          manuscriptText: book.rawTextPreview,
          title: targetTitle,
          problemQuery: customQuery.trim()
        })
      });

      const rawText = await response.text();
      let data: any = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = null;
      }

      if (!response.ok) {
        throw new Error(data?.error || rawText || `Failed to extract remedies from server (${response.status}).`);
      }
      if (data && data.remedies && data.remedies.length > 0) {
        const newRemedies = [...(book.modernRemedies || []), ...data.remedies];
        const updatedBook = {
          ...book,
          title: targetTitle,
          modernRemedies: newRemedies
        };
        if (onUpdateBook) {
          onUpdateBook(updatedBook);
        }
        setSelectedRemedyId(data.remedies[0].id);
        setActiveSlideIndex(0);
        setCustomQuery('');
      } else {
        setExtractError('No remedies could be extracted for this specific topic.');
      }
    } catch (err: any) {
      console.error('Extraction error:', err);
      setExtractError(err.message || 'Error communicating with AI remedy generator.');
    } finally {
      setIsExtracting(false);
    }
  };

  const getSlideBadgeStyle = (_type: string) => {
    return 'bg-neutral-100 dark:bg-neutral-900 text-black dark:text-white border-neutral-300 dark:border-neutral-700';
  };

  const getSlideBadgeLabel = (type: string) => {
    switch (type) {
      case 'hook': return 'Question Hook';
      case 'diagnosis': return 'Diagnosis & Misconception';
      case 'textual_insight': return 'Textual Insight';
      case 'solution': return 'Classical Solution';
      case 'quote': return 'Core Passage';
      case 'action': return 'Action Step';
      case 'intervention_individual': return 'Level 1: Individual Intervention';
      case 'intervention_community': return 'Level 2: Community Intervention';
      case 'intervention_institutional': return 'Level 3: Institutional Intervention';
      default: return type?.replace(/_/g, ' ');
    }
  };

  return (
    <div className="space-y-6 sm:space-y-8 animate-fadeIn">
      {/* Intro Header */}
      <div className="bg-white dark:bg-black border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 sm:p-6 md:p-8">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 sm:gap-6">
          <div>
            <h2 className="text-xl sm:text-2xl md:text-3xl text-black dark:text-white font-bold tracking-tight flex flex-wrap items-center gap-2 sm:gap-3">
              <span>Classical Solutions to Modern Problems</span>
              {isUrdu && (
                <span className="text-xs font-normal text-black dark:text-white bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 px-2.5 py-0.5 rounded-full font-urdu">
                  اردو مواد
                </span>
              )}
            </h2>
            <p className="text-neutral-600 dark:text-neutral-400 text-xs sm:text-sm md:text-base mt-2 max-w-2xl leading-relaxed">
              Extracting authentic, grounded solutions from <span className="text-black dark:text-white font-medium">"{book.title}"</span> for contemporary society. Presented in carousel slide decks.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 w-full md:w-auto">
            <button
              onClick={handleCopyFullDeck}
              disabled={!activeRemedy}
              className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-lg bg-black dark:bg-white hover:bg-neutral-800 dark:hover:bg-neutral-200 text-white dark:text-black font-medium text-sm transition-colors flex items-center justify-center gap-2 border border-black dark:border-white"
            >
              {copiedDeck ? <Check className="w-4 h-4 text-white dark:text-black" /> : <Copy className="w-4 h-4 text-white dark:text-black" />}
              <span>{copiedDeck ? 'Deck Copied!' : 'Copy Full Thread Text'}</span>
            </button>
          </div>
        </div>

        {/* Book Name & Study Circle Status Bar */}
        <div className="mt-5 pt-4 border-t border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="text-xs font-semibold uppercase tracking-wider text-neutral-600 dark:text-neutral-400 flex items-center gap-1.5 shrink-0">
              <BookMarked className="w-3.5 h-3.5 text-black dark:text-white" /> Book in Focus:
            </span>
            {isEditingBookTitle ? (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={editedBookTitle}
                  onChange={(e) => setEditedBookTitle(e.target.value)}
                  className="bg-white dark:bg-black border border-black dark:border-white rounded-lg px-2.5 py-1.5 text-xs text-black dark:text-white focus:outline-none min-w-[160px]"
                  autoFocus
                />
                <button
                  onClick={handleSaveBookTitle}
                  className="min-h-[32px] px-2.5 py-1 bg-black dark:bg-white hover:bg-neutral-800 dark:hover:bg-neutral-200 text-white dark:text-black font-bold rounded-lg text-xs"
                >
                  Save
                </button>
                <button
                  onClick={() => {
                    setIsEditingBookTitle(false);
                    setEditedBookTitle(book.title);
                  }}
                  className="min-h-[32px] px-2 py-1 text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white text-xs"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-black dark:text-white font-bold text-xs sm:text-sm bg-neutral-100 dark:bg-neutral-900 px-2.5 py-0.5 rounded-md border border-neutral-200 dark:border-neutral-800 truncate max-w-[220px] sm:max-w-none">
                  "{book.title}"
                </span>
                <button
                  onClick={() => setIsEditingBookTitle(true)}
                  className="min-h-[32px] min-w-[32px] flex items-center justify-center p-1 text-neutral-500 dark:text-neutral-400 hover:text-black dark:hover:text-white transition-colors shrink-0"
                  title="Change Book Name"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          <div className="text-[11px] text-neutral-600 dark:text-neutral-400 flex items-center gap-1.5 bg-neutral-50 dark:bg-neutral-950 px-3 py-1 rounded-full border border-neutral-200 dark:border-neutral-800">
            <span className="w-1.5 h-1.5 rounded-full bg-black dark:bg-white shrink-0" />
            <span>Remedy slides cite TWL study circles</span>
          </div>
        </div>

        {/* Category Filters */}
        {categories.length > 1 && (
          <div className="flex items-center gap-2 mt-5 pt-5 border-t border-neutral-200 dark:border-neutral-800 overflow-x-auto pb-1 scrollbar-none touch-pan-x">
            <span className="text-xs font-semibold text-neutral-600 dark:text-neutral-400 uppercase tracking-wider mr-1 sm:mr-2 flex items-center gap-1 shrink-0">
              <Layers className="w-3.5 h-3.5 text-black dark:text-white" /> Categories:
            </span>
            {categories.map(cat => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap capitalize shrink-0 border ${
                  selectedCategory === cat
                    ? 'bg-black dark:bg-white text-white dark:text-black border-black dark:border-white'
                    : 'bg-white dark:bg-black text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white border-neutral-200 dark:border-neutral-800'
                }`}
              >
                {cat === 'all' ? 'All Remedies' : cat}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Main Grid: Remedies List & Interactive Carousel Viewer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
        {/* Left Column: Remedy Selector List & Custom Query */}
        <div className="lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-neutral-600 dark:text-neutral-400 flex items-center gap-2">
              <Lightbulb className="w-4 h-4 text-black dark:text-white" />
              <span>Extracted Remedies ({filteredRemedies.length})</span>
            </h3>
          </div>

          <div className="space-y-3">
            {filteredRemedies.map((remedy) => {
              const isSelected = remedy.id === (activeRemedy?.id);
              return (
                <div
                  key={remedy.id}
                  onClick={() => {
                    setSelectedRemedyId(remedy.id);
                    setActiveSlideIndex(0);
                  }}
                  className={`p-4 rounded-xl border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-white dark:bg-black border-black dark:border-white ring-1 ring-black dark:ring-white'
                      : 'bg-white dark:bg-black border-neutral-200 dark:border-neutral-800 hover:border-neutral-400 dark:hover:border-neutral-600'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="inline-block px-2.5 py-0.5 rounded-md bg-neutral-100 dark:bg-neutral-900 text-black dark:text-white text-[11px] font-medium border border-neutral-200 dark:border-neutral-800">
                      {remedy.category}
                    </span>
                    <span className="text-[11px] text-neutral-500 dark:text-neutral-400 font-mono">
                      {remedy.slides.length} slides
                    </span>
                  </div>

                  <h4 className="text-black dark:text-white font-semibold text-base mt-2.5 line-clamp-1">
                    {remedy.problemTitle}
                  </h4>

                  <p className="text-neutral-600 dark:text-neutral-400 text-xs mt-1 line-clamp-2">
                    "{remedy.questionHook}"
                  </p>

                  {remedy.isMisconceptionFix && (
                    <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-black dark:text-white bg-neutral-100 dark:bg-neutral-900 px-2 py-1 rounded border border-neutral-200 dark:border-neutral-800">
                      <ShieldCheck className="w-3 h-3 text-black dark:text-white shrink-0" />
                      <span className="truncate">Clears Societal Misconception</span>
                    </div>
                  )}
                </div>
              );
            })}

            {filteredRemedies.length === 0 && (
              <div className="text-center py-8 bg-neutral-50 dark:bg-neutral-950 rounded-xl border border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-400 text-sm">
                No remedies found for this category.
              </div>
            )}
          </div>

          {/* Custom Remedy Query Form */}
          <div className="bg-white dark:bg-black border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 mt-6">
            <h4 className="text-xs font-semibold text-black dark:text-white uppercase tracking-wider flex items-center gap-1.5 mb-2">
              <Sparkles className="w-3.5 h-3.5 text-black dark:text-white" />
              <span>Query Custom Societal Problem</span>
            </h4>
            <p className="text-neutral-600 dark:text-neutral-400 text-xs mb-3">
              Ask Wisdom Reader to extract classical solutions for a specific modern issue from this manuscript.
            </p>
            <form onSubmit={handleExtractCustomRemedy} className="space-y-3">
              <div>
                <label className="block text-[11px] font-medium text-black dark:text-white mb-1">
                  Book Name to Reference in Slides:
                </label>
                <input
                  type="text"
                  value={remedyBookTitle}
                  onChange={(e) => setRemedyBookTitle(e.target.value)}
                  placeholder="e.g. The Muqaddimah, Revival of the Religious Sciences..."
                  className="w-full bg-white dark:bg-black border border-neutral-300 dark:border-neutral-700 rounded-lg px-3 py-2 text-xs text-black dark:text-white placeholder-neutral-400 dark:placeholder-neutral-500 focus:outline-none focus:border-black dark:focus:border-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-black dark:text-white mb-1">
                  Modern Societal Issue or Topic:
                </label>
                <input
                  type="text"
                  value={customQuery}
                  onChange={(e) => setCustomQuery(e.target.value)}
                  placeholder="e.g. Political polarization, Career burnout..."
                  className="w-full bg-white dark:bg-black border border-neutral-300 dark:border-neutral-700 rounded-lg px-3 py-2 text-xs text-black dark:text-white placeholder-neutral-400 dark:placeholder-neutral-500 focus:outline-none focus:border-black dark:focus:border-white"
                />
              </div>

              {extractError && (
                <p className="text-black dark:text-white bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded p-2 text-xs">{extractError}</p>
              )}

              <button
                type="submit"
                disabled={isExtracting || !customQuery.trim()}
                className="w-full min-h-[40px] py-2 bg-black dark:bg-white hover:bg-neutral-800 dark:hover:bg-neutral-200 disabled:opacity-50 text-white dark:text-black rounded-lg text-xs font-medium transition-colors flex items-center justify-center gap-2"
              >
                {isExtracting ? (
                  <>
                    <div className="w-3 h-3 border-2 border-white dark:border-black border-t-transparent rounded-full animate-spin" />
                    <span>Extracting Carousel...</span>
                  </>
                ) : (
                  <>
                    <Search className="w-3.5 h-3.5 text-white dark:text-black" />
                    <span>Generate Carousel Remedy</span>
                  </>
                )}
              </button>
            </form>
          </div>
        </div>

        {/* Right Column: Viewer (Carousel or Analytical Breakdown) */}
        <div className="lg:col-span-7">
          {activeRemedy ? (
            <div className="space-y-4">
              {/* View Mode Toggle Header */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 sm:gap-3 bg-white dark:bg-black border border-neutral-200 dark:border-neutral-800 rounded-xl p-3 sm:px-4">
                <div className="grid grid-cols-2 sm:flex items-center gap-2">
                  <button
                    onClick={() => setViewMode('carousel')}
                    className={`min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center justify-center gap-1.5 border ${
                      viewMode === 'carousel'
                        ? 'bg-black dark:bg-white text-white dark:text-black border-black dark:border-white'
                        : 'bg-neutral-50 dark:bg-neutral-950 text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white border-neutral-200 dark:border-neutral-800'
                    }`}
                  >
                    <BookOpen className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Carousel ({activeRemedy.slides.length})</span>
                  </button>

                  <button
                    onClick={() => setViewMode('analytical')}
                    className={`min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center justify-center gap-1.5 border ${
                      viewMode === 'analytical'
                        ? 'bg-black dark:bg-white text-white dark:text-black border-black dark:border-white'
                        : 'bg-neutral-50 dark:bg-neutral-950 text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white border-neutral-200 dark:border-neutral-800'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Book-to-Remedy</span>
                  </button>
                </div>

                {viewMode === 'carousel' && (
                  <span className="self-start sm:self-auto text-xs font-mono bg-neutral-100 dark:bg-neutral-900 px-2.5 py-1 rounded-md border border-neutral-200 dark:border-neutral-800 text-black dark:text-white">
                    Slide {String(activeSlideIndex + 1).padStart(2, '0')} / {String(activeRemedy.slides.length).padStart(2, '0')}
                  </span>
                )}
              </div>

              {viewMode === 'carousel' ? (
                <>
                  {/* Levels of Intervention Quick Jump Bar */}
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none touch-pan-x text-[11px] bg-white dark:bg-black p-2.5 px-3 rounded-xl border border-neutral-200 dark:border-neutral-800">
                    <span className="text-neutral-600 dark:text-neutral-400 font-semibold uppercase tracking-wider text-[10px] mr-1 flex items-center gap-1">
                      <Target className="w-3.5 h-3.5 text-black dark:text-white" /> Levels:
                    </span>
                    <button
                      onClick={() => setActiveSlideIndex(0)}
                      className={`px-2.5 py-1 rounded-lg border text-xs transition-colors whitespace-nowrap ${
                        activeSlideIndex === 0
                          ? 'bg-black dark:bg-white text-white dark:text-black border-black dark:border-white font-semibold'
                          : 'bg-neutral-50 dark:bg-neutral-950 text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white border-neutral-200 dark:border-neutral-800'
                      }`}
                    >
                      Slide 1
                    </button>

                    {activeRemedy.slides.findIndex(s => s.type === 'intervention_individual' || s.interventionLevel === 'individual') >= 0 && (
                      <button
                        onClick={() => {
                          const idx = activeRemedy.slides.findIndex(s => s.type === 'intervention_individual' || s.interventionLevel === 'individual');
                          if (idx >= 0) setActiveSlideIndex(idx);
                        }}
                        className={`px-2.5 py-1 rounded-lg border text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                          activeRemedy.slides[activeSlideIndex]?.type === 'intervention_individual' || activeRemedy.slides[activeSlideIndex]?.interventionLevel === 'individual'
                            ? 'bg-black dark:bg-white text-white dark:text-black border-black dark:border-white font-semibold'
                            : 'bg-neutral-50 dark:bg-neutral-950 text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white border-neutral-200 dark:border-neutral-800'
                        }`}
                      >
                        <User className="w-3 h-3" />
                        <span>Individual Level</span>
                      </button>
                    )}

                    {activeRemedy.slides.findIndex(s => s.type === 'intervention_community' || s.interventionLevel === 'community') >= 0 && (
                      <button
                        onClick={() => {
                          const idx = activeRemedy.slides.findIndex(s => s.type === 'intervention_community' || s.interventionLevel === 'community');
                          if (idx >= 0) setActiveSlideIndex(idx);
                        }}
                        className={`px-2.5 py-1 rounded-lg border text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                          activeRemedy.slides[activeSlideIndex]?.type === 'intervention_community' || activeRemedy.slides[activeSlideIndex]?.interventionLevel === 'community'
                            ? 'bg-black dark:bg-white text-white dark:text-black border-black dark:border-white font-semibold'
                            : 'bg-neutral-50 dark:bg-neutral-950 text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white border-neutral-200 dark:border-neutral-800'
                        }`}
                      >
                        <Users className="w-3 h-3" />
                        <span>Community Level</span>
                      </button>
                    )}

                    {activeRemedy.slides.findIndex(s => s.type === 'intervention_institutional' || s.interventionLevel === 'institutional') >= 0 && (
                      <button
                        onClick={() => {
                          const idx = activeRemedy.slides.findIndex(s => s.type === 'intervention_institutional' || s.interventionLevel === 'institutional');
                          if (idx >= 0) setActiveSlideIndex(idx);
                        }}
                        className={`px-2.5 py-1 rounded-lg border text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                          activeRemedy.slides[activeSlideIndex]?.type === 'intervention_institutional' || activeRemedy.slides[activeSlideIndex]?.interventionLevel === 'institutional'
                            ? 'bg-black dark:bg-white text-white dark:text-black border-black dark:border-white font-semibold'
                            : 'bg-neutral-50 dark:bg-neutral-950 text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white border-neutral-200 dark:border-neutral-800'
                        }`}
                      >
                        <Building2 className="w-3 h-3" />
                        <span>Institutional Level</span>
                      </button>
                    )}
                  </div>

                  {/* Carousel Card Container */}
                  <div className="relative bg-white dark:bg-black border border-black dark:border-white rounded-xl overflow-hidden p-4 sm:p-6 md:p-8 min-h-[380px] sm:min-h-[460px] flex flex-col justify-between group">
                    
                    {/* Top Segment Progress Bar */}
                    <div className="flex gap-1.5 mb-6">
                      {activeRemedy.slides.map((s, idx) => (
                        <button
                          key={idx}
                          onClick={() => setActiveSlideIndex(idx)}
                          className="h-1 flex-1 rounded-full overflow-hidden bg-neutral-200 dark:bg-neutral-800 hover:bg-neutral-300 dark:hover:bg-neutral-700 transition-colors cursor-pointer"
                        >
                          <div
                            className={`h-full transition-all duration-300 ${
                              idx === activeSlideIndex
                                ? 'bg-black dark:bg-white'
                                : idx < activeSlideIndex
                                ? 'bg-neutral-500 dark:bg-neutral-400'
                                : 'bg-transparent'
                            }`}
                          />
                        </button>
                      ))}
                    </div>

                    {/* Slide Top Metadata */}
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border uppercase tracking-wider ${getSlideBadgeStyle(activeRemedy.slides[activeSlideIndex]?.type)}`}>
                          {getSlideBadgeLabel(activeRemedy.slides[activeSlideIndex]?.type)}
                        </span>
                        {containsTwlCircleAttribution(activeRemedy.slides[activeSlideIndex]?.content) && (
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-black dark:bg-white text-white dark:text-black flex items-center gap-1">
                            <Sparkles className="w-3 h-3 text-white dark:text-black" />
                            <span>TWL Circle Citation</span>
                          </span>
                        )}
                      </div>

                      <span className="text-xs text-neutral-600 dark:text-neutral-400">
                        {book.title}
                      </span>
                    </div>

                    {/* Slide Content Area */}
                    {(() => {
                      const rawSlideTitle = activeRemedy.slides[activeSlideIndex]?.title || '';
                      const rawSlideContent = activeRemedy.slides[activeSlideIndex]?.content || '';
                      const slideTitle = isUrdu ? translateParagraphToUrdu(rawSlideTitle) : rawSlideTitle;
                      const slideContent = isUrdu ? translateParagraphToUrdu(rawSlideContent) : rawSlideContent;

                      return (
                        <div className="my-auto py-6 space-y-4">
                          <h3
                            dir={isUrdu ? 'rtl' : 'ltr'}
                            className={`text-black dark:text-white text-xl md:text-2xl font-bold tracking-tight ${
                              isUrdu ? 'font-urdu text-right leading-loose' : 'text-left'
                            }`}
                          >
                            {slideTitle}
                          </h3>

                          <div className="border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 rounded-xl p-4 md:p-5 border-l-4 border-l-black dark:border-l-white">
                            <p
                              dir={isUrdu ? 'rtl' : 'ltr'}
                              className={`text-black dark:text-white text-base md:text-lg leading-relaxed ${
                                isUrdu ? 'font-urdu text-right leading-loose' : 'text-left'
                              }`}
                            >
                              "{slideContent}"
                            </p>
                          </div>

                          {/* Specific Actionable Steps */}
                          {activeRemedy.slides[activeSlideIndex]?.actionableSteps && activeRemedy.slides[activeSlideIndex].actionableSteps!.length > 0 && (
                            <div className="mt-4 pt-3 border-t border-neutral-200 dark:border-neutral-800 space-y-2">
                              <div className="text-[11px] font-semibold uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5">
                                <CheckCircle2 className="w-3.5 h-3.5 text-black dark:text-white" />
                                <span>Specific Actionable Steps</span>
                              </div>
                              <div className="space-y-1.5">
                                {activeRemedy.slides[activeSlideIndex].actionableSteps!.map((step, sIdx) => {
                                  const stepText = isUrdu ? translateParagraphToUrdu(step) : step;
                                  return (
                                    <div key={sIdx} className="flex items-start gap-2 bg-neutral-50 dark:bg-neutral-950 px-3 py-2 rounded-lg border border-neutral-200 dark:border-neutral-800 text-xs text-black dark:text-white">
                                      <span className="w-4 h-4 rounded-full bg-black dark:bg-white text-white dark:text-black text-[10px] font-mono flex items-center justify-center shrink-0 mt-0.5">
                                        {sIdx + 1}
                                      </span>
                                      <span dir={isUrdu ? 'rtl' : 'ltr'} className={`leading-relaxed flex-1 ${isUrdu ? 'font-urdu text-right' : 'text-left'}`}>
                                        {stepText}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {activeRemedy.slides[activeSlideIndex]?.quoteRef && (
                            <p className="text-xs text-neutral-600 dark:text-neutral-400 border-l-2 border-neutral-400 dark:border-neutral-600 pl-3 py-0.5">
                              Ref: {activeRemedy.slides[activeSlideIndex].quoteRef}
                            </p>
                          )}
                        </div>
                      );
                    })()}

                    {/* Slide Card Footer & Nav */}
                    <div className="pt-6 border-t border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
                      <div className="flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-400">
                        <span className="w-2 h-2 rounded-full bg-black dark:bg-white" />
                        <span>{t.wisdomLounge} · {book.author}</span>
                      </div>

                      {/* Navigation Arrows */}
                      <div className="flex items-center gap-2">
                        <button
                          onClick={handlePrevSlide}
                          className="min-h-[40px] min-w-[40px] p-2 rounded-lg bg-white dark:bg-black hover:bg-neutral-100 dark:hover:bg-neutral-900 text-black dark:text-white border border-neutral-300 dark:border-neutral-700 transition-colors flex items-center justify-center"
                          title={t.btnPrevSlide}
                        >
                          <ChevronLeft className={`w-5 h-5 ${isUrdu ? 'rotate-180' : ''}`} />
                        </button>

                        <button
                          onClick={handleNextSlide}
                          className="min-h-[40px] min-w-[40px] p-2 rounded-lg bg-black dark:bg-white hover:bg-neutral-800 dark:hover:bg-neutral-200 text-white dark:text-black font-bold border border-black dark:border-white transition-colors flex items-center justify-center"
                          title={t.btnNextSlide}
                        >
                          <ChevronRight className={`w-5 h-5 text-white dark:text-black ${isUrdu ? 'rotate-180' : ''}`} />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Bottom Action bar for current slide */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white dark:bg-black border border-neutral-200 dark:border-neutral-800 rounded-xl p-3 sm:px-4">
                    <div className="flex items-center gap-2 flex-wrap">
                      {containsTwlCircleAttribution(activeRemedy.slides[activeSlideIndex]?.content) ? (
                        <button
                          onClick={handleCycleSlideAttribution}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg bg-black dark:bg-white hover:bg-neutral-800 dark:hover:bg-neutral-200 text-white dark:text-black text-xs font-medium flex items-center gap-1.5 transition-colors"
                          title="Rotate phrasing format"
                        >
                          <RotateCw className="w-3.5 h-3.5 text-white dark:text-black" />
                          <span>{isUrdu ? `حلقہ کا فکری جملہ بدلیں (${((variationCycleCount - 1) % 10) + 1}/10)` : `Vary Circle Phrasing (${((variationCycleCount - 1) % 10) + 1}/10)`}</span>
                        </button>
                      ) : (
                        <button
                          onClick={() => handleEmbedCircleAttribution(activeSlideIndex)}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg bg-neutral-100 dark:bg-neutral-900 hover:bg-neutral-200 dark:hover:bg-neutral-800 text-black dark:text-white text-xs font-medium border border-neutral-300 dark:border-neutral-700 flex items-center gap-1.5 transition-colors"
                          title="Incorporate TWL Circle Learning into this slide"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-black dark:text-white" />
                          <span>{isUrdu ? 'ٹی ڈبلیو ایل حلقہ کا حوالہ شامل کریں' : 'Embed TWL Circle Learning'}</span>
                        </button>
                      )}
                      <span className="text-xs text-neutral-600 dark:text-neutral-400">
                        {containsTwlCircleAttribution(activeRemedy.slides[activeSlideIndex]?.content)
                          ? (isUrdu ? `کتاب "${book.title}" کا ٹی ڈبلیو ایل حوالہ شامل ہے` : `Features dynamic circle attribution to "${book.title}"`)
                          : (isUrdu ? 'حلقہ کا عمیق فکری تاثر شامل کرنے کے لیے کلک کریں' : 'Click to add varied circle reflection')}
                      </span>
                    </div>

                    <button
                      onClick={handleCopyCurrentSlide}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-white dark:bg-black hover:bg-neutral-100 dark:hover:bg-neutral-900 text-black dark:text-white text-xs font-medium transition-colors flex items-center justify-center gap-2 border border-neutral-300 dark:border-neutral-700 shrink-0"
                    >
                      {copiedSlide ? <Check className="w-3.5 h-3.5 text-black dark:text-white" /> : <Copy className="w-3.5 h-3.5 text-black dark:text-white" />}
                      <span>{copiedSlide ? (isUrdu ? 'سلائیڈ کاپی ہو گئی!' : 'Slide Copied!') : t.btnCopySlide}</span>
                    </button>
                  </div>
                </>
              ) : (
                /* Book-to-Remedy Analytical Breakdown View */
                <div className="bg-white dark:bg-black border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 sm:p-6 md:p-8 space-y-5 sm:space-y-6">
                  <div>
                    <h3 className="text-xl text-black dark:text-white font-bold">{activeRemedy.problemTitle}</h3>
                    <p className="text-neutral-600 dark:text-neutral-400 text-xs mt-1">"{activeRemedy.questionHook}"</p>
                  </div>

                  {/* 1. Problem Analysis */}
                  <div className="space-y-2 bg-neutral-50 dark:bg-neutral-950 p-4 rounded-xl border border-neutral-200 dark:border-neutral-800">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5">
                      <HelpCircle className="w-3.5 h-3.5 text-black dark:text-white" /> 1. Problem Analysis & Root Cause
                    </h4>
                    <p className="text-neutral-800 dark:text-neutral-200 text-xs md:text-sm leading-relaxed">
                      {activeRemedy.problemAnalysis || `Analyzing the underlying societal symptoms versus structural causes behind "${activeRemedy.problemTitle}". Distinguishing surface friction from deeper structural drivers.`}
                    </p>
                  </div>

                  {/* 2. Source Contribution */}
                  <div className="space-y-2 bg-neutral-50 dark:bg-neutral-950 p-4 rounded-xl border border-neutral-200 dark:border-neutral-800">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5 text-black dark:text-white" /> 2. Source Contribution ({book.title} by {book.author})
                    </h4>
                    <p className="text-neutral-800 dark:text-neutral-200 text-xs md:text-sm leading-relaxed">
                      {activeRemedy.sourceContribution || `Grounded interpretation of what "${book.title}" establishes regarding this issue, preserving authorial intent and intellectual fidelity.`}
                    </p>
                  </div>

                  {/* 3. Reasoning Connection */}
                  <div className="space-y-2 bg-neutral-50 dark:bg-neutral-950 p-4 rounded-xl border border-neutral-200 dark:border-neutral-800">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5">
                      <Lightbulb className="w-3.5 h-3.5 text-black dark:text-white" /> 3. Reasoning Connection
                    </h4>
                    <p className="text-neutral-800 dark:text-neutral-200 text-xs md:text-sm leading-relaxed">
                      {activeRemedy.reasoningConnection || `Bridging the classical text's core principles directly to contemporary conditions without inflating the issue or forcing unwarranted conclusions.`}
                    </p>
                  </div>

                  {/* Multi-Level Intervention Strategy: Individual, Community, Institutional */}
                  {activeRemedy.levelsOfIntervention && (
                    <div className="space-y-4 bg-white dark:bg-black p-5 rounded-xl border border-black dark:border-white">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5">
                          <Target className="w-4 h-4 text-black dark:text-white" /> Multi-Level Intervention Framework
                        </h4>
                        <span className="text-[11px] text-black dark:text-white font-mono bg-neutral-100 dark:bg-neutral-900 px-2.5 py-0.5 rounded border border-neutral-200 dark:border-neutral-800 w-fit">
                          Individual · Community · Institutional
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        {/* 1. Individual Level */}
                        <div className="bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 flex flex-col justify-between space-y-3">
                          <div>
                            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-black dark:text-white mb-2">
                              <User className="w-3.5 h-3.5 text-black dark:text-white" />
                              <span>1. Individual Level</span>
                            </div>
                            <h5 className="text-xs font-bold text-black dark:text-white leading-snug">
                              {activeRemedy.levelsOfIntervention.individual.title}
                            </h5>
                            <ul className="space-y-2 mt-3">
                              {activeRemedy.levelsOfIntervention.individual.actions.map((act, idx) => (
                                <li key={idx} className="flex items-start gap-2 text-xs text-neutral-800 dark:text-neutral-200">
                                  <span className="w-4 h-4 rounded-full bg-black dark:bg-white text-white dark:text-black text-[10px] font-mono flex items-center justify-center shrink-0 mt-0.5">
                                    {idx + 1}
                                  </span>
                                  <span className="leading-snug">{act}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                          <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 text-[11px] text-neutral-600 dark:text-neutral-400">
                            <span className="text-black dark:text-white font-semibold uppercase text-[10px] tracking-wider block mb-0.5">Mechanism</span>
                            <p className="leading-snug">{activeRemedy.levelsOfIntervention.individual.mechanism}</p>
                          </div>
                        </div>

                        {/* 2. Community Level */}
                        <div className="bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 flex flex-col justify-between space-y-3">
                          <div>
                            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-black dark:text-white mb-2">
                              <Users className="w-3.5 h-3.5 text-black dark:text-white" />
                              <span>2. Community Level</span>
                            </div>
                            <h5 className="text-xs font-bold text-black dark:text-white leading-snug">
                              {activeRemedy.levelsOfIntervention.community.title}
                            </h5>
                            <ul className="space-y-2 mt-3">
                              {activeRemedy.levelsOfIntervention.community.actions.map((act, idx) => (
                                <li key={idx} className="flex items-start gap-2 text-xs text-neutral-800 dark:text-neutral-200">
                                  <span className="w-4 h-4 rounded-full bg-black dark:bg-white text-white dark:text-black text-[10px] font-mono flex items-center justify-center shrink-0 mt-0.5">
                                    {idx + 1}
                                  </span>
                                  <span className="leading-snug">{act}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                          <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 text-[11px] text-neutral-600 dark:text-neutral-400">
                            <span className="text-black dark:text-white font-semibold uppercase text-[10px] tracking-wider block mb-0.5">Mechanism</span>
                            <p className="leading-snug">{activeRemedy.levelsOfIntervention.community.mechanism}</p>
                          </div>
                        </div>

                        {/* 3. Institutional Level */}
                        <div className="bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 flex flex-col justify-between space-y-3">
                          <div>
                            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-black dark:text-white mb-2">
                              <Building2 className="w-3.5 h-3.5 text-black dark:text-white" />
                              <span>3. Institutional Level</span>
                            </div>
                            <h5 className="text-xs font-bold text-black dark:text-white leading-snug">
                              {activeRemedy.levelsOfIntervention.institutional.title}
                            </h5>
                            <ul className="space-y-2 mt-3">
                              {activeRemedy.levelsOfIntervention.institutional.actions.map((act, idx) => (
                                <li key={idx} className="flex items-start gap-2 text-xs text-neutral-800 dark:text-neutral-200">
                                  <span className="w-4 h-4 rounded-full bg-black dark:bg-white text-white dark:text-black text-[10px] font-mono flex items-center justify-center shrink-0 mt-0.5">
                                    {idx + 1}
                                  </span>
                                  <span className="leading-snug">{act}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                          <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 text-[11px] text-neutral-600 dark:text-neutral-400">
                            <span className="text-black dark:text-white font-semibold uppercase text-[10px] tracking-wider block mb-0.5">Mechanism</span>
                            <p className="leading-snug">{activeRemedy.levelsOfIntervention.institutional.mechanism}</p>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* 4. Practical Action Steps */}
                  <div className="space-y-3 bg-neutral-50 dark:bg-neutral-950 p-4 rounded-xl border border-neutral-200 dark:border-neutral-800">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-black dark:text-white" /> 4. Practical Action Steps
                    </h4>
                    <ul className="space-y-2">
                      {(activeRemedy.actionSteps && activeRemedy.actionSteps.length > 0 ? activeRemedy.actionSteps : [
                        'Audit personal and collective exposure to the root cause.',
                        'Establish localized mutual responsibility or practice boundaries.',
                        'Evaluate results against concrete observable outcomes rather than abstract ideals.'
                      ]).map((step, idx) => (
                        <li key={idx} className="flex items-start gap-2 text-xs md:text-sm text-neutral-800 dark:text-neutral-200">
                          <span className="w-5 h-5 rounded-full bg-black dark:bg-white text-white dark:text-black font-mono text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                            {idx + 1}
                          </span>
                          <span>{step}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* 5. Limitations & Intellectual Honesty */}
                  <div className="space-y-2 bg-neutral-50 dark:bg-neutral-950 p-4 rounded-xl border border-neutral-200 dark:border-neutral-800">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-black dark:text-white" /> 5. Limitations & Trade-offs
                    </h4>
                    <p className="text-neutral-800 dark:text-neutral-200 text-xs md:text-sm leading-relaxed">
                      {activeRemedy.limitations || 'This proposal offers a principled guide rather than a guaranteed political fix. Implementation requires local adaptation and careful awareness of trade-offs.'}
                    </p>
                  </div>
                </div>
              )}

              {/* Takeaway Summary Box */}
              <div className="bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl p-4">
                <h4 className="text-xs font-semibold text-black dark:text-white uppercase tracking-wider mb-1 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-black dark:text-white" />
                  <span>Key Remedy Takeaway</span>
                </h4>
                <p className="text-neutral-800 dark:text-neutral-200 text-xs leading-relaxed">
                  {activeRemedy.keyTakeawaySummary}
                </p>
              </div>
            </div>
          ) : (
            <div className="text-center py-16 bg-neutral-50 dark:bg-neutral-950 rounded-xl border border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-400">
              Select a remedy to view its analysis and slide deck.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
