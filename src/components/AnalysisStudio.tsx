import React, { useState, useEffect } from 'react';
import { BookAnalysis, StudioTab, ExplanationLevel, EXPLANATION_LEVELS, ChapterSummary, TranslatedContent } from '../types/book';
import {
  BookOpen,
  ListOrdered,
  Users,
  MessageSquare,
  BookText,
  Clock,
  FileText,
  Download,
  Share2,
  Check,
  Search,
  Quote,
  Sparkles,
  ChevronRight,
  Layers,
  Loader2,
  Flame,
  RefreshCw,
  FileCheck,
  ScrollText,
  Target,
  BookMarked,
  Languages,
  Image as ImageIcon
} from 'lucide-react';
import { AudioDigestPlayer } from './AudioDigestPlayer';
import { AskWisdomChat } from './AskWisdomChat';
import { ExportModal } from './ExportModal';
import { ChapterPngExportModal } from './ChapterPngExportModal';
import { ExplanationLevelSelector } from './ExplanationLevelSelector';
import { ModernRemediesView } from './ModernRemediesView';
import { createLocalManuscriptAnalysis } from '../utils/localTextAnalyzer';
import { useLanguage } from '../context/LanguageContext';
import { getCachedUrduContent, getOrTranslateUrduContent, getSynchronousUrduContent, translateParagraphToUrdu } from '../utils/urduContentTranslator';

interface AnalysisStudioProps {
  book: BookAnalysis;
  onBackToLibrary?: () => void;
}

