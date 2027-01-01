import { BlcLiteralPartSize, BlcLiteralReadingPart, ParsedPage } from '../types/blc';
import {
  auth,
  buildFirestoreErrorInfo,
  db,
  OperationType,
  sanitizeForFirestore,
} from '../lib/firebase';
import { isAuthorizedBlcEmail } from '../lib/authConfig';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  query,
  setDoc,
  where,
} from 'firebase/firestore';

const LEGACY_IDB_NAME = 'wisdom_reader_blc_db';
const LEGACY_BLC_LOCAL_STORAGE_KEY = 'wisdom_reader_blc_plans';
// Safe UTF-8 byte ceiling per Firestore doc (Urdu/Arabic chars take 2-3 bytes each in UTF-8)
const MAX_FIRESTORE_CHUNK_BYTES = 420_000;
const utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

let legacyCacheCleared = false;

/**
 * Computes exact UTF-8 byte size so multi-byte Urdu/Arabic books never exceed Firestore's 1 MB limit.
 */
function getUtf8ByteLength(value: unknown): number {
  const json = JSON.stringify(value);
  if (utf8Encoder) {
    return utf8Encoder.encode(json).length;
  }
  return json.length * 3;
}

/**
 * Purges any legacy localStorage / IndexedDB BLC caches so BLCs live strictly in Firestore.
 */
export function clearLegacyLocalBlcCache(): void {
  if (legacyCacheCleared || typeof window === 'undefined') return;
  legacyCacheCleared = true;

  try {
    window.localStorage?.removeItem(LEGACY_BLC_LOCAL_STORAGE_KEY);
  } catch {
    // ignore storage access issues
  }

  try {
    if (typeof window.indexedDB !== 'undefined') {
      window.indexedDB.deleteDatabase(LEGACY_IDB_NAME);
    }
  } catch {
    // ignore indexedDB deletion issues
  }
}

function assertAuthorizedDbAccess(): void {
  if (!auth.currentUser || !isAuthorizedBlcEmail(auth.currentUser.email)) {
    throw new Error('Sign in with an authorized Google account to access the BLC database.');
  }
}

function splitItemsIntoUtf8Chunks<T>(items: T[]): T[][] {
  const chunks: T[][] = [];
  let current: T[] = [];
  let currentBytes = 0;

  for (const item of items) {
    const itemBytes = getUtf8ByteLength(item) + 2;
    if (current.length > 0 && currentBytes + itemBytes > MAX_FIRESTORE_CHUNK_BYTES) {
      chunks.push(current);
      current = [item];
      currentBytes = itemBytes;
    } else {
      current.push(item);
      currentBytes += itemBytes;
    }
  }

  if (current.length > 0) {
    chunks.push(current);
  }

  return chunks;
}

async function readDocResilient(docRef: ReturnType<typeof doc>) {
  try {
    return await getDocFromServer(docRef);
  } catch {
    return await getDoc(docRef);
  }
}

async function cleanupOrphanChunks(previousChunkIds: string[], activeChunkIds: string[]): Promise<void> {
  const activeSet = new Set(activeChunkIds);
  const staleIds = previousChunkIds.filter(id => id && !activeSet.has(id));
  if (staleIds.length === 0) return;

  await Promise.all(
    staleIds.map(id =>
      deleteDoc(doc(db, 'blcCachedPages', id)).catch(() => {
        // best-effort orphan cleanup
      })
    )
  );
}

