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

interface BlcSessionDashboardProps {
  plan: BlcPlan;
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
  onToggleSessionComplete,
  onDeletePlan,
  onUpdatePartSize,
  onSyncSessionChapters,
  onUpdateBookIndex,
}) => {
  const [selectedSessionNum, setSelectedSessionNum] = useState<number>(() => {
    const firstPending = plan.sessions.find(s => !s.completed);
    return firstPending ? firstPending.sessionNumber : plan.sessions[0]?.sessionNumber || 1;
  });

  const [sessionViewTab, setSessionViewTab] = useState<'curriculum' | 'literal_text'>('curriculum');
  const [literalPages, setLiteralPages] = useState<ParsedPage[] | null>(null);
  const [isLoadingPages, setIsLoadingPages] = useState<boolean>(true);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Frosted expandable roadmap state (supports mouse hover & click/tap pin)
  const [isRoadmapHovered, setIsRoadmapHovered] = useState(false);
  const [isRoadmapPinned, setIsRoadmapPinned] = useState(false);
  const roadmapContainerRef = useRef<HTMLDivElement>(null);
  const upgradedBookIndexIdsRef = useRef<Set<string>>(new Set());

  const isRoadmapExpanded = isRoadmapHovered || isRoadmapPinned;

  useEffect(() => {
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
  }, [plan.id]);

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
    <div className="relative space-y-5 pl-12 sm:pl-14 2xl:pl-0">
      {/* Subtle touch backdrop when pinned open */}
      <div
        aria-hidden="true"
        onClick={() => {
          setIsRoadmapPinned(false);
          setIsRoadmapHovered(false);
        }}
        className={`fixed inset-0 z-30 bg-black/10 backdrop-blur-[2px] lg:hidden transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isRoadmapExpanded ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      />

      {/* Floating Frosted Side Pill & Expandable Curved Roadmap Panel */}
      <div
        ref={roadmapContainerRef}
        onPointerLeave={e => {
          if (e.pointerType === 'mouse') {
            setIsRoadmapHovered(false);
          }
        }}
        className={`fixed left-2.5 sm:left-4 top-1/2 -translate-y-1/2 z-40 ${
          isRoadmapExpanded ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
      >
        {/* Collapsed Frosted Translucent Pill */}
        <button
          type="button"
          onPointerEnter={e => {
            if (e.pointerType === 'mouse') {
              setIsRoadmapHovered(true);
            }
          }}
          onClick={() => setIsRoadmapPinned(true)}
          aria-expanded={isRoadmapExpanded}
          aria-label="Open Session Roadmap"
          className={`pointer-events-auto min-w-[44px] px-2.5 py-3.5 rounded-full bg-white/75 hover:bg-white/90 backdrop-blur-xl border border-black/15 hover:border-black/30 shadow-[0_10px_30px_-6px_rgba(0,0,0,0.14)] flex flex-col items-center gap-2 text-black cursor-pointer origin-left transition-all duration-[360ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isRoadmapExpanded
              ? 'opacity-0 scale-75 -translate-x-3 pointer-events-none'
              : 'opacity-100 scale-100 translate-x-0'
          }`}
        >
          <ListOrdered className="w-4 h-4 text-black shrink-0" />
          <span
            className="text-[11px] font-semibold tracking-wide text-black select-none"
            style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
          >
            Roadmap
          </span>
          <span className="text-[10px] font-semibold tabular-nums text-neutral-600">
            {activeSession.sessionNumber}/{totalSessions}
          </span>
          <ChevronRight className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
        </button>

        {/* Expanded Frosted Side Panel */}
        <aside
          aria-label="Session Roadmap"
          className={`absolute left-0 top-1/2 -translate-y-1/2 w-[min(320px,calc(100vw-20px))] sm:w-[340px] max-h-[76vh] flex flex-col rounded-[28px] bg-white/80 backdrop-blur-2xl border border-black/15 shadow-[0_24px_64px_-14px_rgba(0,0,0,0.2)] overflow-hidden origin-left transition-all duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isRoadmapExpanded
              ? 'opacity-100 scale-100 translate-x-0 rounded-[28px] pointer-events-auto'
              : 'opacity-0 scale-[0.78] -translate-x-5 rounded-[44px] pointer-events-none'
          }`}
        >
          {/* Panel Header */}
          <div className="px-5 py-4 border-b border-black/10 flex items-center justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <span className="text-sm font-bold text-black block truncate">
                Session Roadmap
              </span>
              <span className="text-[11px] text-neutral-600 tabular-nums">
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
              className="min-w-[36px] min-h-[36px] rounded-full bg-black/5 hover:bg-black/10 text-black flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Scrollable Sessions List */}
          <div className="overflow-y-auto p-2.5 space-y-1 scrollbar-none">
            {plan.sessions.map(session => {
              const isSelected = session.sessionNumber === activeSession.sessionNumber;
              return (
                <div
                  key={session.sessionNumber}
                  onClick={() => {
                    setSelectedSessionNum(session.sessionNumber);
                    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                      setIsRoadmapPinned(false);
                      setIsRoadmapHovered(false);
                    }
                  }}
                  className={`flex items-start gap-2.5 p-3 rounded-2xl transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-black text-white'
                      : 'hover:bg-black/5 text-black'
                  }`}
                >
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      onToggleSessionComplete(plan.id, session.sessionNumber);
                    }}
                    title={session.completed ? 'Mark upcoming' : 'Mark completed'}
                    className={`mt-0.5 shrink-0 transition-colors ${
                      isSelected ? 'text-white hover:text-neutral-200' : 'text-black hover:text-neutral-600'
                    }`}
                    aria-label={`Toggle completion for Session ${session.sessionNumber}`}
                  >
                    {session.completed ? (
                      <CheckSquare className="w-4 h-4" />
                    ) : (
                      <Square className={`w-4 h-4 ${isSelected ? 'text-white/70' : 'text-neutral-400'}`} />
                    )}
                  </button>

                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div
                      className={`flex items-center justify-between gap-2 text-[11px] tabular-nums ${
                        isSelected ? 'text-white/75' : 'text-neutral-500'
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
                            ? 'line-through text-white/75'
                            : 'line-through text-neutral-500'
                          : isSelected
                          ? 'text-white font-semibold'
                          : 'text-black font-medium'
                      }`}
                    >
                      {session.title}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </aside>
      </div>

      {/* Circle Completion Bar */}
      <section className="bg-white border border-neutral-200 rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-lg sm:text-xl font-bold text-black tracking-tight truncate">
            {plan.circleName}
          </h2>
          <p className="text-xs text-neutral-500 truncate mt-0.5">{plan.bookTitle}</p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-3 md:gap-4 shrink-0">
          <div className="w-full sm:w-56 space-y-1.5">
            <div className="flex items-center justify-between text-xs font-medium text-black tabular-nums">
              <span>Circle Completion</span>
              <span>
                {completedCount}/{totalSessions} ({progressPct}%)
              </span>
            </div>
            <div className="w-full h-1.5 bg-neutral-200 rounded-full overflow-hidden">
              <div
                className="h-full bg-black transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              title="Delete circle"
              className="min-h-[38px] px-2.5 text-neutral-500 hover:text-black bg-white hover:bg-neutral-100 border border-neutral-300 rounded-lg transition-colors flex items-center justify-center gap-1.5 text-xs self-start sm:self-auto"
              aria-label="Delete circle"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="sm:hidden">Delete</span>
            </button>
          ) : (
            <div className="min-h-[38px] flex items-center justify-center gap-2 bg-neutral-100 border border-black px-3 rounded-lg self-start sm:self-auto">
              <span className="text-xs font-medium text-black">Delete?</span>
              <button
                type="button"
                onClick={() => onDeletePlan(plan.id)}
                className="text-xs font-bold text-black hover:underline"
              >
                Yes
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="text-xs text-neutral-600 hover:underline"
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
        <div className="bg-white border border-neutral-200 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <h3
                dir={isUrduText(activeSession.title) ? 'rtl' : 'ltr'}
                className={`${
                  isUrduText(activeSession.title)
                    ? 'font-urdu text-xl sm:text-2xl leading-[1.9] text-right'
                    : 'text-xl sm:text-2xl font-bold leading-snug tracking-tight'
                } text-black`}
              >
                {activeSession.title}
              </h3>
              <p className="text-xs text-neutral-500 tabular-nums">
                Session {activeSession.sessionNumber}/{totalSessions} · pp. {activeSession.startPage}–
                {activeSession.endPage}
                {activeSession.scheduledDate ? ` · ${activeSession.scheduledDate}` : ''}
              </p>
            </div>

            <button
              type="button"
              onClick={() => onToggleSessionComplete(plan.id, activeSession.sessionNumber)}
              className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors flex items-center justify-center gap-1.5 shrink-0 ${
                activeSession.completed
                  ? 'bg-black text-white border-black'
                  : 'bg-white text-black border-neutral-300 hover:border-black'
              }`}
            >
              {activeSession.completed ? (
                <>
                  <CheckSquare className="w-3.5 h-3.5 text-white" />
                  <span>Completed</span>
                </>
              ) : (
                <>
                  <Square className="w-3.5 h-3.5 text-neutral-700" />
                  <span>Mark Complete</span>
                </>
              )}
            </button>
          </div>

          <div className="pt-3 border-t border-neutral-200 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setSessionViewTab('curriculum')}
              className={`min-h-[40px] px-3 py-2 text-xs font-semibold rounded-lg border transition-colors flex items-center justify-center gap-1.5 ${
                sessionViewTab === 'curriculum'
                  ? 'bg-black text-white border-black'
                  : 'bg-neutral-50 text-black border-neutral-300 hover:border-black'
              }`}
            >
              <ListChecks
                className={`w-4 h-4 shrink-0 ${
                  sessionViewTab === 'curriculum' ? 'text-white' : 'text-neutral-700'
                }`}
              />
              <span className="truncate">Session Plan &amp; Prompts</span>
            </button>

            <button
              type="button"
              onClick={() => setSessionViewTab('literal_text')}
              className={`min-h-[40px] px-3 py-2 text-xs font-semibold rounded-lg border transition-colors flex items-center justify-center gap-1.5 ${
                sessionViewTab === 'literal_text'
                  ? 'bg-black text-white border-black'
                  : 'bg-neutral-50 text-black border-neutral-300 hover:border-black'
              }`}
            >
              <ImageIcon
                className={`w-4 h-4 shrink-0 ${
                  sessionViewTab === 'literal_text' ? 'text-white' : 'text-neutral-700'
                }`}
              />
              <span className="truncate">Literal &amp; PNG Cards</span>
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
          <div className="space-y-4">
            {/* Session Plan */}
            <section className="bg-white border border-neutral-200 rounded-xl p-4 sm:p-5 space-y-4">
              <h4 className="text-base font-bold text-black border-b border-neutral-200 pb-2.5">
                Session Plan
              </h4>

              <div className="divide-y divide-neutral-200">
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
                        <span className="text-xs font-semibold text-neutral-400 tabular-nums">
                          {tIdx + 1}.
                        </span>
                        <h5
                          className={`text-black ${
                            topicUrdu
                              ? 'font-urdu text-[19px] leading-[1.9] font-normal'
                              : 'text-sm font-semibold'
                          }`}
                        >
                          {topic.topicTitle}
                        </h5>
                      </div>

                      {hasExtractions ? (
                        <ul
                          className={`space-y-1 text-neutral-700 ${
                            topicUrdu ? 'font-urdu text-[16px] leading-[1.95]' : 'text-xs leading-relaxed'
                          }`}
                        >
                          {topic.keyExtractions.slice(0, 4).map((ext, eIdx) => (
                            <li key={eIdx} className="flex items-start gap-2">
                              <span className="text-neutral-400">•</span>
                              <span>{ext}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        topic.summary && (
                          <p
                            className={`text-neutral-700 line-clamp-2 ${
                              topicUrdu
                                ? 'font-urdu text-[16px] leading-[1.95] text-right'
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
            <section className="bg-white border border-neutral-200 rounded-xl p-4 sm:p-5 space-y-3">
              <h4 className="text-base font-bold text-black border-b border-neutral-200 pb-2.5">
                Prompts
              </h4>

              <div className="divide-y divide-neutral-200">
                {activeSession.discussionPrompts.map((prompt, idx) => {
                  const promptUrdu = isUrduText(prompt.question);
                  return (
                    <div
                      key={idx}
                      dir={promptUrdu ? 'rtl' : 'ltr'}
                      className="py-3 first:pt-1 last:pb-1 space-y-1"
                    >
                      <p
                        className={`text-black ${
                          promptUrdu
                            ? 'font-urdu text-[17px] leading-[2.0] text-right'
                            : 'text-sm font-medium leading-snug'
                        }`}
                      >
                        {idx + 1}. {prompt.question}
                      </p>
                      {prompt.facilitatorCue && (
                        <p
                          className={`text-neutral-500 ${
                            promptUrdu
                              ? 'font-urdu text-[14.5px] leading-[1.9] text-right'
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
