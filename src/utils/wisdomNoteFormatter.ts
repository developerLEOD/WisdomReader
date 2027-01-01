import {
  WisdomNotePost,
  WisdomNoteScheduleItem,
  WisdomNotesCadence,
  WisdomNotesDeck,
} from '../types/wisdomNotes';

/**
 * Strips stray leading decorative symbols so formatting never duplicates ✦ or ۞.
 */
function cleanMarkerEdge(text: string): string {
  return String(text || '')
    .trim()
    .replace(/^[✦۞*•\-\s]+/, '')
    .replace(/[✦۞\s]+$/, '')
    .trim();
}

function cleanParagraph(text: string): string {
  return String(text || '')
    .trim()
    .replace(/^[✦•\-\s]+/, '')
    .trim();
}

/**
 * Deterministically renders a Wisdom Note post in the exact required format:
 *
 * ✦ Wisdom Notes ✦
 *
 * ۞ Topic ۞
 *
 * ۞ Author Name ۞
 *
 * ✦ P1
 *
 * ✦ P2
 *
 * ...
 *
 * ۞ Book Name
 * ۞ Author Name
 *
 * ✦✦
 *
 * THE WISDOM LOUNGE
 */
export function formatWisdomNotePost(
  topic: string,
  authorName: string,
  bookTitle: string,
  paragraphs: string[]
): string {
  const safeTopic = cleanMarkerEdge(topic) || 'Wisdom Reflection';
  const safeAuthor = cleanMarkerEdge(authorName) || 'Unknown Author';
  const safeBook = cleanMarkerEdge(bookTitle) || 'Classic Text';

  const bodyLines = paragraphs
    .map(p => cleanParagraph(p))
    .filter(p => p.length > 0)
    .map(p => `✦ ${p}`);

  if (bodyLines.length === 0) {
    bodyLines.push('✦ ...');
  }

  return [
    '✦ Wisdom Notes ✦',
    '',
    `۞ ${safeTopic} ۞`,
    '',
    `۞ ${safeAuthor} ۞`,
    '',
    bodyLines.join('\n\n'),
    '',
    `۞ ${safeBook}`,
    `۞ ${safeAuthor}`,
    '',
    '✦✦',
    '',
    'THE WISDOM LOUNGE',
  ].join('\n');
}

const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export function formatIsoDateLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getNextDefaultStartDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return formatIsoDateLocal(d);
}

