import React, { useEffect, useRef, useState } from 'react';
import {
  CheckSquare,
  ChevronRight,
  Image as ImageIcon,
  ListChecks,
  ListOrdered,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  BlcBookIndexEntry,
  BlcBookIndexSource,
  BlcLiteralPartSize,
  BlcPlan,
  BlcSessionPlan,
  ParsedPage,
} from '../types/blc';
import { loadBlcBookPages, saveBlcBookPages } from '../utils/blcLiteralStorage';
import {
  extractBookIndexFromBook,
  extractBookIndexFromPages,
  parseBookPages,
} from '../utils/blcBookParser';
import { BlcLiteralReaderPanel } from './BlcLiteralReaderPanel';
import { useAuth } from '../context/AuthContext';

interface BlcSessionDashboardProps {
  plan: BlcPlan;
  initialSessionNumber?: number;
  initialSessionView?: 'curriculum' | 'literal_text';
  onSessionRouteChange?: (sessionNumber: number, view: 'curriculum' | 'literal_text') => void;
  onToggleSessionComplete: (planId: string, sessionNumber: number) => void;
  onDeletePlan: (planId: string) => void;
  onUpdatePartSize?: (planId: string, partSize: BlcLiteralPartSize) => void;
  onSyncSessionChapters?: (planId: string, sessionNumber: number, chapters: string[]) => void;
  onUpdateBookIndex?: (
    planId: string,
    bookIndex: BlcBookIndexEntry[],
    bookIndexSource: BlcBookIndexSource
  ) => void;
}

const isUrduText = (text?: string): boolean => {
  if (!text) return false;
  const urduMatches = text.match(
    /[\u0679\u067E\u0686\u0688\u0691\u0698\u06A9\u06AF\u06BA\u06BE\u06C1-\u06C3\u06CC\u06D2\u06D3\u06D4]/g
  );
  const latinMatches = text.match(/[A-Za-z]/g);
  return (urduMatches?.length || 0) >= 3 && (urduMatches?.length || 0) * 1.2 >= (latinMatches?.length || 0);
};

