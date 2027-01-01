import * as pdfjsLib from 'pdfjs-dist';
import {
  ParsedBookForBlc,
  ParsedPage,
  DetectedChapter,
  BlcScheduleConfig,
  SessionPartitionPreview,
  BlcCadence,
  BlcLiteralPartSize,
  BlcLiteralBlock,
  BlcLiteralReadingPart,
  BlcDiscussionPrompt,
  BlcSessionPillar,
  BlcBookIndexEntry,
  BlcBookIndexSource,
  BlcSessionPlan,
  BlcPlan,
} from '../types/blc';
import { stripEditorialMarkers } from './editorialFormatting';
import {
  formatOpeningInvocationPlainText,
  SESSION_BISMILLAH,
  SESSION_OPENING_DUAS,
} from './sessionInvocation';

// Configure local bundled PDF.js worker so parsing works reliably offline and in sandboxes
try {
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();
} catch (e) {
  console.warn('PDF.js local worker setup notice:', e);
}

export async function parseBookPages(
  file: File,
  onProgress?: (current: number, total: number) => void
): Promise<ParsedBookForBlc> {
  const fileName = file.name;
  const nameWithoutExt = fileName.replace(/\.[^/.]+$/, '');
  const ext = fileName.split('.').pop()?.toLowerCase() || '';

  if (ext === 'pdf') {
    return parsePdfWithPages(file, nameWithoutExt, onProgress);
  }

  // Fallback for TXT / MD / EPUB uploads
  const rawText = await file.text();
  const cleanText = (ext === 'epub' ? rawText.replace(/<[^>]+>/g, ' ') : rawText)
    .replace(/\r\n/g, '\n')
    .replace(/\t/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!cleanText) {
    throw new Error('Could not extract readable text from the uploaded file.');
  }

  const words = cleanText.split(/\s+/).filter(Boolean);
  const wordsPerVirtualPage = 300;
  const pages: ParsedPage[] = [];
  for (let i = 0; i < words.length; i += wordsPerVirtualPage) {
    const slice = words.slice(i, i + wordsPerVirtualPage);
    pages.push({
      pageNumber: pages.length + 1,
      text: slice.join(' '),
      wordCount: slice.length,
    });
  }

  if (onProgress) {
    onProgress(pages.length, pages.length);
  }

  const headingResult = detectChaptersWithSourceFromPages(pages);

  return {
    title: formatTitleFromFilename(nameWithoutExt),
    author: '',
    fileName,
    totalPages: pages.length,
    totalWords: words.length,
    pages,
    chapters: headingResult.chapters,
    chaptersSource: headingResult.source,
  };
}

async function parsePdfWithPages(
  file: File,
  fallbackName: string,
  onProgress?: (current: number, total: number) => void
): Promise<ParsedBookForBlc> {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const numPages = pdf.numPages;

  let metadataTitle = '';
  let metadataAuthor = '';
  try {
    const meta = await pdf.getMetadata();
    const info = (meta?.info || {}) as Record<string, any>;
    if (typeof info.Title === 'string' && info.Title.trim().length > 1) {
      metadataTitle = info.Title.trim();
    }
    if (typeof info.Author === 'string' && info.Author.trim().length > 1) {
      metadataAuthor = info.Author.trim();
    }
  } catch {
    // Metadata optional
  }

  const pages: ParsedPage[] = [];
  let totalWords = 0;

  for (let pageNum = 1; pageNum <= numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();

    let lastY: number | null = null;
    let lastEndX: number | null = null;
    const lines: string[] = [];
    let currentLine = '';

    for (const item of textContent.items as any[]) {
      const rawStr = typeof item.str === 'string' ? item.str.normalize('NFKC') : '';
      if (!rawStr) continue;

      const transformX = Array.isArray(item.transform) ? Number(item.transform[4]) : null;
      const transformY = Array.isArray(item.transform) ? Number(item.transform[5]) : null;
      const itemWidth = typeof item.width === 'number' ? item.width : 0;
      const itemHeight =
        typeof item.height === 'number' && item.height > 0
          ? item.height
          : Array.isArray(item.transform)
          ? Math.abs(Number(item.transform[0])) || 10
          : 10;

      const lineBreak =
        item.hasEOL ||
        (lastY !== null && transformY !== null && Math.abs(transformY - lastY) > 4);

      if (lineBreak && currentLine.trim()) {
        lines.push(cleanTranscriptionLine(currentLine));
        currentLine = rawStr;
      } else if (!currentLine) {
        currentLine = rawStr;
      } else {
        const endsWithSpace = /\s$/.test(currentLine);
        const startsWithSpace = /^\s/.test(rawStr);
        let needsSpace = false;

        if (!endsWithSpace && !startsWithSpace) {
          if (lastEndX !== null && transformX !== null) {
            const gap = transformX - lastEndX;
            // Only insert a space when the horizontal glyph gap exceeds typical kerning
            needsSpace = gap > itemHeight * 0.16 || gap < -itemHeight * 0.5;
          } else {
            needsSpace = true;
          }
        }
        currentLine += (needsSpace ? ' ' : '') + rawStr;
      }

      if (transformY !== null) {
        lastY = transformY;
      }
      if (transformX !== null) {
        lastEndX = transformX + itemWidth;
      }
    }
    if (currentLine.trim()) {
      lines.push(cleanTranscriptionLine(currentLine));
    }

    const pageText = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    const wordCount = pageText ? pageText.split(/\s+/).filter(Boolean).length : 0;
    totalWords += wordCount;

    pages.push({
      pageNumber: pageNum,
      text: pageText,
      wordCount,
    });

    if (onProgress && (pageNum % 5 === 0 || pageNum === numPages)) {
      onProgress(pageNum, numPages);
    }
  }

  if (totalWords < 30) {
    throw new Error(
      'No readable text was found in this PDF (it appears to be scanned images). Please upload a text-based PDF or TXT/MD file.'
    );
  }

  // Try extracting embedded PDF bookmarks/outline first
  let chapters = await extractChaptersFromOutline(pdf, pages);
  let chaptersSource: ParsedBookForBlc['chaptersSource'] = 'pdf_outline';
  if (chapters.length <= 1) {
    const detected = detectChaptersWithSourceFromPages(pages);
    chapters = detected.chapters;
    chaptersSource = detected.source;
  }

  return {
    title: metadataTitle || formatTitleFromFilename(fallbackName),
    author: metadataAuthor,
    fileName: file.name,
    totalPages: numPages,
    totalWords,
    pages,
    chapters,
    chaptersSource,
  };
}

async function resolveOutlineDestPage(
  pdf: pdfjsLib.PDFDocumentProxy,
  dest: any,
  totalPages: number
): Promise<number | null> {
  if (!dest) return null;
  let destArray: any = dest;
  if (typeof dest === 'string') {
    destArray = await pdf.getDestination(dest);
  }
  if (Array.isArray(destArray) && destArray[0]) {
    try {
      const pageIndex = await pdf.getPageIndex(destArray[0]);
      const pageNumber = pageIndex + 1;
      if (pageNumber >= 1 && pageNumber <= totalPages) {
        return pageNumber;
      }
    } catch {
      return null;
    }
  }
  return null;
}

async function extractChaptersFromOutline(
  pdf: pdfjsLib.PDFDocumentProxy,
  pages: ParsedPage[]
): Promise<DetectedChapter[]> {
  try {
    const outline = await pdf.getOutline();
    if (!outline || outline.length === 0) return [];

    const topAnchors: { title: string; startPage: number }[] = [];
    const nestedAnchors: { title: string; startPage: number }[] = [];

    const walk = async (items: any[], depth: number) => {
      for (const item of items) {
        const cleanTitle = typeof item.title === 'string'
          ? normalizeUnicodeDigits(item.title).trim().replace(/\s+/g, ' ')
          : '';
        if (cleanTitle && item.dest) {
          const pageNumber = await resolveOutlineDestPage(pdf, item.dest, pages.length);
          if (pageNumber !== null) {
            if (depth === 0) {
              topAnchors.push({ title: cleanTitle, startPage: pageNumber });
            }
            nestedAnchors.push({ title: cleanTitle, startPage: pageNumber });
          }
        }
        if (depth < 2 && Array.isArray(item.items) && item.items.length > 0 && nestedAnchors.length < 60) {
          await walk(item.items, depth + 1);
        }
      }
    };

    await walk(outline, 0);

    // Prefer detailed nested outline when top-level only holds a few wrapper parts or when nested items are compact (<= 40)
    const anchors =
      nestedAnchors.length > topAnchors.length && (topAnchors.length <= 5 || nestedAnchors.length <= 42)
        ? nestedAnchors
        : topAnchors;

    if (anchors.length < 2) return [];

    // Sort and deduplicate by exact startPage + overlapping noise
    anchors.sort((a, b) => a.startPage - b.startPage);
    const uniqueAnchors: { title: string; startPage: number }[] = [];
    for (const a of anchors) {
      const existing = uniqueAnchors.find(u => u.startPage === a.startPage);
      if (!existing) {
        uniqueAnchors.push(a);
      }
    }

    if (uniqueAnchors.length < 2) return [];
    return buildChaptersFromAnchors(uniqueAnchors, pages);
  } catch {
    return [];
  }
}

