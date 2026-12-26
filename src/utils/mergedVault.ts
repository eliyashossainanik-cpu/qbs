import type { LoadedFileSummary, UnifiedQuestionRecord } from './offlineMerger';

const DB_NAME = 'boardbank_merged_vault_v1';
const DB_VERSION = 1;
const STORE_CHUNKS = 'chunks';
const STORE_META = 'meta';
const CHUNK_SIZE = 5000;

export interface SavedMergedMeta {
  id: 'current';
  savedAt: string;
  files: LoadedFileSummary[];
  rawTotal: number;
  uniqueTotal: number;
  mcqCount: number;
  cqCount: number;
  writtenCount: number;
  duplicatesRemoved: number;
  upgradedOnMerge: number;
  invalidSkipped: number;
  chunkCount: number;
}

function openMergedDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_CHUNKS)) {
        db.createObjectStore(STORE_CHUNKS, { keyPath: 'idx' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

function reqDone<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

/**
 * Persists the deduplicated, already-marked UnifiedQuestionRecord[] in 5,000-row chunks
 * so 250k+ questions survive page refreshes and server restarts cleanly.
 */
export async function saveMergedVault(
  records: UnifiedQuestionRecord[],
  metaInput: Omit<SavedMergedMeta, 'id' | 'savedAt' | 'chunkCount'>
): Promise<SavedMergedMeta> {
  const db = await openMergedDb();
  try {
    // Clear previous chunks first
    const clearTx = db.transaction([STORE_CHUNKS, STORE_META], 'readwrite');
    clearTx.objectStore(STORE_CHUNKS).clear();
    clearTx.objectStore(STORE_META).clear();
    await txDone(clearTx);

    const chunkCount = Math.ceil(records.length / CHUNK_SIZE);
    for (let c = 0; c < chunkCount; c++) {
      const start = c * CHUNK_SIZE;
      const slice = records.slice(start, start + CHUNK_SIZE);
      const putTx = db.transaction(STORE_CHUNKS, 'readwrite');
      putTx.objectStore(STORE_CHUNKS).put({ idx: c, items: slice });
      await txDone(putTx);
    }

    const meta: SavedMergedMeta = {
      ...metaInput,
      id: 'current',
      savedAt: new Date().toISOString(),
      chunkCount,
    };
    const metaTx = db.transaction(STORE_META, 'readwrite');
    metaTx.objectStore(STORE_META).put(meta);
    await txDone(metaTx);
    return meta;
  } finally {
    db.close();
  }
}

export async function loadMergedVault(): Promise<{
  meta: SavedMergedMeta;
  records: UnifiedQuestionRecord[];
} | null> {
  const db = await openMergedDb();
  try {
    const metaTx = db.transaction(STORE_META, 'readonly');
    const meta = (await reqDone(metaTx.objectStore(STORE_META).get('current'))) as
      | SavedMergedMeta
      | undefined;
    if (!meta || meta.chunkCount <= 0) return null;

    const records: UnifiedQuestionRecord[] = [];
    for (let c = 0; c < meta.chunkCount; c++) {
      const cTx = db.transaction(STORE_CHUNKS, 'readonly');
      const row = (await reqDone(cTx.objectStore(STORE_CHUNKS).get(c))) as
        | { idx: number; items: UnifiedQuestionRecord[] }
        | undefined;
      if (row && Array.isArray(row.items)) {
        for (let i = 0; i < row.items.length; i++) records.push(row.items[i]);
      }
    }
    if (records.length === 0) return null;
    return { meta, records };
  } catch {
    return null;
  } finally {
    db.close();
  }
}

export async function clearMergedVault(): Promise<void> {
  const db = await openMergedDb();
  try {
    const tx = db.transaction([STORE_CHUNKS, STORE_META], 'readwrite');
    tx.objectStore(STORE_CHUNKS).clear();
    tx.objectStore(STORE_META).clear();
    await txDone(tx);
  } finally {
    db.close();
  }
}
