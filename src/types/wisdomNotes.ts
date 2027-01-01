import { BookAnalysis } from './book';
import { BlcPlan } from './blc';

export type WisdomNotesCadence = 'daily' | 'every_other_day' | 'three_per_week' | 'twice_per_week' | 'weekly';

export type WisdomNotesLanguageMode = 'auto' | 'en' | 'ur';

export type WisdomNotePostStatus = 'draft' | 'scheduled' | 'posted';

export interface WisdomNotePost {
  id: string;
  order: number;
  topic: string;
  authorName: string;
  bookTitle: string;
  paragraphs: string[];
  /** Deterministically formatted post matching the exact TWL Wisdom Notes template */
  formattedPost: string;
  /** Short chapter/page provenance pointers from the source book */
  sourceRefs: string[];
  /** Estimated verbatim fidelity percentage (target ~97%) */
  originalityPct?: number;
  status: WisdomNotePostStatus;
}

export interface WisdomNoteScheduleItem {
  postId: string;
  order: number;
  scheduledDate: string; // YYYY-MM-DD
  originalScheduledDate?: string; // Preserved when posted early/late so unmarking restores original slot
  dayOfWeek: string;
  timeSlot: string;
  channel: string;
  rationale: string;
  posted: boolean;
}

export interface WisdomNotesDeck {
  id: string;
  /** Normalized key derived from bookTitle + author for cross-linking Analysis & BLC */
  bookKey: string;
  bookId?: string;
  planId?: string;
  userId?: string;
  bookTitle: string;
  author: string;
  language: 'en' | 'ur';
  sourceLabel: string;
  postingCadence: WisdomNotesCadence;
  startDate: string; // YYYY-MM-DD
  preferredTime: string; // e.g. "08:30 AM"
  posts: WisdomNotePost[];
  schedule: WisdomNoteScheduleItem[];
  strategySummary?: string;
  createdAt: number;
  updatedAt: number;
}

/** Unified library representation centering one book around Analysis Studio, BLC Planner, and Wisdom Notes */
export interface UnifiedBookEntry {
  bookKey: string;
  title: string;
  author: string;
  category?: string;
  wordCount?: number;
  chapterCount?: number;
  sessionCount?: number;
  wisdomPostCount?: number;
  analysis?: BookAnalysis;
  blcPlan?: BlcPlan;
  wisdomDeck?: WisdomNotesDeck;
  updatedAt: number;
}

export function normalizeBookKey(title: string, author?: string): string {
  const clean = (s: string) =>
    (s || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
      .replace(/\s+/g, '-');
  const titleKey = clean(title) || 'untitled-book';
  const authorKey = clean(author || '');
  return authorKey ? `${titleKey}__${authorKey}` : titleKey;
}