function detectChaptersWithSourceFromPages(pages: ParsedPage[]): {
  chapters: DetectedChapter[];
  source: 'book_headings' | 'fallback_sections';
} {
  const headingPatterns = [
    /^(chapter|chap\.?)\s+([0-9]+|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\b[:.\-—\s]*(.*)$/i,
    /^(part|book|section|discourse|bab|fasl|maqala)\s+([0-9]+|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten)\b[:.\-—\s]*(.*)$/i,
    /^(preface|introduction|prologue|epilogue|conclusion|foreword)\b[:.\-—\s]*(.*)$/i,
    /^(باب|فصل|مقدمہ|تمہید|خاتمہ|مقالہ|درس|عنوان|مبحث|الباب|الفصل|المقدمة)\s*(.*)$/i,
  ];

  const anchors: { title: string; startPage: number }[] = [];

  for (const page of pages) {
    if (!page.text) continue;
    const topLines = page.text
      .split('\n')
      .map(l => l.trim())
      .filter(Boolean)
      .slice(0, 6);

    for (const line of topLines) {
      if (line.length > 90) continue;
      let matched = false;
      for (const regex of headingPatterns) {
        if (regex.test(line)) {
          matched = true;
          break;
        }
      }
      if (matched) {
        const alreadyNear = anchors.some(a => Math.abs(a.startPage - page.pageNumber) <= 1);
        if (!alreadyNear) {
          anchors.push({ title: line, startPage: page.pageNumber });
        }
        break;
      }
    }
  }

  if (anchors.length >= 2) {
    return {
      chapters: buildChaptersFromAnchors(anchors, pages),
      source: 'book_headings',
    };
  }

  // Fallback: evenly divided structural sections (~20 pages or ~5 sections) so partitioning remains topic-aware
  const sectionCount = Math.min(pages.length, Math.max(4, Math.ceil(pages.length / 20)));
  const pagesPerSection = Math.ceil(pages.length / sectionCount);
  const fallbackChapters: DetectedChapter[] = [];

  for (let i = 0; i < sectionCount; i++) {
    const startPage = i * pagesPerSection + 1;
    const endPage = Math.min(pages.length, (i + 1) * pagesPerSection);
    if (startPage > pages.length) break;
    const wc = pages
      .slice(startPage - 1, endPage)
      .reduce((acc, p) => acc + p.wordCount, 0);

    fallbackChapters.push({
      title: `Section ${i + 1} (Pages ${startPage}–${endPage})`,
      startPage,
      endPage,
      wordCount: wc,
    });
  }

  return {
    chapters: fallbackChapters,
    source: 'fallback_sections',
  };
}

function buildChaptersFromAnchors(
  anchors: { title: string; startPage: number }[],
  pages: ParsedPage[]
): DetectedChapter[] {
  const result: DetectedChapter[] = [];

  // If the first anchor starts after page 1, group opening pages as Front Matter / Opening
  if (anchors[0].startPage > 1) {
    const endPage = anchors[0].startPage - 1;
    const wc = pages.slice(0, endPage).reduce((acc, p) => acc + p.wordCount, 0);
    if (wc > 40) {
      result.push({
        title: 'Opening & Front Matter',
        startPage: 1,
        endPage,
        wordCount: wc,
      });
    } else {
      anchors[0].startPage = 1;
    }
  }

  for (let i = 0; i < anchors.length; i++) {
    const current = anchors[i];
    const next = anchors[i + 1];
    const startPage = current.startPage;
    const endPage = next ? Math.max(startPage, next.startPage - 1) : pages.length;
    const wc = pages
      .slice(startPage - 1, endPage)
      .reduce((acc, p) => acc + p.wordCount, 0);

    result.push({
      title: current.title,
      startPage,
      endPage,
      wordCount: wc,
    });
  }

  return result;
}

export function getEffectiveSessionsPerWeek(
  cadence: BlcCadence,
  customSessionsPerWeek: number
): number {
  switch (cadence) {
    case 'weekly':
      return 1;
    case 'twice_weekly':
      return 2;
    case 'biweekly':
      return 0.5;
    case 'custom':
    default:
      return Math.max(0.25, Math.min(7, Number(customSessionsPerWeek) || 1));
  }
}

export interface PacingMetrics {
  totalReadingMinutes: number;
  recommendedSessions: number;
  estimatedWeeks: number;
  estimatedMinutesPerSession: number;
  avgPagesPerSession: number;
  avgWordsPerSession: number;
}

export function calculatePacingMetrics(
  totalWords: number,
  totalPages: number,
  config: BlcScheduleConfig,
  overrideSessions?: number
): PacingMetrics {
  const wpm = Math.max(80, config.readingSpeedWpm || 200);
  const totalReadingMinutes = Math.max(5, Math.ceil(totalWords / wpm));
  const sessionsPerWeek = getEffectiveSessionsPerWeek(config.cadence, config.sessionsPerWeek);

  let recommendedSessions: number;
  if (overrideSessions && overrideSessions >= 1) {
    recommendedSessions = Math.min(totalPages, Math.max(1, Math.round(overrideSessions)));
  } else if (config.pacingMode === 'by_duration') {
    const weeks = Math.max(1, config.durationWeeks || 8);
    recommendedSessions = Math.min(totalPages, Math.max(1, Math.round(weeks * sessionsPerWeek)));
  } else {
    const targetMins = Math.max(5, config.targetReadingMinutes || 25);
    recommendedSessions = Math.min(totalPages, Math.max(1, Math.round(totalReadingMinutes / targetMins)));
  }

  const estimatedWeeks = Math.max(1, Math.ceil(recommendedSessions / sessionsPerWeek));
  const estimatedMinutesPerSession = Math.max(1, Math.round(totalReadingMinutes / recommendedSessions));
  const avgPagesPerSession = Math.max(1, Math.round(totalPages / recommendedSessions));
  const avgWordsPerSession = Math.max(1, Math.round(totalWords / recommendedSessions));

  return {
    totalReadingMinutes,
    recommendedSessions,
    estimatedWeeks,
    estimatedMinutesPerSession,
    avgPagesPerSession,
    avgWordsPerSession,
  };
}

export function partitionBookIntoSessions(
  book: ParsedBookForBlc,
  config: BlcScheduleConfig,
  overrideSessions?: number
): SessionPartitionPreview[] {
  const metrics = calculatePacingMetrics(book.totalWords, book.totalPages, config, overrideSessions);
  const targetSessions = Math.min(book.totalPages, Math.max(1, metrics.recommendedSessions));
  const idealWords = book.totalWords / targetSessions;
  const wpm = Math.max(80, config.readingSpeedWpm || 200);

  // Step 1: Normalize atomic units from chapters (splitting overly large chapters by page)
  interface TopicBlock {
    title: string;
    startPage: number;
    endPage: number;
    wordCount: number;
  }

  const blocks: TopicBlock[] = [];
  for (const ch of book.chapters) {
    const pageSpan = ch.endPage - ch.startPage + 1;
    if (ch.wordCount > idealWords * 1.65 && pageSpan >= 2) {
      const subParts = Math.min(pageSpan, Math.max(2, Math.round(ch.wordCount / idealWords)));
      const targetPartWords = ch.wordCount / subParts;
      let curStart = ch.startPage;
      let curWords = 0;
      let partIdx = 1;

      for (let p = ch.startPage; p <= ch.endPage; p++) {
        const pageObj = book.pages[p - 1];
        curWords += pageObj?.wordCount || 0;
        const remainingPages = ch.endPage - p;
        const remainingParts = subParts - partIdx;

        if (
          remainingParts > 0 &&
          curWords >= targetPartWords * 0.85 &&
          remainingPages >= remainingParts
        ) {
          blocks.push({
            title: `${ch.title} (Part ${partIdx}/${subParts})`,
            startPage: curStart,
            endPage: p,
            wordCount: curWords,
          });
          curStart = p + 1;
          curWords = 0;
          partIdx++;
        }
      }
      if (curStart <= ch.endPage) {
        blocks.push({
          title: `${ch.title} (Part ${partIdx}/${subParts})`,
          startPage: curStart,
          endPage: ch.endPage,
          wordCount: curWords,
        });
      }
    } else {
      blocks.push({
        title: ch.title,
        startPage: ch.startPage,
        endPage: ch.endPage,
        wordCount: ch.wordCount,
      });
    }
  }

  // Step 2: Group blocks into `targetSessions` cleanly
  const partitions: SessionPartitionPreview[] = [];

  if (blocks.length >= targetSessions) {
    let blockIdx = 0;
    for (let s = 1; s <= targetSessions; s++) {
      const isLast = s === targetSessions;
      const sessionsLeft = targetSessions - s;
      const sessionBlocks: TopicBlock[] = [];
      let accumWords = 0;

      while (blockIdx < blocks.length) {
        const nextBlock = blocks[blockIdx];
        const blocksRemainingAfterThis = blocks.length - (blockIdx + 1);

        if (!isLast && blocksRemainingAfterThis < sessionsLeft) {
          break;
        }

        if (
          !isLast &&
          sessionBlocks.length > 0 &&
          accumWords + nextBlock.wordCount * 0.5 > idealWords &&
          blocksRemainingAfterThis >= sessionsLeft
        ) {
          break;
        }

        sessionBlocks.push(nextBlock);
        accumWords += nextBlock.wordCount;
        blockIdx++;

        if (!isLast && accumWords >= idealWords * 0.92 && blocksRemainingAfterThis >= sessionsLeft) {
          break;
        }
      }

      if (sessionBlocks.length === 0 && blockIdx < blocks.length) {
        sessionBlocks.push(blocks[blockIdx]);
        accumWords += blocks[blockIdx].wordCount;
        blockIdx++;
      }

      if (sessionBlocks.length > 0) {
        const startPage = sessionBlocks[0].startPage;
        const endPage = sessionBlocks[sessionBlocks.length - 1].endPage;
        const wc = book.pages
          .slice(startPage - 1, endPage)
          .reduce((acc, p) => acc + p.wordCount, 0);

        partitions.push({
          sessionNumber: partitions.length + 1,
          startPage,
          endPage,
          chaptersCovered: Array.from(new Set(sessionBlocks.map(b => b.title))),
          wordCount: wc,
          estimatedReadingMinutes: Math.max(1, Math.round(wc / wpm)),
          scheduledDate: computeSessionDate(config, partitions.length),
        });
      }
    }
  } else {
    // Fewer blocks than target sessions: allocate cleanly across pages
    let curPage = 1;
    for (let s = 1; s <= targetSessions && curPage <= book.totalPages; s++) {
      const isLast = s === targetSessions;
      const sessionsLeft = targetSessions - s;
      const startPage = curPage;
      let accumWords = 0;

      while (curPage <= book.totalPages) {
        const pageObj = book.pages[curPage - 1];
        accumWords += pageObj?.wordCount || 0;
        const pagesLeftAfterThis = book.totalPages - curPage;

        curPage++;
        if (!isLast && accumWords >= idealWords * 0.9 && pagesLeftAfterThis >= sessionsLeft) {
          break;
        }
        if (!isLast && pagesLeftAfterThis <= sessionsLeft) {
          break;
        }
      }

      const endPage = isLast ? book.totalPages : Math.min(book.totalPages, curPage - 1);
      const wc = book.pages
        .slice(startPage - 1, endPage)
        .reduce((acc, p) => acc + p.wordCount, 0);
      const overlappingChapters = book.chapters
        .filter(c => c.startPage <= endPage && c.endPage >= startPage)
        .map(c => c.title);

      partitions.push({
        sessionNumber: partitions.length + 1,
        startPage,
        endPage,
        chaptersCovered: overlappingChapters.length > 0 ? overlappingChapters : [`Pages ${startPage}–${endPage}`],
        wordCount: wc,
        estimatedReadingMinutes: Math.max(1, Math.round(wc / wpm)),
        scheduledDate: computeSessionDate(config, partitions.length),
      });
    }
  }

  return partitions;
}

function computeSessionDate(config: BlcScheduleConfig, zeroBasedIndex: number): string | undefined {
  if (!config.startDate) return undefined;
  const parsed = new Date(config.startDate + 'T00:00:00');
  if (isNaN(parsed.getTime())) return undefined;

  const sessionsPerWeek = getEffectiveSessionsPerWeek(config.cadence, config.sessionsPerWeek);
  const daysStep = 7 / sessionsPerWeek;
  const offsetDays = Math.round(zeroBasedIndex * daysStep);
  parsed.setDate(parsed.getDate() + offsetDays);
  return parsed.toISOString().split('T')[0];
}

export function extractSessionExcerpt(
  book: ParsedBookForBlc,
  startPage: number,
  endPage: number,
  maxChars: number = 14000
): string {
  const slice = book.pages.slice(Math.max(0, startPage - 1), Math.min(book.pages.length, endPage));
  const fullAnnotated = slice
    .map(p => `[Page ${p.pageNumber}]\n${p.text}`)
    .join('\n\n');

  if (fullAnnotated.length <= maxChars) {
    return fullAnnotated;
  }

  // Sample evenly from start, middle, and end pages of this session's reading assignment
  const segmentBudget = Math.floor(maxChars / 3);
  const head = fullAnnotated.slice(0, segmentBudget);
  const midStart = Math.max(segmentBudget, Math.floor((fullAnnotated.length - segmentBudget) / 2));
  const mid = fullAnnotated.slice(midStart, midStart + segmentBudget);
  const tail = fullAnnotated.slice(fullAnnotated.length - segmentBudget);

  return `${head}\n\n[... Middle Excerpt ...]\n\n${mid}\n\n[... Closing Excerpt ...]\n\n${tail}`;
}

function cleanTranscriptionLine(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/\u200B|\uFEFF/g, '') // strip zero-width garbage characters
    .replace(/\s+([,.;:!?،؛؟۔])/g, '$1') // remove stray spaces before Latin/Urdu/Arabic punctuation
    .replace(/([,;!?،؛؟۔])([^\s"'”’\)\]\d])/g, '$1 $2') // ensure space after punctuation
    .replace(/\.([A-Z])/g, '. $1') // space after period before capitalized sentence start
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function formatTitleFromFilename(filename: string): string {
  return filename
    .replace(/[-_]/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase());
}

export type PrimaryBookLanguage = 'English' | 'Urdu' | 'Arabic';

export function detectPrimaryBookLanguage(pages: ParsedPage[]): PrimaryBookLanguage {
  if (!pages || pages.length === 0) return 'English';

  // Skip brief front-matter (first ~5%) on longer books so opening prayers/prefaces don't skew main content language
  const startIdx = pages.length >= 16 ? Math.floor(pages.length * 0.05) : 0;
  const bodyPages = pages.slice(startIdx);
  const step = Math.max(1, Math.floor(bodyPages.length / 24));
  let sampleText = '';
  for (let i = 0; i < bodyPages.length; i += step) {
    if (bodyPages[i]?.text) {
      sampleText += ' ' + bodyPages[i].text.slice(0, 1200);
    }
  }

  const latinCount = (sampleText.match(/[A-Za-z]/g) || []).length;
  const rtlCount = (sampleText.match(/[\u0600-\u06FF]/g) || []).length;

  if (latinCount >= rtlCount * 1.1) {
    return 'English';
  }

  // Distinct Urdu letters (ٹ ڈ ڑ ں ھ ے ۔ گ چ پ ژ ک ی) + common Urdu particles
  const urduLetterCount = (
    sampleText.match(/[\u0679\u067E\u0686\u0688\u0691\u0698\u06A9\u06AF\u06BA\u06BE\u06C1-\u06C3\u06CC\u06D2\u06D3\u06D4]/g) ||
    []
  ).length;
  const urduWordCount = (
    sampleText.match(/(?:^|\s)(?:اور|کے|کی|کا|میں|ہے|ہیں|نہیں|کو|سے|پر|اس|یہ|تو|جو|بھی)(?=\s|$)/g) ||
    []
  ).length;

  if (urduLetterCount >= 4 || urduWordCount >= 3) {
    return 'Urdu';
  }

  if (rtlCount > latinCount) {
    return 'Arabic';
  }

  return 'English';
}

export function getLiteralPartTargetWords(size: BlcLiteralPartSize = 'standard'): number {
  switch (size) {
    case 'compact':
      return 145;
    case 'extended':
      return 340;
    case 'standard':
    default:
      return 230;
  }
}

function isStandalonePageNoise(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (/^[-–—\s]*[\d\u0660-\u0669\u06F0-\u06F9]{1,4}[-–—\s]*$/.test(trimmed)) return true;
  if (/^(page|p\.?|pp\.?|صفحہ|ص)\s*[\d\u0660-\u0669\u06F0-\u06F9]{1,4}(\s*of\s*\d{1,4})?$/i.test(trimmed)) {
    return true;
  }
  return false;
}

function stripRunningHeadersAndFooters(sessionPages: ParsedPage[]): Map<number, string[]> {
  const pageLinesMap = new Map<number, string[]>();
  const topLineFreq = new Map<string, number>();
  const bottomLineFreq = new Map<string, number>();

  for (const p of sessionPages) {
    const lines = (p.text || '')
      .split('\n')
      .map(l => l.trim());
    pageLinesMap.set(p.pageNumber, lines);

    const nonEmpty = lines.filter(Boolean);
    if (nonEmpty.length >= 2) {
      const topNorm = nonEmpty[0].replace(/\d+/g, '#').toLowerCase();
      const botNorm = nonEmpty[nonEmpty.length - 1].replace(/\d+/g, '#').toLowerCase();
      if (nonEmpty[0].length <= 85) {
        topLineFreq.set(topNorm, (topLineFreq.get(topNorm) || 0) + 1);
      }
      if (nonEmpty[nonEmpty.length - 1].length <= 85) {
        bottomLineFreq.set(botNorm, (bottomLineFreq.get(botNorm) || 0) + 1);
      }
    }
  }

  const repeatThreshold = Math.max(3, Math.ceil(sessionPages.length * 0.4));

  for (const [pageNumber, lines] of pageLinesMap.entries()) {
    const cleaned = [...lines];
    // Strip leading page noise or repeated running header
    while (cleaned.length > 0 && !cleaned[0]) cleaned.shift();
    if (cleaned.length > 0) {
      const topNorm = cleaned[0].replace(/\d+/g, '#').toLowerCase();
      if (isStandalonePageNoise(cleaned[0]) || (topLineFreq.get(topNorm) || 0) >= repeatThreshold) {
        cleaned.shift();
      }
    }
    // Strip trailing page noise or repeated running footer
    while (cleaned.length > 0 && !cleaned[cleaned.length - 1]) cleaned.pop();
    if (cleaned.length > 0) {
      const botNorm = cleaned[cleaned.length - 1].replace(/\d+/g, '#').toLowerCase();
      if (
        isStandalonePageNoise(cleaned[cleaned.length - 1]) ||
        (bottomLineFreq.get(botNorm) || 0) >= repeatThreshold
      ) {
        cleaned.pop();
      }
    }
    pageLinesMap.set(pageNumber, cleaned);
  }

  return pageLinesMap;
}

function isMajorHeadingLine(line: string, _atBlockBoundary: boolean = false): boolean {
  if (!line || line.length > 78 || line.length < 3) return false;
  if (/^(chapter|chap\.?|part|book|section|discourse|bab|fasl|preface|introduction|prologue|epilogue|conclusion|foreword|باب|فصل|مقدمہ|تمہید|خاتمہ|الباب|الفصل|المقدمة|عنوان)\b/i.test(line)) {
    return true;
  }
  if (
    line === line.toUpperCase() &&
    /[A-Z]{2,}/.test(line) &&
    line.split(/\s+/).length <= 8 &&
    !/[.,;!?]$/.test(line)
  ) {
    return true;
  }
  return false;
}

function isSubheadingLine(line: string): boolean {
  if (!line || line.length > 88 || line.length < 4) return false;
  const words = line.split(/\s+/).filter(Boolean);
  if (words.length > 11) return false;
  if ((line.endsWith(':') || line.endsWith('：')) && words.length <= 9) return true;
  if (/^\d+\.\d+\s+/.test(line) && !/[.?!۔؟]$/.test(line)) return true;
  // Short standalone Title-Case English or short RTL topic header without terminal sentence punctuation
  const endsWithSentencePunct = /[.?!,;\u061F\u06D4\u060C\u061B"'”’»)]$/.test(line);
  if (!endsWithSentencePunct && words.length >= 2 && words.length <= 7) {
    const hasRtl = /[\u0600-\u06FF]/.test(line);
    if (hasRtl && line.length <= 54) return true;
    const capitalizedWords = words.filter(w => /^[A-Z][a-zA-Z'’-]*$/.test(w));
    if (!hasRtl && capitalizedWords.length >= Math.max(2, words.length - 1)) return true;
  }
  return false;
}

function matchListItemLine(line: string): string | null {
  const bulletMatch = line.match(
    /^(?:[•\-\*▪▸◦]|\d+[\.\)]|\([a-zA-Z0-9\u0660-\u0669\u06F0-\u06F9]+\)|[a-zA-Z\u0621-\u064A]\)|[\u0660-\u0669\u06F0-\u06F9]+[\.\-\)])\s+(.+)$/
  );
  return bulletMatch ? bulletMatch[1].trim() : null;
}

function isQuoteParagraph(text: string): boolean {
  const trimmed = text.trim();
  const words = trimmed.split(/\s+/).filter(Boolean).length;
  if (words < 8) return false;
  return (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith('“') && trimmed.endsWith('”')) ||
    (trimmed.startsWith('«') && trimmed.endsWith('»')) ||
    (trimmed.startsWith('﴿') && trimmed.endsWith('﴾'))
  );
}

function splitOversizedParagraph(text: string, maxWords: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return [text];

  const sentences =
    text.match(/[^.?!\u061F\u06D4]+[.?!\u061F\u06D4]+["'”’\)]*\s*|[^.?!\u061F\u06D4]+$/g) || [
      text,
    ];
  const chunks: string[] = [];
  let current = '';
  let currentWords = 0;

  for (const sentence of sentences) {
    const trimmed = sentence.trim();
    if (!trimmed) continue;
    const sWords = trimmed.split(/\s+/).filter(Boolean).length;

    if (currentWords > 0 && currentWords + sWords > maxWords) {
      chunks.push(current.trim());
      current = trimmed;
      currentWords = sWords;
    } else {
      current = current ? `${current} ${trimmed}` : trimmed;
      currentWords += sWords;
    }
  }

  if (current.trim()) {
    chunks.push(current.trim());
  }

  return chunks.length > 0 ? chunks : [text];
}

function reconstructContextualBlocksFromLines(
  lines: string[],
  pageNumber: number,
  maxBlockWords: number
): BlcLiteralBlock[] {
  const blocks: BlcLiteralBlock[] = [];
  let proseBuffer = '';
  let listItems: string[] = [];

  const flushProse = () => {
    let cleaned = proseBuffer.replace(/\s+/g, ' ').trim();
    proseBuffer = '';
    if (!cleaned) return;

    const colonLeadMatch = cleaned.match(/^([^:\n]{4,56}):\s+(.{35,})$/);
    if (colonLeadMatch) {
      const lead = colonLeadMatch[1].trim();
      const rest = colonLeadMatch[2].trim();
      const leadWords = lead.split(/\s+/).filter(Boolean);
      if (leadWords.length >= 2 && leadWords.length <= 7 && !/[.?!۔؟]/.test(lead)) {
        blocks.push({
          type: 'subheading',
          pageNumber,
          text: lead,
        });
        cleaned = rest;
      }
    }

    const pieces = splitOversizedParagraph(cleaned, maxBlockWords);
    for (const piece of pieces) {
      blocks.push({
        type: isQuoteParagraph(piece) ? 'quote' : 'paragraph',
        pageNumber,
        text: piece,
      });
    }
  };

  const flushList = () => {
    if (listItems.length === 0) return;
    blocks.push({
      type: 'list',
      pageNumber,
      text: listItems.join('\n'),
      items: [...listItems],
    });
    listItems = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) {
      flushProse();
      flushList();
      continue;
    }

    const atBlockBoundary = !proseBuffer && listItems.length === 0;
    if (isMajorHeadingLine(line, atBlockBoundary)) {
      flushProse();
      flushList();
      blocks.push({ type: 'heading', pageNumber, text: line });
      continue;
    }

    if (isSubheadingLine(line) && !proseBuffer) {
      flushList();
      blocks.push({ type: 'subheading', pageNumber, text: line });
      continue;
    }

    const listContent = matchListItemLine(line);
    if (listContent && !proseBuffer) {
      listItems.push(listContent);
      continue;
    }

    // If a wrapped continuation line follows a list item (doesn't start a new item), append cleanly to last list item if short prose break
    if (listItems.length > 0 && !proseBuffer && !/^[A-Z]/.test(line)) {
      listItems[listItems.length - 1] = `${listItems[listItems.length - 1]} ${line}`;
      continue;
    } else if (listItems.length > 0) {
      flushList();
    }

    if (!proseBuffer) {
      proseBuffer = line;
    } else if (proseBuffer.endsWith('-') && /^[a-zA-Z]/.test(line)) {
      proseBuffer = proseBuffer.slice(0, -1) + line;
    } else {
      proseBuffer = `${proseBuffer} ${line}`;
    }

    const wordCount = proseBuffer.split(/\s+/).filter(Boolean).length;
    const endsSentence = /[.?!]["'”’\)]?$|[\u061F\u06D4][»"”\)]?$/.test(line);
    if ((endsSentence && wordCount >= 45) || wordCount >= 110) {
      flushProse();
    }
  }

  flushProse();
  flushList();
  return blocks.map(b => ({
    ...b,
    text: cleanTranscriptionLine(b.text),
    items: b.items?.map(cleanTranscriptionLine),
  }));
}

function countBlockWords(block: BlcLiteralBlock): number {
  if (block.type === 'list' && block.items && block.items.length > 0) {
    return stripEditorialMarkers(block.items.join(' ')).split(/\s+/).filter(Boolean).length;
  }
  return stripEditorialMarkers(block.text).split(/\s+/).filter(Boolean).length;
}

function buildPartFromBlocks(
  blocks: BlcLiteralBlock[],
  wpm: number,
  options: {
    contextualTitle?: string;
    chapterName?: string;
    sessionCoverTitle?: string;
    isSessionCoverPage?: boolean;
    isBookIndexPage?: boolean;
    bookIndexEntries?: BlcBookIndexEntry[];
    isOpeningDuaPage?: boolean;
    isChapterTitlePage?: boolean;
    chapterEyebrow?: string;
    chapterCaption?: string;
    sessionOverview?: string;
    sessionPillars?: BlcSessionPillar[];
    isAiOrganized?: boolean;
  }
): Omit<BlcLiteralReadingPart, 'partNumber' | 'totalParts'> {
  const startPage = Math.min(...blocks.map(b => b.pageNumber));
  const endPage = Math.max(...blocks.map(b => b.pageNumber));
  const paragraphs = blocks.map(b => ({
    pageNumber: b.pageNumber,
    text:
      b.type === 'list' && b.items
        ? stripEditorialMarkers(
            `${b.text ? `${b.text}\n` : ''}${b.items.map(it => `• ${it}`).join('\n')}`
          )
        : stripEditorialMarkers(b.text),
  }));
  const plainText = paragraphs.map(p => p.text).join('\n\n');
  const wordCount = blocks.reduce((acc, b) => acc + countBlockWords(b), 0);

  return {
    contextualTitle: options.contextualTitle,
    chapterName: options.chapterName,
    sessionCoverTitle: options.sessionCoverTitle,
    isSessionCoverPage: options.isSessionCoverPage,
    isBookIndexPage: options.isBookIndexPage,
    bookIndexEntries: options.bookIndexEntries,
    isOpeningDuaPage: options.isOpeningDuaPage,
    isChapterTitlePage: options.isChapterTitlePage,
    chapterEyebrow: options.chapterEyebrow,
    chapterCaption: options.chapterCaption,
    sessionOverview: options.sessionOverview,
    sessionPillars: options.sessionPillars,
    startPage,
    endPage,
    wordCount,
    estimatedReadingMinutes: Math.max(1, Math.round(wordCount / Math.max(80, wpm))),
    paragraphs,
    blocks,
    plainText,
    isAiOrganized: options.isAiOrganized,
  };
}

export interface SessionCoverMeta {
  sessionNumber: number;
  sessionTitle: string;
  bookTitle: string;
  author?: string;
  startPage: number;
  endPage: number;
  estimatedReadingMinutes: number;
  chaptersCovered?: string[];
  sessionOverview?: string;
  sessionPillars?: BlcSessionPillar[];
  bookIndex?: BlcBookIndexEntry[];
}

export interface ExtractedBookIndexResult {
  entries: BlcBookIndexEntry[];
  source: BlcBookIndexSource;
}

function normalizeUnicodeDigits(str: string): string {
  return (str || '')
    .replace(/[\u0660-\u0669]/g, ch => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, ch => String(ch.charCodeAt(0) - 0x06f0));
}

function isGenericPlaceholderTopic(title: string): boolean {
  const t = cleanSectionLabelCandidate(title);
  if (!t) return true;
  if (/^(section|part|pages?|p\.?)\s+\d+/i.test(t)) return true;
  if (/^opening\s*&\s*front\s*matter$/i.test(t)) return true;
  return false;
}

function isFrontMatterNoiseTitle(title: string, bookTitle?: string): boolean {
  const clean = normalizeUnicodeDigits(cleanSectionLabelCandidate(title));
  if (!clean || clean.length < 2) return true;
  if (/^(cover|title\s*page|half\s*title|copyright|dedication|contents|table\s+of\s+contents|brief\s+contents|index|فہرست|فہرستِ\s*مضامین|فهرس|مندرجات|اشاریہ|مضامین|صفحہ|نمبر\s*شمار|عنوان|chapter|page|pages|p\.?|pp\.?)$/i.test(clean)) {
    return true;
  }
  if (/^\d+$/.test(clean)) return true;
  if (/(isbn|all\s+rights\s+reserved|printed\s+in|published\s+by|copyright\s*©|©\s*\d{4})/i.test(clean)) {
    return true;
  }
  if (bookTitle && titlesDuplicateEachOther(clean, bookTitle)) {
    return true;
  }
  return false;
}

interface RawBookTocItem {
  title: string;
  printedPage?: number;
  startPage?: number;
  endPage?: number;
}

function isExplicitTocHeaderLine(line: string): boolean {
  const clean = normalizeUnicodeDigits(line)
    .replace(/[.\u2026·•\-_:：۔]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean || clean.length > 48) return false;
  return (
    /^(?:table\s+of\s+contents|contents|brief\s+contents|detailed\s+contents|summary\s+of\s+contents|list\s+of\s+chapters|list\s+of\s+topics|index)$/i.test(
      clean
    ) ||
    /^(?:فہرست(?:ِ?\s*(?:مضامین|کتاب|ابواب|عنوانات))?|فهرس(?:ت)?(?:\s*(?:الموضوعات|المحتويات|الكتاب|الأبواب|المواضيع))?|مضامین|مندرجات|اشاریہ|محتويات\s*(?:الكتاب)?)$/i.test(
      clean
    )
  );
}

function parseTocEntryLine(
  rawLine: string,
  totalPages: number
): { title: string; printedPage?: number; hasLeaderOrPage: boolean } | null {
  const normalized = normalizeUnicodeDigits(rawLine).replace(/\u00A0/g, ' ').trim();
  if (!normalized || normalized.length < 3) return null;

  // Ignore alphabetical back-of-book concordance lines with multiple comma-separated page refs ("ethics, 12, 45, 78")
  if (/,\s*\d{1,4}\s*,\s*\d{1,4}/.test(normalized)) {
    return null;
  }

  const hasLeader = /[.\u2026·•\-_]{3,}/.test(normalized);
  const deLeadered = normalized
    .replace(/[.\u2026·•\-_]{2,}/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!deLeadered || isExplicitTocHeaderLine(deLeadered)) return null;

  let titlePart = deLeadered;
  let printedPage: number | undefined;

  // Case 1: Trailing page number ("Chapter 1: Ethics 14" or "مقدمہ 5")
  const trailingNum = deLeadered.match(/^(.*\S)\s+(\d{1,4})$/);
  if (trailingNum) {
    const candidateNum = parseInt(trailingNum[2], 10);
    const candidateTitle = trailingNum[1].trim();
    if (
      candidateNum >= 1 &&
      candidateNum <= Math.max(totalPages + 60, 1200) &&
      candidateTitle.length >= 3
    ) {
      titlePart = candidateTitle;
      printedPage = candidateNum;
    }
  } else {
    // Case 2: Trailing lowercase Roman front-matter numeral ("Preface iv")
    const trailingRoman = deLeadered.match(/^(.*\S)\s+([ivxl]{1,5})$/i);
    if (trailingRoman && trailingRoman[1].trim().length >= 4 && !hasLeader) {
      titlePart = trailingRoman[1].trim();
    } else if (/^(\d{1,4})\s+([^\d].{3,})$/.test(deLeadered) && hasLeader) {
      // Case 3: RTL visual PDF extraction where page number precedes title ("14 مقدمہ کتاب")
      const leadMatch = deLeadered.match(/^(\d{1,4})\s+(.{3,})$/);
      if (leadMatch) {
        const num = parseInt(leadMatch[1], 10);
        if (num >= 1 && num <= Math.max(totalPages + 60, 1200)) {
          printedPage = num;
          titlePart = leadMatch[2].trim();
        }
      }
    }
  }

  const cleanTitle = cleanSectionLabelCandidate(titlePart)
    .replace(/[.\u2026·•\-_]+$/g, '')
    .replace(/^[\|│¦•▪▸◦]+\s*/, '')
    .trim();

  if (!cleanTitle || cleanTitle.length < 3 || cleanTitle.length > 120) return null;
  if (/^\d+$/.test(cleanTitle)) return null;

  return {
    title: cleanTitle,
    printedPage,
    hasLeaderOrPage: hasLeader || printedPage !== undefined,
  };
}

function pageLooksLikeTocContinuation(lines: string[], totalPages: number): boolean {
  const nonEmpty = lines.map(l => l.trim()).filter(l => l.length >= 3);
  if (nonEmpty.length < 3) return false;
  let tocLikeCount = 0;
  for (const line of nonEmpty) {
    const parsed = parseTocEntryLine(line, totalPages);
    if (parsed && parsed.hasLeaderOrPage) {
      tocLikeCount++;
    }
  }
  return tocLikeCount >= 3 && tocLikeCount / nonEmpty.length >= 0.35;
}

function extractPrintedTocFromPages(
  pages: ParsedPage[],
  bookTitle?: string
): { items: RawBookTocItem[]; tocPageNumbers: Set<number> } {
  if (!pages || pages.length === 0) {
    return { items: [], tocPageNumbers: new Set() };
  }

  const candidateIndices = new Set<number>();
  const frontLimit = Math.min(pages.length, 24);
  for (let i = 0; i < frontLimit; i++) candidateIndices.add(i);
  const backStart = Math.max(0, pages.length - 14);
  for (let i = backStart; i < pages.length; i++) candidateIndices.add(i);

  const tocPageIndices: number[] = [];

  for (const idx of Array.from(candidateIndices).sort((a, b) => a - b)) {
    const page = pages[idx];
    if (!page?.text) continue;
    const lines = page.text
      .split('\n')
      .map(l => l.trim())
      .filter(Boolean);
    if (lines.length < 3) continue;

    const topWindow = lines.slice(0, 8);
    const hasHeader = topWindow.some(isExplicitTocHeaderLine);
    const looksLikeTocBody = pageLooksLikeTocContinuation(lines, pages.length);

    // Avoid treating a back-of-book alphabetical concordance ("Index" + comma lists) as a TOC
    const commaRefLines = lines.filter(l => /,\s*\d{1,4}\s*(?:,|–|-)\s*\d{1,4}/.test(normalizeUnicodeDigits(l))).length;
    if (commaRefLines >= Math.max(4, Math.floor(lines.length * 0.35))) {
      continue;
    }

    if ((hasHeader && lines.length >= 4) || (looksLikeTocBody && lines.filter(l => /[.\u2026·•]{3,}/.test(l)).length >= 4)) {
      if (!tocPageIndices.includes(idx)) {
        tocPageIndices.push(idx);
      }
      // Pull up to 5 consecutive continuation TOC pages
      for (let next = idx + 1; next < Math.min(pages.length, idx + 6); next++) {
        const nextLines = (pages[next]?.text || '')
          .split('\n')
          .map(l => l.trim())
          .filter(Boolean);
        if (pageLooksLikeTocContinuation(nextLines, pages.length)) {
          if (!tocPageIndices.includes(next)) {
            tocPageIndices.push(next);
          }
        } else {
          break;
        }
      }
      break;
    }
  }

  if (tocPageIndices.length === 0) {
    return { items: [], tocPageNumbers: new Set() };
  }

  const tocPageNumbers = new Set(tocPageIndices.map(i => pages[i].pageNumber));
  const items: RawBookTocItem[] = [];
  let pendingFragment = '';

  for (const idx of tocPageIndices) {
    const cleanedMap = stripRunningHeadersAndFooters([pages[idx]]);
    const rawLines = cleanedMap.get(pages[idx].pageNumber) || (pages[idx].text || '').split('\n');

    for (const rawLine of rawLines) {
      const trimmed = rawLine.trim();
      if (!trimmed || isExplicitTocHeaderLine(trimmed) || isStandalonePageNoise(trimmed)) {
        continue;
      }

      const combined = pendingFragment ? `${pendingFragment} ${trimmed}` : trimmed;
      const parsed = parseTocEntryLine(combined, pages.length);

      if (!parsed) {
        pendingFragment = '';
        continue;
      }

      if (
        !parsed.hasLeaderOrPage &&
        !pendingFragment &&
        trimmed.length <= 54 &&
        !/[.?!۔؟]$/.test(trimmed)
      ) {
        // Hold briefly in case the next line finishes this wrapped TOC row with a page number
        pendingFragment = trimmed;
        continue;
      }

      pendingFragment = '';

      if (isFrontMatterNoiseTitle(parsed.title, bookTitle) || isGenericPlaceholderTopic(parsed.title)) {
        continue;
      }

      if (!items.some(existing => titlesDuplicateEachOther(existing.title, parsed.title))) {
        items.push({
          title: parsed.title,
          printedPage: parsed.printedPage,
        });
      }
      if (items.length >= 60) break;
    }
    if (pendingFragment) {
      const fallbackParsed = parseTocEntryLine(pendingFragment, pages.length);
      if (
        fallbackParsed &&
        !isFrontMatterNoiseTitle(fallbackParsed.title, bookTitle) &&
        !isGenericPlaceholderTopic(fallbackParsed.title) &&
        !items.some(existing => titlesDuplicateEachOther(existing.title, fallbackParsed.title))
      ) {
        items.push({ title: fallbackParsed.title });
      }
      pendingFragment = '';
    }
    if (items.length >= 60) break;
  }

  if (items.length < 3) {
    return { items: [], tocPageNumbers: new Set() };
  }

  // Resolve actual PDF page numbers inside body pages (excluding TOC pages themselves)
  resolvePdfPagesForTocItems(items, pages, tocPageNumbers);

  return { items, tocPageNumbers };
}

function findHeadingPdfPage(
  title: string,
  bodyPages: ParsedPage[],
  hintPage?: number
): number | undefined {
  const normTitle = normalizeTitleForComparison(title);
  if (!normTitle || normTitle.length < 4) return undefined;

  const titleTokens = normTitle.split(' ').filter(t => t.length >= 3);
  let bestPage: number | undefined;
  let bestScore = 0;

  for (const page of bodyPages) {
    if (!page.text) continue;
    const lines = page.text
      .split('\n')
      .map(l => l.trim())
      .filter(Boolean)
      .slice(0, 12);

    for (let li = 0; li < lines.length; li++) {
      const normLine = normalizeTitleForComparison(lines[li]);
      if (!normLine) continue;

      let score = 0;
      if (normLine === normTitle) {
        score = 100 - li * 2;
      } else if (normTitle.length >= 8 && (normLine.includes(normTitle) || normTitle.includes(normLine))) {
        score = 72 - li * 2;
      } else if (titleTokens.length >= 2) {
        const lineTokens = new Set(normLine.split(' ').filter(t => t.length >= 3));
        const hits = titleTokens.filter(t => lineTokens.has(t)).length;
        if (hits / titleTokens.length >= 0.8) {
          score = 52 - li * 2;
        }
      }

      if (score > 0 && hintPage !== undefined) {
        // Small proximity tie-breaker when printed page numbers are close
        const dist = Math.abs(page.pageNumber - hintPage);
        if (dist <= 30) score += 6;
      }

      if (score > bestScore) {
        bestScore = score;
        bestPage = page.pageNumber;
      }
    }
  }

  return bestScore >= 50 ? bestPage : undefined;
}

function resolvePdfPagesForTocItems(
  items: RawBookTocItem[],
  pages: ParsedPage[],
  tocPageNumbers: Set<number>
): void {
  const bodyPages = pages.filter(p => !tocPageNumbers.has(p.pageNumber));
  if (bodyPages.length === 0) return;

  const directMatches: Array<number | undefined> = items.map(item =>
    findHeadingPdfPage(item.title, bodyPages, item.printedPage)
  );

  // Estimate printed-page to PDF-page offset using matched entries
  const offsets: number[] = [];
  for (let i = 0; i < items.length; i++) {
    const matched = directMatches[i];
    const printed = items[i].printedPage;
    if (matched !== undefined && printed !== undefined) {
      offsets.push(matched - printed);
    }
  }

  let medianOffset = 0;
  if (offsets.length > 0) {
    offsets.sort((a, b) => a - b);
    medianOffset = offsets[Math.floor(offsets.length / 2)];
  }

  for (let i = 0; i < items.length; i++) {
    if (directMatches[i] !== undefined) {
      items[i].startPage = directMatches[i];
    } else if (items[i].printedPage !== undefined) {
      const est = Math.min(pages.length, Math.max(1, items[i].printedPage! + medianOffset));
      items[i].startPage = est;
    }
  }

  // Repair occasional non-monotonic jump from noisy fuzzy matches while keeping valid ascending items intact
  let prevStart = 1;
  for (let i = 0; i < items.length; i++) {
    if (items[i].startPage !== undefined) {
      if (items[i].startPage! < prevStart) {
        items[i].startPage = prevStart;
      }
      prevStart = items[i].startPage!;
    }
  }

  for (let i = 0; i < items.length; i++) {
    const s = items[i].startPage;
    if (s === undefined) continue;
    let nextStart: number | undefined;
    for (let j = i + 1; j < items.length; j++) {
      if (items[j].startPage !== undefined && items[j].startPage! > s) {
        nextStart = items[j].startPage;
        break;
      }
    }
    items[i].endPage =
      nextStart !== undefined ? Math.max(s, nextStart - 1) : pages[pages.length - 1].pageNumber;
  }
}

function extractHeadingsFromBookPages(
  pages: ParsedPage[],
  tocPageNumbers: Set<number>,
  bookTitle?: string
): RawBookTocItem[] {
  const bodyPages = pages.filter(p => !tocPageNumbers.has(p.pageNumber));
  if (bodyPages.length === 0) return [];

  const cleanedMap = stripRunningHeadersAndFooters(bodyPages);
  const explicitPattern =
    /^(?:chapter|chap\.?|part|book|section|discourse|lesson|lecture|sermon|epistle|letter|preface|introduction|prologue|epilogue|conclusion|foreword|afterword|appendix|باب|فصل|مقالہ|درس|عنوان|مبحث|مطلب|مقدمہ|تمہید|خاتمہ|ضميمہ|الباب|الفصل|المبحث|المطلب|المقدمة|التمهيد|الخاتمة)\b[:.\-—\s]*(.*)$/i;
  const numberedTopPattern =
    /^(?:\d{1,2}|[ivxlcdm]{1,5})[\.\:\-—\)]\s+([^\d\s].{2,74})$/i;

  const strongMatches: RawBookTocItem[] = [];
  const softMatches: RawBookTocItem[] = [];

  for (const page of bodyPages) {
    const lines = (cleanedMap.get(page.pageNumber) || []).map(l => l.trim()).filter(Boolean);
    if (lines.length === 0) continue;

    // Skip early copyright/publication metadata pages
    const fullLower = page.text.toLowerCase();
    if (
      page.pageNumber <= 4 &&
      (fullLower.includes('isbn') || fullLower.includes('all rights reserved') || fullLower.includes('copyright ©'))
    ) {
      continue;
    }

    const topLines = lines.slice(0, 6);
    let foundOnPage = false;

    for (let li = 0; li < topLines.length; li++) {
      const line = normalizeUnicodeDigits(topLines[li]);
      if (line.length < 3 || line.length > 85) continue;
      if (isStandalonePageNoise(line) || isFrontMatterNoiseTitle(line, bookTitle)) continue;
      if (/[.,;!?؟۔]$/.test(line) && !explicitPattern.test(line)) continue;

      const isExplicit = explicitPattern.test(line) || isMajorHeadingLine(line, true);
      const isNumberedTop = li <= 3 && numberedTopPattern.test(line) && page.wordCount >= 35;

      if (isExplicit || isNumberedTop) {
        const cleanTitle = cleanSectionLabelCandidate(line);
        if (
          cleanTitle &&
          !isFrontMatterNoiseTitle(cleanTitle, bookTitle) &&
          !strongMatches.some(m => titlesDuplicateEachOther(m.title, cleanTitle))
        ) {
          strongMatches.push({ title: cleanTitle, startPage: page.pageNumber });
          foundOnPage = true;
          break;
        }
      }
    }

    if (!foundOnPage && lines.length >= 3 && page.wordCount >= 40) {
      const top = normalizeUnicodeDigits(lines[0]);
      const words = top.split(/\s+/).filter(Boolean);
      const endsPunct = /[.?!,;\u061F\u06D4\u060C\u061B"'”’»)]$/.test(top);
      const hasRtl = /[\u0600-\u06FF]/.test(top);
      const isTitleLikeEnglish =
        !hasRtl &&
        words.length >= 2 &&
        words.length <= 8 &&
        words.filter(w => /^[A-Z]/.test(w)).length >= Math.max(2, words.length - 1);
      const isTitleLikeRtl = hasRtl && words.length >= 2 && words.length <= 8 && top.length <= 52;

      if (
        !endsPunct &&
        top.length >= 5 &&
        top.length <= 68 &&
        (isTitleLikeEnglish || isTitleLikeRtl) &&
        !isFrontMatterNoiseTitle(top, bookTitle)
      ) {
        const cleanTitle = cleanSectionLabelCandidate(top);
        if (
          cleanTitle &&
          !softMatches.some(m => titlesDuplicateEachOther(m.title, cleanTitle))
        ) {
          softMatches.push({ title: cleanTitle, startPage: page.pageNumber });
        }
      }
    }
  }

  const chosen =
    strongMatches.length >= 3
      ? strongMatches
      : [...strongMatches, ...softMatches].sort((a, b) => (a.startPage || 0) - (b.startPage || 0));

  // Deduplicate keeping first occurrence and populate page end bounds
  const deduped: RawBookTocItem[] = [];
  for (const item of chosen) {
    if (!deduped.some(existing => titlesDuplicateEachOther(existing.title, item.title))) {
      deduped.push({ ...item });
    }
    if (deduped.length >= 45) break;
  }

  for (let i = 0; i < deduped.length; i++) {
    const start = deduped[i].startPage || 1;
    const nextStart = deduped[i + 1]?.startPage;
    deduped[i].endPage = nextStart
      ? Math.max(start, nextStart - 1)
      : pages[pages.length - 1].pageNumber;
  }

  return deduped;
}

function mapRawIndexItemsToSessions(
  rawItems: RawBookTocItem[],
  pages: ParsedPage[],
  sessions: BlcSessionPlan[],
  tocPageNumbers: Set<number>
): BlcBookIndexEntry[] {
  const sortedSessions = [...(sessions || [])].sort(
    (a, b) => a.sessionNumber - b.sessionNumber
  );
  const bodyPages = pages.filter(p => !tocPageNumbers.has(p.pageNumber));

  return rawItems.map((item, idx) => {
    let sessionNumbers: number[] = [];

    if (item.startPage !== undefined) {
      const start = item.startPage;
      const end = item.endPage !== undefined ? Math.max(start, item.endPage) : start;
      sessionNumbers = sortedSessions
        .filter(s => s.startPage <= end && s.endPage >= start)
        .map(s => s.sessionNumber);
    }

    // Fallback keyword match against session text/topics when no printed/PDF page range was resolved
    if (sessionNumbers.length === 0 && sortedSessions.length > 0) {
      const tokens = normalizeTitleForComparison(item.title)
        .split(' ')
        .filter(t => t.length >= 3);

      let bestSessionNum: number | undefined;
      let bestHits = 0;

      for (const s of sortedSessions) {
        const sliceText = bodyPages
          .filter(p => p.pageNumber >= s.startPage && p.pageNumber <= s.endPage)
          .map(p => p.text)
          .join(' ');
        const normHaystack = normalizeTitleForComparison(
          `${s.title} ${(s.chaptersCovered || []).join(' ')} ${(s.topics || [])
            .map(t => t.topicTitle)
            .join(' ')} ${sliceText.slice(0, 6000)}`
        );
        const hits = tokens.filter(tok => normHaystack.includes(tok)).length;
        if (hits > bestHits) {
          bestHits = hits;
          bestSessionNum = s.sessionNumber;
        }
      }

      if (bestSessionNum !== undefined && bestHits >= 1) {
        sessionNumbers = [bestSessionNum];
      }
    }

    return {
      indexNumber: idx + 1,
      title: item.title,
      sessionNumbers,
      startPage: item.startPage,
      endPage: item.endPage,
    };
  });
}

/**
 * Extracts the authentic Book Index directly from the book's own Table of Contents pages,
 * PDF outline bookmarks, or in-book structural chapter headings, and marks which BLC session(s)
 * cover each book index entry. Falls back to plan sessions only if the book lacks extractable headings.
 */
export function extractBookIndexFromPages(
  pages: ParsedPage[],
  sessions: BlcSessionPlan[],
  bookTitle?: string
): ExtractedBookIndexResult {
  if (pages && pages.length > 0) {
    const { items: printedToc, tocPageNumbers } = extractPrintedTocFromPages(pages, bookTitle);
    if (printedToc.length >= 3) {
      return {
        entries: mapRawIndexItemsToSessions(printedToc, pages, sessions, tocPageNumbers),
        source: 'book_toc',
      };
    }

    const headings = extractHeadingsFromBookPages(pages, tocPageNumbers, bookTitle);
    if (headings.length >= 2) {
      return {
        entries: mapRawIndexItemsToSessions(headings, pages, sessions, tocPageNumbers),
        source: 'book_headings',
      };
    }
  }

  return {
    entries: buildBookIndexFromPlan({ bookTitle: bookTitle || '', sessions }),
    source: 'sessions_fallback',
  };
}

export function extractBookIndexFromBook(
  book: ParsedBookForBlc,
  sessions: BlcSessionPlan[]
): ExtractedBookIndexResult {
  const { items: printedToc, tocPageNumbers } = extractPrintedTocFromPages(book.pages, book.title);
  if (printedToc.length >= 3) {
    return {
      entries: mapRawIndexItemsToSessions(printedToc, book.pages, sessions, tocPageNumbers),
      source: 'book_toc',
    };
  }

  // Use real PDF outline bookmarks when available and non-generic
  const realOutlineChapters = (book.chapters || []).filter(
    ch =>
      !isGenericPlaceholderTopic(ch.title) &&
      !isFrontMatterNoiseTitle(ch.title, book.title)
  );
  if (book.chaptersSource === 'pdf_outline' && realOutlineChapters.length >= 2) {
    return {
      entries: mapRawIndexItemsToSessions(
        realOutlineChapters.map(ch => ({
          title: cleanSectionLabelCandidate(ch.title),
          startPage: ch.startPage,
          endPage: ch.endPage,
        })),
        book.pages,
        sessions,
        tocPageNumbers
      ),
      source: 'pdf_outline',
    };
  }

  const headings = extractHeadingsFromBookPages(book.pages, tocPageNumbers, book.title);
  if (headings.length >= 2) {
    return {
      entries: mapRawIndexItemsToSessions(headings, book.pages, sessions, tocPageNumbers),
      source: 'book_headings',
    };
  }

  if (realOutlineChapters.length >= 2) {
    return {
      entries: mapRawIndexItemsToSessions(
        realOutlineChapters.map(ch => ({
          title: cleanSectionLabelCandidate(ch.title),
          startPage: ch.startPage,
          endPage: ch.endPage,
        })),
        book.pages,
        sessions,
        tocPageNumbers
      ),
      source: 'book_headings',
    };
  }

  return {
    entries: buildBookIndexFromPlan({ bookTitle: book.title, sessions }),
    source: 'sessions_fallback',
  };
}

/**
 * Fallback helper: Generates a concise index from plan sessions only when no book TOC/headings exist.
 */
export function buildBookIndexFromPlan(
  plan: Pick<BlcPlan, 'sessions' | 'bookTitle'>
): BlcBookIndexEntry[] {
  const sortedSessions = [...(plan.sessions || [])].sort(
    (a, b) => a.sessionNumber - b.sessionNumber
  );
  if (sortedSessions.length === 0) return [];

  const maxTotalEntries = sortedSessions.length <= 14 ? 14 : Math.min(16, sortedSessions.length);
  const perSessionBudget =
    sortedSessions.length <= 4 ? 3 : sortedSessions.length <= 8 ? 2 : 1;

  interface CandidatePool {
    sessionNumber: number;
    startPage: number;
    endPage: number;
    titles: string[];
  }

  const pools: CandidatePool[] = sortedSessions.map(s => {
    const topicTitles = (s.topics || [])
      .map(t => cleanSectionLabelCandidate(t.topicTitle))
      .filter(t => t && !isGenericPlaceholderTopic(t));

    const chapterTitles = (s.chaptersCovered || [])
      .map(c => cleanSectionLabelCandidate(c))
      .filter(c => c && !isGenericPlaceholderTopic(c));

    const sessionTitleClean = cleanSectionLabelCandidate(s.title);
    const rawList =
      topicTitles.length > 0
        ? topicTitles
        : chapterTitles.length > 0
        ? chapterTitles
        : sessionTitleClean
        ? [sessionTitleClean]
        : [];

    const dedupedForSession: string[] = [];
    for (const candidate of rawList) {
      if (
        !dedupedForSession.some(existing => titlesDuplicateEachOther(existing, candidate))
      ) {
        dedupedForSession.push(candidate);
      }
    }

    if (dedupedForSession.length === 0 && sessionTitleClean) {
      dedupedForSession.push(sessionTitleClean);
    }

    return {
      sessionNumber: s.sessionNumber,
      startPage: s.startPage,
      endPage: s.endPage,
      titles: dedupedForSession,
    };
  });

  const entries: BlcBookIndexEntry[] = [];
  const countAddedForSession = new Map<number, number>();

  const attachOrAddTopic = (
    title: string,
    sessionNumber: number,
    startPage: number,
    endPage: number,
    allowCreateNew: boolean
  ): boolean => {
    const match = entries.find(e => titlesDuplicateEachOther(e.title, title));
    if (match) {
      if (!match.sessionNumbers.includes(sessionNumber)) {
        match.sessionNumbers = [...match.sessionNumbers, sessionNumber].sort((a, b) => a - b);
      }
      match.startPage =
        match.startPage !== undefined ? Math.min(match.startPage, startPage) : startPage;
      match.endPage = match.endPage !== undefined ? Math.max(match.endPage, endPage) : endPage;
      return false;
    }

    if (!allowCreateNew || entries.length >= maxTotalEntries) {
      return false;
    }

    entries.push({
      indexNumber: entries.length + 1,
      title,
      sessionNumbers: [sessionNumber],
      startPage,
      endPage,
    });
    countAddedForSession.set(sessionNumber, (countAddedForSession.get(sessionNumber) || 0) + 1);
    return true;
  };

  // Pass 1: Guarantee every session has at least one primary topic (and match any shared topics across sessions)
  for (const pool of pools) {
    let sessionRepresented = false;
    for (const title of pool.titles) {
      const matched = entries.find(e => titlesDuplicateEachOther(e.title, title));
      if (matched) {
        attachOrAddTopic(title, pool.sessionNumber, pool.startPage, pool.endPage, false);
        sessionRepresented = true;
      }
    }
    if (!sessionRepresented && pool.titles.length > 0) {
      attachOrAddTopic(pool.titles[0], pool.sessionNumber, pool.startPage, pool.endPage, true);
    }
  }

  // Pass 2: Add remaining topic depth up to perSessionBudget and maxTotalEntries
  for (let depthIdx = 0; depthIdx < perSessionBudget; depthIdx++) {
    for (const pool of pools) {
      if (entries.length >= maxTotalEntries) break;
      const alreadyAdded = countAddedForSession.get(pool.sessionNumber) || 0;
      if (alreadyAdded >= perSessionBudget) continue;

      const candidate = pool.titles[depthIdx];
      if (!candidate) continue;
      attachOrAddTopic(candidate, pool.sessionNumber, pool.startPage, pool.endPage, true);
    }
  }

  // Sort chronologically by first appearance (earliest session, then startPage) and re-number cleanly
  entries.sort((a, b) => {
    const sA = a.sessionNumbers[0] || 0;
    const sB = b.sessionNumbers[0] || 0;
    if (sA !== sB) return sA - sB;
    return (a.startPage || 0) - (b.startPage || 0);
  });

  return entries.map((entry, idx) => ({
    ...entry,
    indexNumber: idx + 1,
  }));
}

/**
 * Extracts unique, ordered section names directly from the current (post-organization) folios.
 */
export function extractAdaptiveChaptersFromParts(parts: BlcLiteralReadingPart[]): string[] {
  if (!parts || parts.length === 0) return [];
  const seen = new Set<string>();
  const sectionTitles: string[] = [];

  for (const part of parts) {
    if (part.isSessionCoverPage || part.isBookIndexPage || part.isOpeningDuaPage) continue;
    const candidate = (part.chapterName || '').replace(/:$/, '').trim();
    if (candidate && !seen.has(candidate.toLowerCase())) {
      seen.add(candidate.toLowerCase());
      sectionTitles.push(candidate);
    }
  }

  if (sectionTitles.length > 0) {
    return sectionTitles;
  }

  for (const part of parts) {
    if (part.isSessionCoverPage || part.isBookIndexPage || part.isOpeningDuaPage) continue;
    for (const block of part.blocks || []) {
      if (block.type === 'heading') {
        const clean = block.text.replace(/:$/, '').trim();
        if (clean && !seen.has(clean.toLowerCase())) {
          seen.add(clean.toLowerCase());
          sectionTitles.push(clean);
        }
      }
    }
  }

  return sectionTitles;
}

function truncateToSentenceLimit(text: string, maxChars: number = 175): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (clean.length <= maxChars) return clean;
  const firstSentenceMatch = clean.match(/^.+?[.!?\u06D4\u061F](?=\s|$)/);
  if (firstSentenceMatch && firstSentenceMatch[0].length <= maxChars + 25) {
    return firstSentenceMatch[0].trim();
  }
  const clipped = clean.slice(0, maxChars);
  const lastSpace = clipped.lastIndexOf(' ');
  return `${(lastSpace > maxChars * 0.55 ? clipped.slice(0, lastSpace) : clipped).trim()}…`;
}

function normalizeTitleForComparison(title: string): string {
  return stripEditorialMarkers(title || '')
    .toLowerCase()
    .replace(/^(session|chapter|chap\.?|part|book|section|week|day|module)\s+[\divxlcdm]+\s*[:\-–—.]?\s*/i, '')
    .replace(/^(باب|فصل|نشست|سبق|حصہ)\s+[\d\u0660-\u0669\u06F0-\u06F9]+\s*[:\-–—۔]?\s*/i, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function titlesDuplicateEachOther(a: string, b: string): boolean {
  const normA = normalizeTitleForComparison(a);
  const normB = normalizeTitleForComparison(b);
  if (!normA || !normB) return false;
  if (normA === normB || normA.includes(normB) || normB.includes(normA)) return true;

  const tokensA = normA.split(' ').filter(t => t.length > 2);
  const tokensB = normB.split(' ').filter(t => t.length > 2);
  if (tokensA.length === 0 || tokensB.length === 0) return false;
  const setB = new Set(tokensB);
  const shared = tokensA.filter(t => setB.has(t)).length;
  const overlap = shared / Math.min(tokensA.length, tokensB.length);
  return overlap >= 0.72;
}

function toUrduSectionWord(num: number): string {
  const ordinals = ['اول', 'دوم', 'سوم', 'چہارم', 'پنجم', 'ششم', 'ہفتم', 'ہشتم', 'نہم', 'دہم'];
  if (num >= 1 && num <= ordinals.length) return ordinals[num - 1];
  return String(num);
}

function isDistinctFromCoverOrBook(
  candidate: string,
  coverTitle: string,
  bookTitle: string
): boolean {
  const clean = stripEditorialMarkers(candidate || '').replace(/:$/, '').trim();
  if (!clean) return false;
  if (coverTitle && titlesDuplicateEachOther(clean, coverTitle)) return false;
  if (bookTitle && titlesDuplicateEachOther(clean, bookTitle)) return false;
  return true;
}

function cleanSectionLabelCandidate(candidate?: string): string {
  return stripEditorialMarkers(candidate || '')
    .replace(/\s*\(Part\s+\d+\/\d+\)\s*$/i, '')
    .replace(/:$/, '')
    .trim();
}

/**
 * Structures every session uniformly:
 * 1. Folio I: Dedicated Session Cover Graphic (with the overarching Cover Title).
 * 2. Divided into Sections:
 *    - Each Section starts with a Section Title Slide (Main Title = Cover Title, Caption = Section Name).
 *    - Every subsequent body reading folio in that Section carries ONLY the Section Name in its header
 *      until the next Section Title Slide (Cover Title never appears in body folio headers).
 */
export function expandPartsWithDedicatedChapterPages(
  rawParts: BlcLiteralReadingPart[],
  readingSpeedWpm: number = 200,
  coverMetaOrTitle?: string | SessionCoverMeta
): BlcLiteralReadingPart[] {
  if (!rawParts || rawParts.length === 0) return [];

  const coverMeta: SessionCoverMeta | undefined =
    typeof coverMetaOrTitle === 'object' && coverMetaOrTitle !== null
      ? coverMetaOrTitle
      : undefined;

  const priorCover = rawParts.find(p => p.isSessionCoverPage);
  const coverTitle = stripEditorialMarkers(
    coverMeta?.sessionTitle || priorCover?.sessionCoverTitle || priorCover?.contextualTitle || ''
  ).trim();
  const bookTitle = stripEditorialMarkers(coverMeta?.bookTitle || '').trim();

  const sourceParts = rawParts.filter(
    p => !p.isSessionCoverPage && !p.isBookIndexPage && !p.isOpeningDuaPage
  );

  interface SectionDraft {
    rawName: string;
    startPage: number;
    isAiOrganized: boolean;
    bodyParts: Array<Omit<BlcLiteralReadingPart, 'partNumber' | 'totalParts'>>;
    candidateTitles: string[];
  }

  const sections: SectionDraft[] = [];
  let currentSection: SectionDraft | null = null;

  const ensureSection = (startPage: number, initialName: string, isAiOrganized: boolean) => {
    if (!currentSection) {
      currentSection = {
        rawName: initialName,
        startPage,
        isAiOrganized,
        bodyParts: [],
        candidateTitles: [],
      };
      sections.push(currentSection);
    }
    return currentSection;
  };

  for (const part of sourceParts) {
    const blocks: BlcLiteralBlock[] =
      part.blocks && part.blocks.length > 0
        ? part.blocks
        : part.paragraphs.map(p => ({
            type: 'paragraph' as const,
            pageNumber: p.pageNumber,
            text: p.text,
          }));

    if (blocks.length === 0) continue;

    // Handle previously generated Chapter/Section Title slides idempotently
    const hasOnlyHeadingBlocks =
      part.isChapterTitlePage &&
      blocks.every(b => b.type === 'heading' || b.type === 'subheading');

    if (hasOnlyHeadingBlocks) {
      const headingBlock = blocks.find(b => b.type === 'heading');
      const subBlock = blocks.find(b => b.type === 'subheading');
      const candidateName = cleanSectionLabelCandidate(
        part.chapterName || headingBlock?.text || part.contextualTitle
      );
      const distinctSub = subBlock ? cleanSectionLabelCandidate(subBlock.text) : '';
      const resolvedRaw = isDistinctFromCoverOrBook(candidateName, coverTitle, bookTitle)
        ? candidateName
        : isDistinctFromCoverOrBook(distinctSub, coverTitle, bookTitle)
        ? distinctSub
        : '';

      if (currentSection && currentSection.bodyParts.length === 0) {
        if (resolvedRaw) {
          currentSection.rawName = resolvedRaw;
        }
        currentSection.startPage = part.startPage;
      } else {
        currentSection = {
          rawName: resolvedRaw,
          startPage: part.startPage,
          isAiOrganized: Boolean(part.isAiOrganized),
          bodyParts: [],
          candidateTitles: distinctSub ? [distinctSub] : [],
        };
        sections.push(currentSection);
      }
      continue;
    }

    let buffer: BlcLiteralBlock[] = [];

    const flushBufferIntoSection = () => {
      if (buffer.length === 0) return;
      const firstSub = buffer.find(x => x.type === 'subheading')?.text;
      const partCtx = part.contextualTitle || part.chapterName;
      const fallbackName = [firstSub, partCtx]
        .map(c => cleanSectionLabelCandidate(c))
        .find(c => isDistinctFromCoverOrBook(c, coverTitle, bookTitle)) || '';

      const targetSec = ensureSection(buffer[0].pageNumber, fallbackName, Boolean(part.isAiOrganized));
      if (!targetSec.rawName && fallbackName) {
        targetSec.rawName = fallbackName;
      }
      for (const cand of [firstSub, partCtx]) {
        const cleaned = cleanSectionLabelCandidate(cand);
        if (cleaned) targetSec.candidateTitles.push(cleaned);
      }
      if (part.isAiOrganized) {
        targetSec.isAiOrganized = true;
      }

      targetSec.bodyParts.push(
        buildPartFromBlocks(buffer, readingSpeedWpm, {
          contextualTitle: targetSec.rawName || undefined,
          chapterName: targetSec.rawName || undefined,
          isChapterTitlePage: false,
          isAiOrganized: part.isAiOrganized,
        })
      );
      buffer = [];
    };

    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b.type === 'heading') {
        flushBufferIntoSection();

        let headingClean = cleanSectionLabelCandidate(b.text);
        if (!isDistinctFromCoverOrBook(headingClean, coverTitle, bookTitle)) {
          const nextSub =
            i + 1 < blocks.length && blocks[i + 1].type === 'subheading'
              ? cleanSectionLabelCandidate(blocks[i + 1].text)
              : '';
          if (isDistinctFromCoverOrBook(nextSub, coverTitle, bookTitle)) {
            headingClean = nextSub;
          } else {
            const partCtx = cleanSectionLabelCandidate(part.contextualTitle);
            headingClean = isDistinctFromCoverOrBook(partCtx, coverTitle, bookTitle) ? partCtx : '';
          }
        }

        // Coalesce consecutive empty headings into one clean Section Title Slide
        if (currentSection && currentSection.bodyParts.length === 0) {
          if (headingClean) {
            currentSection.rawName = headingClean;
          }
          currentSection.startPage = b.pageNumber;
        } else {
          currentSection = {
            rawName: headingClean,
            startPage: b.pageNumber,
            isAiOrganized: Boolean(part.isAiOrganized),
            bodyParts: [],
            candidateTitles: [],
          };
          sections.push(currentSection);
        }
      } else {
        buffer.push(b);
      }
    }

    flushBufferIntoSection();
  }

  const rawNonEmptySections = sections.filter(s => s.bodyParts.length > 0);

  const getSectionWordCount = (sec: SectionDraft): number =>
    sec.bodyParts.reduce((acc, bp) => acc + bp.wordCount, 0);

  const getDistinctLabel = (sec: SectionDraft): string =>
    [sec.rawName, ...sec.candidateTitles]
      .map(c => cleanSectionLabelCandidate(c))
      .find(c => isDistinctFromCoverOrBook(c, coverTitle, bookTitle)) || '';

  const prependSubheadingIfDistinct = (
    bp: Omit<BlcLiteralReadingPart, 'partNumber' | 'totalParts'>,
    label: string,
    pageNum: number
  ): Omit<BlcLiteralReadingPart, 'partNumber' | 'totalParts'> => {
    const clean = cleanSectionLabelCandidate(label);
    if (!clean || !isDistinctFromCoverOrBook(clean, coverTitle, bookTitle)) return bp;
    const existingBlocks = bp.blocks || [];
    const firstBlock = existingBlocks[0];
    if (
      firstBlock &&
      (firstBlock.type === 'subheading' || firstBlock.type === 'heading') &&
      titlesDuplicateEachOther(firstBlock.text, clean)
    ) {
      return bp;
    }
    const subBlock: BlcLiteralBlock = {
      type: 'subheading',
      pageNumber: firstBlock?.pageNumber || pageNum,
      text: clean,
    };
    return buildPartFromBlocks([subBlock, ...existingBlocks], readingSpeedWpm, {
      contextualTitle: bp.contextualTitle,
      chapterName: bp.chapterName,
      isChapterTitlePage: false,
      isAiOrganized: bp.isAiOrganized,
    });
  };

  const mergeAdjacentSections = (left: SectionDraft, right: SectionDraft): SectionDraft => {
    const leftWords = getSectionWordCount(left);
    const leftLabel = getDistinctLabel(left);
    const rightLabel = getDistinctLabel(right);

    const adoptRightAsPrimary = !left.rawName && leftWords < 140 && Boolean(rightLabel);
    const mergedRawName = adoptRightAsPrimary
      ? rightLabel
      : left.rawName || leftLabel || rightLabel;

    let updatedRightParts = right.bodyParts;
    if (
      !adoptRightAsPrimary &&
      rightLabel &&
      (!mergedRawName || !titlesDuplicateEachOther(rightLabel, mergedRawName)) &&
      updatedRightParts.length > 0
    ) {
      updatedRightParts = [
        prependSubheadingIfDistinct(updatedRightParts[0], rightLabel, right.startPage),
        ...updatedRightParts.slice(1),
      ];
    }

    return {
      rawName: mergedRawName,
      startPage: left.startPage,
      isAiOrganized: left.isAiOrganized || right.isAiOrganized,
      bodyParts: [...left.bodyParts, ...updatedRightParts],
      candidateTitles: [...left.candidateTitles, ...right.candidateTitles],
    };
  };

  // Consolidate fragmented or duplicate sections so each session has a balanced, readable number of macro sections
  let nonEmptySections: SectionDraft[] = [...rawNonEmptySections];

  if (nonEmptySections.length > 1) {
    // 1. Merge adjacent sections whose resolved labels duplicate each other
    const deduped: SectionDraft[] = [nonEmptySections[0]];
    for (let i = 1; i < nonEmptySections.length; i++) {
      const prev = deduped[deduped.length - 1];
      const curr = nonEmptySections[i];
      const prevLabel = getDistinctLabel(prev);
      const currLabel = getDistinctLabel(curr);
      if (prevLabel && currLabel && titlesDuplicateEachOther(prevLabel, currLabel)) {
        deduped[deduped.length - 1] = mergeAdjacentSections(prev, curr);
      } else {
        deduped.push(curr);
      }
    }
    nonEmptySections = deduped;

    // 2. Fold tiny 1-part micro-sections (< 180 words) into their smaller neighbor when > 2 sections exist
    while (nonEmptySections.length > 2) {
      const tinyIdx = nonEmptySections.findIndex(
        s => s.bodyParts.length === 1 && getSectionWordCount(s) < 180
      );
      if (tinyIdx === -1) break;

      if (tinyIdx === 0) {
        nonEmptySections.splice(0, 2, mergeAdjacentSections(nonEmptySections[0], nonEmptySections[1]));
      } else if (tinyIdx === nonEmptySections.length - 1) {
        nonEmptySections.splice(
          tinyIdx - 1,
          2,
          mergeAdjacentSections(nonEmptySections[tinyIdx - 1], nonEmptySections[tinyIdx])
        );
      } else {
        const prevWords = getSectionWordCount(nonEmptySections[tinyIdx - 1]);
        const nextWords = getSectionWordCount(nonEmptySections[tinyIdx + 1]);
        if (prevWords <= nextWords) {
          nonEmptySections.splice(
            tinyIdx - 1,
            2,
            mergeAdjacentSections(nonEmptySections[tinyIdx - 1], nonEmptySections[tinyIdx])
          );
        } else {
          nonEmptySections.splice(
            tinyIdx,
            2,
            mergeAdjacentSections(nonEmptySections[tinyIdx], nonEmptySections[tinyIdx + 1])
          );
        }
      }
    }

    // 3. Enforce balanced macro section cap based on session volume (1–5 sections max)
    const totalBodyWords = nonEmptySections.reduce((acc, s) => acc + getSectionWordCount(s), 0);
    const totalBodyParts = nonEmptySections.reduce((acc, s) => acc + s.bodyParts.length, 0);
    const maxSections =
      totalBodyParts <= 2
        ? 1
        : totalBodyWords <= 900
        ? 2
        : totalBodyWords <= 2400
        ? 3
        : totalBodyWords <= 4200
        ? 4
        : 5;

    while (nonEmptySections.length > maxSections && nonEmptySections.length > 1) {
      let bestPairIdx = 0;
      let smallestCombined = Infinity;
      for (let i = 0; i < nonEmptySections.length - 1; i++) {
        const combined =
          getSectionWordCount(nonEmptySections[i]) + getSectionWordCount(nonEmptySections[i + 1]);
        if (combined < smallestCombined) {
          smallestCombined = combined;
          bestPairIdx = i;
        }
      }
      nonEmptySections.splice(
        bestPairIdx,
        2,
        mergeAdjacentSections(nonEmptySections[bestPairIdx], nonEmptySections[bestPairIdx + 1])
      );
    }
  }

  const expanded: Array<Omit<BlcLiteralReadingPart, 'partNumber' | 'totalParts'>> = [];

  // Resolve guaranteed distinct Section Name for every section & emit Section Title Slide + Body Folios
  nonEmptySections.forEach((sec, idx) => {
    const sectionOrdinal = idx + 1;
    const sampleText = `${sec.rawName} ${sec.bodyParts.map(bp => bp.plainText).slice(0, 2).join(' ')}`;
    const isRtl = /[\u0600-\u06FF]/.test(sampleText);
    const isUrdu = /[\u0679\u067E\u0686\u0688\u0691\u0698\u06A9\u06AF\u06BA\u06BE\u06C1-\u06C3\u06CC\u06D2\u06D3\u06D4]/.test(
      sampleText
    );

    const pillarCandidate = cleanSectionLabelCandidate(coverMeta?.sessionPillars?.[idx]?.title);
    const coveredCandidate = cleanSectionLabelCandidate(coverMeta?.chaptersCovered?.[idx]);

    const pool = [
      sec.rawName,
      ...sec.candidateTitles,
      pillarCandidate,
      coveredCandidate,
    ];

    let resolvedSectionName =
      pool.find(cand => {
        if (!isDistinctFromCoverOrBook(cand, coverTitle, bookTitle)) return false;
        if (isRtl && !/[\u0600-\u06FF]/.test(cand)) return false;
        return true;
      }) || '';

    if (!resolvedSectionName) {
      resolvedSectionName = isUrdu
        ? `حصہ ${toUrduSectionWord(sectionOrdinal)}`
        : isRtl
        ? `القسم ${sectionOrdinal}`
        : `Section ${toRomanSimple(sectionOrdinal)}`;
    }

    const sectionEyebrow = isUrdu
      ? `حصہ ${toUrduSectionWord(sectionOrdinal)} · صفحہ ${sec.startPage}`
      : isRtl
      ? `القسم ${sectionOrdinal} · صفحة ${sec.startPage}`
      : `Section ${toRomanSimple(sectionOrdinal)} · Page ${sec.startPage}`;

    // Emit Section Title Slide: Main Title = Cover Title, Caption = Section Name
    if (coverMeta) {
      const sectionTitleSlide = buildPartFromBlocks(
        [
          {
            type: 'heading',
            pageNumber: sec.startPage,
            text: resolvedSectionName,
          },
        ],
        readingSpeedWpm,
        {
          contextualTitle: resolvedSectionName,
          chapterName: resolvedSectionName,
          sessionCoverTitle: coverTitle || undefined,
          isSessionCoverPage: false,
          isChapterTitlePage: true,
          chapterEyebrow: sectionEyebrow,
          chapterCaption: resolvedSectionName,
          isAiOrganized: sec.isAiOrganized,
        }
      );
      expanded.push(sectionTitleSlide);
    }

    // Carry the exact Section Name into every body reading folio of this Section (Cover Title omitted)
    for (const bp of sec.bodyParts) {
      expanded.push({
        ...bp,
        chapterName: resolvedSectionName,
        contextualTitle: resolvedSectionName,
        sessionCoverTitle: undefined,
        isSessionCoverPage: false,
        isChapterTitlePage: false,
      });
    }
  });

  // Inject Folio I as Main Session Cover (summing up the whole session)
  if (coverMeta && expanded.length > 0) {
    const discoveredSections = Array.from(
      new Set(
        expanded
          .filter(p => p.isChapterTitlePage && p.chapterName)
          .map(p => p.chapterName as string)
      )
    );

    let wholeSessionPillars: BlcSessionPillar[] = [];
    if (coverMeta.sessionPillars && coverMeta.sessionPillars.length > 0) {
      wholeSessionPillars = coverMeta.sessionPillars
        .filter(p => p.title && p.title.trim())
        .slice(0, 4)
        .map(p => ({
          title: p.title.trim(),
          summary: truncateToSentenceLimit(p.summary || '', 160),
        }));
    } else if (priorCover?.sessionPillars && priorCover.sessionPillars.length > 0) {
      wholeSessionPillars = priorCover.sessionPillars.slice(0, 4);
    }

    if (wholeSessionPillars.length === 0 && discoveredSections.length > 0) {
      wholeSessionPillars = discoveredSections.slice(0, 4).map(secName => ({
        title: secName,
        summary: '',
      }));
    }

    let wholeSessionOverview = (
      coverMeta.sessionOverview ||
      priorCover?.sessionOverview ||
      ''
    ).trim();

    if (!wholeSessionOverview && wholeSessionPillars.length > 0) {
      const pillarSnippets = wholeSessionPillars
        .map(p => p.summary || p.title)
        .filter(Boolean)
        .slice(0, 3);
      wholeSessionOverview = truncateToSentenceLimit(pillarSnippets.join(' '), 320);
    }

    const coverBlocks: BlcLiteralBlock[] = [
      {
        type: 'heading',
        pageNumber: coverMeta.startPage,
        text: coverTitle || coverMeta.sessionTitle,
      },
      ...(discoveredSections.length > 0
        ? [
            {
              type: 'subheading' as const,
              pageNumber: coverMeta.startPage,
              text: discoveredSections.slice(0, 4).join(' · '),
            },
          ]
        : []),
      ...(wholeSessionOverview
        ? [
            {
              type: 'paragraph' as const,
              pageNumber: coverMeta.startPage,
              text: wholeSessionOverview,
            },
          ]
        : []),
    ];

    const builtCover = buildPartFromBlocks(coverBlocks, readingSpeedWpm, {
      contextualTitle: coverTitle || coverMeta.sessionTitle,
      chapterName: discoveredSections.join(' · ') || coverTitle || coverMeta.sessionTitle,
      sessionCoverTitle: coverTitle || coverMeta.sessionTitle,
      isSessionCoverPage: true,
      isChapterTitlePage: false,
      sessionOverview: wholeSessionOverview || undefined,
      sessionPillars: wholeSessionPillars.length > 0 ? wholeSessionPillars : undefined,
      isAiOrganized: expanded.some(p => p.isAiOrganized),
    });
    builtCover.startPage = coverMeta.startPage;
    builtCover.endPage = coverMeta.endPage;
    builtCover.estimatedReadingMinutes =
      coverMeta.estimatedReadingMinutes || builtCover.estimatedReadingMinutes;

    expanded.unshift(builtCover);

    // Inject Folio II: Master Book Index with topics discussed in this session marked down
    if (coverMeta.bookIndex && coverMeta.bookIndex.length > 0) {
      const indexSample = `${coverTitle} ${coverMeta.bookIndex.map(e => e.title).join(' ')}`;
      const indexIsRtl = /[\u0600-\u06FF]/.test(indexSample);
      const indexIsUrdu = /[\u0679\u067E\u0686\u0688\u0691\u0698\u06A9\u06AF\u06BA\u06BE\u06C1-\u06C3\u06CC\u06D2\u06D3\u06D4]/.test(
        indexSample
      );

      const indexTitle = indexIsUrdu
        ? 'فہرستِ مضامین'
        : indexIsRtl
        ? 'فهرس الكتاب'
        : 'Book Index';

      const indexLines = coverMeta.bookIndex.map(entry => {
        const inSession = entry.sessionNumbers.includes(coverMeta.sessionNumber);
        const sessTags = entry.sessionNumbers.map(s => `S${s}`).join(', ');
        const pageTag = entry.startPage !== undefined ? `p.${entry.startPage}` : '';
        const metaTag = [pageTag, sessTags].filter(Boolean).join(' · ');
        return `${inSession ? '[✓]' : '[ ]'} ${entry.indexNumber}. ${entry.title}${metaTag ? ` (${metaTag})` : ''}`;
      });

      const indexBlocks: BlcLiteralBlock[] = [
        {
          type: 'heading',
          pageNumber: coverMeta.startPage,
          text: indexTitle,
        },
        {
          type: 'list',
          pageNumber: coverMeta.startPage,
          text: '',
          items: indexLines,
        },
      ];

      const builtIndex = buildPartFromBlocks(indexBlocks, readingSpeedWpm, {
        contextualTitle: indexTitle,
        chapterName: indexTitle,
        isSessionCoverPage: false,
        isBookIndexPage: true,
        bookIndexEntries: coverMeta.bookIndex,
        isChapterTitlePage: false,
        isAiOrganized: expanded.some(p => p.isAiOrganized),
      });
      builtIndex.startPage = coverMeta.startPage;
      builtIndex.endPage = coverMeta.endPage;
      builtIndex.estimatedReadingMinutes = 1;

      expanded.splice(1, 0, builtIndex);
    }

    // Inject Bismillah & Opening Dua Folio at the beginning of each session reading (right after Cover & Index)
    const invocationSample = `${coverTitle} ${expanded
      .slice(0, 4)
      .map(p => p.plainText)
      .join(' ')}`;
    const invocationIsUrdu = /[\u0679\u067E\u0686\u0688\u0691\u0698\u06A9\u06AF\u06BA\u06BE\u06C1-\u06C3\u06CC\u06D2\u06D3\u06D4]/.test(
      invocationSample
    );
    const invocationIsRtl = invocationIsUrdu || /[\u0600-\u06FF]/.test(coverTitle);
    const invocationTitle = invocationIsUrdu
      ? 'بسم اللہ و دعا'
      : invocationIsRtl
      ? 'بسم الله والدعاء'
      : 'Bismillah & Opening Dua';

    const invocationBlocks: BlcLiteralBlock[] = [
      {
        type: 'heading',
        pageNumber: coverMeta.startPage,
        text: SESSION_BISMILLAH.arabic,
      },
      {
        type: 'quote',
        pageNumber: coverMeta.startPage,
        text: SESSION_OPENING_DUAS.map(d => d.arabic).join('\n'),
      },
      {
        type: 'paragraph',
        pageNumber: coverMeta.startPage,
        text: SESSION_OPENING_DUAS.map(d =>
          invocationIsUrdu
            ? `${d.urdu} (${d.referenceUr})`
            : `${d.english} (${d.referenceEn})`
        ).join('\n\n'),
      },
    ];

    const builtInvocation = buildPartFromBlocks(invocationBlocks, readingSpeedWpm, {
      contextualTitle: invocationTitle,
      chapterName: invocationTitle,
      sessionCoverTitle: coverTitle || coverMeta.sessionTitle,
      isSessionCoverPage: false,
      isBookIndexPage: false,
      isOpeningDuaPage: true,
      isChapterTitlePage: false,
      isAiOrganized: expanded.some(p => p.isAiOrganized),
    });
    builtInvocation.startPage = coverMeta.startPage;
    builtInvocation.endPage = coverMeta.startPage;
    builtInvocation.estimatedReadingMinutes = 1;
    builtInvocation.plainText = formatOpeningInvocationPlainText(invocationIsUrdu);

    const hasIndexSlide = Boolean(expanded[1]?.isBookIndexPage);
    expanded.splice(hasIndexSlide ? 2 : 1, 0, builtInvocation);
  }

  const totalParts = expanded.length;
  return expanded.map((part, idx) => ({
    ...part,
    partNumber: idx + 1,
    totalParts,
  }));
}

function toRomanSimple(num: number): string {
  const map: Array<[number, string]> = [
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ];
  let n = Math.max(1, Math.min(399, Math.round(num)));
  let out = '';
  for (const [val, sym] of map) {
    while (n >= val) {
      out += sym;
      n -= val;
    }
  }
  return out;
}

export function splitSessionLiteralTextIntoParts(
  pages: ParsedPage[],
  startPage: number,
  endPage: number,
  partSize: BlcLiteralPartSize = 'standard',
  readingSpeedWpm: number = 200
): BlcLiteralReadingPart[] {
  const targetWords = getLiteralPartTargetWords(partSize);
  const wpm = Math.max(80, readingSpeedWpm || 200);

  const sessionPages = pages.filter(
    p => p.pageNumber >= startPage && p.pageNumber <= endPage
  );
  if (sessionPages.length === 0) return [];

  const cleanedPageLines = stripRunningHeadersAndFooters(sessionPages);
  const allBlocks: Array<{ block: BlcLiteralBlock; words: number }> = [];

  for (const page of sessionPages) {
    const lines = cleanedPageLines.get(page.pageNumber) || [];
    const blocks = reconstructContextualBlocksFromLines(
      lines,
      page.pageNumber,
      Math.round(targetWords * 1.05)
    );
    for (const block of blocks) {
      const words = countBlockWords(block);
      if (words > 0) {
        allBlocks.push({ block, words });
      }
    }
  }

  if (allBlocks.length === 0) {
    return [];
  }

  const rawParts: Array<{
    blocks: BlcLiteralBlock[];
    wordCount: number;
    contextualTitle?: string;
    isChapterTitlePage?: boolean;
  }> = [];

  let currentBlocks: BlcLiteralBlock[] = [];
  let currentWords = 0;
  let lastSeenHeading = '';

  const flushPart = () => {
    if (currentBlocks.length === 0) return;
    const ownHeading = currentBlocks.find(b => b.type === 'heading' || b.type === 'subheading');
    const title = ownHeading
      ? ownHeading.text.replace(/:$/, '')
      : lastSeenHeading || undefined;

    for (const b of currentBlocks) {
      if (b.type === 'heading') {
        lastSeenHeading = b.text;
      }
    }

    rawParts.push({
      blocks: currentBlocks,
      wordCount: currentWords,
      contextualTitle: title,
      isChapterTitlePage: false,
    });
    currentBlocks = [];
    currentWords = 0;
  };

  for (let i = 0; i < allBlocks.length; i++) {
    const { block, words } = allBlocks[i];

    // Give every major heading its own dedicated full Section Title Page
    if (block.type === 'heading') {
      flushPart();
      lastSeenHeading = block.text.replace(/:$/, '');
      rawParts.push({
        blocks: [block],
        wordCount: words,
        contextualTitle: lastSeenHeading,
        isChapterTitlePage: true,
      });
      continue;
    }

    const isSub = block.type === 'subheading';
    const nextWords = i + 1 < allBlocks.length ? allBlocks[i + 1].words : 0;

    if (
      isSub &&
      currentWords > 0 &&
      (currentWords >= targetWords * 0.55 || currentWords + words + nextWords > targetWords * 1.2)
    ) {
      flushPart();
    } else if (currentWords > 0 && currentWords + words > targetWords * 1.15) {
      flushPart();
    }

    currentBlocks.push(block);
    currentWords += words;
  }

  flushPart();

  // Merge tiny trailing content fragment (< 35% of target) into previous non-title part if reasonable
  if (
    rawParts.length > 1 &&
    !rawParts[rawParts.length - 1].isChapterTitlePage &&
    !rawParts[rawParts.length - 2].isChapterTitlePage &&
    rawParts[rawParts.length - 1].wordCount < targetWords * 0.35 &&
    rawParts[rawParts.length - 2].wordCount + rawParts[rawParts.length - 1].wordCount <=
      targetWords * 1.38
  ) {
    const tail = rawParts.pop()!;
    const prev = rawParts[rawParts.length - 1];
    prev.blocks.push(...tail.blocks);
    prev.wordCount += tail.wordCount;
  }

  const totalParts = rawParts.length;
  const preliminaryParts: BlcLiteralReadingPart[] = rawParts.map((part, idx) => {
    const partStart = part.blocks[0].pageNumber;
    const partEnd = part.blocks[part.blocks.length - 1].pageNumber;
    const paragraphs = part.blocks.map(b => ({
      pageNumber: b.pageNumber,
      text:
        b.type === 'list' && b.items
          ? stripEditorialMarkers(b.items.map(it => `• ${it}`).join('\n'))
          : stripEditorialMarkers(b.text),
    }));

    return {
      partNumber: idx + 1,
      totalParts,
      contextualTitle: part.contextualTitle,
      isChapterTitlePage: part.isChapterTitlePage,
      startPage: partStart,
      endPage: partEnd,
      wordCount: part.wordCount,
      estimatedReadingMinutes: Math.max(1, Math.round(part.wordCount / wpm)),
      paragraphs,
      blocks: part.blocks,
      plainText: paragraphs.map(p => p.text).join('\n\n'),
      isAiOrganized: false,
    };
  });

  return expandPartsWithDedicatedChapterPages(preliminaryParts, wpm);
}

function getEditorialPromptBoxTitle(
  category: BlcDiscussionPrompt['category'] | string,
  questionText: string,
  forceUrdu: boolean
): string {
  const hasUrduChars = /[\u0679\u067E\u0686\u0688\u0691\u0698\u06A9\u06AF\u06BA\u06BE\u06C1-\u06C3\u06CC\u06D2\u06D3\u06D4]/.test(
    questionText
  );
  const hasRtlChars = /[\u0600-\u06FF]/.test(questionText);

  if (forceUrdu || hasUrduChars) {
    switch (category) {
      case 'Comprehension':
        return 'نکتۂ غور';
      case 'Critical Reflection':
        return 'لمحۂ فکر';
      case 'Practical Application':
        return 'عملی سوال';
      default:
        return 'حلقۂ گفتگو';
    }
  }

  if (hasRtlChars) {
    switch (category) {
      case 'Comprehension':
        return 'وقفة تأمل';
      case 'Critical Reflection':
        return 'نقطة للحوار';
      case 'Practical Application':
        return 'تطبيق عملي';
      default:
        return 'تأملات';
    }
  }

  switch (category) {
    case 'Comprehension':
      return 'Key Inquiry';
    case 'Critical Reflection':
      return 'Point to Ponder';
    case 'Practical Application':
      return 'Living Question';
    default:
      return 'Pause & Reflect';
  }
}

const PROMPT_STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'this', 'from', 'how', 'what', 'why', 'when', 'where',
  'who', 'which', 'into', 'does', 'your', 'about', 'their', 'they', 'have', 'been', 'will',
  'would', 'could', 'should', 'author', 'reading', 'session', 'circle', 'اور', 'کے', 'کی',
  'کا', 'میں', 'ہے', 'ہیں', 'نہیں', 'کو', 'سے', 'پر', 'اس', 'یہ', 'تو', 'جو', 'بھی', 'کیا', 'کس', 'طرح',
]);

