import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Circle,
  Copy,
  Download,
  Edit3,
  FileText,
  Loader2,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { BookAnalysis } from '../types/book';
import { BlcPlan } from '../types/blc';
import {
  WisdomNotePost,
  WisdomNotesCadence,
  WisdomNotesDeck,
  WisdomNotesLanguageMode,
  normalizeBookKey,
} from '../types/wisdomNotes';
import {
  exportWisdomNotesScheduleOnly,
  exportWisdomNotesText,
  formatWisdomNotePost,
  getCadenceLabel,
  getNextDefaultStartDate,
  recalculateScheduleOnPostToggle,
  recomputeWisdomNoteSchedule,
} from '../utils/wisdomNoteFormatter';
import { loadBlcBookPages } from '../utils/blcLiteralStorage';
import { fetchWithRetry } from '../utils/fetchWithRetry';
import { useAuth } from '../context/AuthContext';

interface WisdomNotesViewProps {
  bookTitle: string;
  author: string;
  analysis?: BookAnalysis;
  blcPlan?: BlcPlan;
  savedDeck?: WisdomNotesDeck;
  onSaveDeck: (deck: WisdomNotesDeck) => Promise<void> | void;
  onDeleteDeck?: (deckId: string) => Promise<void> | void;
  onOpenImport?: () => void;
}

type SourceOption = 'auto_analysis' | 'blc_pages' | 'custom';

function buildTextFromAnalysis(analysis?: BookAnalysis): { text: string; label: string } {
  if (!analysis) return { text: '', label: '' };
  const chunks: string[] = [];
  if (analysis.rawTextPreview && analysis.rawTextPreview.trim().length > 200) {
    chunks.push(analysis.rawTextPreview.trim());
  }
  if (analysis.executiveSummary?.famousQuotes?.length) {
    chunks.push(
      'DIRECT QUOTES:\n' +
        analysis.executiveSummary.famousQuotes.map(q => q.quote.trim()).filter(Boolean).join('\n\n')
    );
  }
  for (const ch of analysis.chapters || []) {
    if (ch.keyQuotes?.length) {
      chunks.push(`CHAPTER ${ch.number} (${ch.title}):\n${ch.keyQuotes.join('\n\n')}`);
    } else if (ch.summary && chunks.join('\n').length < 18000) {
      chunks.push(`CHAPTER ${ch.number} (${ch.title}):\n${ch.summary}`);
    }
  }
  return {
    text: chunks.join('\n\n').trim(),
    label: analysis.rawTextPreview
      ? `Analysis Studio extracted text (${analysis.chapters.length} chapters)`
      : `Analysis Studio quotes & summaries (${analysis.chapters.length} chapters)`,
  };
}

function getRelativeScheduleLabel(scheduledDate?: string, posted?: boolean): string {
  if (posted) return 'Posted';
  if (!scheduledDate || !/^\d{4}-\d{2}-\d{2}$/.test(scheduledDate)) return 'Planned';
  const target = new Date(`${scheduledDate}T12:00:00`);
  if (Number.isNaN(target.getTime())) return 'Planned';
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const diffDays = Math.round((target.getTime() - today.getTime()) / 86400000);
  if (diffDays < 0) return `${Math.abs(diffDays)}d late`;
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Tomorrow';
  if (diffDays <= 7) return '< 1 week';
  if (diffDays <= 14) return 'In 2 weeks';
  if (diffDays < 30) return `In ${Math.round(diffDays / 7)} weeks`;
  return `In ${Math.max(1, Math.round(diffDays / 30))} mo`;
}

