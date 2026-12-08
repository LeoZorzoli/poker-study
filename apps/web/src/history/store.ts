/**
 * Manos importadas, guardadas en IndexedDB del navegador (ARCHITECTURE: los datos grandes van a
 * IndexedDB; los chicos, a localStorage). Nada se manda a ningún servidor.
 *
 * - `hands`: una entrada por mano, con clave `<sala>:<id>`, así reimportar el mismo archivo no
 *   duplica nada.
 * - `meta`: la tabla de rivales (sal + hash → número, ADR 0004). Borrar el historial no la borra,
 *   para que al reimportar cada rival conserve su número.
 */
import { newRegistry, type RivalRegistry } from './anonymize';
import type { ParsedHand } from './types';

export const handKey = (h: Pick<ParsedHand, 'site' | 'id'>) => `${h.site}:${h.id}`;

/** Separa las manos nuevas de las que ya estaban (o vienen repetidas en la misma importación). */
export function newHands(
  existing: ReadonlySet<string>,
  incoming: readonly ParsedHand[],
): { fresh: ParsedHand[]; repeated: number } {
  const seen = new Set(existing);
  const fresh: ParsedHand[] = [];
  for (const h of incoming) {
    const k = handKey(h);
    if (seen.has(k)) continue;
    seen.add(k);
    fresh.push(h);
  }
  return { fresh, repeated: incoming.length - fresh.length };
}

export interface HistoryStore {
  loadAll(): Promise<ParsedHand[]>;
  /** Guarda las manos (reemplaza si la clave ya existe). */
  put(hands: readonly ParsedHand[]): Promise<void>;
  clear(): Promise<void>;
  loadRegistry(): Promise<RivalRegistry>;
  saveRegistry(r: RivalRegistry): Promise<void>;
}

const DB_NAME = 'poker-study';
const DB_VERSION = 1;

const done = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Error de IndexedDB'));
  });

const finished = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Error de IndexedDB'));
    tx.onabort = () => reject(tx.error ?? new Error('Se canceló la escritura'));
  });

export async function openHistoryStore(): Promise<HistoryStore> {
  if (typeof indexedDB === 'undefined') {
    throw new Error('Este navegador no permite guardar datos (IndexedDB).');
  }
  const req = indexedDB.open(DB_NAME, DB_VERSION);
  req.onupgradeneeded = () => {
    const db = req.result;
    if (!db.objectStoreNames.contains('hands')) db.createObjectStore('hands', { keyPath: 'key' });
    if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' });
  };
  const db = await done(req);

  return {
    async loadAll() {
      const tx = db.transaction('hands', 'readonly');
      const rows = await done(tx.objectStore('hands').getAll());
      return (rows as { hand: ParsedHand }[]).map((r) => r.hand);
    },
    async put(hands) {
      const tx = db.transaction('hands', 'readwrite');
      const store = tx.objectStore('hands');
      for (const hand of hands) store.put({ key: handKey(hand), hand });
      await finished(tx);
    },
    async clear() {
      const tx = db.transaction('hands', 'readwrite');
      tx.objectStore('hands').clear();
      await finished(tx);
    },
    async loadRegistry() {
      const tx = db.transaction('meta', 'readonly');
      const row = (await done(tx.objectStore('meta').get('registry'))) as
        { v: RivalRegistry } | undefined;
      return row?.v ?? newRegistry();
    },
    async saveRegistry(r) {
      const tx = db.transaction('meta', 'readwrite');
      tx.objectStore('meta').put({ k: 'registry', v: r });
      await finished(tx);
    },
  };
}