function extractSearchTerms(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 3 && !PROMPT_STOP_WORDS.has(w));
}

export function injectDiscussionPromptsIntoParts(
  parts: BlcLiteralReadingPart[],
  prompts: BlcDiscussionPrompt[],
  forceUrduTitles = false
): BlcLiteralReadingPart[] {
  if (!parts || parts.length === 0 || !prompts || prompts.length === 0) {
    return parts;
  }

  const contentPartIndices = parts
    .map((p, idx) =>
      !p.isSessionCoverPage &&
      !p.isBookIndexPage &&
      !p.isOpeningDuaPage &&
      !p.isChapterTitlePage &&
      p.blocks &&
      p.blocks.length > 0
        ? idx
        : -1
    )
    .filter(idx => idx !== -1);

  if (contentPartIndices.length === 0) {
    return parts;
  }

  // Clone parts & strip any pre-existing prompt_callout blocks so placement stays idempotent
  const resultParts: BlcLiteralReadingPart[] = parts.map(part => ({
    ...part,
    blocks: (part.blocks || []).filter(b => b.type !== 'prompt_callout').map(b => ({ ...b })),
  }));

  // Build candidate anchor slots (insert before target blockIdx so prose wraps cleanly alongside float box)
  interface CandidateSlot {
    partIdx: number;
    contentOrder: number;
    insertBeforeIdx: number;
    sampleText: string;
    wordCount: number;
    pageNumber: number;
  }

  const slots: CandidateSlot[] = [];
  contentPartIndices.forEach((partIdx, contentOrder) => {
    const blocks = resultParts[partIdx].blocks;
    blocks.forEach((block, bIdx) => {
      if (block.type === 'paragraph' || block.type === 'quote') {
        const wc = block.text.split(/\s+/).filter(Boolean).length;
        // Skip tiny fragments unless the folio only has short blocks
        if (wc >= 14 || blocks.length <= 2) {
          const contextPrev = bIdx > 0 ? blocks[bIdx - 1].text : '';
          slots.push({
            partIdx,
            contentOrder,
            insertBeforeIdx: bIdx,
            sampleText: `${contextPrev} ${block.text}`.toLowerCase(),
            wordCount: wc,
            pageNumber: block.pageNumber,
          });
        }
      }
    });
  });

  if (slots.length === 0) {
    return parts;
  }

  const usedPartCounts = new Map<number, number>();
  const usedSlotKeys = new Set<string>();
  const plannedInsertions: Array<{
    partIdx: number;
    insertBeforeIdx: number;
    block: BlcLiteralBlock;
  }> = [];

  prompts.forEach((prompt, pIdx) => {
    if (!prompt?.question || !prompt.question.trim()) return;

    const terms = extractSearchTerms(`${prompt.question} ${prompt.facilitatorCue || ''}`);
    const targetProgress = (pIdx + 0.5) / Math.max(1, prompts.length);

    let bestSlot: CandidateSlot | null = null;
    let bestScore = -Infinity;

    for (const slot of slots) {
      const slotKey = `${slot.partIdx}:${slot.insertBeforeIdx}`;
      if (usedSlotKeys.has(slotKey)) continue;

      const partCount = usedPartCounts.get(slot.partIdx) || 0;
      const slotProgress =
        contentPartIndices.length > 1
          ? slot.contentOrder / Math.max(1, contentPartIndices.length - 1)
          : slot.insertBeforeIdx / Math.max(1, resultParts[slot.partIdx].blocks.length - 1);

      let keywordHits = 0;
      for (const term of terms) {
        if (slot.sampleText.includes(term)) {
          keywordHits++;
        }
      }

      const distancePenalty = Math.abs(slotProgress - targetProgress) * 14;
      const spreadPenalty =
        contentPartIndices.length >= prompts.length ? partCount * 18 : partCount * 5;
      const proseWrapBonus = slot.wordCount >= 28 ? 5 : slot.wordCount >= 18 ? 3 : 0;
      const notFirstHeadingBonus = slot.insertBeforeIdx > 0 ? 2 : 0;

      const score =
        keywordHits * 9 + proseWrapBonus + notFirstHeadingBonus - distancePenalty - spreadPenalty;

      if (score > bestScore) {
        bestScore = score;
        bestSlot = slot;
      }
    }

    if (bestSlot) {
      usedSlotKeys.add(`${bestSlot.partIdx}:${bestSlot.insertBeforeIdx}`);
      usedPartCounts.set(bestSlot.partIdx, (usedPartCounts.get(bestSlot.partIdx) || 0) + 1);

      plannedInsertions.push({
        partIdx: bestSlot.partIdx,
        insertBeforeIdx: bestSlot.insertBeforeIdx,
        block: {
          type: 'prompt_callout',
          pageNumber: bestSlot.pageNumber,
          text: prompt.question.trim(),
          promptTitle: getEditorialPromptBoxTitle(
            prompt.category,
            prompt.question,
            forceUrduTitles
          ),
          promptSide: pIdx % 2 === 0 ? 'right' : 'left',
        },
      });
    }
  });

  // Apply insertions in reverse index order per part so indices remain exact
  const byPart = new Map<number, typeof plannedInsertions>();
  for (const ins of plannedInsertions) {
    const arr = byPart.get(ins.partIdx) || [];
    arr.push(ins);
    byPart.set(ins.partIdx, arr);
  }

  for (const [partIdx, items] of byPart.entries()) {
    items.sort((a, b) => b.insertBeforeIdx - a.insertBeforeIdx);
    const targetBlocks = resultParts[partIdx].blocks;
    for (const item of items) {
      targetBlocks.splice(item.insertBeforeIdx, 0, item.block);
    }
  }

  return resultParts;
}

