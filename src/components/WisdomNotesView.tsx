import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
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
  AlertCircle,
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
  recomputeWisdomNoteSchedule,
} from '../utils/wisdomNoteFormatter';
import { loadBlcBookPages } from '../utils/blcLiteralStorage';
import { fetchWithRetry } from '../utils/fetchWithRetry';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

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

function countWords(paragraphs: string[]): number {
  const words = paragraphs.join(' ').trim().split(/\s+/).filter(Boolean);
  return words.length;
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
  const { isUrdu } = useLanguage();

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
  const [languageMode, setLanguageMode] = useState<WisdomNotesLanguageMode>(() => {
    if (savedDeck?.language) return savedDeck.language;
    return isUrdu ? 'ur' : 'auto';
  });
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

  // Minimized-by-default accordion & quick discovery controls
  const [expandedPostIds, setExpandedPostIds] = useState<Set<string>>(() => new Set());
  const [noteSearch, setNoteSearch] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'planned' | 'posted'>('all');

  // Sync local state when switching books or loading saved deck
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
      setLanguageMode(isUrdu ? 'ur' : 'auto');
    }
    setEditingPostId(null);
    setExpandedPostIds(new Set());
    setNoteSearch('');
    setStatusFilter('all');
    setConfirmDelete(false);
    setErrorMsg(null);
  }, [savedDeck, bookTitle, isUrdu]);

  // Load BLC pages from Firestore when a BLC plan is linked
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
    const nextSchedule = deck.schedule.map(item =>
      item.postId === postId ? { ...item, posted: !item.posted } : item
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
    setEditingPostId(post.id);
    setEditTopic(post.topic);
    setEditParagraphsText(post.paragraphs.join('\n\n'));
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
  const safeFileSlug = bookTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'wisdom-notes';

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E2D4C3]">
        <div className="space-y-1 min-w-0">
          <p className="text-[11px] font-sans-ui font-semibold uppercase tracking-[0.14em] text-[#8C5A2B]">
            Wisdom Notes
          </p>
          <h1 className="font-serif-display font-bold text-2xl sm:text-3xl text-[#2A1E17] leading-tight">
            {bookTitle}
          </h1>
          <p className="text-xs font-sans-ui text-[#7A6B5D] flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span>{author}</span>
            {deck && (
              <>
                <span>·</span>
                <span>{deck.posts.length} posts</span>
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
                className="min-h-[44px] px-3.5 rounded-lg border border-[#D8C8B4] bg-[#FBF7EE] hover:bg-[#F4EDE2] text-xs font-medium text-[#2A1E17] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                {copiedId === 'all-posts' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[#8C5A2B]" />
                )}
                <span>{copiedId === 'all-posts' ? 'Copied All' : 'Copy All'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleDownloadFile(exportWisdomNotesText(deck), `${safeFileSlug}-wisdom-notes.txt`)}
                className="min-h-[44px] px-3.5 rounded-lg border border-[#D8C8B4] bg-[#FBF7EE] hover:bg-[#F4EDE2] text-xs font-medium text-[#2A1E17] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#8C5A2B]" />
                <span>Export .txt</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setShowConfig(v => !v)}
            className="min-h-[44px] px-4 rounded-lg bg-[#2A1E17] hover:bg-[#3D2C22] text-[#FBF7EE] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#D4A373]" />
            <span>{deck ? (showConfig ? 'Hide Generator' : 'New Deck') : 'Generate Deck'}</span>
          </button>
        </div>
      </div>

      {/* Sync / Auth Notice (compact inline hairline note) */}
      {!isBlcAuthorized && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-[#E8DDCB] text-xs text-[#6B5B4D]">
          <span>Sign in with an authorized Google account to save Wisdom Notes decks across devices.</span>
          <button
            type="button"
            onClick={signInWithGoogle}
            className="min-h-[40px] px-3.5 rounded-lg border border-[#D8C8B4] bg-[#F4EDE2] hover:bg-[#E8DDCB] text-[#2A1E17] font-medium whitespace-nowrap w-fit cursor-pointer"
          >
            Sign In
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-900 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
          <span className="flex-1">{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-red-700 hover:text-red-900 cursor-pointer"
            aria-label="Dismiss error"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Generator Panel */}
      {showConfig && (
        <section className="border border-[#E2D4C3] bg-[#F4EDE2]/70 rounded-xl p-4 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-serif-display font-bold text-xl text-[#2A1E17]">
                Generate Verbatim Wisdom Notes
              </h2>
              <p className="text-xs font-sans-ui text-[#6B5B4D] mt-0.5">
                Extracts ~97% original book wording into The Wisdom Lounge format with a complete sharing schedule.
              </p>
            </div>
            {isSaving && (
              <span className="text-xs text-[#8C5A2B] inline-flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Saving...
              </span>
            )}
          </div>

          {/* Source Picker */}
          <div className="space-y-2">
            <label className="block text-[11px] font-sans-ui font-semibold uppercase tracking-wider text-[#6B5B4D]">
              Text Source
            </label>
            <div className="flex flex-wrap gap-2">
              {analysis && (
                <button
                  type="button"
                  onClick={() => setSourceOption('auto_analysis')}
                  className={`min-h-[44px] px-3.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                    sourceOption === 'auto_analysis'
                      ? 'bg-[#2A1E17] text-[#FBF7EE] border-[#2A1E17]'
                      : 'bg-[#FBF7EE] text-[#2A1E17] border-[#D8C8B4] hover:border-[#8C5A2B]'
                  }`}
                >
                  Analysis Extract ({Math.round(analysisSource.text.length / 1000)}k chars)
                </button>
              )}

              {blcPlan && (
                <button
                  type="button"
                  onClick={() => setSourceOption('blc_pages')}
                  className={`min-h-[44px] px-3.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
                    sourceOption === 'blc_pages'
                      ? 'bg-[#2A1E17] text-[#FBF7EE] border-[#2A1E17]'
                      : 'bg-[#FBF7EE] text-[#2A1E17] border-[#D8C8B4] hover:border-[#8C5A2B]'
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
                className={`min-h-[44px] px-3.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                  sourceOption === 'custom'
                    ? 'bg-[#2A1E17] text-[#FBF7EE] border-[#2A1E17]'
                    : 'bg-[#FBF7EE] text-[#2A1E17] border-[#D8C8B4] hover:border-[#8C5A2B]'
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
                placeholder="Paste chapters or passages from the book to preserve verbatim in Wisdom Notes..."
                className="w-full mt-2 rounded-lg border border-[#D8C8B4] bg-[#FBF7EE] p-3 text-sm font-serif-body text-[#2A1E17] placeholder-[#9A8B7C] focus:outline-none focus:border-[#8C5A2B]"
              />
            )}

            {sourceOption !== 'custom' && activeSource.text.length < 120 && !blcPagesLoading && (
              <p className="text-xs text-[#8C5A2B] pt-1">
                No extracted text found in this source yet. Choose &ldquo;Paste Excerpt&rdquo;
                {onOpenImport ? ' or upload the manuscript.' : '.'}
              </p>
            )}
          </div>

          {/* Controls Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <label className="space-y-1.5 text-xs">
              <span className="font-semibold text-[#5E5043] uppercase tracking-wider text-[11px]">
                Number of Posts
              </span>
              <select
                value={postCount}
                onChange={e => setPostCount(Number(e.target.value))}
                className="w-full min-h-[44px] rounded-lg border border-[#D8C8B4] bg-[#FBF7EE] px-3 text-sm text-[#2A1E17] focus:outline-none focus:border-[#8C5A2B]"
              >
                {[5, 8, 10, 12, 15, 20].map(n => (
                  <option key={n} value={n}>
                    {n} posts
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="font-semibold text-[#5E5043] uppercase tracking-wider text-[11px]">
                Posting Cadence
              </span>
              <select
                value={cadence}
                onChange={e => setCadence(e.target.value as WisdomNotesCadence)}
                className="w-full min-h-[44px] rounded-lg border border-[#D8C8B4] bg-[#FBF7EE] px-3 text-sm text-[#2A1E17] focus:outline-none focus:border-[#8C5A2B]"
              >
                <option value="daily">Daily</option>
                <option value="every_other_day">Every other day</option>
                <option value="three_per_week">3× / week (Mon, Wed, Fri)</option>
                <option value="twice_per_week">2× / week (Tue, Fri)</option>
                <option value="weekly">Weekly</option>
              </select>
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="font-semibold text-[#5E5043] uppercase tracking-wider text-[11px]">
                Start Date
              </span>
              <input
                type="date"
                value={startDate}
                onChange={e => setStartDate(e.target.value)}
                className="w-full min-h-[44px] rounded-lg border border-[#D8C8B4] bg-[#FBF7EE] px-3 text-sm text-[#2A1E17] focus:outline-none focus:border-[#8C5A2B]"
              />
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="font-semibold text-[#5E5043] uppercase tracking-wider text-[11px]">
                Preferred Time
              </span>
              <input
                type="text"
                value={preferredTime}
                onChange={e => setPreferredTime(e.target.value)}
                placeholder="08:30 AM"
                className="w-full min-h-[44px] rounded-lg border border-[#D8C8B4] bg-[#FBF7EE] px-3 text-sm text-[#2A1E17] focus:outline-none focus:border-[#8C5A2B]"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <label className="space-y-1.5 text-xs">
              <span className="font-semibold text-[#5E5043] uppercase tracking-wider text-[11px]">
                Language
              </span>
              <select
                value={languageMode}
                onChange={e => setLanguageMode(e.target.value as WisdomNotesLanguageMode)}
                className="w-full min-h-[44px] rounded-lg border border-[#D8C8B4] bg-[#FBF7EE] px-3 text-sm text-[#2A1E17] focus:outline-none focus:border-[#8C5A2B]"
              >
                <option value="auto">Auto (match book)</option>
                <option value="en">English</option>
                <option value="ur">Urdu (اردو)</option>
              </select>
            </label>

            <label className="sm:col-span-2 space-y-1.5 text-xs">
              <span className="font-semibold text-[#5E5043] uppercase tracking-wider text-[11px]">
                Optional Focus
              </span>
              <input
                type="text"
                value={focusNotes}
                onChange={e => setFocusNotes(e.target.value)}
                placeholder="e.g., focus on passages about patience, community, and leadership"
                className="w-full min-h-[44px] rounded-lg border border-[#D8C8B4] bg-[#FBF7EE] px-3 text-sm text-[#2A1E17] placeholder-[#9A8B7C] focus:outline-none focus:border-[#8C5A2B]"
              />
            </label>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
            <p className="text-[11px] font-sans-ui text-[#7A6B5D]">
              Exact template applied: ✦ Wisdom Notes ✦ · ۞ Topic ۞ · ۞ Author ۞ · ✦ P1… · THE WISDOM LOUNGE
            </p>
            <button
              type="button"
              onClick={handleGenerate}
              disabled={isGenerating}
              className="min-h-[44px] px-5 rounded-lg bg-[#2A1E17] hover:bg-[#3D2C22] disabled:opacity-60 text-[#FBF7EE] text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-[#D4A373]" />
                  <span>Crafting Wisdom Notes...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 text-[#D4A373]" />
                  <span>{deck ? 'Regenerate Wisdom Notes' : 'Generate Wisdom Notes'}</span>
                </>
              )}
            </button>
          </div>
        </section>
      )}

      {/* Deck Tabs & Content */}
      {deck && (
        <div className="space-y-5">
          {/* Clean underline segmented tabs */}
          <div className="flex items-center justify-between gap-4 border-b border-[#E2D4C3]">
            <div className="flex items-center gap-6">
              <button
                type="button"
                onClick={() => setSubTab('posts')}
                className={`min-h-[44px] text-sm font-sans-ui inline-flex items-center gap-2 border-b-2 transition-colors whitespace-nowrap cursor-pointer -mb-px ${
                  subTab === 'posts'
                    ? 'border-[#8C5A2B] text-[#2A1E17] font-semibold'
                    : 'border-transparent text-[#7A6B5D] hover:text-[#2A1E17]'
                }`}
              >
                <FileText className="w-4 h-4" />
                <span>Posts ({deck.posts.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setSubTab('schedule')}
                className={`min-h-[44px] text-sm font-sans-ui inline-flex items-center gap-2 border-b-2 transition-colors whitespace-nowrap cursor-pointer -mb-px ${
                  subTab === 'schedule'
                    ? 'border-[#8C5A2B] text-[#2A1E17] font-semibold'
                    : 'border-transparent text-[#7A6B5D] hover:text-[#2A1E17]'
                }`}
              >
                <Calendar className="w-4 h-4" />
                <span>Posting Plan ({postedCount}/{deck.posts.length})</span>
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
                    className="min-h-[36px] px-2.5 rounded-lg bg-red-600 text-white font-medium cursor-pointer"
                  >
                    Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="min-h-[36px] px-2 text-[#6B5B4D] hover:text-[#2A1E17] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="min-h-[44px] px-2 text-xs text-[#8C7A6B] hover:text-red-700 inline-flex items-center gap-1 cursor-pointer"
                  title="Delete Wisdom Notes deck"
                >
                  <Trash2 className="w-4 h-4" />
                  <span className="hidden sm:inline">Delete</span>
                </button>
              )
            )}
          </div>

          {deck.strategySummary && (
            <p className="font-serif-body text-sm text-[#5E5043] leading-relaxed max-w-3xl">
              {deck.strategySummary}
            </p>
          )}

          {/* TAB 1: POSTS (minimized by default for fast scanning & lookup) */}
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

            const allExpanded =
              filteredPosts.length > 0 &&
              filteredPosts.every(p => expandedPostIds.has(p.id));

            const toggleExpand = (postId: string) => {
              setExpandedPostIds(prev => {
                const next = new Set(prev);
                if (next.has(postId)) next.delete(postId);
                else next.add(postId);
                return next;
              });
            };

            const toggleExpandAll = () => {
              if (allExpanded) {
                setExpandedPostIds(new Set());
              } else {
                setExpandedPostIds(new Set(filteredPosts.map(p => p.id)));
              }
            };

            return (
              <div className="space-y-3">
                {/* Compact Search / Filter / Expand Toolbar */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="relative flex-1 max-w-md">
                    <Search className="w-4 h-4 text-[#8C7A6B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={noteSearch}
                      onChange={e => setNoteSearch(e.target.value)}
                      placeholder="Find a note by topic or phrase..."
                      className="w-full min-h-[40px] pl-9 pr-8 rounded-lg border border-[#D8C8B4] bg-[#FBF7EE] text-xs font-sans-ui text-[#2A1E17] placeholder-[#9A8B7C] focus:outline-none focus:border-[#8C5A2B]"
                    />
                    {noteSearch && (
                      <button
                        type="button"
                        onClick={() => setNoteSearch('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#8C7A6B] hover:text-[#2A1E17] cursor-pointer"
                        aria-label="Clear search"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2">
                    <div className="inline-flex items-center rounded-lg border border-[#D8C8B4] bg-[#F4EDE2]/70 p-0.5 text-xs">
                      {(['all', 'planned', 'posted'] as const).map(mode => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setStatusFilter(mode)}
                          className={`min-h-[34px] px-2.5 rounded-md font-medium capitalize transition-colors cursor-pointer ${
                            statusFilter === mode
                              ? 'bg-[#2A1E17] text-[#FBF7EE]'
                              : 'text-[#6B5B4D] hover:text-[#2A1E17]'
                          }`}
                        >
                          {mode}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={toggleExpandAll}
                      className="min-h-[36px] px-2.5 text-xs font-medium text-[#8C5A2B] hover:text-[#2A1E17] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      {allExpanded ? (
                        <>
                          <ChevronUp className="w-3.5 h-3.5" />
                          <span>Collapse all</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown className="w-3.5 h-3.5" />
                          <span>Expand all</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Minimized-by-default hairline accordion list */}
                {filteredPosts.length === 0 ? (
                  <p className="py-10 text-center text-sm text-[#7A6B5D] border-y border-[#E2D4C3]">
                    No Wisdom Notes match your filter.
                  </p>
                ) : (
                  <div className="border-y border-[#E2D4C3] divide-y divide-[#E2D4C3]">
                    {filteredPosts.map(post => {
                      const sch = scheduleByPostId.get(post.id);
                      const isExpanded = expandedPostIds.has(post.id) || editingPostId === post.id;
                      const isEditing = editingPostId === post.id;
                      const isRtl =
                        deck.language === 'ur' || /[\u0600-\u06FF]{8,}/.test(post.formattedPost);
                      const wordCount = countWords(post.paragraphs);

                      return (
                        <article key={post.id} className="bg-[#FBF7EE]">
                          {/* Compact Collapsed Header Row (tap anywhere to expand/collapse) */}
                          <div
                            role="button"
                            tabIndex={0}
                            aria-expanded={isExpanded}
                            onClick={() => toggleExpand(post.id)}
                            onKeyDown={e => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                toggleExpand(post.id);
                              }
                            }}
                            className={`px-3 sm:px-4 py-3.5 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                              isExpanded ? 'bg-[#F4EDE2]/80' : 'hover:bg-[#F4EDE2]/50'
                            }`}
                          >
                            <div className="flex items-start gap-3 min-w-0 flex-1">
                              <span className="font-sans-ui text-xs font-semibold text-[#8C5A2B] tabular-nums pt-1 shrink-0 w-6">
                                {String(post.order).padStart(2, '0')}
                              </span>

                              <div className="min-w-0 flex-1 space-y-0.5">
                                <h3
                                  dir={isRtl ? 'rtl' : 'ltr'}
                                  className={`font-serif-display font-bold text-base sm:text-lg text-[#2A1E17] leading-snug ${
                                    sch?.posted ? 'line-through opacity-60' : ''
                                  } ${isRtl ? 'font-urdu text-right' : 'truncate sm:whitespace-normal'}`}
                                >
                                  {post.topic}
                                </h3>
                                <p className="text-[11px] font-sans-ui text-[#7A6B5D] flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                  {sch && (
                                    <span>
                                      {sch.scheduledDate} · {sch.dayOfWeek.slice(0, 3)}
                                    </span>
                                  )}
                                  {sch && <span>·</span>}
                                  <span>{post.paragraphs.length} paras</span>
                                  <span>·</span>
                                  <span>{wordCount} words</span>
                                  {post.sourceRefs?.length > 0 && (
                                    <>
                                      <span className="hidden sm:inline">·</span>
                                      <span className="hidden sm:inline truncate max-w-[200px]">
                                        {post.sourceRefs[0]}
                                      </span>
                                    </>
                                  )}
                                </p>
                              </div>
                            </div>

                            <div
                              className="flex items-center gap-1 shrink-0"
                              onClick={e => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => handleTogglePosted(post.id)}
                                title={sch?.posted ? 'Mark as planned' : 'Mark as posted'}
                                aria-label={sch?.posted ? 'Mark as planned' : 'Mark as posted'}
                                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-[#E8DDCB] cursor-pointer"
                              >
                                {sch?.posted ? (
                                  <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                                ) : (
                                  <Circle className="w-4 h-4 text-[#B8A692]" />
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={() => handleCopy(post.formattedPost, post.id)}
                                title="Copy formatted post"
                                aria-label="Copy formatted post"
                                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-[#E8DDCB] text-[#5E5043] hover:text-[#2A1E17] cursor-pointer"
                              >
                                {copiedId === post.id ? (
                                  <Check className="w-4 h-4 text-emerald-700" />
                                ) : (
                                  <Copy className="w-4 h-4" />
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={() => toggleExpand(post.id)}
                                aria-label={isExpanded ? 'Collapse note' : 'Expand note'}
                                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-[#E8DDCB] text-[#8C5A2B] cursor-pointer"
                              >
                                {isExpanded ? (
                                  <ChevronUp className="w-4 h-4" />
                                ) : (
                                  <ChevronDown className="w-4 h-4" />
                                )}
                              </button>
                            </div>
                          </div>

                          {/* Expanded Post Body */}
                          {isExpanded && (
                            <div className="border-t border-[#E8DDCB] bg-[#FBF7EE]">
                              {isEditing ? (
                                <div className="p-4 sm:p-6 space-y-3">
                                  <label className="block space-y-1 text-xs">
                                    <span className="font-semibold text-[#5E5043]">Topic</span>
                                    <input
                                      type="text"
                                      value={editTopic}
                                      onChange={e => setEditTopic(e.target.value)}
                                      className="w-full min-h-[42px] rounded-lg border border-[#D8C8B4] bg-white px-3 text-sm text-[#2A1E17] focus:outline-none focus:border-[#8C5A2B]"
                                    />
                                  </label>
                                  <label className="block space-y-1 text-xs">
                                    <span className="font-semibold text-[#5E5043]">
                                      Paragraphs (separate each paragraph with a blank line — ✦ added automatically)
                                    </span>
                                    <textarea
                                      value={editParagraphsText}
                                      onChange={e => setEditParagraphsText(e.target.value)}
                                      rows={12}
                                      dir={isRtl ? 'rtl' : 'ltr'}
                                      className={`w-full rounded-lg border border-[#D8C8B4] bg-white p-3 text-sm leading-relaxed text-[#2A1E17] focus:outline-none focus:border-[#8C5A2B] ${
                                        isRtl ? 'font-urdu text-right' : 'font-serif-body'
                                      }`}
                                    />
                                  </label>
                                  <div className="flex justify-end gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setEditingPostId(null)}
                                      className="min-h-[42px] px-3 rounded-lg text-xs text-[#6B5B4D] hover:text-[#2A1E17] cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleSaveEdit(post.id)}
                                      className="min-h-[42px] px-4 rounded-lg bg-[#2A1E17] text-[#FBF7EE] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                                    >
                                      <Save className="w-3.5 h-3.5 text-[#D4A373]" />
                                      <span>Save Format</span>
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div className="px-4 sm:px-7 py-5 sm:py-6 space-y-4">
                                  <div
                                    dir={isRtl ? 'rtl' : 'ltr'}
                                    className={`whitespace-pre-wrap text-[15px] sm:text-base leading-[1.8] text-[#2A1E17] ${
                                      isRtl
                                        ? 'font-urdu text-right leading-[2.15]'
                                        : 'font-serif-body text-left'
                                    }`}
                                  >
                                    {post.formattedPost}
                                  </div>

                                  <div className="pt-3 border-t border-[#E8DDCB] flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <span className="text-[#7A6B5D]">
                                      {deck.language === 'ur'
                                        ? '~97% faithful Urdu'
                                        : typeof post.originalityPct === 'number'
                                        ? `~${post.originalityPct}% verbatim match`
                                        : 'Verbatim excerpt'}
                                      {sch ? ` · ${sch.timeSlot} · ${sch.channel}` : ''}
                                    </span>

                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => handleStartEdit(post)}
                                        className="min-h-[38px] px-3 rounded-lg border border-[#D8C8B4] bg-[#F4EDE2] hover:bg-[#E8DDCB] text-[#2A1E17] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                                      >
                                        <Edit3 className="w-3.5 h-3.5 text-[#8C5A2B]" />
                                        <span>Edit</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleCopy(post.formattedPost, post.id)}
                                        className="min-h-[38px] px-3.5 rounded-lg bg-[#2A1E17] hover:bg-[#3D2C22] text-[#FBF7EE] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                                      >
                                        {copiedId === post.id ? (
                                          <Check className="w-3.5 h-3.5 text-[#D4A373]" />
                                        ) : (
                                          <Copy className="w-3.5 h-3.5 text-[#D4A373]" />
                                        )}
                                        <span>{copiedId === post.id ? 'Copied' : 'Copy Post'}</span>
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}

          {/* TAB 2: POSTING SCHEDULE */}
          {subTab === 'schedule' && (
            <div className="space-y-5">
              {/* Schedule Recalculation Strip */}
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 pb-4 border-b border-[#E8DDCB]">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
                  <label className="space-y-1 text-xs">
                    <span className="font-semibold text-[#5E5043]">Cadence</span>
                    <select
                      value={cadence}
                      onChange={e => setCadence(e.target.value as WisdomNotesCadence)}
                      className="w-full min-h-[42px] rounded-lg border border-[#D8C8B4] bg-[#FBF7EE] px-3 text-xs text-[#2A1E17]"
                    >
                      <option value="daily">Daily</option>
                      <option value="every_other_day">Every other day</option>
                      <option value="three_per_week">3× / week (Mon, Wed, Fri)</option>
                      <option value="twice_per_week">2× / week (Tue, Fri)</option>
                      <option value="weekly">Weekly</option>
                    </select>
                  </label>
                  <label className="space-y-1 text-xs">
                    <span className="font-semibold text-[#5E5043]">Start Date</span>
                    <input
                      type="date"
                      value={startDate}
                      onChange={e => setStartDate(e.target.value)}
                      className="w-full min-h-[42px] rounded-lg border border-[#D8C8B4] bg-[#FBF7EE] px-3 text-xs text-[#2A1E17]"
                    />
                  </label>
                  <label className="space-y-1 text-xs">
                    <span className="font-semibold text-[#5E5043]">Time</span>
                    <input
                      type="text"
                      value={preferredTime}
                      onChange={e => setPreferredTime(e.target.value)}
                      className="w-full min-h-[42px] rounded-lg border border-[#D8C8B4] bg-[#FBF7EE] px-3 text-xs text-[#2A1E17]"
                    />
                  </label>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleRecomputeSchedule}
                    className="min-h-[42px] px-3.5 rounded-lg border border-[#D8C8B4] bg-[#F4EDE2] hover:bg-[#E8DDCB] text-xs font-medium text-[#2A1E17] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#8C5A2B]" />
                    <span>Reschedule</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleCopy(exportWisdomNotesScheduleOnly(deck), 'schedule')}
                    className="min-h-[42px] px-3.5 rounded-lg bg-[#2A1E17] hover:bg-[#3D2C22] text-[#FBF7EE] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    {copiedId === 'schedule' ? (
                      <Check className="w-3.5 h-3.5 text-[#D4A373]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-[#D4A373]" />
                    )}
                    <span>{copiedId === 'schedule' ? 'Copied' : 'Copy Plan'}</span>
                  </button>
                </div>
              </div>

              {/* Clean Hairline List */}
              <div className="divide-y divide-[#E2D4C3] border-y border-[#E2D4C3]">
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
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-[#F4EDE2] shrink-0 cursor-pointer -mt-1"
                          aria-label={item.posted ? 'Mark as planned' : 'Mark as posted'}
                        >
                          {item.posted ? (
                            <CheckCircle2 className="w-5 h-5 text-emerald-700" />
                          ) : (
                            <Circle className="w-5 h-5 text-[#B8A692]" />
                          )}
                        </button>

                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-sans-ui text-[#8C5A2B] font-medium">
                            <span className="tabular-nums">{item.scheduledDate}</span>
                            <span>·</span>
                            <span>{item.dayOfWeek}</span>
                            <span>·</span>
                            <span>{item.timeSlot}</span>
                          </div>
                          <h3
                            className={`font-serif-display font-bold text-lg text-[#2A1E17] leading-snug ${
                              item.posted ? 'line-through opacity-60' : ''
                            }`}
                          >
                            {item.order}. {post?.topic || 'Untitled Post'}
                          </h3>
                          <p className="text-xs font-sans-ui text-[#6B5B4D] leading-relaxed">
                            {item.channel} — {item.rationale}
                          </p>
                        </div>
                      </div>

                      {post && (
                        <button
                          type="button"
                          onClick={() => handleCopy(post.formattedPost, `sch-${post.id}`)}
                          className="min-h-[40px] px-3 rounded-lg border border-[#D8C8B4] bg-[#FBF7EE] hover:bg-[#F4EDE2] text-xs font-medium text-[#2A1E17] inline-flex items-center gap-1.5 shrink-0 self-start sm:self-center cursor-pointer"
                        >
                          {copiedId === `sch-${post.id}` ? (
                            <Check className="w-3.5 h-3.5 text-emerald-700" />
                          ) : (
                            <Copy className="w-3.5 h-3.5 text-[#8C5A2B]" />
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
