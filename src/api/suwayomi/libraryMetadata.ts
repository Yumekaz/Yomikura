import { rememberedLibrary } from "./librarySession";
import { normalizeCacheServerUrl } from "./offlineCache";
import { pendingLibraryRestore } from "./restoreIdentity";
import { openDeviceDatabase } from "./deviceDatabase";
import { assertDeviceDataAddress } from "./managedLibraryLocations";

// Metadata is independent of downloaded page bytes. A listing never grants
// permission to open an unsaved chapter, replay a mutation or trust another DB.
const DB = "yomikura-library-metadata-v1";
export const CUSTOM_COVER_CHANGED = "yomikura-custom-cover-changed";
export const CUSTOM_COVER_PREFIX = "custom-cover:";
export const customCoverStorageKey = (book: number) => CUSTOM_COVER_PREFIX + book;
const offlineValues = new WeakSet<object>();
export function markMetadataSnapshot<T extends object>(value: T): T { offlineValues.add(value); return value; }
export function isMetadataSnapshot(value: unknown) { return !!value && typeof value === "object" && offlineValues.has(value); }
export function metadataScope(server: string, marker = rememberedLibrary(server)?.marker) {
  return marker && !pendingLibraryRestore(server) ? JSON.stringify([normalizeCacheServerUrl(server), marker]) : undefined;
}
export function openLibraryMetadata() {
  return openDeviceDatabase(DB, 1, (db) => {
    db.createObjectStore("snapshots", { keyPath: "key" });
    db.createObjectStore("covers", { keyPath: "key" });
  });
}
async function read<T>(store: string, key: string): Promise<{ value: T; savedAt?: number } | undefined> {
  const db = await openLibraryMetadata();
  try { return await new Promise<{ value: T; savedAt?: number } | undefined>((resolve, reject) => {
    const request = db.transaction(store).objectStore(store).get(key);
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
  }); } finally { db.close(); }
}
async function write(store: string, scope: string, suffix: string, value: unknown) {
  const [server, marker] = JSON.parse(scope) as [string, string];
  const key = JSON.stringify([scope, suffix]);
  const db = await openLibraryMetadata();
  try { await new Promise<void>((resolve, reject) => {
    assertDeviceDataAddress(server, marker);
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).put({ key, value, savedAt: Date.now() });
    tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
  }); } finally { db.close(); }
}
export async function readMetadata<T>(scope: string | undefined, key: string) {
  if (!scope || typeof indexedDB === "undefined") return undefined;
  return (await read<T>("snapshots", JSON.stringify([scope, key])))?.value;
}
export async function saveMetadata(scope: string | undefined, key: string, value: unknown) {
  if (scope && typeof indexedDB !== "undefined") await write("snapshots", scope, key, value);
}
export async function hasLibraryMetadata(server: string) {
  try { return !!await readMetadata(metadataScope(server), "library"); } catch { return false; }
}
export async function readCoverRecord(scope: string | undefined, url: string) {
  if (!scope || typeof indexedDB === "undefined") return undefined;
  try { return await read<Blob>("covers", JSON.stringify([scope, url])); } catch { return undefined; }
}
export async function readCover(scope: string | undefined, url: string) {
  return (await readCoverRecord(scope, url))?.value;
}
export async function saveCover(scope: string | undefined, url: string, blob: Blob) {
  if (!scope || typeof indexedDB === "undefined" || !blob.type.startsWith("image/") || blob.size > 2 * 1024 * 1024) return;
  try { await write("covers", scope, url, blob); } catch { /* Reading remains usable if storage is full. */ }
}

export async function moveManagedLibraryMetadata(from: string, to: string, marker: string) {
  const db = await openLibraryMetadata();
  const fromScope = JSON.stringify([from, marker]);
  const toScope = JSON.stringify([to, marker]);
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(["snapshots", "covers"], "readwrite");
      for (const name of ["snapshots", "covers"]) {
        const store = tx.objectStore(name);
        const entries = store.openKeyCursor();
        entries.onsuccess = () => {
          const cursor = entries.result;
          if (!cursor) return;
          let parts: unknown;
          try { parts = JSON.parse(String(cursor.key)); } catch { /* Unrecognized records stay in place. */ }
          if (!Array.isArray(parts) || parts[0] !== fromScope || typeof parts[1] !== "string") {
            cursor.continue();
            return;
          }
          const suffix = name === "covers" && parts[1].startsWith(`${from}/`)
            ? `${to}${parts[1].slice(from.length)}` : parts[1];
          const key = JSON.stringify([toScope, suffix]);
          const existing = store.getKey(key);
          existing.onsuccess = () => {
            if (existing.result !== undefined) {
              cursor.continue();
              return;
            }
            const source = store.get(cursor.key);
            source.onsuccess = () => {
              store.add({ ...source.result, key });
              store.delete(cursor.key);
              cursor.continue();
            };
          };
        };
      }
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error ?? new Error("The saved library metadata could not be moved."));
    });
  } finally {
    db.close();
  }
}

/** Network first while connected; only transport outages may use a snapshot. */
export async function metadataRead<T extends object>(scope: string | undefined, key: string, fetchValue: () => Promise<T>, options: { preferSaved?: boolean; signal?: AbortSignal | null } = {}): Promise<T> {
  options.signal?.throwIfAborted();
  const saved = async () => { try { const value = await readMetadata<T>(scope, key); return value && markMetadataSnapshot(value); } catch { return undefined; } };
  if (options.preferSaved) { const value = await saved(); options.signal?.throwIfAborted(); if (value) return value; }
  try {
    const value = await fetchValue();
    options.signal?.throwIfAborted();
    try { await saveMetadata(scope, key, value); } catch { /* Never replace a live result with a cache-write error. */ }
    options.signal?.throwIfAborted(); return value;
  } catch (error) {
    const status = (error as { response?: { status?: number } })?.response?.status;
    const outage = status !== undefined ? status >= 500 : error instanceof TypeError || /^(TimeoutError|NetworkError|AbortError)$/.test((error as Error)?.name);
    if (!options.signal?.aborted && outage) { const value = await saved(); options.signal?.throwIfAborted(); if (value) return value; }
    throw error;
  }
}