export const WisdomNotesView: React.FC<WisdomNotesViewProps> = ({
  bookTitle,
  author,
  analysis,
  blcPlan,
  savedDeck,
  onSaveDeck,
  onDeleteDeck,
  onOpenImport,
}) => {
  const { user, isBlcAuthorized, signInWithGoogle } = useAuth();

  const [subTab, setSubTab] = useState<'posts' | 'schedule'>('posts');
  const [deck, setDeck] = useState<WisdomNotesDeck | null>(savedDeck || null);
  const [showConfig, setShowConfig] = useState<boolean>(!savedDeck);

  // Source selection
  const analysisSource = useMemo(() => buildTextFromAnalysis(analysis), [analysis]);
  const [blcPagesText, setBlcPagesText] = useState<string>('');
  const [blcPagesLoading, setBlcPagesLoading] = useState<boolean>(false);
  const [blcPagesCount, setBlcPagesCount] = useState<number>(0);

  const [sourceOption, setSourceOption] = useState<SourceOption>(() => {
    if (blcPlan && !analysisSource.text) return 'blc_pages';
    if (analysisSource.text) return 'auto_analysis';
    if (blcPlan) return 'blc_pages';
    return 'custom';
  });
  const [customSourceText, setCustomSourceText] = useState<string>('');

  // Generation controls
  const [postCount, setPostCount] = useState<number>(savedDeck?.posts.length || 8);
  const [cadence, setCadence] = useState<WisdomNotesCadence>(
    savedDeck?.postingCadence || 'three_per_week'
  );
  const [startDate, setStartDate] = useState<string>(
    savedDeck?.startDate || getNextDefaultStartDate()
  );
  const [preferredTime, setPreferredTime] = useState<string>(
    savedDeck?.preferredTime || '08:30 AM'
  );
  const [languageMode, setLanguageMode] = useState<WisdomNotesLanguageMode>(
    savedDeck?.language || 'auto'
  );
  const [focusNotes, setFocusNotes] = useState<string>('');

  // Status & feedback
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editTopic, setEditTopic] = useState<string>('');
  const [editParagraphsText, setEditParagraphsText] = useState<string>('');
  const [confirmDelete, setConfirmDelete] = useState<boolean>(false);

  // Circular arc deck + reader/editor state
  const [expandedPostIds, setExpandedPostIds] = useState<Set<string>>(() => new Set());
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [noteSearch, setNoteSearch] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'planned' | 'posted'>('all');
  const [dragOffsetPx, setDragOffsetPx] = useState<number>(0);
  const [isDraggingArc, setIsDraggingArc] = useState<boolean>(false);
  const [hoveredCardId, setHoveredCardId] = useState<string | null>(null);
  const [stageWidth, setStageWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  const arcStageRef = useRef<HTMLDivElement | null>(null);
  const stepCarouselRef = useRef<(dir: -1 | 1) => void>(() => {});
  const filteredPostsCountRef = useRef<number>(0);
  const wheelAccumRef = useRef<number>(0);
  const wheelSnapTimerRef = useRef<number | null>(null);
  const lastWheelStepAtRef = useRef<number>(0);
  const arcGestureRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    draggingHorizontal: boolean;
    didMove: boolean;
  } | null>(null);
  const mobileReaderRef = useRef<HTMLDivElement | null>(null);
  const desktopReaderRef = useRef<HTMLDivElement | null>(null);
  const lastDragTimestampRef = useRef<number>(0);
  const prevDeckIdentityRef = useRef<string>('');

  useEffect(() => {
    setDeck(savedDeck || null);
    setShowConfig(!savedDeck);
    if (savedDeck) {
      setPostCount(savedDeck.posts.length);
      setCadence(savedDeck.postingCadence);
      setStartDate(savedDeck.startDate);
      setPreferredTime(savedDeck.preferredTime);
      setLanguageMode(savedDeck.language || 'auto');
    } else {
      setLanguageMode('auto');
    }
    const nextIdentity = `${bookTitle}::${savedDeck?.id || 'none'}`;
    if (prevDeckIdentityRef.current !== nextIdentity) {
      prevDeckIdentityRef.current = nextIdentity;
      setEditingPostId(null);
      setExpandedPostIds(new Set());
      setSelectedPostId(savedDeck?.posts[0]?.id || null);
      setNoteSearch('');
      setStatusFilter('all');
      setConfirmDelete(false);
    }
    setErrorMsg(null);
  }, [savedDeck, bookTitle]);

  // Measure full-bleed stage width & handle smooth wheel/trackpad scrolling while hovering cards
  useEffect(() => {
    const el = arcStageRef.current;
    if (!el) return;

    const updateWidth = () => {
      setStageWidth(el.clientWidth || window.innerWidth);
    };
    updateWidth();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(updateWidth);
      ro.observe(el);
    }
    window.addEventListener('resize', updateWidth, { passive: true });

    const handleWheel = (e: WheelEvent) => {
      if (filteredPostsCountRef.current <= 1) return;
      const lineMult = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 400 : 1;
      const dx = e.deltaX * lineMult;
      const dy = e.deltaY * lineMult;
      const primary = Math.abs(dx) > Math.abs(dy) ? dx : dy;
      if (Math.abs(primary) < 2) return;

      e.preventDefault();
      e.stopPropagation();

      const now = performance.now();
      if (now - lastWheelStepAtRef.current < 95) {
        return;
      }

      const threshold = 55;
      wheelAccumRef.current += primary;

      if (Math.abs(wheelAccumRef.current) >= threshold) {
        const dir: 1 | -1 = wheelAccumRef.current > 0 ? 1 : -1;
        wheelAccumRef.current = 0;
        lastWheelStepAtRef.current = now;
        stepCarouselRef.current(dir);
      }

      if (wheelSnapTimerRef.current !== null) {
        window.clearTimeout(wheelSnapTimerRef.current);
      }
      wheelSnapTimerRef.current = window.setTimeout(() => {
        wheelAccumRef.current = 0;
        wheelSnapTimerRef.current = null;
      }, 160);
    };

    el.addEventListener('wheel', handleWheel, { passive: false });

    return () => {
      el.removeEventListener('wheel', handleWheel);
      window.removeEventListener('resize', updateWidth);
      if (ro) ro.disconnect();
      if (wheelSnapTimerRef.current !== null) {
        window.clearTimeout(wheelSnapTimerRef.current);
      }
    };
  }, [deck?.id, subTab, noteSearch, statusFilter]);

  useEffect(() => {
    let cancelled = false;
    if (!blcPlan?.id || !isBlcAuthorized) {
      setBlcPagesText('');
      setBlcPagesCount(0);
      return;
    }

    setBlcPagesLoading(true);
    loadBlcBookPages(blcPlan.id)
      .then(cached => {
        if (cancelled) return;
        const pages = cached || [];
        setBlcPagesCount(pages.length);
        if (pages.length > 0) {
          const joined = pages
            .map(p => `[p.${p.pageNumber}]\n${String(p.text || '').trim()}`)
            .filter(t => t.length > 6)
            .join('\n\n');
          setBlcPagesText(joined);
          if (!analysisSource.text) {
            setSourceOption('blc_pages');
          }
        } else {
          setBlcPagesText('');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setBlcPagesText('');
          setBlcPagesCount(0);
        }
      })
      .finally(() => {
        if (!cancelled) setBlcPagesLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [blcPlan?.id, isBlcAuthorized, analysisSource.text]);

  const activeSource = useMemo(() => {
    if (sourceOption === 'blc_pages') {
      return {
        text: blcPagesText,
        label: blcPlan ? `BLC Book Pages (${blcPagesCount} pages)` : 'BLC Book Pages',
      };
    }
    if (sourceOption === 'custom') {
      return {
        text: customSourceText.trim(),
        label: 'Custom Excerpt',
      };
    }
    return analysisSource;
  }, [sourceOption, blcPagesText, blcPagesCount, blcPlan, customSourceText, analysisSource]);

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(prev => (prev === id ? null : prev)), 2000);
    } catch {
      setErrorMsg('Clipboard access is unavailable in this browser view.');
    }
  };

  const handleDownloadFile = (content: string, filename: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const persistDeck = async (next: WisdomNotesDeck) => {
    setDeck(next);
    if (user && isBlcAuthorized) {
      setIsSaving(true);
      try {
        await onSaveDeck(next);
      } catch (err: any) {
        setErrorMsg(err?.message || 'Could not save Wisdom Notes deck to database.');
      } finally {
        setIsSaving(false);
      }
    }
  };

  const handleGenerate = async () => {
    setErrorMsg(null);
    if (activeSource.text.trim().length < 120) {
      setErrorMsg(
        'Not enough extracted text selected. Switch source or paste at least a few paragraphs from the book.'
      );
      return;
    }

    setIsGenerating(true);
    try {
      const response = await fetchWithRetry('/api/wisdom-notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookId: analysis?.id,
          planId: blcPlan?.id,
          bookTitle,
          author,
          sourceLabel: activeSource.label,
          sourceText: activeSource.text.slice(0, 120000),
          postCount,
          cadence,
          startDate,
          preferredTime,
          languageMode,
          focusNotes: focusNotes.trim(),
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || 'Could not generate Wisdom Notes.');
      }

      const generatedDeck: WisdomNotesDeck = {
        ...(data as WisdomNotesDeck),
        bookKey: normalizeBookKey(bookTitle, author),
        bookId: analysis?.id,
        planId: blcPlan?.id,
        userId: user?.uid,
        updatedAt: Date.now(),
      };

      await persistDeck(generatedDeck);
      setExpandedPostIds(new Set());
      setSelectedPostId(null);
      setShowConfig(false);
      setSubTab('posts');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to generate Wisdom Notes.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleTogglePosted = async (postId: string) => {
    if (!deck) return;
    const nextSchedule = recalculateScheduleOnPostToggle(
      deck.schedule,
      deck.postingCadence,
      postId,
      deck.startDate
    );
    const updatedStatus = nextSchedule.find(s => s.postId === postId)?.posted
      ? 'posted'
      : 'scheduled';
    const nextPosts = deck.posts.map(p =>
      p.id === postId ? { ...p, status: updatedStatus as WisdomNotePost['status'] } : p
    );
    await persistDeck({
      ...deck,
      posts: nextPosts,
      schedule: nextSchedule,
      updatedAt: Date.now(),
    });
  };

  const handleRecomputeSchedule = async () => {
    if (!deck) return;
    const updatedSchedule = recomputeWisdomNoteSchedule(
      deck.posts,
      startDate,
      cadence,
      preferredTime,
      deck.schedule
    );
    await persistDeck({
      ...deck,
      postingCadence: cadence,
      startDate,
      preferredTime,
      schedule: updatedSchedule,
      updatedAt: Date.now(),
    });
  };

  const handleStartEdit = (post: WisdomNotePost) => {
    setSelectedPostId(post.id);
    setExpandedPostIds(prev => new Set(prev).add(post.id));
    setEditingPostId(post.id);
    setEditTopic(post.topic);
    setEditParagraphsText(post.paragraphs.join('\n\n'));
    setTimeout(() => {
      const target =
        typeof window !== 'undefined' && window.innerWidth >= 1024
          ? desktopReaderRef.current
          : mobileReaderRef.current;
      target?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  };

  const handleSaveEdit = async (postId: string) => {
    if (!deck) return;
    const cleanedParagraphs = editParagraphsText
      .split(/\n{2,}/)
      .map(p => p.replace(/\n/g, ' ').trim())
      .filter(Boolean);
    const nextPosts = deck.posts.map(p => {
      if (p.id !== postId) return p;
      const safeParagraphs = cleanedParagraphs.length > 0 ? cleanedParagraphs : p.paragraphs;
      const safeTopic = editTopic.trim() || p.topic;
      return {
        ...p,
        topic: safeTopic,
        paragraphs: safeParagraphs,
        formattedPost: formatWisdomNotePost(safeTopic, p.authorName, p.bookTitle, safeParagraphs),
      };
    });
    setEditingPostId(null);
    await persistDeck({
      ...deck,
      posts: nextPosts,
      updatedAt: Date.now(),
    });
  };

  const scheduleByPostId = useMemo(() => {
    const map = new Map<string, WisdomNotesDeck['schedule'][number]>();
    deck?.schedule.forEach(item => map.set(item.postId, item));
    return map;
  }, [deck]);

  const postedCount = deck?.schedule.filter(s => s.posted).length || 0;
  const safeFileSlug =
    bookTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'wisdom-notes';

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-8 space-y-4 sm:space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-black dark:border-white/25">
        <div className="space-y-1 min-w-0">
          <h1 className="font-bold text-2xl sm:text-3xl tracking-tight text-black dark:text-white leading-tight">
            {bookTitle}
          </h1>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
            <span>{author}</span>
            {deck && (
              <>
                <span>·</span>
                <span>{deck.posts.length} notes</span>
                <span>·</span>
                <span>{getCadenceLabel(deck.postingCadence)}</span>
                <span>·</span>
                <span>
                  {postedCount}/{deck.posts.length} posted
                </span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {deck && (
            <>
              <button
                type="button"
                onClick={() =>
                  handleCopy(
                    deck.posts.map(p => p.formattedPost).join('\n\n\n'),
                    'all-posts'
                  )
                }
                className="min-h-[44px] px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-black hover:border-black dark:hover:border-white text-xs font-semibold text-black dark:text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                {copiedId === 'all-posts' ? (
                  <Check className="w-3.5 h-3.5 text-black dark:text-white" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-black dark:text-white" />
                )}
                <span>{copiedId === 'all-posts' ? 'Copied All' : 'Copy All'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleDownloadFile(exportWisdomNotesText(deck), `${safeFileSlug}-wisdom-notes.txt`)}
                className="min-h-[44px] px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-black hover:border-black dark:hover:border-white text-xs font-semibold text-black dark:text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-black dark:text-white" />
                <span>Export .txt</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setShowConfig(v => !v)}
            className="min-h-[44px] px-4 rounded-lg bg-[#F7F04C] hover:bg-[#FCF65E] text-black border border-black text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{deck ? (showConfig ? 'Hide Generator' : 'New Deck') : 'New Note Deck'}</span>
          </button>
        </div>
      </div>

      {!isBlcAuthorized && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-600 dark:text-neutral-400">
          <span>Sign in with an authorized Google account to persist Wisdom Notes across devices.</span>
          <button
            type="button"
            onClick={signInWithGoogle}
            className="min-h-[44px] px-4 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-900 hover:border-black dark:hover:border-white text-black dark:text-white font-semibold whitespace-nowrap w-fit cursor-pointer"
          >
            Sign In with Google
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="p-3.5 rounded-lg bg-neutral-100 dark:bg-neutral-900 border border-black dark:border-white text-xs text-black dark:text-white flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-black dark:text-white shrink-0 mt-0.5" />
          <span className="flex-1">{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white cursor-pointer"
            aria-label="Dismiss error"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Generator Panel */}
      {showConfig && (
        <section className="border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 rounded-xl p-4 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-bold text-xl text-black dark:text-white">
                Curate Multi-Paragraph Wisdom Notes
              </h2>
              <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-0.5">
                Selects significant passages across the entire book (~97% original wording) in The Wisdom Lounge format with a cadence schedule.
              </p>
            </div>
            {isSaving && (
              <span className="text-xs text-black dark:text-white inline-flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Saving...
              </span>
            )}
          </div>

          <div className="space-y-2">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-neutral-600 dark:text-neutral-400">
              Text Source
            </label>
            <div className="flex flex-wrap gap-2">
              {analysis && (
                <button
                  type="button"
                  onClick={() => setSourceOption('auto_analysis')}
                  className={`min-h-[44px] px-3.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                    sourceOption === 'auto_analysis'
                      ? 'bg-black dark:bg-white text-white dark:text-black border-black dark:border-white'
                      : 'bg-white dark:bg-black text-black dark:text-white border-neutral-300 dark:border-neutral-700 hover:border-black dark:hover:border-white'
                  }`}
                >
                  Analysis Extract ({Math.round(analysisSource.text.length / 1000)}k chars)
                </button>
              )}

              {blcPlan && (
                <button
                  type="button"
                  onClick={() => setSourceOption('blc_pages')}
                  className={`min-h-[44px] px-3.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
                    sourceOption === 'blc_pages'
                      ? 'bg-black dark:bg-white text-white dark:text-black border-black dark:border-white'
                      : 'bg-white dark:bg-black text-black dark:text-white border-neutral-300 dark:border-neutral-700 hover:border-black dark:hover:border-white'
                  }`}
                >
                  {blcPagesLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    BLC Book Pages {blcPagesCount > 0 ? `(${blcPagesCount} pp)` : blcPagesLoading ? '' : '(none saved)'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setSourceOption('custom')}
                className={`min-h-[44px] px-3.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                  sourceOption === 'custom'
                    ? 'bg-black dark:bg-white text-white dark:text-black border-black dark:border-white'
                    : 'bg-white dark:bg-black text-black dark:text-white border-neutral-300 dark:border-neutral-700 hover:border-black dark:hover:border-white'
                }`}
              >
                Paste Excerpt
              </button>
            </div>

            {sourceOption === 'custom' && (
              <textarea
                value={customSourceText}
                onChange={e => setCustomSourceText(e.target.value)}
                rows={6}
                placeholder="Paste substantive passages from the book to curate verbatim Wisdom Notes..."
                className="w-full mt-2 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-black p-3 text-sm text-black dark:text-white placeholder-neutral-400 dark:placeholder-neutral-500 focus:outline-none focus:border-black dark:focus:border-white"
              />
            )}

            {sourceOption !== 'custom' && activeSource.text.length < 120 && !blcPagesLoading && (
              <p className="text-xs text-neutral-700 dark:text-neutral-300 pt-1">
                No extracted text found in this source yet. Choose &ldquo;Paste Excerpt&rdquo;
                {onOpenImport ? ' or upload the manuscript.' : '.'}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <label className="space-y-1.5 text-xs">
              <span className="font-semibold text-neutral-600 dark:text-neutral-400 uppercase tracking-wider text-[11px]">
                Number of Notes
              </span>
              <select
                value={postCount}
                onChange={e => setPostCount(Number(e.target.value))}
                className="w-full min-h-[44px] rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-black px-3 text-sm text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white"
              >
                {[5, 8, 10, 12, 15, 20].map(n => (
                  <option key={n} value={n}>
                    {n} notes
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="font-semibold text-neutral-600 dark:text-neutral-400 uppercase tracking-wider text-[11px]">
                Posting Cadence
              </span>
              <select
                value={cadence}
                onChange={e => setCadence(e.target.value as WisdomNotesCadence)}
                className="w-full min-h-[44px] rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-black px-3 text-sm text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white"
              >
                <option value="daily">Daily</option>
                <option value="every_other_day">Every other day</option>
                <option value="three_per_week">3× / week (Mon, Wed, Fri)</option>
                <option value="twice_per_week">2× / week (Tue, Fri)</option>
                <option value="weekly">Weekly</option>
              </select>
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="font-semibold text-neutral-600 dark:text-neutral-400 uppercase tracking-wider text-[11px]">
                Start Date
              </span>
              <input
                type="date"
                value={startDate}
                onChange={e => setStartDate(e.target.value)}
                className="w-full min-h-[44px] rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-black px-3 text-sm text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white"
              />
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="font-semibold text-neutral-600 dark:text-neutral-400 uppercase tracking-wider text-[11px]">
                Preferred Time
              </span>
              <input
                type="text"
                value={preferredTime}
                onChange={e => setPreferredTime(e.target.value)}
                placeholder="08:30 AM"
                className="w-full min-h-[44px] rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-black px-3 text-sm text-black dark:text-white placeholder-neutral-400 dark:placeholder-neutral-500 focus:outline-none focus:border-black dark:focus:border-white"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <label className="space-y-1.5 text-xs">
              <span className="font-semibold text-neutral-600 dark:text-neutral-400 uppercase tracking-wider text-[11px]">
                Language
              </span>
              <select
                value={languageMode}
                onChange={e => setLanguageMode(e.target.value as WisdomNotesLanguageMode)}
                className="w-full min-h-[44px] rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-black px-3 text-sm text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white"
              >
                <option value="auto">Auto (match book)</option>
                <option value="en">English</option>
                <option value="ur">Urdu (اردو)</option>
              </select>
            </label>

            <label className="sm:col-span-2 space-y-1.5 text-xs">
              <span className="font-semibold text-neutral-600 dark:text-neutral-400 uppercase tracking-wider text-[11px]">
                Optional Focus
              </span>
              <input
                type="text"
                value={focusNotes}
                onChange={e => setFocusNotes(e.target.value)}
                placeholder="e.g., passages on sincerity, stewardship, and community"
                className="w-full min-h-[44px] rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-black px-3 text-sm text-black dark:text-white placeholder-neutral-400 dark:placeholder-neutral-500 focus:outline-none focus:border-black dark:focus:border-white"
              />
            </label>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              Formatted strictly in The Wisdom Lounge structure · Multi-paragraph depth
            </p>
            <button
              type="button"
              onClick={handleGenerate}
              disabled={isGenerating}
              className="min-h-[44px] px-5 rounded-lg bg-[#F7F04C] hover:bg-[#FCF65E] border border-black disabled:opacity-60 text-black text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer transition-colors"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Curating Notes...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>{deck ? 'Regenerate Notes' : 'Generate Wisdom Notes'}</span>
                </>
              )}
            </button>
          </div>
        </section>
      )}

      {/* Helpful non-empty placeholder when no deck exists yet */}
      {!deck && !showConfig && (
        <div className="border border-dashed border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 rounded-xl p-8 text-center space-y-3">
          <p className="font-bold text-xl text-black dark:text-white">
            No notes created yet — click New Note Deck to begin
          </p>
          <p className="text-sm text-neutral-600 dark:text-neutral-400 max-w-md mx-auto">
            Curate substantive multi-paragraph excerpts directly from “{bookTitle}” with a complete sharing schedule.
          </p>
        </div>
      )}

      {/* Deck Tabs & Content */}
      {deck && (
        <div className="space-y-5">
          {/* Subviews: Notes vs Posting Schedule */}
          <div className="flex items-center justify-between gap-4 border-b border-neutral-200 dark:border-neutral-800">
            <div className="flex items-center gap-6">
              <button
                type="button"
                onClick={() => setSubTab('posts')}
                className={`min-h-[44px] text-sm inline-flex items-center gap-2 border-b-[3px] transition-colors whitespace-nowrap cursor-pointer -mb-px ${
                  subTab === 'posts'
                    ? 'border-[#F7F04C] text-black dark:text-white font-semibold'
                    : 'border-transparent text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white'
                }`}
              >
                <FileText className="w-4 h-4" />
                <span>Notes ({deck.posts.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setSubTab('schedule')}
                className={`min-h-[44px] text-sm inline-flex items-center gap-2 border-b-[3px] transition-colors whitespace-nowrap cursor-pointer -mb-px ${
                  subTab === 'schedule'
                    ? 'border-[#F7F04C] text-black dark:text-white font-semibold'
                    : 'border-transparent text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white'
                }`}
              >
                <Calendar className="w-4 h-4" />
                <span>Posting Schedule ({postedCount}/{deck.posts.length})</span>
              </button>
            </div>

            {onDeleteDeck && (
              confirmDelete ? (
                <div className="flex items-center gap-2 text-xs pb-1">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDelete(false);
                      void onDeleteDeck(deck.id);
                    }}
                    className="min-h-[40px] px-3 rounded-lg bg-black dark:bg-white text-white dark:text-black font-semibold cursor-pointer"
                  >
                    Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="min-h-[40px] px-2.5 text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="min-h-[44px] px-2 text-xs text-neutral-500 dark:text-neutral-400 hover:text-black dark:hover:text-white inline-flex items-center gap-1 cursor-pointer"
                  title="Delete Wisdom Notes deck"
                >
                  <Trash2 className="w-4 h-4" />
                  <span className="hidden sm:inline">Delete</span>
                </button>
              )
            )}
          </div>

          {/* TAB 1: CIRCULAR CARDS FORMATION + READER FOLIO */}
          {subTab === 'posts' && (() => {
            const q = noteSearch.trim().toLowerCase();
            const filteredPosts = deck.posts.filter(post => {
              const sch = scheduleByPostId.get(post.id);
              const isPosted = Boolean(sch?.posted);
              if (statusFilter === 'posted' && !isPosted) return false;
              if (statusFilter === 'planned' && isPosted) return false;
              if (!q) return true;
              return (
                post.topic.toLowerCase().includes(q) ||
                post.formattedPost.toLowerCase().includes(q) ||
                (post.sourceRefs || []).some(r => r.toLowerCase().includes(q))
              );
            });

            const foundIdx = selectedPostId
              ? filteredPosts.findIndex(p => p.id === selectedPostId)
              : 0;
            const activeIdx = foundIdx >= 0 ? foundIdx : 0;
            const activeCardPost = filteredPosts[activeIdx] || null;

            const allExpanded =
              filteredPosts.length > 0 &&
              filteredPosts.every(p => expandedPostIds.has(p.id));

            const toggleExpand = (postId: string) => {
              setSelectedPostId(postId);
              setExpandedPostIds(prev => {
                const next = new Set(prev);
                if (next.has(postId)) next.delete(postId);
                else next.add(postId);
                return next;
              });
            };

            const selectForDesktopPane = (postId: string) => {
              setSelectedPostId(postId);
              setExpandedPostIds(prev => {
                const next = new Set(prev);
                next.add(postId);
                return next;
              });
            };

            const toggleExpandAll = () => {
              if (allExpanded) {
                setExpandedPostIds(new Set());
              } else {
                setExpandedPostIds(new Set(filteredPosts.map(p => p.id)));
                if (filteredPosts[activeIdx]) setSelectedPostId(filteredPosts[activeIdx].id);
              }
            };

            const stepCarousel = (dir: -1 | 1) => {
              const n = filteredPosts.length;
              if (n <= 1) return;
              const nextIdx = (activeIdx + dir + n) % n;
              setSelectedPostId(filteredPosts[nextIdx].id);
            };

            stepCarouselRef.current = stepCarousel;
            filteredPostsCountRef.current = filteredPosts.length;

            const activeDesktopPost = activeCardPost || filteredPosts[0] || null;
            const expandedPosts = filteredPosts.filter(
              p => expandedPostIds.has(p.id) || editingPostId === p.id
            );

            const isDesktopStage = stageWidth >= 1024;
            const isTabletStage = stageWidth >= 640 && stageWidth < 1024;
            const cardSpacingPx = isDesktopStage
              ? Math.max(210, Math.min(310, stageWidth * 0.21))
              : isTabletStage
              ? 172
              : 142;
            const maxVisibleAbsDelta = isDesktopStage ? 3.55 : isTabletStage ? 2.85 : 2.45;
            const angleStepDeg = isDesktopStage ? 13 : 16.5;
            const archDropPx = isDesktopStage ? 24 : 26;

            return (
              <div className="space-y-4">
                {/* Search / Filter / Expand Toolbar */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="relative flex-1 max-w-md">
                    <Search className="w-4 h-4 text-neutral-500 dark:text-neutral-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={noteSearch}
                      onChange={e => setNoteSearch(e.target.value)}
                      placeholder="Find a note by topic or phrase..."
                      className="w-full min-h-[44px] ps-9 pe-8 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-black text-xs text-black dark:text-white placeholder-neutral-400 dark:placeholder-neutral-500 focus:outline-none focus:border-black dark:focus:border-white"
                    />
                    {noteSearch && (
                      <button
                        type="button"
                        onClick={() => setNoteSearch('')}
                        className="absolute end-2 top-1/2 -translate-y-1/2 p-1.5 text-neutral-500 dark:text-neutral-400 hover:text-black dark:hover:text-white cursor-pointer"
                        aria-label="Clear note search"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2">
                    <div className="inline-flex items-center rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-900 p-0.5 text-xs">
                      {(['all', 'planned', 'posted'] as const).map(mode => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setStatusFilter(mode)}
                          className={`min-h-[38px] px-3 rounded-md font-semibold capitalize transition-colors cursor-pointer ${
                            statusFilter === mode
                              ? 'bg-black dark:bg-white text-white dark:text-black'
                              : 'text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white'
                          }`}
                        >
                          {mode}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={toggleExpandAll}
                      className="min-h-[44px] px-3 text-xs font-semibold text-black dark:text-white hover:underline inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      {allExpanded ? (
                        <>
                          <ChevronUp className="w-4 h-4" />
                          <span>Collapse All</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown className="w-4 h-4" />
                          <span>Expand All</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {filteredPosts.length === 0 ? (
                  <p className="py-12 text-center text-sm text-neutral-500 dark:text-neutral-400 border-y border-neutral-200 dark:border-neutral-800">
                    No Wisdom Notes match your current search or filter.
                  </p>
                ) : (
                  <div className="space-y-6">
                    {/* FULL-WIDTH CENTERED CIRCULAR ARC CARD DECK */}
                    <div className="space-y-3">
                      <div
                        ref={arcStageRef}
                        role="region"
                        aria-label="Wisdom Notes circular card deck"
                        tabIndex={0}
                        onMouseLeave={() => setHoveredCardId(null)}
                        onKeyDown={e => {
                          if (e.key === 'ArrowLeft') {
                            e.preventDefault();
                            stepCarousel(-1);
                          } else if (e.key === 'ArrowRight') {
                            e.preventDefault();
                            stepCarousel(1);
                          }
                        }}
                        onPointerDown={e => {
                          if ((e.target as HTMLElement).closest('button')) return;
                          arcGestureRef.current = {
                            pointerId: e.pointerId,
                            startX: e.clientX,
                            startY: e.clientY,
                            draggingHorizontal: false,
                            didMove: false,
                          };
                        }}
                        onPointerMove={e => {
                          const g = arcGestureRef.current;
                          if (!g || g.pointerId !== e.pointerId) return;
                          const dx = e.clientX - g.startX;
                          const dy = e.clientY - g.startY;
                          if (!g.draggingHorizontal) {
                            if (Math.hypot(dx, dy) < 8) return;
                            if (Math.abs(dx) > Math.abs(dy) * 1.05) {
                              g.draggingHorizontal = true;
                              g.didMove = true;
                              setIsDraggingArc(true);
                              try {
                                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                              } catch {
                                // ignore if capture unsupported
                              }
                            } else {
                              arcGestureRef.current = null;
                              return;
                            }
                          }
                          setDragOffsetPx(Math.max(-180, Math.min(180, dx)));
                        }}
                        onPointerUp={e => {
                          const g = arcGestureRef.current;
                          if (!g || g.pointerId !== e.pointerId) return;
                          if (g.draggingHorizontal) {
                            lastDragTimestampRef.current = Date.now();
                            const dx = e.clientX - g.startX;
                            if (Math.abs(dx) >= 42) {
                              stepCarousel(dx > 0 ? -1 : 1);
                            }
                          }
                          arcGestureRef.current = null;
                          setDragOffsetPx(0);
                          setIsDraggingArc(false);
                        }}
                        onPointerCancel={() => {
                          arcGestureRef.current = null;
                          setDragOffsetPx(0);
                          setIsDraggingArc(false);
                        }}
                        style={{ touchAction: 'pan-y' }}
                        className="relative left-1/2 -translate-x-1/2 w-screen px-0 h-[390px] sm:h-[430px] lg:h-[460px] overflow-x-clip overflow-y-visible flex items-center justify-center select-none outline-none cursor-grab active:cursor-grabbing"
                      >
                        {filteredPosts.map((post, idx) => {
                          const n = filteredPosts.length;
                          let delta = idx - activeIdx;
                          if (n >= 3) {
                            if (delta > n / 2) delta -= n;
                            if (delta < -n / 2) delta += n;
                          }
                          const dragDelta = dragOffsetPx / 170;
                          const effectiveDelta = delta + dragDelta;
                          const absDelta = Math.abs(effectiveDelta);

                          if (absDelta > maxVisibleAbsDelta + 1.05) return null;

                          const sch = scheduleByPostId.get(post.id);
                          const isCenter = idx === activeIdx;
                          const isHovered = hoveredCardId === post.id;
                          const isExpanded = expandedPostIds.has(post.id) || editingPostId === post.id;
                          const isYellow = idx % 2 === 0;
                          const isRtl =
                            deck.language === 'ur' ||
                            /[\u0600-\u06FF]{8,}/.test(post.formattedPost);

                          const angleDeg = effectiveDelta * angleStepDeg;
                          const translateX = effectiveDelta * cardSpacingPx;
                          const translateY =
                            effectiveDelta * effectiveDelta * archDropPx -
                            (isCenter ? 8 : 0) -
                            (isHovered ? 14 : 0);
                          const scale =
                            Math.max(0.74, 1 - absDelta * 0.08) * (isHovered ? 1.03 : 1);
                          const zIndex = 30 - Math.round(absDelta * 10) + (isHovered ? 2 : 0);
                          const opacity =
                            absDelta > maxVisibleAbsDelta + 0.15
                              ? 0
                              : absDelta > maxVisibleAbsDelta - 0.55
                              ? Math.max(0, 1 - (absDelta - (maxVisibleAbsDelta - 0.55)) * 1.45)
                              : 1;

                          return (
                            <article
                              key={post.id}
                              aria-hidden={!isCenter && absDelta > 2.2}
                              onMouseEnter={() => setHoveredCardId(post.id)}
                              onMouseLeave={() =>
                                setHoveredCardId(prev => (prev === post.id ? null : prev))
                              }
                              onClick={() => {
                                if (Date.now() - lastDragTimestampRef.current < 260) return;
                                if (!isCenter) {
                                  setSelectedPostId(post.id);
                                  return;
                                }
                                if (window.innerWidth >= 1024) {
                                  selectForDesktopPane(post.id);
                                  desktopReaderRef.current?.scrollIntoView({
                                    behavior: 'smooth',
                                    block: 'nearest',
                                  });
                                } else {
                                  toggleExpand(post.id);
                                }
                              }}
                              style={{
                                zIndex,
                                opacity,
                                willChange: 'transform, opacity',
                                transform: `translate3d(${translateX.toFixed(1)}px, ${translateY.toFixed(1)}px, 0) rotate(${angleDeg.toFixed(2)}deg) scale(${scale.toFixed(3)})`,
                                transition: isDraggingArc
                                  ? 'none'
                                  : 'transform 640ms cubic-bezier(0.1, 1.21, 0.74, 0.95), opacity 420ms cubic-bezier(0.22, 1, 0.36, 1)',
                              }}
                              className={`absolute w-[238px] sm:w-[258px] lg:w-[274px] h-[306px] sm:h-[328px] lg:h-[344px] rounded-[24px] p-5 flex flex-col justify-between cursor-pointer ${
                                isYellow
                                  ? 'bg-[#F7F04C] text-black border border-black/15 shadow-[0_22px_50px_-14px_rgba(0,0,0,0.34)]'
                                  : 'bg-black text-white border border-black dark:border-white/25 shadow-[0_22px_50px_-14px_rgba(0,0,0,0.5)] dark:shadow-[0_22px_50px_-14px_rgba(0,0,0,0.85)]'
                              } ${
                                isCenter && isExpanded
                                  ? 'ring-2 ring-black dark:ring-[#F7F04C] ring-offset-2 ring-offset-white dark:ring-offset-black'
                                  : ''
                              }`}
                            >
                              {/* Top Row: Index Number + Edit Icon */}
                              <div className="flex items-start justify-between gap-2">
                                <span className="text-[34px] sm:text-[38px] font-black tracking-tight tabular-nums leading-none">
                                  {String(post.order).padStart(2, '0')}
                                </span>

                                <button
                                  type="button"
                                  onClick={e => {
                                    e.stopPropagation();
                                    handleStartEdit(post);
                                  }}
                                  title="Edit note"
                                  aria-label="Edit note"
                                  className={`min-h-[40px] min-w-[40px] -mt-1 -me-1 flex items-center justify-center rounded-full cursor-pointer transition-colors ${
                                    isYellow
                                      ? 'text-black/80 hover:text-black hover:bg-black/10'
                                      : 'text-white/80 hover:text-white hover:bg-white/15'
                                  }`}
                                >
                                  <Edit3 className="w-5 h-5" />
                                </button>
                              </div>

                              {/* Center: Centered Readable Topic */}
                              <div className="flex-1 flex items-center justify-center px-1 min-h-0 overflow-hidden">
                                <h3
                                  dir={isRtl ? 'rtl' : 'ltr'}
                                  className={`font-semibold text-center ${
                                    sch?.posted ? 'line-through opacity-55' : ''
                                  } ${
                                    isRtl
                                      ? 'font-urdu text-[21px] sm:text-[23px] leading-[1.95] line-clamp-3'
                                      : 'text-base sm:text-lg leading-snug line-clamp-4'
                                  }`}
                                >
                                  {post.topic}
                                </h3>
                              </div>

                              {/* Actions + Bottom Metadata */}
                              <div className="space-y-3.5">
                                <div
                                  className="flex items-center justify-center gap-3"
                                  onClick={e => e.stopPropagation()}
                                >
                                  <button
                                    type="button"
                                    onClick={() => handleCopy(post.formattedPost, post.id)}
                                    title="Copy formatted note"
                                    aria-label="Copy formatted note"
                                    className={`min-h-[40px] px-4 rounded-full text-xs font-bold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer transition-colors ${
                                      isYellow
                                        ? 'bg-black text-white hover:bg-neutral-800'
                                        : 'bg-[#F7F04C] text-black hover:bg-[#FCF65E]'
                                    }`}
                                  >
                                    <span>{copiedId === post.id ? 'Copied' : 'Copy'}</span>
                                    {copiedId === post.id ? (
                                      <Check className="w-4 h-4" />
                                    ) : (
                                      <Copy className="w-4 h-4" />
                                    )}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleTogglePosted(post.id)}
                                    title={sch?.posted ? 'Mark as planned' : 'Mark as posted'}
                                    aria-label={sch?.posted ? 'Mark as planned' : 'Mark as posted'}
                                    className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full cursor-pointer transition-transform active:scale-95 ${
                                      isYellow
                                        ? 'hover:bg-black/10 text-black'
                                        : 'hover:bg-white/15 text-white'
                                    }`}
                                  >
                                    {sch?.posted ? (
                                      <CheckCircle2 className="w-6 h-6" />
                                    ) : (
                                      <Circle className="w-6 h-6 stroke-[1.75]" />
                                    )}
                                  </button>
                                </div>

                                <div
                                  className={`flex items-center justify-between gap-2 text-xs tabular-nums leading-none ${
                                    isYellow ? 'text-black/75' : 'text-white/75'
                                  }`}
                                >
                                  <span>
                                    {getRelativeScheduleLabel(sch?.scheduledDate, sch?.posted)}
                                  </span>
                                  <span>{sch?.scheduledDate || ''}</span>
                                </div>
                              </div>
                            </article>
                          );
                        })}
                      </div>

                      {/* Arc Stepper Bar */}
                      <div className="flex items-center justify-center gap-4 pt-1">
                        <button
                          type="button"
                          onClick={() => stepCarousel(-1)}
                          disabled={filteredPosts.length <= 1}
                          aria-label="Previous note"
                          className="min-h-[44px] min-w-[44px] rounded-full border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-black hover:border-black dark:hover:border-white disabled:opacity-35 text-black dark:text-white flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>

                        <div className="text-center min-w-[96px]">
                          <span className="text-xs font-bold text-black dark:text-white tabular-nums">
                            {String(activeIdx + 1).padStart(2, '0')} /{' '}
                            {String(filteredPosts.length).padStart(2, '0')}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => stepCarousel(1)}
                          disabled={filteredPosts.length <= 1}
                          aria-label="Next note"
                          className="min-h-[44px] min-w-[44px] rounded-full border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-black hover:border-black dark:hover:border-white disabled:opacity-35 text-black dark:text-white flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>

                      {/* MOBILE EXPANDED READER / EDITOR SHEET */}
                      {expandedPosts.length > 0 && (
                        <div ref={mobileReaderRef} className="lg:hidden space-y-4 pt-2 max-w-3xl mx-auto">
                          {expandedPosts.map(post => {
                            const sch = scheduleByPostId.get(post.id);
                            const isEditing = editingPostId === post.id;
                            const isRtl =
                              deck.language === 'ur' ||
                              /[\u0600-\u06FF]{8,}/.test(post.formattedPost);

                            return (
                              <div
                                key={post.id}
                                className="border border-neutral-200 dark:border-neutral-800 rounded-2xl bg-white dark:bg-black overflow-hidden"
                              >
                                <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 flex items-center justify-between gap-2">
                                  <div className="text-xs text-neutral-600 dark:text-neutral-400 flex items-center gap-2 tabular-nums">
                                    <span className="font-bold text-black dark:text-white">
                                      Note {String(post.order).padStart(2, '0')}
                                    </span>
                                    {sch && <span>· {sch.scheduledDate}</span>}
                                  </div>

                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        isEditing ? setEditingPostId(null) : handleStartEdit(post)
                                      }
                                      className="min-h-[38px] px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-black text-xs font-semibold text-black dark:text-white cursor-pointer"
                                    >
                                      {isEditing ? 'Cancel' : 'Edit'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => toggleExpand(post.id)}
                                      aria-label="Collapse note"
                                      className="min-h-[38px] min-w-[38px] rounded-lg flex items-center justify-center text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer"
                                    >
                                      <X className="w-4 h-4" />
                                    </button>
                                  </div>
                                </div>

                                {isEditing ? (
                                  <div className="p-4 space-y-3">
                                    <label className="block space-y-1 text-xs">
                                      <span className="font-semibold text-neutral-700 dark:text-neutral-300">
                                        Topic
                                      </span>
                                      <input
                                        type="text"
                                        value={editTopic}
                                        onChange={e => setEditTopic(e.target.value)}
                                        className="w-full min-h-[44px] rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-black px-3 text-sm text-black dark:text-white"
                                      />
                                    </label>
                                    <label className="block space-y-1 text-xs">
                                      <span className="font-semibold text-neutral-700 dark:text-neutral-300">
                                        Paragraphs (blank line separates paragraphs)
                                      </span>
                                      <textarea
                                        value={editParagraphsText}
                                        onChange={e => setEditParagraphsText(e.target.value)}
                                        rows={10}
                                        dir={isRtl ? 'rtl' : 'ltr'}
                                        className={`w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-black p-3 text-sm leading-relaxed text-black dark:text-white ${
                                          isRtl ? 'font-urdu text-right' : ''
                                        }`}
                                      />
                                    </label>
                                    <div className="flex justify-end gap-2">
                                      <button
                                        type="button"
                                        onClick={() => setEditingPostId(null)}
                                        className="min-h-[44px] px-3 text-xs text-neutral-600 dark:text-neutral-400 cursor-pointer"
                                      >
                                        Cancel
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleSaveEdit(post.id)}
                                        className="min-h-[44px] px-4 rounded-lg bg-[#F7F04C] text-black border border-black text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                                      >
                                        <Save className="w-3.5 h-3.5" />
                                        <span>Save</span>
                                      </button>
                                    </div>
                                  </div>
                                ) : (
                                  <div className="p-5">
                                    <div
                                      dir={isRtl ? 'rtl' : 'ltr'}
                                      className={`whitespace-pre-wrap text-[15px] leading-[1.75] text-black dark:text-white ${
                                        isRtl
                                          ? 'font-urdu text-[19px] text-right leading-[2.35]'
                                          : 'text-left'
                                      }`}
                                    >
                                      {post.formattedPost}
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* CENTERED STACKED PANE (Desktop): Active Note Reader & Editor Folio */}
                    <div
                      ref={desktopReaderRef}
                      className="hidden lg:block max-w-4xl mx-auto w-full border border-neutral-200 dark:border-neutral-800 rounded-2xl bg-white dark:bg-black overflow-hidden"
                    >
                      {!activeDesktopPost ? (
                        <div className="p-12 text-center space-y-3 flex flex-col items-center justify-center min-h-[260px]">
                          <FileText className="w-8 h-8 text-black dark:text-white" />
                          <h3 className="font-bold text-2xl text-black dark:text-white">
                            No Note Selected
                          </h3>
                          <p className="text-sm text-neutral-600 dark:text-neutral-400 max-w-md">
                            Scroll or click any card in the circular deck above to inspect its full Wisdom Lounge post.
                          </p>
                        </div>
                      ) : (() => {
                        const sch = scheduleByPostId.get(activeDesktopPost.id);
                        const isEditing = editingPostId === activeDesktopPost.id;
                        const isRtl =
                          deck.language === 'ur' ||
                          /[\u0600-\u06FF]{8,}/.test(activeDesktopPost.formattedPost);

                        return (
                          <div>
                            <div className="px-6 py-3.5 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 flex items-center justify-between gap-3">
                              <div className="text-xs text-neutral-600 dark:text-neutral-400 flex flex-wrap items-center gap-x-2 tabular-nums">
                                <span className="font-bold text-black dark:text-white">
                                  Note {String(activeDesktopPost.order).padStart(2, '0')}
                                </span>
                                {sch && (
                                  <>
                                    <span>·</span>
                                    <span>
                                      {sch.scheduledDate} ({sch.dayOfWeek.slice(0, 3)}, {sch.timeSlot})
                                    </span>
                                  </>
                                )}
                                <span>·</span>
                                <span>
                                  {deck.language === 'ur'
                                    ? '~97% faithful Urdu'
                                    : typeof activeDesktopPost.originalityPct === 'number'
                                    ? `~${activeDesktopPost.originalityPct}% original wording`
                                    : 'Verbatim excerpt'}
                                </span>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    isEditing
                                      ? setEditingPostId(null)
                                      : handleStartEdit(activeDesktopPost)
                                  }
                                  className="min-h-[40px] px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-black hover:border-black dark:hover:border-white text-xs font-semibold text-black dark:text-white inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                  {isEditing ? <X className="w-3.5 h-3.5" /> : <Edit3 className="w-3.5 h-3.5" />}
                                  <span>{isEditing ? 'Cancel' : 'Edit'}</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopy(activeDesktopPost.formattedPost, activeDesktopPost.id)
                                  }
                                  className="min-h-[40px] px-3.5 rounded-lg bg-[#F7F04C] hover:bg-[#FCF65E] text-black border border-black text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                                >
                                  {copiedId === activeDesktopPost.id ? (
                                    <Check className="w-3.5 h-3.5" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                  <span>{copiedId === activeDesktopPost.id ? 'Copied' : 'Copy Post'}</span>
                                </button>
                              </div>
                            </div>

                            {isEditing ? (
                              <div className="p-6 space-y-4">
                                <label className="block space-y-1 text-xs">
                                  <span className="font-semibold text-neutral-700 dark:text-neutral-300">Topic</span>
                                  <input
                                    type="text"
                                    value={editTopic}
                                    onChange={e => setEditTopic(e.target.value)}
                                    className="w-full min-h-[44px] rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-black px-3 text-sm text-black dark:text-white"
                                  />
                                </label>
                                <label className="block space-y-1 text-xs">
                                  <span className="font-semibold text-neutral-700 dark:text-neutral-300">
                                    Paragraphs (separate with blank lines — ✦ added automatically)
                                  </span>
                                  <textarea
                                    value={editParagraphsText}
                                    onChange={e => setEditParagraphsText(e.target.value)}
                                    rows={14}
                                    dir={isRtl ? 'rtl' : 'ltr'}
                                    className={`w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-black p-3.5 text-sm leading-relaxed text-black dark:text-white ${
                                      isRtl ? 'font-urdu text-right' : ''
                                    }`}
                                  />
                                </label>
                                <div className="flex justify-end">
                                  <button
                                    type="button"
                                    onClick={() => handleSaveEdit(activeDesktopPost.id)}
                                    className="min-h-[44px] px-5 rounded-lg bg-[#F7F04C] hover:bg-[#FCF65E] text-black border border-black text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                                  >
                                    <Save className="w-3.5 h-3.5" />
                                    <span>Save Format</span>
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div
                                dir={isRtl ? 'rtl' : 'ltr'}
                                className={`p-7 sm:p-8 whitespace-pre-wrap text-base leading-[1.8] text-black dark:text-white ${
                                  isRtl
                                    ? 'font-urdu text-[20px] text-right leading-[2.38]'
                                    : 'text-left'
                                }`}
                              >
                                {activeDesktopPost.formattedPost}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* TAB 2: POSTING SCHEDULE */}
          {subTab === 'schedule' && (
            <div className="space-y-5">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 pb-4 border-b border-neutral-200 dark:border-neutral-800">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
                  <label className="space-y-1 text-xs">
                    <span className="font-semibold text-neutral-700 dark:text-neutral-300">Repeat Cadence</span>
                    <select
                      value={cadence}
                      onChange={e => setCadence(e.target.value as WisdomNotesCadence)}
                      className="w-full min-h-[44px] rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-black px-3 text-xs text-black dark:text-white"
                    >
                      <option value="daily">Daily</option>
                      <option value="every_other_day">Every other day</option>
                      <option value="three_per_week">3× / week (Mon, Wed, Fri)</option>
                      <option value="twice_per_week">2× / week (Tue, Fri)</option>
                      <option value="weekly">Weekly</option>
                    </select>
                  </label>
                  <label className="space-y-1 text-xs">
                    <span className="font-semibold text-neutral-700 dark:text-neutral-300">Start Date</span>
                    <input
                      type="date"
                      value={startDate}
                      onChange={e => setStartDate(e.target.value)}
                      className="w-full min-h-[44px] rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-black px-3 text-xs text-black dark:text-white"
                    />
                  </label>
                  <label className="space-y-1 text-xs">
                    <span className="font-semibold text-neutral-700 dark:text-neutral-300">Preferred Time</span>
                    <input
                      type="text"
                      value={preferredTime}
                      onChange={e => setPreferredTime(e.target.value)}
                      className="w-full min-h-[44px] rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-black px-3 text-xs text-black dark:text-white"
                    />
                  </label>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleRecomputeSchedule}
                    className="min-h-[44px] px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-black hover:border-black dark:hover:border-white text-xs font-semibold text-black dark:text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Reschedule</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleCopy(exportWisdomNotesScheduleOnly(deck), 'schedule')}
                    className="min-h-[44px] px-4 rounded-lg bg-[#F7F04C] hover:bg-[#FCF65E] text-black border border-black text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                  >
                    {copiedId === 'schedule' ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedId === 'schedule' ? 'Copied' : 'Copy Plan'}</span>
                  </button>
                </div>
              </div>

              {/* Clean Tabular/List Schedule */}
              <div className="divide-y divide-neutral-200 dark:divide-neutral-800 border-y border-neutral-200 dark:border-neutral-800">
                {deck.schedule.map(item => {
                  const post = deck.posts.find(p => p.id === item.postId);
                  return (
                    <div
                      key={item.postId}
                      className="py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <button
                          type="button"
                          onClick={() => handleTogglePosted(item.postId)}
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900 shrink-0 cursor-pointer -mt-1"
                          aria-label={item.posted ? 'Mark as planned' : 'Mark as posted'}
                        >
                          {item.posted ? (
                            <CheckCircle2 className="w-5 h-5 text-black dark:text-white" />
                          ) : (
                            <Circle className="w-5 h-5 text-neutral-400 dark:text-neutral-500" />
                          )}
                        </button>

                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-black dark:text-white font-semibold tabular-nums">
                            <span>{item.scheduledDate}</span>
                            <span>·</span>
                            <span>{item.dayOfWeek}</span>
                            <span>·</span>
                            <span>{item.timeSlot}</span>
                          </div>
                          <h3
                            className={`font-bold text-lg text-black dark:text-white leading-snug ${
                              item.posted ? 'line-through opacity-50' : ''
                            }`}
                          >
                            {item.order}. {post?.topic || 'Untitled Note'}
                          </h3>
                          <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
                            {item.channel} — {item.rationale}
                          </p>
                        </div>
                      </div>

                      {post && (
                        <button
                          type="button"
                          onClick={() => handleCopy(post.formattedPost, `sch-${post.id}`)}
                          className="min-h-[44px] px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-black hover:border-black dark:hover:border-white text-xs font-semibold text-black dark:text-white inline-flex items-center gap-1.5 shrink-0 self-start sm:self-center cursor-pointer"
                        >
                          {copiedId === `sch-${post.id}` ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedId === `sch-${post.id}` ? 'Copied' : 'Copy Post'}</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
