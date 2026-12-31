/**
 * Zero-dependency IndexedDB storage layer for Muify Web App.
 * Stores JSON app state (`kv`), offline/imported audio files (`audioBlobs`),
 * cover art (`covers`), and cached lyrics (`lyrics`) purely in the user's browser.
 */

export const IDB_NAME = 'muify-webapp-v1';
export const IDB_VERSION = 1;

export interface StoredAudioRecord {
  trackId: string;
  blob: Blob;
  sizeBytes: number;
  contentType: string;
  fileName: string;
  savedAt: number;
}

export interface StoredCoverRecord {
  coverId: string;
  blob: Blob;
  contentType: string;
  savedAt: number;
}

export interface StoredLyricsRecord {
  key: string;
  value: unknown;
  savedAt: number;
}

type StoreName = 'kv' | 'audioBlobs' | 'covers' | 'lyrics';

const memoryKv = new Map<string, unknown>();
const memoryAudio = new Map<string, StoredAudioRecord>();
const memoryCovers = new Map<string, StoredCoverRecord>();
const memoryLyrics = new Map<string, StoredLyricsRecord>();

let dbPromise: Promise<IDBDatabase | null> | null = null;

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = indexedDB.open(IDB_NAME, IDB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if (!db.objectStoreNames.contains('audioBlobs')) db.createObjectStore('audioBlobs', { keyPath: 'trackId' });
        if (!db.objectStoreNames.contains('covers')) db.createObjectStore('covers', { keyPath: 'coverId' });
        if (!db.objectStoreNames.contains('lyrics')) db.createObjectStore('lyrics', { keyPath: 'key' });
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function idbRequest<T>(
  storeName: StoreName,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T | undefined> {
  return openDb().then((db) => {
    if (!db) return undefined;
    return new Promise<T | undefined>((resolve, reject) => {
      try {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = run(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      } catch (err) {
        reject(err);
      }
    });
  });
}

export async function kvGet<T>(key: string): Promise<T | null> {
  try {
    const db = await openDb();
    if (!db) {
      return memoryKv.has(key) ? (memoryKv.get(key) as T) : null;
    }
    const result = await idbRequest<T>('kv', 'readonly', (s) => s.get(key));
    return result === undefined ? null : result;
  } catch {
    return memoryKv.has(key) ? (memoryKv.get(key) as T) : null;
  }
}

export async function kvSet<T>(key: string, value: T): Promise<void> {
  memoryKv.set(key, value);
  try {
    await idbRequest('kv', 'readwrite', (s) => s.put(value, key));
  } catch {
    // Keep memory copy so UI remains responsive even under strict storage quotas.
  }
}

export async function kvDelete(key: string): Promise<void> {
  memoryKv.delete(key);
  try {
    await idbRequest('kv', 'readwrite', (s) => s.delete(key));
  } catch {
    // ignore
  }
}

export async function audioGet(trackId: string): Promise<StoredAudioRecord | null> {
  try {
    const db = await openDb();
    if (!db) return memoryAudio.get(trackId) ?? null;
    const result = await idbRequest<StoredAudioRecord>('audioBlobs', 'readonly', (s) => s.get(trackId));
    return result ?? null;
  } catch {
    return memoryAudio.get(trackId) ?? null;
  }
}

export async function audioPut(record: StoredAudioRecord): Promise<void> {
  memoryAudio.set(record.trackId, record);
  try {
    await idbRequest('audioBlobs', 'readwrite', (s) => s.put(record));
  } catch {
    // Quota exceeded or unavailable; keep reference in memory only for this session.
  }
}

export async function audioDelete(trackId: string): Promise<void> {
  memoryAudio.delete(trackId);
  try {
    await idbRequest('audioBlobs', 'readwrite', (s) => s.delete(trackId));
  } catch {
    // ignore
  }
}

export async function audioClearAll(): Promise<void> {
  memoryAudio.clear();
  try {
    await idbRequest('audioBlobs', 'readwrite', (s) => s.clear());
  } catch {
    // ignore
  }
}

export async function audioStats(): Promise<{ count: number; totalBytes: number }> {
  try {
    const db = await openDb();
    if (!db) {
      let totalBytes = 0;
      for (const rec of memoryAudio.values()) totalBytes += rec.sizeBytes || rec.blob.size || 0;
      return { count: memoryAudio.size, totalBytes };
    }
    const all = (await idbRequest<StoredAudioRecord[]>('audioBlobs', 'readonly', (s) => s.getAll())) ?? [];
    let totalBytes = 0;
    for (const rec of all) totalBytes += rec.sizeBytes || rec.blob?.size || 0;
    return { count: all.length, totalBytes };
  } catch {
    return { count: memoryAudio.size, totalBytes: 0 };
  }
}

export async function coverGet(coverId: string): Promise<StoredCoverRecord | null> {
  try {
    const db = await openDb();
    if (!db) return memoryCovers.get(coverId) ?? null;
    const result = await idbRequest<StoredCoverRecord>('covers', 'readonly', (s) => s.get(coverId));
    return result ?? null;
  } catch {
    return memoryCovers.get(coverId) ?? null;
  }
}

export async function coverPut(record: StoredCoverRecord): Promise<void> {
  memoryCovers.set(record.coverId, record);
  try {
    await idbRequest('covers', 'readwrite', (s) => s.put(record));
  } catch {
    // ignore
  }
}

export async function lyricsGet(key: string): Promise<StoredLyricsRecord | null> {
  try {
    const db = await openDb();
    if (!db) return memoryLyrics.get(key) ?? null;
    const result = await idbRequest<StoredLyricsRecord>('lyrics', 'readonly', (s) => s.get(key));
    return result ?? null;
  } catch {
    return memoryLyrics.get(key) ?? null;
  }
}

export async function lyricsPut(record: StoredLyricsRecord): Promise<void> {
  memoryLyrics.set(record.key, record);
  try {
    await idbRequest('lyrics', 'readwrite', (s) => s.put(record));
  } catch {
    // ignore
  }
}

export async function estimateFreeBytes(): Promise<number | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null;
  try {
    const est = await navigator.storage.estimate();
    if (typeof est.quota === 'number' && typeof est.usage === 'number') {
      return Math.max(0, est.quota - est.usage);
    }
    return null;
  } catch {
    return null;
  }
}

export function resetMemoryStoresForTests(): void {
  memoryKv.clear();
  memoryAudio.clear();
  memoryCovers.clear();
  memoryLyrics.clear();
}