export const BlcSessionDashboard: React.FC<BlcSessionDashboardProps> = ({
  plan,
  initialSessionNumber,
  initialSessionView,
  onSessionRouteChange,
  onToggleSessionComplete,
  onDeletePlan,
  onUpdatePartSize,
  onSyncSessionChapters,
  onUpdateBookIndex,
}) => {
  const [selectedSessionNum, setSelectedSessionNum] = useState<number>(() => {
    if (
      initialSessionNumber &&
      plan.sessions.some(s => s.sessionNumber === initialSessionNumber)
    ) {
      return initialSessionNumber;
    }
    const firstPending = plan.sessions.find(s => !s.completed);
    return firstPending ? firstPending.sessionNumber : plan.sessions[0]?.sessionNumber || 1;
  });

  const [sessionViewTab, setSessionViewTab] = useState<'curriculum' | 'literal_text'>(
    initialSessionView || 'curriculum'
  );
  const [literalPages, setLiteralPages] = useState<ParsedPage[] | null>(null);
  const [isLoadingPages, setIsLoadingPages] = useState<boolean>(true);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Frosted expandable roadmap state (supports mouse hover & click/tap pin)
  const [isRoadmapHovered, setIsRoadmapHovered] = useState(false);
  const [isRoadmapPinned, setIsRoadmapPinned] = useState(false);
  const roadmapContainerRef = useRef<HTMLDivElement>(null);
  const upgradedBookIndexIdsRef = useRef<Set<string>>(new Set());

  const { user, authReady, isBlcAuthorized } = useAuth();
  const isRoadmapExpanded = isRoadmapHovered || isRoadmapPinned;

  useEffect(() => {
    if (!authReady) return;
    if (!user || !isBlcAuthorized) {
      setLiteralPages(null);
      setIsLoadingPages(false);
      return;
    }

    let cancelled = false;
    setIsLoadingPages(true);
    loadBlcBookPages(plan.id)
      .then(loaded => {
        if (!cancelled) {
          setLiteralPages(loaded);
          setIsLoadingPages(false);
          if (
            loaded &&
            loaded.length > 0 &&
            onUpdateBookIndex &&
            (!plan.bookIndex?.length ||
              !plan.bookIndexSource ||
              plan.bookIndexSource === 'sessions_fallback') &&
            !upgradedBookIndexIdsRef.current.has(plan.id)
          ) {
            const extracted = extractBookIndexFromPages(loaded, plan.sessions, plan.bookTitle);
            if (extracted.source !== 'sessions_fallback' && extracted.entries.length >= 2) {
              upgradedBookIndexIdsRef.current.add(plan.id);
              onUpdateBookIndex(plan.id, extracted.entries, extracted.source);
            }
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLiteralPages(null);
          setIsLoadingPages(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [plan.id, authReady, user?.uid, isBlcAuthorized]);

  useEffect(() => {
    if (
      initialSessionNumber &&
      plan.sessions.some(s => s.sessionNumber === initialSessionNumber)
    ) {
      setSelectedSessionNum(initialSessionNumber);
    }
  }, [initialSessionNumber, plan.sessions]);

  useEffect(() => {
    if (initialSessionView) {
      setSessionViewTab(initialSessionView);
    }
  }, [initialSessionView]);

  useEffect(() => {
    const exists = plan.sessions.some(s => s.sessionNumber === selectedSessionNum);
    if (!exists && plan.sessions.length > 0) {
      const firstPending = plan.sessions.find(s => !s.completed);
      setSelectedSessionNum(
        firstPending ? firstPending.sessionNumber : plan.sessions[0].sessionNumber
      );
    }
    setConfirmDelete(false);
  }, [plan.id]);

  // Close pinned side panel on outside click or Escape key
  useEffect(() => {
    if (!isRoadmapPinned && !isRoadmapHovered) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (
        roadmapContainerRef.current &&
        !roadmapContainerRef.current.contains(e.target as Node)
      ) {
        setIsRoadmapPinned(false);
        setIsRoadmapHovered(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsRoadmapPinned(false);
        setIsRoadmapHovered(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isRoadmapPinned, isRoadmapHovered]);

  const handleAttachBookFile = async (file: File) => {
    const parsed = await parseBookPages(file);
    await saveBlcBookPages(plan.id, parsed.pages);
    setLiteralPages(parsed.pages);
    if (
      onUpdateBookIndex &&
      (!plan.bookIndex?.length ||
        !plan.bookIndexSource ||
        plan.bookIndexSource === 'sessions_fallback')
    ) {
      const extracted = extractBookIndexFromBook(
        { ...parsed, title: plan.bookTitle || parsed.title },
        plan.sessions
      );
      if (extracted.source !== 'sessions_fallback' && extracted.entries.length >= 2) {
        upgradedBookIndexIdsRef.current.add(plan.id);
        onUpdateBookIndex(plan.id, extracted.entries, extracted.source);
      }
    }
  };

  const activeSession: BlcSessionPlan | undefined =
    plan.sessions.find(s => s.sessionNumber === selectedSessionNum) || plan.sessions[0];

  const completedCount = plan.sessions.filter(s => s.completed).length;
  const totalSessions = plan.sessions.length;
  const progressPct = totalSessions > 0 ? Math.round((completedCount / totalSessions) * 100) : 0;

  if (!activeSession) {
    return null;
  }

  return (
    <div className="relative space-y-4 sm:space-y-5 pl-0 md:pl-14 2xl:pl-0">
      {/* Subtle touch backdrop when pinned open */}
      <div
        aria-hidden="true"
        onClick={() => {
          setIsRoadmapPinned(false);
          setIsRoadmapHovered(false);
        }}
        className={`fixed inset-0 z-30 bg-black/20 dark:bg-white/10 backdrop-blur-[2px] lg:hidden transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isRoadmapExpanded ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      />

      {/* Single Morphing Frosted Roadmap Pill <-> Expanded Panel */}
      <div
        ref={roadmapContainerRef}
        onPointerEnter={e => {
          if (e.pointerType === 'mouse') {
            setIsRoadmapHovered(true);
          }
        }}
        onPointerLeave={e => {
          if (e.pointerType === 'mouse') {
            setIsRoadmapHovered(false);
          }
        }}
        className="fixed bottom-[calc(82px+env(safe-area-inset-bottom))] left-3 md:bottom-auto md:left-4 md:top-1/2 md:-translate-y-1/2 z-40"
      >
        <aside
          aria-label="Session Roadmap"
          className={`relative overflow-hidden bg-white/92 dark:bg-neutral-950/92 backdrop-blur-2xl border flex flex-col origin-bottom-left md:origin-left transition-[width,height,border-radius,box-shadow,border-color,background-color] duration-[440ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isRoadmapExpanded
              ? 'w-[min(320px,calc(100vw-24px))] sm:w-[340px] h-[min(480px,68dvh)] md:h-[min(540px,76dvh)] rounded-[28px] border-black/20 dark:border-white/20 shadow-[0_24px_64px_-14px_rgba(0,0,0,0.28)] dark:shadow-[0_24px_64px_-14px_rgba(255,255,255,0.08)]'
              : 'w-[164px] h-[46px] md:w-[46px] md:h-[172px] rounded-[23px] border-black/25 dark:border-white/25 hover:border-black dark:hover:border-[#F7F04C] shadow-[0_12px_30px_-8px_rgba(0,0,0,0.22)] dark:shadow-[0_12px_30px_-8px_rgba(247,240,76,0.12)]'
          }`}
        >
          {/* Collapsed Pill Face inside the same morphing container */}
          <button
            type="button"
            data-magnetic-custom="true"
            onClick={() => setIsRoadmapPinned(true)}
            aria-expanded={isRoadmapExpanded}
            aria-label="Open Session Roadmap"
            className={`absolute inset-0 w-full h-full flex flex-row md:flex-col items-center justify-center gap-2 px-3 md:px-2 md:py-3 text-black dark:text-white cursor-pointer transition-opacity duration-200 ${
              isRoadmapExpanded
                ? 'opacity-0 pointer-events-none duration-150'
                : 'opacity-100 delay-150'
            }`}
          >
            <ListOrdered className="w-4 h-4 text-black dark:text-white shrink-0" />
            <span className="md:hidden text-xs font-semibold tracking-wide text-black dark:text-white select-none whitespace-nowrap">
              Roadmap
            </span>
            <span
              className="hidden md:inline text-[11px] font-semibold tracking-wide text-black dark:text-white select-none whitespace-nowrap"
              style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
            >
              Roadmap
            </span>
            <span className="text-[11px] md:text-[10px] font-bold tabular-nums bg-[#F7F04C] text-black px-1.5 py-0.5 rounded-full shrink-0">
              {activeSession.sessionNumber}/{totalSessions}
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-neutral-500 dark:text-neutral-400 shrink-0" />
          </button>

          {/* Expanded Drawer Content inside the same morphing container */}
          <div
            aria-hidden={!isRoadmapExpanded}
            className={`flex flex-col h-full w-[min(320px,calc(100vw-24px))] sm:w-[340px] transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              isRoadmapExpanded
                ? 'opacity-100 translate-y-0 delay-75 pointer-events-auto'
                : 'opacity-0 translate-y-1.5 pointer-events-none duration-150'
            }`}
          >
            {/* Panel Header */}
            <div className="px-5 py-4 border-b border-black/10 dark:border-white/10 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <span className="text-sm font-bold text-black dark:text-white block truncate">
                  Session Roadmap
                </span>
                <span className="text-[11px] text-neutral-600 dark:text-neutral-400 tabular-nums">
                  {completedCount}/{totalSessions} completed · {progressPct}%
                </span>
              </div>

              <button
                type="button"
                onClick={() => {
                  setIsRoadmapPinned(false);
                  setIsRoadmapHovered(false);
                }}
                aria-label="Collapse Session Roadmap"
                className="min-w-[36px] min-h-[36px] rounded-full bg-black/5 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/20 text-black dark:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Sessions List */}
            <div className="flex-1 overflow-y-auto p-2.5 space-y-1 scrollbar-none">
              {plan.sessions.map(session => {
                const isSelected = session.sessionNumber === activeSession.sessionNumber;
                return (
                  <div
                    key={session.sessionNumber}
                    onClick={() => {
                      setSelectedSessionNum(session.sessionNumber);
                      onSessionRouteChange?.(session.sessionNumber, sessionViewTab);
                      if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                        setIsRoadmapPinned(false);
                        setIsRoadmapHovered(false);
                      }
                    }}
                    className={`flex items-start gap-2.5 p-3 rounded-2xl transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-black dark:bg-white text-white dark:text-black'
                        : 'hover:bg-black/5 dark:hover:bg-white/10 text-black dark:text-white'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onToggleSessionComplete(plan.id, session.sessionNumber);
                      }}
                      title={session.completed ? 'Mark upcoming' : 'Mark completed'}
                      className={`mt-0.5 shrink-0 transition-colors cursor-pointer ${
                        isSelected
                          ? 'text-white dark:text-black hover:text-neutral-200 dark:hover:text-neutral-700'
                          : 'text-black dark:text-white hover:text-neutral-600 dark:hover:text-neutral-300'
                      }`}
                      aria-label={`Toggle completion for Session ${session.sessionNumber}`}
                    >
                      {session.completed ? (
                        <CheckSquare
                          className={`w-4 h-4 ${
                            isSelected ? 'text-[#F7F04C] dark:text-black' : 'text-black dark:text-[#F7F04C]'
                          }`}
                        />
                      ) : (
                        <Square
                          className={`w-4 h-4 ${
                            isSelected ? 'text-white/70 dark:text-black/70' : 'text-neutral-400 dark:text-neutral-500'
                          }`}
                        />
                      )}
                    </button>

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div
                        className={`flex items-center justify-between gap-2 text-[11px] tabular-nums ${
                          isSelected ? 'text-white/75 dark:text-black/75' : 'text-neutral-500 dark:text-neutral-400'
                        }`}
                      >
                        <span className="font-medium">
                          Session {session.sessionNumber}
                          {session.scheduledDate ? ` · ${session.scheduledDate}` : ''}
                        </span>
                        <span className="shrink-0">
                          pp. {session.startPage}–{session.endPage}
                        </span>
                      </div>

                      <p
                        className={`text-xs sm:text-[13px] leading-snug ${
                          session.completed
                            ? isSelected
                              ? 'line-through text-white/75 dark:text-black/75'
                              : 'line-through text-neutral-500 dark:text-neutral-400'
                            : isSelected
                            ? 'text-white dark:text-black font-semibold'
                            : 'text-black dark:text-white font-medium'
                        }`}
                      >
                        {session.title}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </aside>
      </div>

      {/* Circle Completion Bar */}
      <section className="bg-white dark:bg-black border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-lg sm:text-xl font-bold text-black dark:text-white tracking-tight truncate">
            {plan.circleName}
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate mt-0.5">{plan.bookTitle}</p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-3 md:gap-4 shrink-0">
          <div className="w-full sm:w-56 space-y-1.5">
            <div className="flex items-center justify-between text-xs font-medium text-black dark:text-white tabular-nums">
              <span>Circle Completion</span>
              <span>
                {completedCount}/{totalSessions} ({progressPct}%)
              </span>
            </div>
            <div className="w-full h-2 bg-neutral-200 dark:bg-neutral-800 border border-black/15 dark:border-white/15 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#F7F04C] transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              title="Delete circle"
              className="min-h-[38px] px-2.5 text-neutral-500 dark:text-neutral-400 hover:text-black dark:hover:text-white bg-white dark:bg-black hover:bg-neutral-100 dark:hover:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg transition-colors flex items-center justify-center gap-1.5 text-xs self-start sm:self-auto cursor-pointer"
              aria-label="Delete circle"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="sm:hidden">Delete</span>
            </button>
          ) : (
            <div className="min-h-[38px] flex items-center justify-center gap-2 bg-neutral-100 dark:bg-neutral-900 border border-black dark:border-white px-3 rounded-lg self-start sm:self-auto">
              <span className="text-xs font-medium text-black dark:text-white">Delete?</span>
              <button
                type="button"
                onClick={() => onDeletePlan(plan.id)}
                className="text-xs font-bold text-black dark:text-white hover:underline cursor-pointer"
              >
                Yes
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="text-xs text-neutral-600 dark:text-neutral-400 hover:underline cursor-pointer"
              >
                No
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Active Session Workspace (Full Clean Width) */}
      <div className="space-y-4">
        {/* Session Header & View Switch */}
        <div className="bg-white dark:bg-black border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <h3
                dir={isUrduText(activeSession.title) ? 'rtl' : 'ltr'}
                className={`${
                  isUrduText(activeSession.title)
                    ? 'font-urdu text-[24px] sm:text-[28px] leading-[2.2] text-right font-normal'
                    : 'text-xl sm:text-2xl font-bold leading-snug tracking-tight'
                } text-black dark:text-white`}
              >
                {activeSession.title}
              </h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
                Session {activeSession.sessionNumber}/{totalSessions} · pp. {activeSession.startPage}–
                {activeSession.endPage}
                {activeSession.scheduledDate ? ` · ${activeSession.scheduledDate}` : ''}
              </p>
            </div>

            <button
              type="button"
              onClick={() => onToggleSessionComplete(plan.id, activeSession.sessionNumber)}
              className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors flex items-center justify-center gap-1.5 shrink-0 cursor-pointer ${
                activeSession.completed
                  ? 'bg-[#F7F04C] text-black border-black'
                  : 'bg-white dark:bg-black text-black dark:text-white border-black/30 dark:border-white/30 hover:border-black dark:hover:border-[#F7F04C]'
              }`}
            >
              {activeSession.completed ? (
                <>
                  <CheckSquare className="w-3.5 h-3.5 text-black" />
                  <span>Completed</span>
                </>
              ) : (
                <>
                  <Square className="w-3.5 h-3.5 text-neutral-700 dark:text-neutral-300" />
                  <span>Mark Complete</span>
                </>
              )}
            </button>
          </div>

          <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setSessionViewTab('curriculum');
                onSessionRouteChange?.(activeSession.sessionNumber, 'curriculum');
              }}
              className={`min-h-[40px] px-3 py-2 text-xs font-semibold rounded-lg border transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                sessionViewTab === 'curriculum'
                  ? 'bg-black dark:bg-white text-white dark:text-black border-black dark:border-white'
                  : 'bg-neutral-50 dark:bg-neutral-950 text-black dark:text-white border-neutral-300 dark:border-neutral-700 hover:border-black dark:hover:border-white'
              }`}
            >
              <ListChecks
                className={`w-4 h-4 shrink-0 ${
                  sessionViewTab === 'curriculum' ? 'text-white dark:text-black' : 'text-neutral-700 dark:text-neutral-300'
                }`}
              />
              <span className="hidden sm:inline truncate">Session Plan &amp; Prompts</span>
              <span className="sm:hidden truncate">Plan &amp; Prompts</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSessionViewTab('literal_text');
                onSessionRouteChange?.(activeSession.sessionNumber, 'literal_text');
              }}
              className={`min-h-[42px] px-2.5 sm:px-3 py-2 text-xs font-semibold rounded-lg border transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                sessionViewTab === 'literal_text'
                  ? 'bg-black dark:bg-white text-white dark:text-black border-black dark:border-white'
                  : 'bg-neutral-50 dark:bg-neutral-950 text-black dark:text-white border-neutral-300 dark:border-neutral-700 hover:border-black dark:hover:border-white'
              }`}
            >
              <ImageIcon
                className={`w-4 h-4 shrink-0 ${
                  sessionViewTab === 'literal_text' ? 'text-white dark:text-black' : 'text-neutral-700 dark:text-neutral-300'
                }`}
              />
              <span className="hidden sm:inline truncate">Literal &amp; PNG Cards</span>
              <span className="sm:hidden truncate">Cards &amp; Study</span>
            </button>
          </div>
        </div>

        {sessionViewTab === 'literal_text' ? (
          <BlcLiteralReaderPanel
            plan={plan}
            session={activeSession}
            pages={literalPages}
            isLoadingPages={isLoadingPages}
            onAttachBookFile={handleAttachBookFile}
            onChangePartSize={
              onUpdatePartSize ? size => onUpdatePartSize(plan.id, size) : undefined
            }
            onSyncSessionChapters={
              onSyncSessionChapters
                ? chapters =>
                    onSyncSessionChapters(plan.id, activeSession.sessionNumber, chapters)
                : undefined
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch">
            {/* Session Plan */}
            <section className="md:col-span-7 bg-white dark:bg-black border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 sm:p-5 space-y-4">
              <h4 className="text-base font-bold text-black dark:text-white border-b border-neutral-200 dark:border-neutral-800 pb-2.5">
                Session Plan
              </h4>

              <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {activeSession.topics.map((topic, tIdx) => {
                  const topicUrdu = isUrduText(
                    `${topic.topicTitle} ${topic.keyExtractions?.join(' ') || topic.summary}`
                  );
                  const hasExtractions = topic.keyExtractions && topic.keyExtractions.length > 0;
                  return (
                    <div
                      key={tIdx}
                      dir={topicUrdu ? 'rtl' : 'ltr'}
                      className="py-3.5 first:pt-1 last:pb-1 space-y-2"
                    >
                      <div className="flex items-baseline gap-2">
                        <span className="text-xs font-semibold text-neutral-400 dark:text-neutral-500 tabular-nums">
                          {tIdx + 1}.
                        </span>
                        <h5
                          className={`text-black dark:text-white ${
                            topicUrdu
                              ? 'font-urdu text-[22px] leading-[2.2] font-normal'
                              : 'text-sm font-semibold'
                          }`}
                        >
                          {topic.topicTitle}
                        </h5>
                      </div>

                      {hasExtractions ? (
                        <ul
                          className={`space-y-1.5 text-neutral-700 dark:text-neutral-300 ${
                            topicUrdu ? 'font-urdu text-[19px] leading-[2.3]' : 'text-xs leading-relaxed'
                          }`}
                        >
                          {topic.keyExtractions.slice(0, 4).map((ext, eIdx) => (
                            <li key={eIdx} className="flex items-start gap-2">
                              <span className="text-neutral-400 dark:text-neutral-500">•</span>
                              <span>{ext}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        topic.summary && (
                          <p
                            className={`text-neutral-700 dark:text-neutral-300 line-clamp-3 ${
                              topicUrdu
                                ? 'font-urdu text-[19px] leading-[2.3] text-right'
                                : 'text-xs leading-relaxed'
                            }`}
                          >
                            {topic.summary}
                          </p>
                        )
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Prompts */}
            <section className="md:col-span-5 bg-white dark:bg-black border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 sm:p-5 space-y-3">
              <h4 className="text-base font-bold text-black dark:text-white border-b border-neutral-200 dark:border-neutral-800 pb-2.5">
                Prompts
              </h4>

              <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {activeSession.discussionPrompts.map((prompt, idx) => {
                  const promptUrdu = isUrduText(prompt.question);
                  return (
                    <div
                      key={idx}
                      dir={promptUrdu ? 'rtl' : 'ltr'}
                      className="py-3 first:pt-1 last:pb-1 space-y-1"
                    >
                      <p
                        className={`text-black dark:text-white ${
                          promptUrdu
                            ? 'font-urdu text-[20px] leading-[2.3] text-right'
                            : 'text-sm font-medium leading-snug'
                        }`}
                      >
                        {idx + 1}. {prompt.question}
                      </p>
                      {prompt.facilitatorCue && (
                        <p
                          className={`text-neutral-500 dark:text-neutral-400 ${
                            promptUrdu
                              ? 'font-urdu text-[17.5px] leading-[2.2] text-right'
                              : 'text-xs leading-relaxed'
                          }`}
                        >
                          {prompt.facilitatorCue}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
};
