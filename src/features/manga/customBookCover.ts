import {
  CUSTOM_COVER_CHANGED, CUSTOM_COVER_PREFIX, customCoverStorageKey, metadataScope, openLibraryMetadata, readCover,
} from "../../api/suwayomi/libraryMetadata";
import { libraryFetch } from "../../api/suwayomi/desktopAuth";
import { validatePageBlob } from "../../api/suwayomi/validatePageBlob";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { progressBackend } from "../../api/suwayomi/backendIdentity";
import { downloadExport, nativeExport, safeExportName } from "../reader/readerExport";

const MAX_COVER_BYTES = 2 * 1024 * 1024;
const MAX_LIBRARY_COVER_BYTES = 128 * 1024 * 1024;
const MAX_EXPORTED_COVER_BYTES = 16 * 1024 * 1024;
export const COVER_FILE_TYPES = "image/jpeg,image/png,image/webp,image/gif,image/avif";

function assertCoverScope(scope: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const settings = useSettingsStore.getState();
  if (settings.mockMode || metadataScope(settings.serverBaseUrl) !== scope) {
    throw new Error("The selected library changed. Open this book again.");
  }
}

async function rasterCover(value: Blob, maxSize: number, signal: AbortSignal) {
  if (!value.size || value.size > maxSize) {
    throw new Error(`Choose an image up to ${maxSize / 1024 / 1024} MB.`);
  }
  const bytes = new Uint8Array(await value.slice(0, 16).arrayBuffer());
  const text = new TextDecoder("latin1").decode(bytes);
  const extension = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? "jpg"
    : bytes[0] === 0x89 && text.slice(1, 4) === "PNG" ? "png"
    : text.startsWith("RIFF") && text.slice(8, 12) === "WEBP" ? "webp"
    : /^GIF8[79]a/.test(text) ? "gif"
    : text.slice(4, 8) === "ftyp" && /^avi[fs]/.test(text.slice(8, 12)) ? "avif"
    : undefined;
  if (!extension) throw new Error("Choose a JPEG, PNG, WebP, GIF, or AVIF image.");
  const blob = new Blob([value], { type: `image/${extension === "jpg" ? "jpeg" : extension}` });
  try {
    await validatePageBlob(blob, signal);
  } catch {
    signal.throwIfAborted();
    throw new Error("This cover image could not be decoded.");
  }
  return { blob, extension };
}

export async function changeCustomCover(scope: string, book: number, image: File | undefined, signal: AbortSignal) {
  assertCoverScope(scope, signal);
  const blob = image ? (await rasterCover(image, MAX_COVER_BYTES, signal)).blob : undefined;
  const key = JSON.stringify([scope, customCoverStorageKey(book)]);
  const db = await openLibraryMetadata();
  try {
    assertCoverScope(scope, signal);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("covers", "readwrite");
      const store = tx.objectStore("covers");
      let storageFull = false;
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(storageFull
        ? new Error("Custom covers use 128 MB in this library. Reset a cover to make room.")
        : tx.error ?? new Error("The custom cover could not be saved on this device."));
      if (!blob) {
        store.delete(key);
        return;
      }
      const prefix = JSON.stringify([scope, CUSTOM_COVER_PREFIX]).slice(0, -2);
      const records = store.openCursor(IDBKeyRange.bound(prefix, prefix + "\uffff"));
      let total = blob.size;
      records.onsuccess = () => {
        const cursor = records.result;
        if (!cursor) {
          store.put({ key, value: blob, savedAt: Date.now() });
          return;
        }
        if (cursor.key !== key && cursor.value.value instanceof Blob) total += cursor.value.value.size;
        if (total > MAX_LIBRARY_COVER_BYTES) {
          storageFull = true;
          tx.abort();
        } else {
          cursor.continue();
        }
      };
    });
  } finally { db.close(); }
  window.dispatchEvent(new CustomEvent(CUSTOM_COVER_CHANGED, { detail: { scope, book } }));
}

export async function exportBookCover(scope: string, title: string, source: string | undefined, image: Blob | undefined, signal: AbortSignal) {
  assertCoverScope(scope, signal);
  const { serverBaseUrl, connectionStatus } = useSettingsStore.getState();
  const backend = progressBackend(serverBaseUrl);
  if (!image && source) {
    if (connectionStatus === "connected") {
      try {
        const url = new URL(source, window.location.href);
        if (!/^https?:$/.test(url.protocol)) throw new Error("The cover address is unavailable.");
        const response = await libraryFetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]) });
        if (response.ok) image = await response.blob();
      } catch { signal.throwIfAborted(); }
    }
    image ??= await readCover(scope, source);
  }
  if (!image) throw new Error("The cover image is unavailable. Reconnect to save it.");
  const { blob, extension } = await rasterCover(image, MAX_EXPORTED_COVER_BYTES, signal);
  assertCoverScope(scope, signal);
  const filename = `${safeExportName(title)} - Cover.${extension}`;
  if (isTauri()) return nativeExport(blob, filename, null, false, backend, signal);
  downloadExport(blob, filename);
  return true;
}
