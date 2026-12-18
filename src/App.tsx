import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CalendarRange, Feather, Sparkles, Upload } from 'lucide-react';
import { collection, onSnapshot } from 'firebase/firestore';
import { BookAnalysis } from './types/book';
import { BlcPlan } from './types/blc';
import {
  UnifiedBookEntry,
  WisdomNotesDeck,
  normalizeBookKey,
} from './types/wisdomNotes';
import { Header, AppTab } from './components/Header';
import { BookLibraryView } from './components/BookLibraryView';
import { AnalysisStudio } from './components/AnalysisStudio';
import { ImportModal } from './components/ImportModal';
import { BlcPlannerView } from './components/BlcPlannerView';
import { WisdomNotesView } from './components/WisdomNotesView';
import { LanguageProvider, useLanguage } from './context/LanguageContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { db } from './lib/firebase';
import {
  deleteWisdomNotesDeck,
  saveWisdomNotesDeck,
  subscribeWisdomNotesDecks,
} from './utils/wisdomNotesStorage';

function loadLocalBooks(): BookAnalysis[] {
  try {
    const saved = localStorage.getItem('wisdom_reader_books');
    if (saved) {
      const parsed: BookAnalysis[] = JSON.parse(saved);
      return parsed.filter(
        b =>
          b.isCustomUpload ||
          !['muqaddimah', 'alchemy-happiness', 'masnavi', 'art-of-war', '1984'].includes(b.id)
      );
    }
  } catch (e) {
    console.warn('Could not load books from localStorage:', e);
  }
  return [];
}

