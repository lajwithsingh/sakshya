// Offline draft persistence in IndexedDB (ADR-009, F15).
// Falls back cleanly to an in-memory map when indexedDB is unavailable (e.g. SSR/tests).
import type { CaseData } from '../../../src/engine/rules.ts';

const DB_NAME = 'mlc-voice-drafts';
const STORE_NAME = 'cases';

const memoryFallback = new Map<string, CaseData>();

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
}

export async function saveCaseDraft(caseId: string, data: CaseData): Promise<void> {
  memoryFallback.set(caseId, data);
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(data, caseId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export async function loadCaseDraft(caseId: string): Promise<CaseData | null> {
  const db = await openDb();
  if (!db) return memoryFallback.get(caseId) ?? null;
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(caseId);
    req.onsuccess = () => resolve((req.result as CaseData | undefined) ?? memoryFallback.get(caseId) ?? null);
    req.onerror = () => resolve(memoryFallback.get(caseId) ?? null);
  });
}
