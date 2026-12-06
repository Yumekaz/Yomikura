import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { validLibraryMarker } from "../../api/suwayomi/libraryIdentity";

type Edition = { id: number; sourceId: unknown; url: string };
type BookShortcut = { server: string; marker: string; id: number; source: string; url: string };
const storagePrefix = "yomikura-book-shortcut:";
const editionSource = (value: unknown) => typeof value === "string" || typeof value === "number" ? String(value) : "";

export const validBookShortcutToken = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{32}$/.test(value);

export function saveBookShortcut(backend: ProgressBackend, book: Edition) {
  const source = editionSource(book.sourceId);
  if (backend.isDemo || !validLibraryMarker(backend.libraryId) || !source || !book.url || !Number.isInteger(book.id) || book.id <= 0) {
    throw new Error("The book and its connected library need to be verified before creating a shortcut.");
  }
  const token = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const shortcut: BookShortcut = { server: backend.serverBaseUrl, marker: backend.libraryId, id: book.id, source, url: book.url };
  localStorage.setItem(storagePrefix + token, JSON.stringify(shortcut));
  return token;
}

export function readBookShortcut(token: string): BookShortcut | undefined {
  if (!validBookShortcutToken(token)) return;
  try {
    const value: Partial<BookShortcut> | null = JSON.parse(localStorage.getItem(storagePrefix + token) ?? "null");
    if (value && typeof value.server === "string" && validLibraryMarker(value.marker) &&
        typeof value.id === "number" && Number.isInteger(value.id) && value.id > 0 && value.id <= 2147483647 &&
        typeof value.source === "string" && value.source && typeof value.url === "string" && value.url) return value as BookShortcut;
  } catch { /* Another profile or unreadable device data makes this shortcut unavailable. */ }
}

export function discardBookShortcut(token: string) {
  localStorage.removeItem(storagePrefix + token);
}

export function shortcutLibraryMatches(shortcut: BookShortcut, backend: ProgressBackend | null) {
  return !!backend && !backend.isDemo && shortcut.server === backend.serverBaseUrl && shortcut.marker === backend.libraryId;
}

export function shortcutEditionMatches(shortcut: BookShortcut, book: Edition) {
  return !!book && shortcut.id === book.id && shortcut.source === editionSource(book.sourceId) && shortcut.url === book.url;
}
