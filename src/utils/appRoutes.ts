import { AppTab } from '../components/Header';
import { StudioTab } from '../types/book';

export type PlannerSessionView = 'curriculum' | 'literal_text';

export interface ParsedAppRoute {
  isLanding: boolean;
  tab: AppTab;
  bookSlug?: string;
  studioTab?: StudioTab;
  plannerNew?: boolean;
  sessionNumber?: number;
  sessionView?: PlannerSessionView;
}

const VALID_STUDIO_TABS: StudioTab[] = [
  'executive',
  'remedies',
  'chapters',
  'entities',
  'comparative',
  'chat',
  'reader',
];

export function slugifyForUrl(value?: string | null): string {
  const raw = String(value || '').trim();
  if (!raw) return '';

  // Remove dots/apostrophes cleanly and normalize ASCII words
  const ascii = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’.]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  if (ascii.length >= 2) {
    return ascii.slice(0, 72);
  }

  // Fallback for Urdu/Arabic-only titles without ASCII characters
  const unicodeClean = raw
    .replace(/[.!?؟،/\\]+/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 48);
  return unicodeClean ? encodeURIComponent(unicodeClean) : '';
}

function decodeSlugSafe(segment?: string): string | undefined {
  if (!segment) return undefined;
  try {
    return decodeURIComponent(segment).toLowerCase();
  } catch {
    return segment.toLowerCase();
  }
}

export function parseAppRoute(pathname: string): ParsedAppRoute {
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
  if (cleanPath === '/' || cleanPath === '/home') {
    return { isLanding: true, tab: 'library' };
  }

  const segments = cleanPath.slice(1).split('/').filter(Boolean);
  const root = (segments[0] || '').toLowerCase();

  if (root === 'library') {
    return { isLanding: false, tab: 'library' };
  }

  if (root === 'analysis' || root === 'studio') {
    const seg1 = segments[1]?.toLowerCase();
    const seg2 = segments[2]?.toLowerCase();

    if (seg1 && VALID_STUDIO_TABS.includes(seg1 as StudioTab) && !seg2) {
      return {
        isLanding: false,
        tab: 'studio',
        studioTab: seg1 as StudioTab,
      };
    }

    return {
      isLanding: false,
      tab: 'studio',
      bookSlug: decodeSlugSafe(segments[1]),
      studioTab:
        seg2 && VALID_STUDIO_TABS.includes(seg2 as StudioTab)
          ? (seg2 as StudioTab)
          : undefined,
    };
  }

  if (root === 'planner' || root === 'blc') {
    if (segments[1]?.toLowerCase() === 'new') {
      return {
        isLanding: false,
        tab: 'blc',
        plannerNew: true,
      };
    }

    let bookSlug: string | undefined;
    let sessionNumber: number | undefined;
    let sessionView: PlannerSessionView | undefined;

    for (let i = 1; i < segments.length; i++) {
      const seg = segments[i];
      const lower = seg.toLowerCase();
      const sessionMatch = lower.match(/^session-(\d+)$/);
      if (sessionMatch) {
        const parsed = parseInt(sessionMatch[1], 10);
        if (parsed >= 1) sessionNumber = parsed;
      } else if (lower === 'folios' || lower === 'cards' || lower === 'reader' || lower === 'text') {
        sessionView = 'literal_text';
      } else if (lower === 'curriculum' || lower === 'guide') {
        sessionView = 'curriculum';
      } else if (i === 1 && !bookSlug) {
        bookSlug = decodeSlugSafe(seg);
      }
    }

    return {
      isLanding: false,
      tab: 'blc',
      bookSlug,
      sessionNumber,
      sessionView,
    };
  }

  if (root === 'notes' || root === 'wisdom') {
    return {
      isLanding: false,
      tab: 'wisdom',
      bookSlug: decodeSlugSafe(segments[1]),
    };
  }

  // Fallback any unknown subpath into Library workspace cleanly
  return { isLanding: false, tab: 'library' };
}

export function buildAppUrl(route: ParsedAppRoute): string {
  if (route.isLanding) {
    return '/';
  }

  if (route.tab === 'library') {
    return '/library';
  }

  const cleanSlug = route.bookSlug ? slugifyForUrl(route.bookSlug) : '';

  if (route.tab === 'studio') {
    const base = cleanSlug ? `/analysis/${cleanSlug}` : '/analysis';
    if (route.studioTab && route.studioTab !== 'executive') {
      return cleanSlug ? `${base}/${route.studioTab}` : `/analysis/${route.studioTab}`;
    }
    return base;
  }

  if (route.tab === 'blc') {
    if (route.plannerNew) {
      return '/planner/new';
    }
    const parts = ['/planner'];
    if (cleanSlug) {
      parts.push(cleanSlug);
    }
    if (route.sessionNumber && route.sessionNumber >= 1) {
      parts.push(`session-${route.sessionNumber}`);
      if (route.sessionView === 'literal_text') {
        parts.push('folios');
      }
    }
    return parts.join('/');
  }

  if (route.tab === 'wisdom') {
    return cleanSlug ? `/notes/${cleanSlug}` : '/notes';
  }

  return '/library';
}

export function syncBrowserUrl(nextPath: string, mode: 'push' | 'replace' = 'push'): void {
  if (typeof window === 'undefined' || !window.history) return;
  const normalizedNext = nextPath.startsWith('/') ? nextPath : `/${nextPath}`;
  if (window.location.pathname === normalizedNext) return;
  try {
    if (mode === 'push') {
      window.history.pushState(null, '', normalizedNext);
    } else {
      window.history.replaceState(null, '', normalizedNext);
    }
  } catch {
    // Ignore history API restrictions if embedded in opaque origin
  }
}
