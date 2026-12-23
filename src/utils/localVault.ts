import type { QuestionItem } from '../types/question';

const DB_NAME = 'boardbank_chorcha_vault';
const DB_VERSION = 1;
const STORE_NAME = 'questions';

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'vaultKey' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

function getVaultKey(q: QuestionItem): string {
  if (q.sourceUrl && q.sourceUrl.trim()) {
    return `${q.type}|${q.sourceUrl.trim()}`;
  }
  const body = (q.questionText ?? q.stem ?? q.writtenPrompt ?? '').trim().slice(0, 140);
  return `${q.type}|${body}`;
}

export async function saveQuestionsToVault(items: QuestionItem[]): Promise<number> {
  if (!items || items.length === 0) return getVaultCount();
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const item of items) {
        store.put({ ...item, vaultKey: getVaultKey(item) });
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Vault write failed'));
    });
    db.close();
  } catch {
    // ignore storage quota/availability errors
  }
  return getVaultCount();
}

export async function getAllVaultQuestions(): Promise<QuestionItem[]> {
  try {
    const db = await openVaultDb();
    const rows = await new Promise<Array<QuestionItem & { vaultKey?: string }>>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as Array<QuestionItem & { vaultKey?: string }>) || []);
      req.onerror = () => reject(req.error ?? new Error('Vault read failed'));
    });
    db.close();
    return rows.map(({ vaultKey: _vk, ...rest }) => rest as QuestionItem);
  } catch {
    return [];
  }
}

export async function getVaultCount(): Promise<number> {
  try {
    const db = await openVaultDb();
    const count = await new Promise<number>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.count();
      req.onsuccess = () => resolve(req.result || 0);
      req.onerror = () => reject(req.error ?? new Error('Vault count failed'));
    });
    db.close();
    return count;
  } catch {
    return 0;
  }
}

export async function deleteQuestionFromVault(id: string): Promise<void> {
  try {
    const all = await getAllVaultQuestions();
    const target = all.find((q) => q.id === id);
    if (!target) return;
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(getVaultKey(target));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Vault delete failed'));
    });
    db.close();
  } catch {
    // ignore
  }
}

export async function replaceVaultWithItems(items: QuestionItem[]): Promise<number> {
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.clear();
      for (const item of items) {
        store.put({ ...item, vaultKey: getVaultKey(item) });
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Vault replace failed'));
    });
    db.close();
  } catch {
    // ignore
  }
  return items.length;
}