export const AnalysisStudio: React.FC<AnalysisStudioProps> = ({
  book
}) => {
  const { isUrdu, t, toggleLanguage } = useLanguage();
  const [currentBook, setCurrentBook] = useState<BookAnalysis>(book);
  const [urduData, setUrduData] = useState<TranslatedContent | null>(() => {
    return isUrdu ? getSynchronousUrduContent(book) : null;
  });
  const [isTranslatingContent, setIsTranslatingContent] = useState(false);

  useEffect(() => {
    if (book) {
      setCurrentBook(book);
      if (isUrdu) {
        setUrduData(getSynchronousUrduContent(book));
      }
    }
  }, [book, isUrdu]);

  useEffect(() => {
    if (isUrdu && currentBook) {
      const syncContent = getSynchronousUrduContent(currentBook);
      setUrduData(syncContent);

      setIsTranslatingContent(true);
      getOrTranslateUrduContent(currentBook)
        .then((res) => {
          if (res) {
            setUrduData(res);
          }
        })
        .catch((err) => {
          console.warn('Urdu translation notice:', err);
        })
        .finally(() => {
          setIsTranslatingContent(false);
        });
    }
  }, [isUrdu, currentBook.id]);
  const [isReanalyzing, setIsReanalyzing] = useState(false);
  const [activeTab, setActiveTab] = useState<StudioTab>('executive');
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isPngExportOpen, setIsPngExportOpen] = useState(false);
  const [exportChapterNum, setExportChapterNum] = useState<number>(1);
  const [copiedQuoteIndex, setCopiedQuoteIndex] = useState<number | null>(null);

  // Chapter tab state & multi-step iterative analysis state
  const [chapterSearch, setChapterSearch] = useState('');
  const [expandedChapter, setExpandedChapter] = useState<number | null>(1);
  const [deepeningChapterNum, setDeepeningChapterNum] = useState<number | null>(null);
  const [isDeepeningAll, setIsDeepeningAll] = useState(false);
  const [copiedChapterQuote, setCopiedChapterQuote] = useState<string | null>(null);

  // Reader tab state
  const [readerFontSize, setReaderFontSize] = useState<'sm' | 'base' | 'lg' | 'xl'>('base');
  const [readerBg, setReaderBg] = useState<'sand' | 'sepia' | 'light'>('sand');
  const [readerSearch, setReaderSearch] = useState('');

  const handleLevelChange = async (newLevel: ExplanationLevel) => {
    if (newLevel === (currentBook.explanationLevel || 2) || isReanalyzing) return;

    setIsReanalyzing(true);
    const textToAnalyze = currentBook.rawTextPreview || `${currentBook.title} by ${currentBook.author}. ${currentBook.executiveSummary.overview}`;

    try {
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: textToAnalyze,
          title: currentBook.title,
          author: currentBook.author,
          category: currentBook.category,
          explanationLevel: newLevel,
          customInstructions: currentBook.customInstructions
        })
      });

      if (response.ok) {
        const rawText = await response.text();
        let data: any = null;
        try {
          data = JSON.parse(rawText);
        } catch (e) {
          console.warn('Re-analysis parse notice');
        }
        if (data && data.executiveSummary) {
          setCurrentBook({ ...data, explanationLevel: newLevel, customInstructions: currentBook.customInstructions });
          setIsReanalyzing(false);
          return;
        }
      }
    } catch (e) {
      console.warn('Level re-analysis notice:', e);
    }

    // Local fallback re-synthesis
    const localAnalysis = createLocalManuscriptAnalysis(
      textToAnalyze,
      currentBook.title,
      currentBook.author,
      currentBook.category,
      newLevel,
      currentBook.customInstructions
    );
    setCurrentBook({
      ...currentBook,
      ...localAnalysis,
      explanationLevel: newLevel
    });
    setIsReanalyzing(false);
  };

  const copyToClipboard = (text: string, index: number) => {
    navigator.clipboard.writeText(text);
    setCopiedQuoteIndex(index);
    setTimeout(() => setCopiedQuoteIndex(null), 2000);
  };

  const copyChapterQuote = (quote: string) => {
    navigator.clipboard.writeText(quote);
    setCopiedChapterQuote(quote);
    setTimeout(() => setCopiedChapterQuote(null), 2000);
  };

  const handleDeepenChapter = async (chapterNumber: number) => {
    const targetCh = currentBook.chapters.find(c => c.number === chapterNumber);
    if (!targetCh || deepeningChapterNum !== null) return;

    setDeepeningChapterNum(chapterNumber);
    try {
      const response = await fetch('/api/deepen-chapter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          manuscriptText: currentBook.rawTextPreview || '',
          bookTitle: currentBook.title,
          author: currentBook.author,
          chapterNumber,
          chapterTitle: targetCh.title,
          currentChapter: targetCh,
          explanationLevel: currentBook.explanationLevel || 2,
          customInstructions: currentBook.customInstructions
        })
      });

      if (response.ok) {
        const rawText = await response.text();
        let deepenedData: ChapterSummary | null = null;
        try {
          deepenedData = rawText ? JSON.parse(rawText) : null;
        } catch {
          deepenedData = null;
        }
        if (!deepenedData) return;
        const updatedChapters = currentBook.chapters.map(c => 
          c.number === chapterNumber ? { ...c, ...deepenedData } : c
        );
        const updatedBook = { ...currentBook, chapters: updatedChapters };
        setCurrentBook(updatedBook);

        try {
          const saved = localStorage.getItem('wisdom_reader_books');
          if (saved) {
            const parsed = JSON.parse(saved);
            const newSaved = parsed.map((b: any) => b.id === updatedBook.id ? updatedBook : b);
            localStorage.setItem('wisdom_reader_books', JSON.stringify(newSaved));
          }
        } catch (e) {
          // ignore
        }
      }
    } catch (err) {
      console.error('Failed to deepen chapter:', err);
    } finally {
      setDeepeningChapterNum(null);
    }
  };

  const handleDeepenAllChapters = async () => {
    if (isDeepeningAll || deepeningChapterNum !== null) return;
    setIsDeepeningAll(true);
    try {
      for (const ch of currentBook.chapters) {
        await handleDeepenChapter(ch.number);
      }
    } finally {
      setIsDeepeningAll(false);
    }
  };

  const filteredChapters = currentBook.chapters.filter(ch =>
    ch.title.toLowerCase().includes(chapterSearch.toLowerCase()) ||
    ch.summary.toLowerCase().includes(chapterSearch.toLowerCase()) ||
    ch.number.toString().includes(chapterSearch)
  );

  const activeLevelConfig = EXPLANATION_LEVELS.find(l => l.level === (currentBook.explanationLevel || 2));

  return (
    <div className={`max-w-7xl mx-auto px-3 sm:px-4 md:px-8 py-4 sm:py-6 space-y-5 sm:space-y-6 ${isUrdu ? 'font-urdu' : ''}`}>
      
      {/* Studio Header Bar */}
      <div className="border-b border-neutral-200 pb-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        
        <div className="space-y-1 w-full md:w-auto">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="font-bold tracking-tight text-xl sm:text-2xl md:text-3xl text-black">
              {currentBook.title}
            </h1>
            {(currentBook.isCombinedAnalysis || (currentBook.sourceDocuments && currentBook.sourceDocuments.length > 1)) && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-neutral-100 text-black border border-neutral-300">
                <Layers className="w-3.5 h-3.5" />
                {t.combinedBadge} ({currentBook.sourceDocuments?.length || 2} {t.docsLabel})
              </span>
            )}
          </div>

          {(currentBook.isCombinedAnalysis || (currentBook.sourceDocuments && currentBook.sourceDocuments.length > 1)) && currentBook.sourceDocuments && (
            <div className="flex flex-wrap items-center gap-2 pt-1 pb-1">
              <span className="text-[11px] font-semibold text-neutral-500 uppercase tracking-wider">
                {t.contributingTexts}:
              </span>
              {currentBook.sourceDocuments.map((s, idx) => (
                <div
                  key={idx}
                  className="inline-flex items-center gap-1.5 text-xs bg-neutral-50 border border-neutral-300 px-2.5 py-1 rounded-lg text-black"
                  title={`${s.fileName || s.title} · ${s.wordCount.toLocaleString()} words`}
                >
                  <span className="w-4 h-4 rounded-full bg-black text-white text-[10px] font-bold flex items-center justify-center">
                    {idx + 1}
                  </span>
                  <span className="font-medium truncate max-w-[180px]">{s.title}</span>
                  <span className="text-[10px] text-neutral-500">({(s.wordCount / 1000).toFixed(1)}k {t.wordsLabel})</span>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-xs text-neutral-600">
            <span>by <strong className="text-black font-semibold">{currentBook.author}</strong></span>
            <span>·</span>
            <span className="text-black font-medium">{currentBook.category}</span>
            <span>·</span>
            <span>{(currentBook.wordCount / 1000).toFixed(0)}k {t.wordsLabel}</span>
            <span>·</span>
            <span className="flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              {currentBook.estimatedReadTime} {t.minStudy}
            </span>
          </div>
        </div>

        {/* Action Controls */}
        <div className="w-full sm:w-auto grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
          <button
            onClick={() => {
              setExportChapterNum(1);
              setIsPngExportOpen(true);
            }}
            className="min-h-[40px] px-3 sm:px-3.5 py-2 text-xs font-semibold text-white bg-black hover:bg-neutral-800 border border-black rounded-xl transition-all flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer"
            title="Extract chapter breakdowns into high quality 3:4 PNG image cards"
          >
            <ImageIcon className="w-4 h-4 text-white shrink-0" />
            <span className="truncate">Export PNG</span>
          </button>

          <button
            onClick={() => setIsExportOpen(true)}
            className="min-h-[40px] px-3 sm:px-3.5 py-2 text-xs font-medium text-black bg-white hover:bg-neutral-100 border border-neutral-300 rounded-xl transition-colors flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4 text-black shrink-0" />
            <span>{t.btnExport}</span>
          </button>
        </div>

      </div>

      {/* Explanation Level Control Bar */}
      <div className="bg-white border border-neutral-200 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3 sm:gap-4 border-b border-neutral-200 pb-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-black text-white shrink-0">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-bold text-base text-black">
                  Explanation Depth Control
                </h3>
                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-black text-white">
                  {activeLevelConfig?.badgeLabel}
                </span>
              </div>
              <p className="text-xs text-neutral-600 mt-0.5">
                {activeLevelConfig?.description}
              </p>
            </div>
          </div>
        </div>

        <ExplanationLevelSelector
          selectedLevel={currentBook.explanationLevel || 2}
          onChange={handleLevelChange}
          disabled={isReanalyzing}
        />
      </div>

      {/* Re-analysis Loading Overlay */}
      {isReanalyzing && (
        <div className="bg-neutral-50 border border-neutral-300 rounded-xl p-6 text-center flex flex-col items-center justify-center space-y-3">
          <div className="p-3 rounded-full bg-neutral-200 text-black">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
          <div>
            <h4 className="font-bold text-base text-black">
              Re-Synthesizing Manuscript at {activeLevelConfig?.name}...
            </h4>
            <p className="text-xs text-neutral-600 mt-1">
              Recalibrating chapter depths, key takeaways, and textual context...
            </p>
          </div>
        </div>
      )}

      {/* Tab Navigation */}
      <div className="flex items-center gap-1.5 sm:gap-2 p-1.5 bg-neutral-100 border border-neutral-200 rounded-xl overflow-x-auto scrollbar-none touch-pan-x">
        
        <button
          onClick={() => setActiveTab('executive')}
          className={`min-h-[40px] flex items-center gap-2 px-3.5 sm:px-4 py-2 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
            activeTab === 'executive'
              ? 'bg-black text-white font-semibold'
              : 'text-neutral-600 hover:text-black hover:bg-neutral-200'
          }`}
        >
          <BookOpen className="w-4 h-4" />
          <span>{t.tabExecutive}</span>
        </button>

        <button
          onClick={() => setActiveTab('remedies')}
          className={`min-h-[40px] flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
            activeTab === 'remedies'
              ? 'bg-black text-white font-semibold'
              : 'text-neutral-600 hover:text-black hover:bg-neutral-200'
          }`}
        >
          <Flame className="w-4 h-4" />
          <span>{t.tabRemedies}</span>
          {currentBook.modernRemedies && currentBook.modernRemedies.length > 0 && (
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
              activeTab === 'remedies' ? 'bg-white text-black' : 'bg-neutral-200 text-black'
            }`}>
              {currentBook.modernRemedies.length}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('chapters')}
          className={`min-h-[40px] flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
            activeTab === 'chapters'
              ? 'bg-black text-white font-semibold'
              : 'text-neutral-600 hover:text-black hover:bg-neutral-200'
          }`}
        >
          <ListOrdered className="w-4 h-4" />
          <span>{t.tabChapters} ({currentBook.chapters.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('entities')}
          className={`min-h-[40px] flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
            activeTab === 'entities'
              ? 'bg-black text-white font-semibold'
              : 'text-neutral-600 hover:text-black hover:bg-neutral-200'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>{t.tabEntities} ({currentBook.charactersOrEntities.length})</span>
        </button>

        {(currentBook.isCombinedAnalysis || (currentBook.sourceDocuments && currentBook.sourceDocuments.length > 1) || currentBook.comparativeSynthesis) && (
          <button
            onClick={() => setActiveTab('comparative')}
            className={`min-h-[40px] flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'comparative'
                ? 'bg-black text-white font-semibold'
                : 'text-neutral-600 hover:text-black hover:bg-neutral-200'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>{t.tabComparative}</span>
          </button>
        )}

        <button
          onClick={() => setActiveTab('chat')}
          className={`min-h-[40px] flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
            activeTab === 'chat'
              ? 'bg-black text-white font-semibold'
              : 'text-neutral-600 hover:text-black hover:bg-neutral-200'
          }`}
        >
          <MessageSquare className="w-4 h-4" />
          <span>{t.tabChat}</span>
        </button>

        <button
          onClick={() => setActiveTab('reader')}
          className={`min-h-[40px] flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
            activeTab === 'reader'
              ? 'bg-black text-white font-semibold'
              : 'text-neutral-600 hover:text-black hover:bg-neutral-200'
          }`}
        >
          <BookText className="w-4 h-4" />
          <span>{t.tabReader}</span>
        </button>

      </div>

      {/* Tab: Modern Remedies */}
      {activeTab === 'remedies' && (
        <ModernRemediesView
          book={currentBook}
          onUpdateBook={setCurrentBook}
        />
      )}

      {/* Tab 1: Executive Overview */}
      {activeTab === 'executive' && (() => {
        const currentUrdu = isUrdu ? (urduData || getSynchronousUrduContent(currentBook)) : null;

        const displayThesis = isUrdu
          ? (currentUrdu?.executiveSummary?.thesis || translateParagraphToUrdu(currentBook.executiveSummary.thesis))
          : currentBook.executiveSummary.thesis;

        const displayOverview = isUrdu
          ? (currentUrdu?.executiveSummary?.overview || translateParagraphToUrdu(currentBook.executiveSummary.overview))
          : currentBook.executiveSummary.overview;

        const displayTakeaways = isUrdu
          ? (currentUrdu?.executiveSummary?.keyTakeaways && currentUrdu.executiveSummary.keyTakeaways.length > 0
              ? currentUrdu.executiveSummary.keyTakeaways
              : currentBook.executiveSummary.keyTakeaways.map(k => translateParagraphToUrdu(k)))
          : currentBook.executiveSummary.keyTakeaways;

        const displayQuotes = isUrdu
          ? (currentUrdu?.executiveSummary?.famousQuotes && currentUrdu.executiveSummary.famousQuotes.length > 0
              ? currentUrdu.executiveSummary.famousQuotes
              : currentBook.executiveSummary.famousQuotes.map(q => ({
                  quote: translateParagraphToUrdu(q.quote),
                  context: translateParagraphToUrdu(q.context)
                })))
          : currentBook.executiveSummary.famousQuotes;

        return (
          <div className="space-y-6">
            
            {/* Status alert when translating content */}
            {isUrdu && (
              <div className="bg-neutral-50 border border-neutral-300 rounded-xl p-3 px-4 flex items-center justify-between gap-3 text-xs text-black">
                <div className="flex items-center gap-2">
                  <Languages className="w-4 h-4 text-black shrink-0" />
                  <span className="font-semibold">Urdu Content Mode Active (اردو ترجمہ):</span>
                  <span className="text-neutral-600">
                    {isTranslatingContent
                      ? 'Translating book content into scholarly Urdu...'
                      : 'Book exposition, thesis, chapters, and remedies are translated to Urdu. App navigation and interface remain in English.'}
                  </span>
                </div>
                {isTranslatingContent && (
                  <div className="flex items-center gap-1.5 text-xs text-black">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Translating...</span>
                  </div>
                )}
              </div>
            )}

            {/* User Custom Directives Callout (If Provided) */}
            {currentBook.customInstructions && (
              <div className="bg-neutral-50 border border-neutral-200 rounded-xl p-4 flex items-start gap-3">
                <Target className="w-5 h-5 text-black shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <h4 className="font-bold text-xs uppercase tracking-wider text-neutral-600">
                    {isUrdu ? 'مخصوص ہدایت نامہ و فوکس' : 'User Focus Directives & Specific Topics'}
                  </h4>
                  <p className="text-xs text-black">
                    "{currentBook.customInstructions}"
                  </p>
                </div>
              </div>
            )}

            {/* Core Thesis Hero Card */}
            <section className="bg-neutral-50 border border-neutral-200 rounded-2xl p-4 sm:p-6 md:p-8 space-y-3 sm:space-y-4">
              <blockquote
                dir={isUrdu ? 'rtl' : 'ltr'}
                className={`font-semibold text-lg sm:text-xl md:text-2xl text-black leading-relaxed ${
                  isUrdu
                    ? 'font-urdu leading-loose text-right'
                    : 'text-left tracking-tight'
                }`}
              >
                "{displayThesis}"
              </blockquote>
            </section>

            {/* Audio Digest Player */}
            <AudioDigestPlayer
              summaryText={displayOverview}
              bookTitle={currentBook.title}
            />

            {/* Overview & Audience Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 sm:gap-6">
              
              {/* Overview Prose */}
              <div className="lg:col-span-2 bg-white border border-neutral-200 rounded-2xl p-4 sm:p-6 md:p-8 space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-neutral-200">
                  <h3 className="font-bold text-lg text-black">
                    Executive Scholarly Exposition
                  </h3>
                </div>
                <p
                  dir={isUrdu ? 'rtl' : 'ltr'}
                  className={`leading-relaxed whitespace-pre-line max-w-3xl ${
                    isUrdu
                      ? 'font-urdu text-base md:text-lg leading-loose text-black text-right'
                      : 'text-sm md:text-base text-neutral-800 text-left'
                  }`}
                >
                  {displayOverview}
                </p>
              </div>

              {/* Target Audience & Tone Sidebar */}
              <div className="space-y-6">
                <div className="bg-neutral-50 border border-neutral-200 rounded-2xl p-6 space-y-3">
                  <h4 className="font-bold text-base text-black">
                    Target Audience
                  </h4>
                  <p className="text-xs text-neutral-700 leading-relaxed">
                    {currentBook.executiveSummary.targetAudience}
                  </p>
                </div>

                <div className="bg-neutral-50 border border-neutral-200 rounded-2xl p-6 space-y-3">
                  <h4 className="font-bold text-base text-black">
                    Tone & Stylistic Architecture
                  </h4>
                  <p className="text-xs text-neutral-700 leading-relaxed">
                    {currentBook.executiveSummary.toneAndStyle}
                  </p>
                </div>
              </div>

            </div>

            {/* Key Takeaways Grid */}
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-xl text-black">
                  High-Impact Key Takeaways
                </h3>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {displayTakeaways.map((takeaway, idx) => (
                  <div
                    key={idx}
                    className="bg-white border border-neutral-200 rounded-xl p-5 flex items-start gap-4"
                  >
                    <span className="w-8 h-8 rounded-lg bg-black text-white font-bold text-sm flex items-center justify-center shrink-0">
                      0{idx + 1}
                    </span>
                    <p
                      dir={isUrdu ? 'rtl' : 'ltr'}
                      className={`leading-relaxed flex-1 ${
                        isUrdu
                          ? 'font-urdu text-sm md:text-base leading-loose text-black text-right'
                          : 'text-xs md:text-sm text-neutral-900 text-left'
                      }`}
                    >
                      {takeaway}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* Famous Quotes Section */}
            {displayQuotes?.length > 0 && (
              <section className="space-y-4">
                <h3 className="font-bold text-xl text-black">
                  Direct Verbatim Textual Citations
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {displayQuotes.map((q, idx) => (
                    <div
                      key={idx}
                      className="bg-neutral-50 border border-neutral-200 rounded-xl p-5 flex flex-col justify-between space-y-3 relative group"
                    >
                      <Quote className="w-6 h-6 text-neutral-300 absolute top-4 right-4" />
                      <p
                        dir={isUrdu ? 'rtl' : 'ltr'}
                        className={`leading-relaxed pr-6 ${
                          isUrdu
                            ? 'font-urdu text-sm text-black text-right leading-loose'
                            : 'text-xs md:text-sm text-black text-left'
                        }`}
                      >
                        "{q.quote}"
                      </p>
                      <div className="flex items-center justify-between text-[11px] text-neutral-500 pt-2 border-t border-neutral-200">
                        <span>{q.context}</span>
                        <button
                          onClick={() => copyToClipboard(q.quote, idx)}
                          className="p-1 hover:text-black transition-colors"
                          title="Copy Quote"
                        >
                          {copiedQuoteIndex === idx ? (
                            <Check className="w-3.5 h-3.5 text-black" />
                          ) : (
                            <Share2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

          </div>
        );
      })()}

      {/* Tab 2: Chapter Breakdowns */}
      {activeTab === 'chapters' && (
        <div className="space-y-6">
          
          {/* Search & Actions Header */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 bg-neutral-50 p-4 rounded-xl border border-neutral-200">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={chapterSearch}
                onChange={e => setChapterSearch(e.target.value)}
                placeholder={t.searchChaptersPlaceholder}
                className="w-full bg-white border border-neutral-300 rounded-lg pl-9 pr-3 py-2 text-xs text-black focus:outline-none focus:border-black"
              />
            </div>
            <div className="flex items-center gap-2 justify-between sm:justify-end">
              <span className="text-xs text-neutral-500 hidden md:block">
                Showing {filteredChapters.length} of {currentBook.chapters.length} chapters
              </span>

              <button
                onClick={() => {
                  setExportChapterNum(1);
                  setIsPngExportOpen(true);
                }}
                className="px-3 py-2 bg-white hover:bg-neutral-100 text-black border border-neutral-300 text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
                title="Export chapter breakdowns as high-quality 3:4 PNG image cards"
              >
                <ImageIcon className="w-3.5 h-3.5 text-black" />
                <span className="hidden sm:inline">Export 3:4 PNG Cards</span>
                <span className="sm:hidden">3:4 PNG</span>
              </button>

              <button
                onClick={handleDeepenAllChapters}
                disabled={isDeepeningAll || deepeningChapterNum !== null}
                className="px-3.5 py-2 bg-black hover:bg-neutral-800 disabled:opacity-50 text-white text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
                title="Run multi-step iterative analysis across all chapters to maximize granularity"
              >
                {isDeepeningAll ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                    <span>Iterating All...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5 text-white" />
                    <span>{t.deepenAll}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Multi-Step Iterative Analysis Note */}
          <div className="border-b border-neutral-200 pb-3 flex flex-col md:flex-row md:items-center justify-between gap-1.5 text-xs text-neutral-600">
            <p>
              <span className="font-semibold text-black">Iterative Analysis: </span>
              Close Reading · Premise Deconstruction · 3–5 Paragraph Synthesis · Citations
            </p>
            <span className="text-[11px] text-neutral-500 font-medium shrink-0">
              Granular Exegesis
            </span>
          </div>

          {/* Chapter Accordion List */}
          <div className="space-y-4">
            {filteredChapters.map(ch => {
              const isExpanded = expandedChapter === ch.number;
              const currentUrdu = isUrdu ? (urduData || getSynchronousUrduContent(currentBook)) : null;
              const chUrdu = currentUrdu?.chapters?.find(c => c.number === ch.number);
              const chTitle = isUrdu ? (chUrdu?.title || translateParagraphToUrdu(ch.title)) : ch.title;
              const rawSummary = isUrdu ? (chUrdu?.summary || translateParagraphToUrdu(ch.summary)) : ch.summary;
              const summaryParagraphs = rawSummary ? rawSummary.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean) : [];
              const paragraphLabels = [
                '1. Foundational Setting & Primary Thesis',
                '2. Core Analytical Premises & Mechanisms',
                '3. Dialectical Counter-Arguments & Qualifications',
                '4. Ethical & Philosophical Ramifications',
                '5. Practical Synthesis & Roadmap'
              ];

              return (
                <div
                  key={ch.number}
                  className="bg-white border border-neutral-200 rounded-2xl overflow-hidden transition-all"
                >
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => setExpandedChapter(isExpanded ? null : ch.number)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setExpandedChapter(isExpanded ? null : ch.number);
                      }
                    }}
                    className="w-full p-4 sm:p-5 md:p-6 text-left flex items-start sm:items-center justify-between gap-2.5 sm:gap-4 hover:bg-neutral-50 transition-colors cursor-pointer select-none"
                  >
                    <div className="flex items-start sm:items-center gap-3 sm:gap-4 flex-1 min-w-0">
                      <span className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-black text-white font-bold text-xs sm:text-sm flex items-center justify-center shrink-0">
                        {ch.number}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                          <h3 className="font-bold text-sm sm:text-base md:text-lg text-black line-clamp-2 sm:truncate">
                            Chapter {ch.number}: <span className={isUrdu ? 'font-urdu' : ''}>{chTitle}</span>
                          </h3>
                          <span className="text-[10px] font-semibold text-neutral-700 bg-neutral-100 border border-neutral-200 px-2 py-0.5 rounded shrink-0">
                            {summaryParagraphs.length} Paragraphs
                          </span>
                          {ch.keyQuotes?.length > 0 && (
                            <span className="hidden xs:inline-block text-[10px] font-semibold text-black bg-neutral-100 border border-neutral-300 px-2 py-0.5 rounded shrink-0">
                              {ch.keyQuotes.length} Citations
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] sm:text-xs text-neutral-500 mt-0.5">
                          Est. {ch.readTimeMinutes} min study
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setExportChapterNum(ch.number);
                          setIsPngExportOpen(true);
                        }}
                        className="min-h-[34px] px-2 sm:px-2.5 py-1 text-xs font-medium bg-black hover:bg-neutral-800 text-white rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
                        title="Extract Chapter as 3:4 High Quality PNG Image"
                      >
                        <ImageIcon className="w-3.5 h-3.5 text-white" />
                        <span className="hidden sm:inline text-[11px]">3:4 PNG</span>
                      </button>

                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeepenChapter(ch.number);
                        }}
                        disabled={deepeningChapterNum === ch.number}
                        className="min-h-[34px] px-2 sm:px-2.5 py-1 text-xs font-medium bg-white hover:bg-neutral-100 disabled:opacity-50 text-black border border-neutral-300 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
                        title="Execute multi-step iterative analysis on this chapter"
                      >
                        {deepeningChapterNum === ch.number ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-black" />
                            <span className="hidden sm:inline text-[11px]">{t.iterating}</span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-3.5 h-3.5 text-black" />
                            <span className="hidden sm:inline text-[11px]">{t.deepenSection}</span>
                          </>
                        )}
                      </button>

                      <ChevronRight
                        className={`w-5 h-5 text-black transition-transform duration-200 shrink-0 ${
                          isExpanded ? 'rotate-90' : ''
                        }`}
                      />
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="p-4 sm:p-6 md:p-8 pt-0 border-t border-neutral-200 bg-neutral-50/60 space-y-5 sm:space-y-6">
                      
                      {/* Multi-Step Iterative Analysis Pipeline Card */}
                      {ch.sectionAnalysisSteps && (
                        <div className="bg-neutral-100 border border-neutral-200 rounded-xl p-4 space-y-3 mt-4">
                          <div className="flex items-center justify-between text-xs font-semibold text-black uppercase tracking-wider">
                            <span className="flex items-center gap-1.5">
                              <Target className="w-3.5 h-3.5" /> {t.multiStepPipeline}
                            </span>
                            <span className="text-[11px] text-neutral-600 font-normal normal-case">
                              Pre-output analytical progression
                            </span>
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            <div className="bg-white border border-neutral-200 rounded-lg p-3 space-y-1">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-600 block">{t.step1Label}</span>
                              <p className="text-xs text-neutral-800 leading-snug">
                                {ch.sectionAnalysisSteps.step1CloseReading}
                              </p>
                            </div>
                            <div className="bg-white border border-neutral-200 rounded-lg p-3 space-y-1">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-600 block">{t.step2Label}</span>
                              <p className="text-xs text-neutral-800 leading-snug">
                                {ch.sectionAnalysisSteps.step2PremiseDeconstruction}
                              </p>
                            </div>
                            <div className="bg-white border border-neutral-200 rounded-lg p-3 space-y-1">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-600 block">{t.step3Label}</span>
                              <p className="text-xs text-neutral-800 leading-snug">
                                {ch.sectionAnalysisSteps.step3Synthesis}
                              </p>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* 3-5 Paragraph Comprehensive Summary */}
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-semibold text-black uppercase tracking-wider flex items-center gap-1.5">
                            <ScrollText className="w-3.5 h-3.5" />
                            <span>Granular Chapter Exposition ({summaryParagraphs.length} Paragraphs)</span>
                          </h4>
                          <span className="text-[11px] text-neutral-500">
                            3-5 Paragraph Analytical Synthesis
                          </span>
                        </div>

                        <div className="space-y-3">
                          {summaryParagraphs.map((para, pIdx) => (
                            <div
                              key={pIdx}
                              className="bg-white border border-neutral-200 rounded-xl p-4 md:p-5 space-y-2 transition-colors"
                            >
                              <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 block">
                                {paragraphLabels[pIdx] || `Paragraph ${pIdx + 1} · Detailed Exposition`}
                              </span>
                              <p
                                dir={isUrdu ? 'rtl' : 'ltr'}
                                className={`leading-relaxed ${
                                  isUrdu
                                    ? 'font-urdu text-base leading-loose text-black text-right'
                                    : 'text-sm md:text-base text-black text-left'
                                }`}
                              >
                                {para}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Direct Verbatim Textual Citations from User-Provided Book Text */}
                      {ch.keyQuotes?.length > 0 && (
                        <div className="space-y-3 pt-3 border-t border-neutral-200">
                          <div className="flex items-center justify-between">
                            <h4 className="text-xs font-semibold text-black uppercase tracking-wider flex items-center gap-1.5">
                              <Quote className="w-3.5 h-3.5" />
                              <span>{t.directSourceCitations} ({ch.keyQuotes.length})</span>
                            </h4>
                            <span className="text-[11px] text-neutral-500">
                              Extracted verbatim from provided manuscript
                            </span>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            {ch.keyQuotes.map((q, qIdx) => (
                              <div
                                key={qIdx}
                                className="bg-white border border-neutral-200 rounded-xl p-4 flex flex-col justify-between space-y-2.5 relative group hover:border-black transition-colors"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <span className="text-[10px] font-bold text-black uppercase tracking-wider bg-neutral-100 px-2 py-0.5 rounded">
                                    Citation {qIdx + 1}
                                  </span>
                                  <button
                                    onClick={() => copyChapterQuote(q)}
                                    className="p-1 hover:text-black text-neutral-500 transition-colors"
                                    title="Copy verbatim citation"
                                  >
                                    {copiedChapterQuote === q ? (
                                      <Check className="w-3.5 h-3.5 text-black" />
                                    ) : (
                                      <Share2 className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </div>
                                <blockquote className="text-xs md:text-sm text-black leading-relaxed">
                                  "{q.replace(/^["']|["']$/g, '')}"
                                </blockquote>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Detailed Scholarly Analysis */}
                      {ch.detailedAnalysis && (
                        <div className="space-y-2 bg-white border border-neutral-200 rounded-xl p-4">
                          <h4 className="text-xs font-semibold text-neutral-600 uppercase tracking-wider">
                            Detailed Scholarly Commentary & Logical Architecture
                          </h4>
                          <p className="text-xs md:text-sm text-black leading-relaxed whitespace-pre-line">
                            {ch.detailedAnalysis}
                          </p>
                        </div>
                      )}

                      {/* Historical Context */}
                      {ch.historicalContext && (
                        <div className="space-y-2 bg-white border border-neutral-200 rounded-xl p-4">
                          <h4 className="text-xs font-semibold text-neutral-600 uppercase tracking-wider">
                            Historical & Philosophical Context
                          </h4>
                          <p className="text-xs text-neutral-700 leading-relaxed">
                            {ch.historicalContext}
                          </p>
                        </div>
                      )}

                      {/* Key Events / Arguments */}
                      {ch.keyEvents?.length > 0 && (
                        <div className="space-y-2">
                          <h4 className="text-xs font-semibold text-neutral-600 uppercase tracking-wider">
                            Key Arguments & Critical Events ({ch.keyEvents.length})
                          </h4>
                          <ul className="space-y-2">
                            {ch.keyEvents.map((ev, idx) => (
                              <li key={idx} className="flex items-start gap-2 text-xs text-black">
                                <span className="text-black font-bold mt-0.5">•</span>
                                <span>{ev}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                    </div>
                  )}
                </div>
              );
            })}
          </div>

        </div>
      )}

      {/* Tab 3: Concepts & Scholars */}
      {activeTab === 'entities' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {currentBook.charactersOrEntities.map((item, idx) => (
              <div
                key={idx}
                className="bg-white border border-neutral-200 rounded-2xl p-6 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-bold text-lg text-black">
                      {item.name}
                    </h3>
                    <span className="inline-block px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-neutral-700 bg-neutral-100 border border-neutral-200 rounded mt-1">
                      {item.role}
                    </span>
                  </div>
                </div>

                <p className="text-xs md:text-sm text-neutral-800 leading-relaxed">
                  {item.description}
                </p>

                {item.keyQuotesOrPassages?.length > 0 && (
                  <div className="bg-neutral-50 border border-neutral-200 rounded-xl p-3.5 space-y-1">
                    <span className="text-[10px] font-semibold text-neutral-600 uppercase">
                      Passage Reference
                    </span>
                    <p className="text-xs text-black">
                      "{item.keyQuotesOrPassages[0]}"
                    </p>
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Themes Section */}
          {currentBook.themes?.length > 0 && (
            <div className="pt-6 border-t border-neutral-200 space-y-4">
              <h3 className="font-bold text-xl text-black">
                Central Themes & Spiritual Motifs
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {currentBook.themes.map((t, idx) => (
                  <div
                    key={idx}
                    className="bg-neutral-50 border border-neutral-200 rounded-2xl p-6 space-y-3"
                  >
                    <h4 className="font-bold text-base text-black">
                      {t.title}
                    </h4>
                    <p className="text-xs text-neutral-700 leading-relaxed">
                      {t.explanation}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab: Cross-Document Comparative Matrix & Synthesis */}
      {activeTab === 'comparative' && (
        <div className="space-y-6 animate-fade-in">
          
          {/* Comparative Synthesis Banner */}
          <div className="bg-black text-white rounded-2xl p-4 sm:p-6 md:p-8 border border-black space-y-3 relative overflow-hidden">
            <div className="relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-md bg-neutral-900 border border-neutral-700 text-[11px] text-neutral-200">
                  <Layers className="w-3.5 h-3.5" />
                  <span>{t.comparativeBannerTag}</span>
                </div>
                <h3 className="font-bold text-xl sm:text-2xl text-white">
                  {t.comparativeBannerTitle}: {currentBook.title}
                </h3>
                <p className="text-xs md:text-sm text-neutral-300 max-w-3xl leading-relaxed">
                  {t.comparativeBannerDesc}
                </p>
              </div>

              {/* Document Pills */}
              {currentBook.sourceDocuments && (
                <div className="flex flex-col gap-1.5 w-full md:w-auto md:shrink-0 bg-neutral-900 border border-neutral-700 p-3 rounded-xl">
                  <span className="text-[10px] uppercase font-bold text-neutral-300 tracking-wider">
                    {t.contributingTexts} ({currentBook.sourceDocuments.length})
                  </span>
                  <div className="flex flex-wrap gap-1 max-w-xs">
                    {currentBook.sourceDocuments.map((s, idx) => (
                      <span
                        key={idx}
                        className="text-[10px] bg-black text-neutral-200 px-2 py-0.5 rounded border border-neutral-700"
                      >
                        {s.title} ({(s.wordCount / 1000).toFixed(0)}k {t.wordsLabel})
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 1. Cross-Document Comparative Matrix */}
          <div className="bg-white border border-neutral-200 rounded-2xl p-4 sm:p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-neutral-200 pb-3">
              <div>
                <h4 className="font-bold text-lg text-black flex items-center gap-2">
                  <Target className="w-4 h-4 text-black" />
                  <span>{t.thematicComparisonMatrix}</span>
                </h4>
                <p className="text-xs text-neutral-600 mt-0.5">
                  {t.thematicComparisonDesc}
                </p>
              </div>
            </div>

            <div className="space-y-4">
              {(currentBook.comparativeSynthesis?.crossDocumentMatrix || [
                {
                  topic: isUrdu ? 'علم کا بنیادی فلسفیانہ مقدمہ' : 'Foundational Premise of Knowledge',
                  docPositions: (currentBook.sourceDocuments || [{ title: 'Text 1' }, { title: 'Text 2' }]).map((d, i) => ({
                    docTitle: d.title,
                    position: i % 2 === 0
                      ? (isUrdu ? 'روحانی پاکیزگی اور تزکیۂ نفس حقیقی ادراک و فہم کی ناگزیر شرط ہے۔' : 'Character cultivation and spiritual purification are the prerequisites for authentic comprehension.')
                      : (isUrdu ? 'تاریخ اور انسانی معاشرت کا تجرباتی مشاہدہ اجتماعی قوانین کو عیاں کرتا ہے۔' : 'Empirical observation of history and civilization reveals the natural laws of human association.')
                  })),
                  consensusOrDivergence: 'Complementary' as const,
                  synthesisNote: isUrdu ? 'اخلاق کے بغیر علم اخلاقی زوال پیدا کرتا ہے، جبکہ عملی تفہیم کے بغیر اخلاق غیر مؤثر ثابت ہوتا ہے۔' : 'Knowledge without virtue produces moral decay, while virtue without practical understanding produces ineffective action.'
                },
                {
                  topic: isUrdu ? 'اصلاح کا دائرہ کار اور عمل' : 'Locus of Reform & Agency',
                  docPositions: (currentBook.sourceDocuments || [{ title: 'Text 1' }, { title: 'Text 2' }]).map((d, i) => ({
                    docTitle: d.title,
                    position: i === 0
                      ? (isUrdu ? 'باطنی اصلاح سے آغاز: ضبط نفس اور خواہشات پر قابو۔' : 'Begins internally: personal vigilance, restraint of appetites, and conscious habituation.')
                      : (isUrdu ? 'اجتماعی سطح پر نفاذ: باہمی یکجہتی اور عادلانہ ادارہ جاتی نظام۔' : 'Operates communally: solidarity, mutual accountability, and protective institutional design.')
                  })),
                  consensusOrDivergence: 'Consensus' as const,
                  synthesisNote: isUrdu ? 'نہ صرف باطنی تزکیہ کافی ہے اور نہ محض ظاہری ادارے؛ دونوں ایک دوسرے کے معاون تمدنی ستون ہیں۔' : 'Neither internal discipline nor external institutions suffice alone; they form an interlocking civilizational pillar.'
                }
              ]).map((row, rIdx) => {
                const badgeLabel = 
                  row.consensusOrDivergence === 'Consensus'
                    ? 'Consensus'
                    : row.consensusOrDivergence === 'Divergence'
                    ? 'Divergence'
                    : 'Complementary';

                const badgeColor = 
                  row.consensusOrDivergence === 'Consensus'
                    ? 'bg-black text-white border-black'
                    : row.consensusOrDivergence === 'Divergence'
                    ? 'bg-white text-black border-black'
                    : 'bg-neutral-100 text-black border-neutral-300';

                return (
                  <div
                    key={rIdx}
                    className="bg-neutral-50 border border-neutral-200 rounded-xl p-5 space-y-4"
                  >
                    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                      <h5 className={`font-bold text-base text-black ${isUrdu ? 'font-urdu' : ''}`}>
                        {row.topic}
                      </h5>
                      <span className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${badgeColor}`}>
                        {badgeLabel}
                      </span>
                    </div>

                    {/* Positions Grid */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {row.docPositions?.map((dp, pIdx) => (
                        <div
                          key={pIdx}
                          className="bg-white border border-neutral-200 rounded-lg p-3 space-y-1.5"
                        >
                          <span className="text-[10px] font-bold uppercase tracking-wider text-black bg-neutral-100 px-2 py-0.5 rounded inline-block">
                            {dp.docTitle}
                          </span>
                          <p
                            dir={isUrdu ? 'rtl' : 'ltr'}
                            className={`text-xs text-black leading-relaxed ${isUrdu ? 'font-urdu text-right text-sm leading-loose' : ''}`}
                          >
                            {dp.position}
                          </p>
                        </div>
                      ))}
                    </div>

                    {/* Synergistic Synthesis Note */}
                    <div className="bg-neutral-100 border border-neutral-200 rounded-lg p-3.5 text-xs text-neutral-800 leading-relaxed">
                      <strong className="text-black block text-[11px] uppercase tracking-wider mb-0.5">
                        {t.synergisticInsight}
                      </strong>
                      <p
                        dir={isUrdu ? 'rtl' : 'ltr'}
                        className={isUrdu ? 'font-urdu text-right text-sm leading-loose' : ''}
                      >
                        {row.synthesisNote}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 2. Dialectical Tensions & Debate Points */}
          <div className="bg-white border border-neutral-200 rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-neutral-200 pb-3">
              <div>
                <h4 className="font-bold text-lg text-black flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-black" />
                  <span>{t.dialecticalTensionsTitle}</span>
                </h4>
                <p className="text-xs text-neutral-600 mt-0.5">
                  {t.dialecticalTensionsDesc}
                </p>
              </div>
            </div>

            <div className="space-y-4">
              {(currentBook.comparativeSynthesis?.dialecticalTensions || [
                {
                  issue: isUrdu ? 'باطنی تزکیہ بمقابلہ ظاہری ادارہ جاتی حکمرانی' : 'Interior Purification vs. Exterior Institutional Governance',
                  opposingViews: (currentBook.sourceDocuments || [{ title: 'Text 1' }, { title: 'Text 2' }]).map((d, i) => ({
                    docTitle: d.title,
                    stance: i === 0
                      ? (isUrdu ? 'اگر افراد کے قلوب فاسد ہوں تو کوئی سیاسی نظام اخلاقی زوال کا علاج نہیں کر سکتا۔' : 'No political system can remedy moral decay if individual hearts remain corrupt.')
                      : (isUrdu ? 'عادلانہ قوانین اور سماجی ہم آہنگی کے بغیر انفرادی تقویٰ کو جبری طاقت آسانی سے دبا دیتی ہے۔' : 'Without equitable laws and social cohesion, personal virtue is easily suppressed by coercive power.')
                  })),
                  resolutionOrInsight: isUrdu ? 'انفرادی اخلاق عادلانہ اداروں کے قیام کا فکری جذبہ فراہم کرتا ہے، جبکہ عادلانہ ادارے انفرادی کردار کی نشوونما کے لیے ضروری تحفظ فراہم کرتے ہیں۔' : 'Personal ethics provide the moral impulse to build just institutions, while just institutions create the sanctuary needed for individual character to thrive.'
                }
              ]).map((tension, tIdx) => (
                <div
                  key={tIdx}
                  className="bg-neutral-50 border border-neutral-200 rounded-xl p-5 space-y-4"
                >
                  <h5 className={`font-bold text-base text-black ${isUrdu ? 'font-urdu' : ''}`}>
                    Tension {tIdx + 1}: {tension.issue}
                  </h5>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {tension.opposingViews?.map((ov, vIdx) => (
                      <div
                        key={vIdx}
                        className="bg-white border border-neutral-200 rounded-lg p-3 space-y-1.5"
                      >
                        <span className="text-[10px] font-bold text-neutral-600 uppercase tracking-wider block">
                          Perspective: {ov.docTitle}
                        </span>
                        <p
                          dir={isUrdu ? 'rtl' : 'ltr'}
                          className={`text-xs text-black leading-relaxed ${isUrdu ? 'font-urdu text-right text-sm leading-loose' : ''}`}
                        >
                          {ov.stance}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="bg-neutral-100 border border-neutral-200 rounded-lg p-3.5 space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-white bg-black px-2 py-0.5 rounded inline-block">
                      {t.philosophicalResolution}
                    </span>
                    <p
                      dir={isUrdu ? 'rtl' : 'ltr'}
                      className={`text-xs md:text-sm text-black leading-relaxed ${isUrdu ? 'font-urdu text-right leading-loose' : ''}`}
                    >
                      {tension.resolutionOrInsight}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 3. Cross-Document Thematic Bridges */}
          {currentBook.comparativeSynthesis?.crossDocumentThemes && currentBook.comparativeSynthesis.crossDocumentThemes.length > 0 && (
            <div className="bg-white border border-neutral-200 rounded-2xl p-6 space-y-4">
              <h4 className="font-bold text-lg text-black border-b border-neutral-200 pb-3">
                {t.thematicBridgesTitle}
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {currentBook.comparativeSynthesis.crossDocumentThemes.map((thm, idx) => (
                  <div
                    key={idx}
                    className="bg-neutral-50 border border-neutral-200 rounded-xl p-4 space-y-2"
                  >
                    <h5 className="font-bold text-sm text-black">
                      {thm.theme}
                    </h5>
                    <p className="text-xs text-neutral-800 leading-relaxed">
                      {thm.synthesis}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 4. Contributing Source Documents Roster */}
          {currentBook.sourceDocuments && currentBook.sourceDocuments.length > 0 && (
            <div className="bg-white border border-neutral-200 rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-neutral-200 pb-3">
                <div>
                  <h4 className="font-bold text-lg text-black">
                    {t.contributingSourceManuscripts} ({currentBook.sourceDocuments.length})
                  </h4>
                  <p className="text-xs text-neutral-600 mt-0.5">
                    Original texts uploaded and incorporated into this combined analysis corpus
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {currentBook.sourceDocuments.map((sDoc, sIdx) => (
                  <div
                    key={sIdx}
                    className="bg-neutral-50 border border-neutral-200 rounded-xl p-4 space-y-2 flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center justify-between text-xs text-neutral-500 mb-1">
                        <span className="font-bold text-black">
                          Document {sIdx + 1}
                        </span>
                        <span>{sDoc.wordCount.toLocaleString()} words</span>
                      </div>
                      <h5 className="font-bold text-base text-black">
                        {sDoc.title}
                      </h5>
                      {sDoc.author && (
                        <p className="text-xs text-neutral-600 mb-2">
                          by {sDoc.author}
                        </p>
                      )}
                      {sDoc.previewText && (
                        <p className="text-xs text-neutral-700 line-clamp-3 bg-white border border-neutral-200 p-2.5 rounded-lg">
                          "{sDoc.previewText}..."
                        </p>
                      )}
                    </div>

                    <div className="pt-2 text-[11px] text-neutral-500 flex items-center justify-between">
                      <span>Source: {sDoc.fileName || 'Uploaded text'}</span>
                      <button
                        onClick={() => setActiveTab('chapters')}
                        className="text-black hover:underline font-medium"
                      >
                        View Chapter Outlines →
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

        </div>
      )}

      {/* Tab 4: Ask Wisdom Assistant */}
      {activeTab === 'chat' && (
        <AskWisdomChat book={currentBook} />
      )}

      {/* Tab 5: Reader View */}
      {activeTab === 'reader' && (
        <div className="space-y-4">
          
          {/* Reader Toolbar */}
          <div className="bg-neutral-50 border border-neutral-200 p-3 rounded-xl flex flex-wrap items-center justify-between gap-4 text-xs text-neutral-600">
            
            {/* Font Size Selector */}
            <div className="flex items-center gap-2">
              <span className="font-medium text-black">Font Size:</span>
              {(['sm', 'base', 'lg', 'xl'] as const).map(size => (
                <button
                  key={size}
                  onClick={() => setReaderFontSize(size)}
                  className={`px-2 py-1 rounded text-xs uppercase ${
                    readerFontSize === size ? 'bg-black text-white font-bold' : 'hover:bg-neutral-200'
                  }`}
                >
                  {size}
                </button>
              ))}
            </div>

            {/* Paper Tint Selector */}
            <div className="flex items-center gap-2">
              <span className="font-medium text-black">Background:</span>
              <button
                onClick={() => setReaderBg('light')}
                className={`px-2.5 py-1 rounded text-xs ${
                  readerBg === 'light' ? 'bg-black text-white font-bold' : 'bg-white text-black border border-neutral-300'
                }`}
              >
                Pure White
              </button>
              <button
                onClick={() => setReaderBg('sand')}
                className={`px-2.5 py-1 rounded text-xs ${
                  readerBg === 'sand' ? 'bg-black text-white font-bold' : 'bg-neutral-50 text-black border border-neutral-300'
                }`}
              >
                Soft Gray
              </button>
              <button
                onClick={() => setReaderBg('sepia')}
                className={`px-2.5 py-1 rounded text-xs ${
                  readerBg === 'sepia' ? 'bg-black text-white font-bold' : 'bg-neutral-900 text-white border border-neutral-800'
                }`}
              >
                High Contrast Dark
              </button>
            </div>

          </div>

          {/* Reader Manuscript Body */}
          <div
            className={`p-4 sm:p-8 md:p-12 rounded-2xl border max-w-4xl mx-auto space-y-5 sm:space-y-6 transition-colors ${
              readerBg === 'sand'
                ? 'bg-neutral-50 text-black border-neutral-200'
                : readerBg === 'sepia'
                ? 'bg-black text-white border-neutral-800'
                : 'bg-white text-black border-neutral-200'
            }`}
          >
            <div className={`border-b pb-4 sm:pb-6 text-center space-y-2 ${readerBg === 'sepia' ? 'border-neutral-800' : 'border-neutral-200'}`}>
              <h2 className="font-bold text-xl sm:text-2xl md:text-3xl">
                {currentBook.title}
              </h2>
              <p className={`text-sm ${readerBg === 'sepia' ? 'text-neutral-400' : 'text-neutral-600'}`}>
                by {currentBook.author}
              </p>
            </div>

            <div
              dir="auto"
              className={`leading-relaxed whitespace-pre-line ${
                readerFontSize === 'sm'
                  ? 'text-xs'
                  : readerFontSize === 'base'
                  ? 'text-sm'
                  : readerFontSize === 'lg'
                  ? 'text-base'
                  : 'text-lg'
              }`}
            >
              {currentBook.rawTextPreview}
            </div>
          </div>

        </div>
      )}

      {/* Export Modal */}
      <ExportModal
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        book={currentBook}
        onOpenPngModal={() => {
          setExportChapterNum(1);
          setIsPngExportOpen(true);
        }}
      />

      {/* 3:4 PNG Chapter Card Export Modal */}
      <ChapterPngExportModal
        isOpen={isPngExportOpen}
        onClose={() => setIsPngExportOpen(false)}
        book={currentBook}
        initialChapterNumber={exportChapterNum}
      />

    </div>
  );
};
