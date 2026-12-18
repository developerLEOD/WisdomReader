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

  const parsedStart = startDateIso ? new Date(`${startDateIso}T12:00:00`) : new Date();
  const start = Number.isNaN(parsedStart.getTime()) ? new Date() : parsedStart;

  // Offset rules in days from the previous scheduled post
  const threePerWeekDays = [1, 3, 5]; // Mon, Wed, Fri
  const twicePerWeekDays = [2, 5]; // Tue, Fri

  const nextOnWeekdays = (base: Date, allowedDays: number[], includeBase: boolean): Date => {
    const candidate = new Date(base.getTime());
    if (!includeBase) candidate.setDate(candidate.getDate() + 1);
    for (let i = 0; i < 8; i++) {
      if (allowedDays.includes(candidate.getDay())) return candidate;
      candidate.setDate(candidate.getDate() + 1);
    }
    return candidate;
  };

  let cursor = new Date(start.getTime());
  const defaultChannels = [
    'WhatsApp Channel · Instagram Carousel',
    'WhatsApp Community · Instagram Post',
    'Telegram · Instagram Story + Post',
  ];

  return posts.map((post, idx) => {
    let dateObj: Date;
    if (cadence === 'three_per_week') {
      dateObj = nextOnWeekdays(cursor, threePerWeekDays, idx === 0);
      cursor = new Date(dateObj.getTime());
    } else if (cadence === 'twice_per_week') {
      dateObj = nextOnWeekdays(cursor, twicePerWeekDays, idx === 0);
      cursor = new Date(dateObj.getTime());
    } else {
      if (idx > 0) {
        const step = cadence === 'daily' ? 1 : cadence === 'every_other_day' ? 2 : 7;
        cursor = new Date(cursor.getTime());
        cursor.setDate(cursor.getDate() + step);
      }
      dateObj = new Date(cursor.getTime());
    }

    const prev = existingMap.get(post.id);
    const iso = formatIsoDateLocal(dateObj);
    const dayOfWeek = WEEKDAY_NAMES[dateObj.getDay()];

    return {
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
  });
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