function AppContent() {
  const { isUrdu, t } = useLanguage();
  const { user, authReady, isBlcAuthorized } = useAuth();

  const [books, setBooks] = useState<BookAnalysis[]>(loadLocalBooks);
  const [blcPlans, setBlcPlans] = useState<BlcPlan[]>([]);
  const [wisdomDecks, setWisdomDecks] = useState<WisdomNotesDeck[]>([]);

  const [activeBookKey, setActiveBookKey] = useState<string | null>(() => {
    const initial = loadLocalBooks();
    return initial.length > 0 ? normalizeBookKey(initial[0].title, initial[0].author) : null;
  });
  const [activeTab, setActiveTab] = useState<AppTab>('library');
  const [isImportOpen, setIsImportOpen] = useState(false);

  // Real-time Firestore listener for BLC plans (database-only — never cached locally)
  useEffect(() => {
    if (!authReady || !user || !isBlcAuthorized) {
      setBlcPlans([]);
      return;
    }
    const unsub = onSnapshot(
      collection(db, 'blcPlans'),
      snapshot => {
        const list: BlcPlan[] = [];
        snapshot.forEach(d => {
          const data = d.data() as BlcPlan;
          if (data && data.id && (!data.userId || data.userId === user.uid)) {
            list.push(data);
          }
        });
        list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        setBlcPlans(list);
      },
      err => {
        console.warn('BLC list sync notice:', err.message);
      }
    );
    return () => unsub();
  }, [authReady, user, isBlcAuthorized]);

  // Real-time Firestore listener for Wisdom Notes decks
  useEffect(() => {
    if (!authReady || !user || !isBlcAuthorized) {
      setWisdomDecks([]);
      return;
    }
    return subscribeWisdomNotesDecks(
      user.uid,
      setWisdomDecks,
      msg => console.warn('Wisdom Notes sync notice:', msg)
    );
  }, [authReady, user, isBlcAuthorized]);

  // Unify books + BLC plans + Wisdom Notes into a single One-Book registry
  const unifiedEntries = useMemo<UnifiedBookEntry[]>(() => {
    const map = new Map<string, UnifiedBookEntry>();

    const findMatchingKey = (title: string, author?: string): string => {
      const exactKey = normalizeBookKey(title, author);
      if (map.has(exactKey)) return exactKey;
      const titleOnly = normalizeBookKey(title);
      for (const [k, entry] of map.entries()) {
        if (normalizeBookKey(entry.title) === titleOnly) return k;
      }
      return exactKey;
    };

    for (const b of books) {
      const key = findMatchingKey(b.title, b.author);
      const existing = map.get(key);
      map.set(key, {
        bookKey: key,
        title: b.title,
        author: b.author || existing?.author || 'Unknown Author',
        category: b.category,
        wordCount: b.wordCount,
        chapterCount: b.chapters?.length,
        sessionCount: existing?.sessionCount,
        wisdomPostCount: existing?.wisdomPostCount,
        analysis: b,
        blcPlan: existing?.blcPlan,
        wisdomDeck: existing?.wisdomDeck,
        updatedAt: Math.max(existing?.updatedAt || 0, b.createdAt || 0),
      });
    }

    for (const p of blcPlans) {
      const key = findMatchingKey(p.bookTitle, p.author);
      const existing = map.get(key);
      map.set(key, {
        bookKey: key,
        title: existing?.title || p.bookTitle,
        author: existing?.author || p.author || 'Unknown Author',
        category: existing?.category || 'Book Learning Circle',
        wordCount: existing?.wordCount || p.totalWords,
        chapterCount: existing?.chapterCount,
        sessionCount: p.sessions?.length || 0,
        wisdomPostCount: existing?.wisdomPostCount,
        analysis: existing?.analysis,
        blcPlan: existing?.blcPlan || p,
        wisdomDeck: existing?.wisdomDeck,
        updatedAt: Math.max(existing?.updatedAt || 0, p.updatedAt || p.createdAt || 0),
      });
    }

    for (const w of wisdomDecks) {
      const key = findMatchingKey(w.bookTitle, w.author);
      const existing = map.get(key);
      map.set(key, {
        bookKey: key,
        title: existing?.title || w.bookTitle,
        author: existing?.author || w.author || 'Unknown Author',
        category: existing?.category || 'Wisdom Notes',
        wordCount: existing?.wordCount,
        chapterCount: existing?.chapterCount,
        sessionCount: existing?.sessionCount,
        wisdomPostCount: w.posts?.length || 0,
        analysis: existing?.analysis,
        blcPlan: existing?.blcPlan,
        wisdomDeck: existing?.wisdomDeck || w,
        updatedAt: Math.max(existing?.updatedAt || 0, w.updatedAt || w.createdAt || 0),
      });
    }

    return Array.from(map.values()).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }, [books, blcPlans, wisdomDecks]);

  const activeEntry = useMemo(
    () =>
      unifiedEntries.find(e => e.bookKey === activeBookKey) ||
      unifiedEntries[0] ||
      null,
    [unifiedEntries, activeBookKey]
  );

  const persistBooksLocally = (updated: BookAnalysis[]) => {
    try {
      localStorage.setItem('wisdom_reader_books', JSON.stringify(updated));
    } catch (e) {
      console.warn('Could not save books to localStorage:', e);
    }
  };

  const handleOpenBookModule = (entry: UnifiedBookEntry, module: 'studio' | 'blc' | 'wisdom') => {
    setActiveBookKey(entry.bookKey);
    setActiveTab(module);
  };

  const handleAnalysisComplete = (newBook: BookAnalysis) => {
    const updated = [newBook, ...books.filter(b => b.id !== newBook.id)];
    setBooks(updated);
    persistBooksLocally(updated);
    setActiveBookKey(normalizeBookKey(newBook.title, newBook.author));
    setActiveTab('studio');
  };

  const handleBatchComplete = (newBooks: BookAnalysis[]) => {
    if (newBooks.length === 0) return;
    const updated = [...newBooks, ...books.filter(b => !newBooks.some(nb => nb.id === b.id))];
    setBooks(updated);
    persistBooksLocally(updated);
    setActiveBookKey(normalizeBookKey(newBooks[0].title, newBooks[0].author));
    setActiveTab('studio');
  };

  const handleCombineExistingBooks = async (selectedBooks: BookAnalysis[]) => {
    if (selectedBooks.length < 2) return;
    const docs = selectedBooks.map(b => ({
      title: b.title,
      author: b.author,
      text: b.rawTextPreview || `${b.title} by ${b.author}. ${b.executiveSummary.overview}`,
      fileName: `${b.title.replace(/\s+/g, '_')}.txt`,
    }));

    const titles = selectedBooks.map(b => b.title);
    const combinedTitle = isUrdu
      ? `تقابلی مطالعہ: ${titles.slice(0, 2).join(' اور ')}${titles.length > 2 ? ` مع ${titles.length - 2} دیگر کتب` : ''}`
      : `Comparative Study: ${titles.slice(0, 2).join(' & ')}${titles.length > 2 ? ` & ${titles.length - 2} more` : ''}`;

    try {
      const response = await fetch('/api/combined-analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documents: docs,
          combinedTitle,
          explanationLevel: selectedBooks[0].explanationLevel || 2,
        }),
      });

      if (response.ok) {
        const rawText = await response.text();
        let data: any = null;
        try {
          data = rawText ? JSON.parse(rawText) : null;
        } catch {
          data = null;
        }
        if (data && data.executiveSummary) {
          handleAnalysisComplete(data);
          return;
        }
      }
    } catch (e) {
      console.warn('Combined API notice:', e);
    }

    const { createLocalCombinedAnalysis } = await import('./utils/localTextAnalyzer');
    const localCombined = createLocalCombinedAnalysis(
      docs,
      combinedTitle,
      selectedBooks[0].explanationLevel || 2
    );
    handleAnalysisComplete(localCombined);
  };

  const handleDeleteBook = (bookId: string) => {
    const updated = books.filter(b => b.id !== bookId);
    setBooks(updated);
    persistBooksLocally(updated);
  };

  const handleSaveWisdomDeck = useCallback(
    async (deck: WisdomNotesDeck) => {
      setWisdomDecks(prev => [deck, ...prev.filter(d => d.id !== deck.id)]);
      if (user && isBlcAuthorized) {
        await saveWisdomNotesDeck(deck, user.uid);
      }
    },
    [user, isBlcAuthorized]
  );

  const handleDeleteWisdomDeck = useCallback(
    async (deckId: string) => {
      setWisdomDecks(prev => prev.filter(d => d.id !== deckId));
      if (user && isBlcAuthorized) {
        await deleteWisdomNotesDeck(deckId);
      }
    },
    [user, isBlcAuthorized]
  );

  const handleNavigate = (tab: AppTab) => {
    if (tab !== 'library' && !activeEntry && unifiedEntries.length === 0 && tab === 'studio') {
      setIsImportOpen(true);
      return;
    }
    if (tab !== 'library' && !activeBookKey && unifiedEntries[0]) {
      setActiveBookKey(unifiedEntries[0].bookKey);
    }
    setActiveTab(tab);
  };

  const showBookWorkspaceBar = activeTab !== 'library' && Boolean(activeEntry);

  return (
    <div
      className={`min-h-screen bg-[#FBF7EE] bg-paper-grain text-[#2A1E17] font-sans-ui flex flex-col selection:bg-[#E8DDCB] ${
        isUrdu ? 'font-urdu' : ''
      }`}
    >
      <Header
        activeTab={activeTab}
        onNavigate={handleNavigate}
        onOpenImport={() => setIsImportOpen(true)}
      />

      {/* Centralized One-Book Workspace Switcher (non-sticky so mobile keeps full reading height) */}
      {showBookWorkspaceBar && activeEntry && (
        <div className="no-print border-b border-[#E2D4C3] bg-[#F4EDE2]/65 px-4 sm:px-6 lg:px-8">
          <div className="max-w-7xl mx-auto py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setActiveTab('library')}
                className="min-h-[36px] inline-flex items-center gap-1 text-xs font-medium text-[#8C5A2B] hover:text-[#2A1E17] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Library</span>
              </button>
              <span className="text-[#C5B49F]">/</span>
              <span className="font-serif-display font-bold text-sm sm:text-base text-[#2A1E17] truncate">
                {activeEntry.title}
              </span>
            </div>

            <div className="flex items-center gap-1 overflow-x-auto scrollbar-none touch-pan-x">
              {(
                [
                  { id: 'studio', label: 'Analysis Studio', icon: Sparkles },
                  { id: 'blc', label: 'BLC Planner', icon: CalendarRange },
                  { id: 'wisdom', label: 'Wisdom Notes', icon: Feather },
                ] as const
              ).map(item => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`min-h-[38px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#2A1E17] text-[#FBF7EE]'
                        : 'text-[#5E5043] hover:bg-[#E8DDCB] hover:text-[#2A1E17]'
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#D4A373]' : 'text-[#8C5A2B]'}`} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Main Content View */}
      <main className="flex-1 pb-24 md:pb-14">
        {activeTab === 'library' ? (
          <BookLibraryView
            entries={unifiedEntries}
            activeBookKey={activeEntry?.bookKey}
            onOpenBookModule={handleOpenBookModule}
            onOpenImport={() => setIsImportOpen(true)}
            onDeleteBook={handleDeleteBook}
            onCombineBooks={handleCombineExistingBooks}
          />
        ) : activeTab === 'blc' ? (
          <BlcPlannerView
            linkedPlanId={activeEntry?.blcPlan?.id}
            linkedBookTitle={activeEntry?.title}
            linkedBookAuthor={activeEntry?.author}
            onPlansChange={setBlcPlans}
            onSelectPlan={plan => setActiveBookKey(normalizeBookKey(plan.bookTitle, plan.author))}
          />
        ) : activeTab === 'wisdom' ? (
          activeEntry ? (
            <WisdomNotesView
              bookTitle={activeEntry.title}
              author={activeEntry.author}
              analysis={activeEntry.analysis}
              blcPlan={activeEntry.blcPlan}
              savedDeck={activeEntry.wisdomDeck}
              onSaveDeck={handleSaveWisdomDeck}
              onDeleteDeck={handleDeleteWisdomDeck}
              onOpenImport={() => setIsImportOpen(true)}
            />
          ) : (
            <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-4">
              <Feather className="w-8 h-8 text-[#8C5A2B] mx-auto" />
              <h2 className="font-serif-display font-bold text-2xl text-[#2A1E17]">
                Select or Upload a Book First
              </h2>
              <p className="text-sm text-[#6B5B4D]">
                Wisdom Notes are generated from your book’s extracted text in the exact Wisdom Lounge format.
              </p>
              <button
                type="button"
                onClick={() => setIsImportOpen(true)}
                className="min-h-[44px] px-5 rounded-lg bg-[#2A1E17] text-[#FBF7EE] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <Upload className="w-4 h-4 text-[#D4A373]" />
                <span>Upload Book</span>
              </button>
            </div>
          )
        ) : activeEntry?.analysis ? (
          <AnalysisStudio
            book={activeEntry.analysis}
            onBackToLibrary={() => setActiveTab('library')}
          />
        ) : (
          <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-4">
            <Sparkles className="w-8 h-8 text-[#8C5A2B] mx-auto" />
            <h2 className="font-serif-display font-bold text-2xl text-[#2A1E17]">
              {activeEntry ? `No Analysis Yet for “${activeEntry.title}”` : 'No Book Selected'}
            </h2>
            <p className="text-sm text-[#6B5B4D]">
              Upload the manuscript to generate chapter breakdowns, scholarly themes, and remedies.
            </p>
            <button
              type="button"
              onClick={() => setIsImportOpen(true)}
              className="min-h-[44px] px-5 rounded-lg bg-[#2A1E17] text-[#FBF7EE] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Upload className="w-4 h-4 text-[#D4A373]" />
              <span>Upload &amp; Analyze</span>
            </button>
          </div>
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="no-print border-t border-[#E8DDCB] bg-[#F4EDE2]/70 py-6 mb-14 md:mb-0 text-center text-xs font-sans-ui text-[#7A6B5D] px-4">
        <p className="text-[#5E5043]">{t.footerTitle}</p>
      </footer>

      <ImportModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        onAnalysisComplete={handleAnalysisComplete}
        onBatchComplete={handleBatchComplete}
      />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <LanguageProvider>
        <AppContent />
      </LanguageProvider>
    </AuthProvider>
  );
}
