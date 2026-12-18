import {
  collection,
  deleteDoc,
  doc,
  getDocsFromServer,
  onSnapshot,
  setDoc,
} from 'firebase/firestore';
import {
  buildFirestoreErrorInfo,
  db,
  OperationType,
  sanitizeForFirestore,
} from '../lib/firebase';
import { WisdomNotesDeck } from '../types/wisdomNotes';

const COLLECTION = 'wisdomNotes';

function sortDecksNewestFirst(list: WisdomNotesDeck[]): WisdomNotesDeck[] {
  return [...list].sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
}

export function subscribeWisdomNotesDecks(
  userId: string,
  onData: (decks: WisdomNotesDeck[]) => void,
  onError: (message: string) => void
): () => void {
  const colRef = collection(db, COLLECTION);
  return onSnapshot(
    colRef,
    snapshot => {
      const list: WisdomNotesDeck[] = [];
      snapshot.forEach(snap => {
        const data = snap.data() as WisdomNotesDeck;
        if (data && data.id && (!data.userId || data.userId === userId)) {
          list.push(data);
        }
      });
      onData(sortDecksNewestFirst(list));
    },
    err => {
      const info = buildFirestoreErrorInfo(err, OperationType.LIST, COLLECTION);
      console.error('Firestore Error: ', JSON.stringify(info));
      onError(err?.message || 'Could not load Wisdom Notes from database.');
    }
  );
}

export async function fetchWisdomNotesDecks(userId: string): Promise<WisdomNotesDeck[]> {
  const snapshot = await getDocsFromServer(collection(db, COLLECTION));
  const list: WisdomNotesDeck[] = [];
  snapshot.forEach(snap => {
    const data = snap.data() as WisdomNotesDeck;
    if (data && data.id && (!data.userId || data.userId === userId)) {
      list.push(data);
    }
  });
  return sortDecksNewestFirst(list);
}

export async function saveWisdomNotesDeck(deck: WisdomNotesDeck, userId: string): Promise<void> {
  const path = `${COLLECTION}/${deck.id}`;
  try {
    const payload: WisdomNotesDeck = {
      ...deck,
      userId: deck.userId || userId,
      updatedAt: Date.now(),
    };
    await setDoc(doc(db, COLLECTION, deck.id), sanitizeForFirestore(payload), { merge: true });
  } catch (err) {
    const info = buildFirestoreErrorInfo(err, OperationType.WRITE, path);
    console.error('Firestore Error: ', JSON.stringify(info));
    throw err;
  }
}

export async function deleteWisdomNotesDeck(deckId: string): Promise<void> {
  const path = `${COLLECTION}/${deckId}`;
  try {
    await deleteDoc(doc(db, COLLECTION, deckId));
  } catch (err) {
    const info = buildFirestoreErrorInfo(err, OperationType.DELETE, path);
    console.error('Firestore Error: ', JSON.stringify(info));
    throw err;
  }
}