function parseIsoDateLocal(iso?: string): Date | null {
  if (!iso || typeof iso !== 'string') return null;
  const trimmed = iso.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const d = new Date(`${trimmed}T12:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

const THREE_PER_WEEK_DAYS = [1, 3, 5]; // Mon, Wed, Fri
const TWICE_PER_WEEK_DAYS = [2, 5]; // Tue, Fri

function nextOnWeekdays(base: Date, allowedDays: number[], includeBase: boolean): Date {
  const candidate = new Date(base.getTime());
  if (!includeBase) candidate.setDate(candidate.getDate() + 1);
  for (let i = 0; i < 8; i++) {
    if (allowedDays.includes(candidate.getDay())) return candidate;
    candidate.setDate(candidate.getDate() + 1);
  }
  return candidate;
}

/**
 * Advances one posting interval strictly after `base` according to the deck cadence.
 */
export function advanceByCadence(base: Date, cadence: WisdomNotesCadence): Date {
  if (cadence === 'three_per_week') {
    return nextOnWeekdays(base, THREE_PER_WEEK_DAYS, false);
  }
  if (cadence === 'twice_per_week') {
    return nextOnWeekdays(base, TWICE_PER_WEEK_DAYS, false);
  }
  const step = cadence === 'daily' ? 1 : cadence === 'every_other_day' ? 2 : 7;
  const next = new Date(base.getTime());
  next.setDate(next.getDate() + step);
  return next;
}

/**
 * Generates or recomputes a chronological posting plan from cadence and start date,
 * preserving existing channel/rationale/posted values whenever possible.
 */
export function recomputeWisdomNoteSchedule(
  posts: WisdomNotePost[],
  startDateIso: string,
  cadence: WisdomNotesCadence,
  preferredTime: string,
  existingSchedule?: WisdomNoteScheduleItem[]
): WisdomNoteScheduleItem[] {
  const existingMap = new Map<string, WisdomNoteScheduleItem>();
  (existingSchedule || []).forEach(item => existingMap.set(item.postId, item));

  const start = parseIsoDateLocal(startDateIso) || new Date();
  start.setHours(12, 0, 0, 0);

  let cursor = new Date(start.getTime());
  const defaultChannels = [
    'WhatsApp Channel · Instagram Carousel',
    'WhatsApp Community · Instagram Post',
    'Telegram · Instagram Story + Post',
  ];

  return posts.map((post, idx) => {
    let dateObj: Date;
    if (idx === 0) {
      if (cadence === 'three_per_week') {
        dateObj = nextOnWeekdays(cursor, THREE_PER_WEEK_DAYS, true);
      } else if (cadence === 'twice_per_week') {
        dateObj = nextOnWeekdays(cursor, TWICE_PER_WEEK_DAYS, true);
      } else {
        dateObj = new Date(cursor.getTime());
      }
    } else {
      dateObj = advanceByCadence(cursor, cadence);
    }
    cursor = new Date(dateObj.getTime());

    const prev = existingMap.get(post.id);
    const iso = formatIsoDateLocal(dateObj);
    const dayOfWeek = WEEKDAY_NAMES[dateObj.getDay()];

    const nextItem: WisdomNoteScheduleItem = {
      postId: post.id,
      order: idx + 1,
      scheduledDate: iso,
      dayOfWeek,
      timeSlot: prev?.timeSlot || preferredTime || '08:30 AM',
      channel: prev?.channel || defaultChannels[idx % defaultChannels.length],
      rationale:
        prev?.rationale ||
        (idx === 0
          ? 'Opening anchor post introducing the book’s foundational theme.'
          : idx === posts.length - 1
          ? 'Closing synthesis inviting reflection and group discussion.'
          : `Continues the reading arc with a focused excerpt on ${post.topic}.`),
      posted: Boolean(prev?.posted || post.status === 'posted'),
    };
    return nextItem;
  });
}

/**
 * Toggles posted state for `postId`.
 * When marked posted (early or late compared to its scheduled date), records today's date
 * on the toggled item and automatically recalculates the next posting dates for all
 * remaining unposted notes after it using the deck's cadence.
 * When unmarked, restores its prior scheduled date (or computes from the previous note)
 * and shifts remaining unposted notes accordingly.
 */
export function recalculateScheduleOnPostToggle(
  schedule: WisdomNoteScheduleItem[],
  cadence: WisdomNotesCadence,
  postId: string,
  fallbackStartDateIso?: string
): WisdomNoteScheduleItem[] {
  const targetIdx = schedule.findIndex(item => item.postId === postId);
  if (targetIdx === -1) return schedule;

  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const todayIso = formatIsoDateLocal(today);

  const nextSchedule = schedule.map(item => ({ ...item }));
  const target = nextSchedule[targetIdx];
  const nextPosted = !target.posted;

  let cursor: Date;

  if (nextPosted) {
    if (!target.originalScheduledDate) {
      target.originalScheduledDate = target.scheduledDate;
    }
    target.posted = true;
    target.scheduledDate = todayIso;
    target.dayOfWeek = WEEKDAY_NAMES[today.getDay()];
    cursor = new Date(today.getTime());
  } else {
    target.posted = false;
    let restoredDate: Date | null = parseIsoDateLocal(target.originalScheduledDate);
    if (!restoredDate) {
      if (targetIdx > 0) {
        const prevDate = parseIsoDateLocal(nextSchedule[targetIdx - 1].scheduledDate) || today;
        restoredDate = advanceByCadence(prevDate, cadence);
      } else {
        restoredDate = parseIsoDateLocal(fallbackStartDateIso) || parseIsoDateLocal(target.scheduledDate) || today;
      }
    }
    delete target.originalScheduledDate;
    target.scheduledDate = formatIsoDateLocal(restoredDate);
    target.dayOfWeek = WEEKDAY_NAMES[restoredDate.getDay()];
    cursor = new Date(restoredDate.getTime());
  }

  for (let i = targetIdx + 1; i < nextSchedule.length; i++) {
    const item = nextSchedule[i];
    if (item.posted) {
      const postedDate = parseIsoDateLocal(item.scheduledDate);
      if (postedDate && postedDate.getTime() > cursor.getTime()) {
        cursor = new Date(postedDate.getTime());
      }
      continue;
    }
    const nextDate = advanceByCadence(cursor, cadence);
    item.scheduledDate = formatIsoDateLocal(nextDate);
    item.dayOfWeek = WEEKDAY_NAMES[nextDate.getDay()];
    delete item.originalScheduledDate;
    cursor = new Date(nextDate.getTime());
  }

  return nextSchedule;
}

export function getCadenceLabel(cadence: WisdomNotesCadence): string {
  switch (cadence) {
    case 'daily':
      return 'Daily';
    case 'every_other_day':
      return 'Every other day';
    case 'three_per_week':
      return '3× / week (Mon, Wed, Fri)';
    case 'twice_per_week':
      return '2× / week (Tue, Fri)';
    case 'weekly':
      return 'Weekly';
  }
}

export function exportWisdomNotesText(deck: WisdomNotesDeck): string {
  const scheduleByPost = new Map(deck.schedule.map(s => [s.postId, s]));
  const header = [
    `WISDOM NOTES DECK — ${deck.bookTitle}`,
    `Author: ${deck.author}`,
    `Cadence: ${getCadenceLabel(deck.postingCadence)} · Start: ${deck.startDate} · Time: ${deck.preferredTime}`,
    `Total Posts: ${deck.posts.length}`,
    '',
    '='.repeat(48),
    '',
  ].join('\n');

  const scheduleBlock = [
    'POSTING SCHEDULE',
    '-'.repeat(48),
    ...deck.schedule.map(item => {
      const post = deck.posts.find(p => p.id === item.postId);
      const status = item.posted ? '[POSTED]' : '[PLANNED]';
      return `${String(item.order).padStart(2, '0')}. ${item.scheduledDate} (${item.dayOfWeek}) · ${item.timeSlot} ${status}\n    Topic: ${post?.topic || 'Untitled'}\n    Channel: ${item.channel}\n    Note: ${item.rationale}`;
    }),
    '',
    '='.repeat(48),
    '',
  ].join('\n');

  const postsBlock = deck.posts
    .map(post => {
      const sch = scheduleByPost.get(post.id);
      const meta = sch
        ? `--- POST ${post.order} · ${sch.scheduledDate} (${sch.dayOfWeek}, ${sch.timeSlot}) ---`
        : `--- POST ${post.order} ---`;
      return `${meta}\n\n${post.formattedPost}`;
    })
    .join('\n\n\n');

  return `${header}${scheduleBlock}${postsBlock}\n`;
}

export function exportWisdomNotesScheduleOnly(deck: WisdomNotesDeck): string {
  const lines = [
    `POSTING SCHEDULE — ${deck.bookTitle} (${deck.author})`,
    `Cadence: ${getCadenceLabel(deck.postingCadence)} · Preferred Time: ${deck.preferredTime}`,
    '',
  ];
  for (const item of deck.schedule) {
    const post = deck.posts.find(p => p.id === item.postId);
    lines.push(
      `${item.order}. ${item.scheduledDate} (${item.dayOfWeek}, ${item.timeSlot}) — ${post?.topic || 'Untitled'} [${item.posted ? 'Posted' : 'Planned'}]`
    );
    lines.push(`   Channel: ${item.channel}`);
    lines.push(`   Focus: ${item.rationale}`);
    lines.push('');
  }
  return lines.join('\n').trim();
}
