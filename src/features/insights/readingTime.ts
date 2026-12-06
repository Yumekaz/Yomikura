import { useSyncExternalStore } from "react";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { openDeviceDatabase } from "../../api/suwayomi/deviceDatabase";

const preference = "yomikura-local-reading-time-v1";
const store = "totals";
let database: Promise<IDBDatabase> | undefined;
export const READING_TIME_CHANGED = "yomikura-reading-time-changed";
export const READING_IDLE_MS = 5 * 60_000;
export const READING_HEARTBEAT_MS = 5_000;

function openTotals() {
  if (!database) {
    database = openDeviceDatabase("yomikura-reading-time", 1, (db) => db.createObjectStore(store))
      .catch((error) => { database = undefined; throw error; });
  }
  return database;
}

export function readingTimeEnabled() {
  try { return localStorage.getItem(preference) === "on"; }
  catch { return false; }
}
export function setReadingTimeEnabled(enabled: boolean) {
  localStorage.setItem(preference, enabled ? "on" : "off");
  window.dispatchEvent(new Event(preference));
}
function subscribe(listener: () => void) {
  const changed = (event: StorageEvent) => { if (event.key === preference || event.key === null) listener(); };
  window.addEventListener("storage", changed);
  window.addEventListener(preference, listener);
  return () => {
    window.removeEventListener("storage", changed);
    window.removeEventListener(preference, listener);
  };
}
export function useReadingTimeEnabled() {
  return useSyncExternalStore(subscribe, readingTimeEnabled);
}

export function readingTimeScope(backend: ProgressBackend | null) {
  return backend?.libraryId && !backend.isDemo ? JSON.stringify([backend.key, backend.libraryId]) : undefined;
}

type Total = { elapsed: number; through: number };

export async function readReadingTime(scope: string): Promise<number> {
  const db = await openTotals();
  return new Promise((resolve, reject) => {
    const request = db.transaction(store).objectStore(store).get(scope);
    request.onsuccess = () => resolve((request.result as Total | undefined)?.elapsed ?? 0);
    request.onerror = () => reject(request.error);
  });
}

export async function recordReadingTime(scope: string, start: number, end: number) {
  if (end <= start) return;
  const db = await openTotals();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(store, "readwrite");
    const totals = transaction.objectStore(store);
    const request = totals.get(scope);
    request.onsuccess = () => {
      const current: Total = request.result ?? { elapsed: 0, through: 0 };
      // A simultaneous focused window can report the same interval. Add only time
      // beyond the latest recorded endpoint, including writes from another tab.
      const elapsed = end - Math.max(start, current.through);
      if (elapsed > 0) totals.put({ elapsed: current.elapsed + elapsed, through: end }, scope);
    };
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
  window.dispatchEvent(new Event(READING_TIME_CHANGED));
}