function cleanCheckpointSentence(raw: string, maxChars = 190): string {
  const cleaned = raw
    .replace(/\[\[|\]\]/g, '')
    .replace(/\{\{|\}\}/g, '')
    .replace(/__|\*\*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxChars) return cleaned;
  const sliced = cleaned.slice(0, maxChars);
  const lastBreak = Math.max(
    sliced.lastIndexOf('۔'),
    sliced.lastIndexOf('. '),
    sliced.lastIndexOf('، '),
    sliced.lastIndexOf(' ')
  );
  return `${(lastBreak > 50 ? sliced.slice(0, lastBreak) : sliced).trim()}…`;
}

function extractInlineMarkedPhrases(text: string): string[] {
  const matches: string[] = [];
  const regex = /\[\[([^\]]+)\]\]|\{\{([^}]+)\}\}|\*\*([^*]+)\*\*/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const phrase = (m[1] || m[2] || m[3] || '').replace(/\s+/g, ' ').trim();
    if (phrase.length >= 16 && phrase.length <= 185) {
      matches.push(phrase);
    }
  }
  return matches;
}

function extractLeadingSentence(text: string): string {
  const cleaned = text
    .replace(/\[\[|\]\]|\{\{|\}\}|\*\*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  const match = cleaned.match(/^.+?[.!?۔](?:\s|$)/);
  const first = (match ? match[0] : cleaned).trim();
  return cleanCheckpointSentence(first, 175);
}

/**
 * Inserts a dedicated Memorization & Deduction folio slide immediately after each section
 * (before the next section title page and at the end of the final section).
 * Pulls key concepts directly from the preceding folios of that section plus a life-connecting deduction question.
 */
export function injectSectionCheckpointsIntoParts(
  parts: BlcLiteralReadingPart[],
  options: {
    sessionTopics?: Array<{
      topicTitle: string;
      summary: string;
      keyExtractions?: string[];
      keyPassages?: Array<{ quote: string; pageRef: string }>;
    }>;
    discussionPrompts?: BlcDiscussionPrompt[];
    reflectionQuestions?: string[];
    isUrdu?: boolean;
  } = {}
): BlcLiteralReadingPart[] {
  if (!parts || parts.length === 0) return parts;

  // Strip any previously injected checkpoint slides so this stays completely idempotent
  const sourceParts = parts.filter(p => !p.isCheckpointPage);
  const isUrdu = Boolean(options.isUrdu);
  const prompts = (options.discussionPrompts || []).filter(p => p?.question?.trim());
  const reflections = (options.reflectionQuestions || []).filter(q => q?.trim());
  const topics = (options.sessionTopics || []).filter(t => t?.topicTitle?.trim());

  interface SectionGroup {
    title: string;
    startPage: number;
    endPage: number;
    readingParts: BlcLiteralReadingPart[];
    afterIndex: number;
  }

  const sections: SectionGroup[] = [];
  let activeTitle = '';
  let activeReading: BlcLiteralReadingPart[] = [];
  let lastReadingIdx = -1;

  const flushSection = () => {
    if (activeReading.length === 0) return;
    const firstPage = activeReading[0].startPage;
    const lastPage = activeReading[activeReading.length - 1].endPage;
    const fallbackTitle = isUrdu ? 'اس حصے کا خلاصہ' : 'Section Review';
    const resolvedTitle =
      activeTitle.trim() ||
      activeReading.find(p => p.chapterName)?.chapterName ||
      activeReading.find(p => p.contextualTitle)?.contextualTitle ||
      fallbackTitle;

    sections.push({
      title: resolvedTitle,
      startPage: firstPage,
      endPage: lastPage,
      readingParts: activeReading,
      afterIndex: lastReadingIdx,
    });
    activeReading = [];
  };

  sourceParts.forEach((part, idx) => {
    if (part.isSessionCoverPage || part.isBookIndexPage || part.isOpeningDuaPage) {
      return;
    }
    if (part.isChapterTitlePage) {
      flushSection();
      activeTitle = (part.chapterCaption || part.chapterName || part.contextualTitle || '').trim();
      return;
    }
    const candidateSection = (part.chapterName || part.chapterCaption || '').trim();
    if (
      activeReading.length > 0 &&
      candidateSection &&
      activeTitle &&
      !titlesDuplicateEachOther(candidateSection, activeTitle)
    ) {
      flushSection();
      activeTitle = candidateSection;
    } else if (!activeTitle && candidateSection) {
      activeTitle = candidateSection;
    }
    activeReading.push(part);
    lastReadingIdx = idx;
  });
  flushSection();

  if (sections.length === 0) {
    return sourceParts;
  }

  const usedPromptIdx = new Set<number>();
  const usedTopicIdx = new Set<number>();

  const buildCheckpointForSection = (section: SectionGroup, sIdx: number): BlcLiteralReadingPart => {
    const recallItems: string[] = [];
    const seenNormalized = new Set<string>();
    const pushRecall = (raw?: string) => {
      if (!raw || recallItems.length >= 3) return;
      const cleaned = cleanCheckpointSentence(raw, 165);
      if (cleaned.length < 16) return;
      const norm = cleaned.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, '');
      if (!norm || seenNormalized.has(norm)) return;
      seenNormalized.add(norm);
      recallItems.push(cleaned);
    };

    const sectionSample = `${section.title} ${section.readingParts
      .map(p => p.plainText || '')
      .join(' ')}`.toLowerCase();
    const sectionHasRtl = /[\u0600-\u06FF]/.test(sectionSample);
    const sectionTerms = extractSearchTerms(sectionSample);

    // 1. Prefer best-matching session topic key extractions in the same script
    let bestTopicIdx = -1;
    let bestTopicScore = 0;
    topics.forEach((t, tIdx) => {
      if (usedTopicIdx.has(tIdx)) return;
      const topicText = `${t.topicTitle} ${t.summary} ${(t.keyExtractions || []).join(' ')}`;
      const topicHasRtl = /[\u0600-\u06FF]/.test(topicText);
      if (sectionHasRtl !== topicHasRtl) return;

      const tTerms = extractSearchTerms(topicText);
      let hits = 0;
      for (const term of tTerms) {
        if (sectionSample.includes(term)) hits++;
      }
      if (hits > bestTopicScore) {
        bestTopicScore = hits;
        bestTopicIdx = tIdx;
      }
    });

    if (bestTopicIdx >= 0 && bestTopicScore >= 2) {
      usedTopicIdx.add(bestTopicIdx);
      const matched = topics[bestTopicIdx];
      (matched.keyExtractions || []).slice(0, 2).forEach(ext => pushRecall(ext));
      if (recallItems.length < 2 && matched.summary) {
        pushRecall(extractLeadingSentence(matched.summary));
      }
    }

    // 2. Pull subheadings, highlights, and list items directly from preceding folios
    let memoryAnchor = '';
    for (const rp of section.readingParts) {
      for (const block of rp.blocks || []) {
        if (block.type === 'quote' && !memoryAnchor && block.text.trim().length >= 20) {
          memoryAnchor = cleanCheckpointSentence(block.text, 195);
        }
        if (block.type === 'subheading' || block.type === 'heading') {
          if (!titlesDuplicateEachOther(block.text, section.title)) {
            pushRecall(block.text);
          }
        }
        if (block.type === 'list' && block.items && block.items.length > 0) {
          block.items.slice(0, 2).forEach(item => pushRecall(item));
        }
        const marked = extractInlineMarkedPhrases(block.text);
        marked.forEach(phrase => {
          if (!memoryAnchor && phrase.length >= 28 && phrase.length <= 165) {
            memoryAnchor = cleanCheckpointSentence(phrase, 175);
          }
          pushRecall(phrase);
        });
      }
    }

    // 3. Fall back to crisp leading sentences from the section's folios if still under 3
    if (recallItems.length < 3) {
      for (const rp of section.readingParts) {
        const para = (rp.blocks || []).find(
          b => b.type === 'paragraph' && b.text.trim().length >= 40
        );
        if (para) {
          pushRecall(extractLeadingSentence(para.text));
        }
        if (recallItems.length >= 3) break;
      }
    }

    if (!memoryAnchor && recallItems.length > 0) {
      memoryAnchor = recallItems[0];
    }

    // Match the strongest life-connecting deduction question for this section
    let deductionQuestion = '';
    let deductionCue = '';
    let bestPromptIdx = -1;
    let bestPromptScore = -1;

    prompts.forEach((p, pIdx) => {
      if (usedPromptIdx.has(pIdx)) return;
      const pHasRtl = /[\u0600-\u06FF]/.test(p.question);
      if (sectionHasRtl !== pHasRtl) return;

      const pTerms = extractSearchTerms(`${p.question} ${p.facilitatorCue || ''}`);
      let score = p.category === 'Practical Application' ? 4 : p.category === 'Critical Reflection' ? 2 : 0;
      for (const term of pTerms) {
        if (sectionTerms.includes(term) || sectionSample.includes(term)) score += 3;
      }
      if (score > bestPromptScore) {
        bestPromptScore = score;
        bestPromptIdx = pIdx;
      }
    });

    if (bestPromptIdx >= 0) {
      usedPromptIdx.add(bestPromptIdx);
      deductionQuestion = cleanCheckpointSentence(prompts[bestPromptIdx].question, 210);
      if (prompts[bestPromptIdx].facilitatorCue) {
        deductionCue = cleanCheckpointSentence(prompts[bestPromptIdx].facilitatorCue, 145);
      }
    } else if (reflections[sIdx]) {
      deductionQuestion = cleanCheckpointSentence(reflections[sIdx], 210);
    } else {
      deductionQuestion = isUrdu || sectionHasRtl
        ? `”${cleanCheckpointSentence(section.title, 70)}“ سے آپ نے کون سا ایک عملی اصول اخذ کیا جسے آج اپنی روزمرہ زندگی میں نافذ کیا جا سکتا ہے؟`
        : `From “${cleanCheckpointSentence(section.title, 70)}”, what single principle stands out that you can test in daily life this week?`;
    }

    const useUrduLabels = isUrdu || sectionHasRtl;
    const checkpointHeading = useUrduLabels ? 'یادداشت اور استنباط' : 'Memorization & Deduction';
    const recallLabel = useUrduLabels ? 'اہم نکات' : 'Key Concepts Learned';
    const lifeLabel = useUrduLabels ? 'زندگی سے ربط' : 'Connect to Life';

    const blocks: BlcLiteralBlock[] = [
      {
        type: 'subheading',
        pageNumber: section.endPage,
        text: recallLabel,
      },
      {
        type: 'list',
        pageNumber: section.endPage,
        text: '',
        items: recallItems,
      },
      {
        type: 'subheading',
        pageNumber: section.endPage,
        text: lifeLabel,
      },
      {
        type: 'quote',
        pageNumber: section.endPage,
        text: deductionQuestion,
      },
    ];

    const plainTextParts = [
      `${checkpointHeading} — ${section.title}`,
      `${recallLabel}:\n${recallItems.map(i => `• ${i}`).join('\n')}`,
      `${lifeLabel}:\n${deductionQuestion}`,
    ];
    if (deductionCue) {
      plainTextParts.push(deductionCue);
    }
    if (memoryAnchor) {
      plainTextParts.push(memoryAnchor);
    }
    const plainText = plainTextParts.join('\n\n');
    const wordCount = plainText.split(/\s+/).filter(Boolean).length;

    return {
      partNumber: 0,
      totalParts: 0,
      contextualTitle: checkpointHeading,
      chapterName: section.title,
      isCheckpointPage: true,
      checkpointSectionTitle: section.title,
      checkpointRecallSummary: recallItems,
      checkpointDeductionQuestion: deductionQuestion,
      checkpointDeductionCue: deductionCue || undefined,
      checkpointMemoryAnchor: memoryAnchor || undefined,
      startPage: section.startPage,
      endPage: section.endPage,
      wordCount,
      estimatedReadingMinutes: 2,
      paragraphs: [{ pageNumber: section.endPage, text: deductionQuestion }],
      blocks,
      plainText,
    };
  };

  const checkpointAfterIdx = new Map<number, BlcLiteralReadingPart>();
  sections.forEach((sec, sIdx) => {
    checkpointAfterIdx.set(sec.afterIndex, buildCheckpointForSection(sec, sIdx));
  });

  const combined: BlcLiteralReadingPart[] = [];
  sourceParts.forEach((part, idx) => {
    combined.push(part);
    const cp = checkpointAfterIdx.get(idx);
    if (cp) {
      combined.push(cp);
    }
  });

  const total = combined.length;
  return combined.map((part, idx) => ({
    ...part,
    partNumber: idx + 1,
    totalParts: total,
  }));
}