export async function saveBlcBookPages(planId: string, pages: ParsedPage[]): Promise<void> {
  clearLegacyLocalBlcCache();
  assertAuthorizedDbAccess();

  const updatedAt = Date.now();
  const totalBytes = getUtf8ByteLength(pages);

  try {
    const mainRef = doc(db, 'blcCachedPages', planId);
    let previousChunkIds: string[] = [];
    try {
      const existingSnap = await getDoc(mainRef);
      if (existingSnap.exists() && Array.isArray(existingSnap.data()?.chunkIds)) {
        previousChunkIds = existingSnap.data().chunkIds as string[];
      }
    } catch {
      previousChunkIds = [];
    }

    if (totalBytes <= MAX_FIRESTORE_CHUNK_BYTES) {
      await setDoc(
        mainRef,
        sanitizeForFirestore({
          id: planId,
          planId,
          pages,
          chunkIds: [],
          totalPages: pages.length,
          updatedAt,
        })
      );
      await cleanupOrphanChunks(previousChunkIds, []);
      return;
    }

    // Large or multi-byte Urdu books exceed Firestore's 1 MB document limit: split cleanly by UTF-8 bytes
    const pageChunks = splitItemsIntoUtf8Chunks(pages);
    const chunkIds: string[] = [];

    for (let i = 0; i < pageChunks.length; i++) {
      const chunkId = `${planId}__chunk_${i}`;
      chunkIds.push(chunkId);
      await setDoc(
        doc(db, 'blcCachedPages', chunkId),
        sanitizeForFirestore({
          id: chunkId,
          planId,
          chunkIndex: i,
          pages: pageChunks[i],
          updatedAt,
        })
      );
    }

    await setDoc(
      mainRef,
      sanitizeForFirestore({
        id: planId,
        planId,
        pages: [],
        chunkIds,
        totalPages: pages.length,
        updatedAt,
      })
    );
    await cleanupOrphanChunks(previousChunkIds, chunkIds);
  } catch (err) {
    const info = buildFirestoreErrorInfo(err, OperationType.WRITE, `blcCachedPages/${planId}`);
    console.error('Firestore Error:', JSON.stringify(info));
    throw err;
  }
}

export async function loadBlcBookPages(planId: string): Promise<ParsedPage[] | null> {
  clearLegacyLocalBlcCache();

  if (!auth.currentUser || !isAuthorizedBlcEmail(auth.currentUser.email)) {
    return null;
  }

  try {
    const cacheRef = doc(db, 'blcCachedPages', planId);
    const snap = await readDocResilient(cacheRef);
    if (!snap.exists()) {
      return null;
    }

    const data = snap.data();
    const chunkIds = Array.isArray(data?.chunkIds) ? (data.chunkIds as string[]) : [];

    if (chunkIds.length > 0) {
      const chunkSnaps = await Promise.all(
        chunkIds.map(chunkId => readDocResilient(doc(db, 'blcCachedPages', chunkId)))
      );
      const combinedPages: ParsedPage[] = [];
      for (const chunkSnap of chunkSnaps) {
        if (chunkSnap.exists()) {
          const chunkPages = chunkSnap.data()?.pages;
          if (Array.isArray(chunkPages)) {
            combinedPages.push(...(chunkPages as ParsedPage[]));
          }
        }
      }
      if (combinedPages.length === 0) return null;
      return combinedPages.sort((a, b) => a.pageNumber - b.pageNumber);
    }

    const pages = data?.pages as ParsedPage[] | undefined;
    return Array.isArray(pages) && pages.length > 0 ? pages : null;
  } catch (err) {
    const info = buildFirestoreErrorInfo(err, OperationType.GET, `blcCachedPages/${planId}`);
    console.error('Firestore Error:', JSON.stringify(info));
    throw err;
  }
}

function makeFormattedKey(planId: string, sessionNumber: number): string {
  return `${planId}__session_${sessionNumber}`;
}

export async function saveFormattedSessionParts(
  planId: string,
  sessionNumber: number,
  partSize: BlcLiteralPartSize,
  parts: BlcLiteralReadingPart[]
): Promise<void> {
  clearLegacyLocalBlcCache();
  assertAuthorizedDbAccess();

  const key = makeFormattedKey(planId, sessionNumber);
  const updatedAt = Date.now();
  const totalBytes = getUtf8ByteLength(parts);

  try {
    const cacheRef = doc(db, 'blcCachedPages', key);
    let previousChunkIds: string[] = [];
    try {
      const existingSnap = await getDoc(cacheRef);
      if (existingSnap.exists() && Array.isArray(existingSnap.data()?.partChunkIds)) {
        previousChunkIds = existingSnap.data().partChunkIds as string[];
      }
    } catch {
      previousChunkIds = [];
    }

    if (totalBytes <= MAX_FIRESTORE_CHUNK_BYTES) {
      await setDoc(
        cacheRef,
        sanitizeForFirestore({
          id: key,
          planId,
          sessionNumber,
          partSize,
          parts,
          partChunkIds: [],
          updatedAt,
        })
      );
      await cleanupOrphanChunks(previousChunkIds, []);
      return;
    }

    // Chunk formatted parts across docs using UTF-8 bytes (critical for Urdu books)
    const partChunks = splitItemsIntoUtf8Chunks(parts);
    const partChunkIds: string[] = [];

    for (let i = 0; i < partChunks.length; i++) {
      const chunkId = `${key}__pchunk_${i}`;
      partChunkIds.push(chunkId);
      await setDoc(
        doc(db, 'blcCachedPages', chunkId),
        sanitizeForFirestore({
          id: chunkId,
          planId,
          sessionNumber,
          chunkIndex: i,
          parts: partChunks[i],
          updatedAt,
        })
      );
    }

    await setDoc(
      cacheRef,
      sanitizeForFirestore({
        id: key,
        planId,
        sessionNumber,
        partSize,
        parts: [],
        partChunkIds,
        updatedAt,
      })
    );
    await cleanupOrphanChunks(previousChunkIds, partChunkIds);
  } catch (err) {
    const info = buildFirestoreErrorInfo(err, OperationType.WRITE, `blcCachedPages/${key}`);
    console.error('Firestore Error:', JSON.stringify(info));
    throw err;
  }
}

export async function loadFormattedSessionParts(
  planId: string,
  sessionNumber: number
): Promise<{ partSize: BlcLiteralPartSize; parts: BlcLiteralReadingPart[] } | null> {
  clearLegacyLocalBlcCache();

  if (!auth.currentUser || !isAuthorizedBlcEmail(auth.currentUser.email)) {
    return null;
  }

  const key = makeFormattedKey(planId, sessionNumber);
  try {
    const cacheRef = doc(db, 'blcCachedPages', key);
    const snap = await readDocResilient(cacheRef);
    if (!snap.exists()) {
      return null;
    }

    const data = snap.data();
    const partChunkIds = Array.isArray(data?.partChunkIds)
      ? (data.partChunkIds as string[])
      : [];

    if (partChunkIds.length > 0) {
      const chunkSnaps = await Promise.all(
        partChunkIds.map(chunkId => readDocResilient(doc(db, 'blcCachedPages', chunkId)))
      );
      const combinedParts: BlcLiteralReadingPart[] = [];
      for (const chunkSnap of chunkSnaps) {
        if (chunkSnap.exists()) {
          const chunkParts = chunkSnap.data()?.parts;
          if (Array.isArray(chunkParts)) {
            combinedParts.push(...(chunkParts as BlcLiteralReadingPart[]));
          }
        }
      }
      if (combinedParts.length > 0) {
        return { partSize: data?.partSize || 'standard', parts: combinedParts };
      }
      return null;
    }

    if (data?.parts && Array.isArray(data.parts) && data.parts.length > 0) {
      return { partSize: data.partSize || 'standard', parts: data.parts };
    }
    return null;
  } catch (err) {
    const info = buildFirestoreErrorInfo(err, OperationType.GET, `blcCachedPages/${key}`);
    console.error('Firestore Error:', JSON.stringify(info));
    return null;
  }
}

export async function deleteBlcBookPages(planId: string): Promise<void> {
  clearLegacyLocalBlcCache();

  if (!auth.currentUser || !isAuthorizedBlcEmail(auth.currentUser.email)) {
    return;
  }

  try {
    const relatedQuery = query(
      collection(db, 'blcCachedPages'),
      where('planId', '==', planId)
    );
    const relatedSnap = await getDocs(relatedQuery);
    const deletePromises = relatedSnap.docs.map(d => deleteDoc(d.ref));

    if (!relatedSnap.docs.some(d => d.id === planId)) {
      deletePromises.push(deleteDoc(doc(db, 'blcCachedPages', planId)));
    }

    await Promise.all(deletePromises);
  } catch (err) {
    const info = buildFirestoreErrorInfo(err, OperationType.DELETE, `blcCachedPages/${planId}`);
    console.error('Firestore Error:', JSON.stringify(info));
  }
}
