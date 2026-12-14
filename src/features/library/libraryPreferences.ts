import { EMPTY_LIBRARY_FILTERS, type LibraryFilterName, type LibraryFilterSet } from "../../stores/experiencePreferences";
export interface LibraryTraits { downloaded: boolean; unread: boolean; started: boolean; bookmarked: boolean; completed: boolean }
export const inReadingCollection = (book: { lastReadChapter?: unknown; unreadCount: number }) => !!book.lastReadChapter && book.unreadCount > 0;
export const inCompletedCollection = (book: { unreadCount: number }) => book.unreadCount === 0;
export function libraryTraits(manga: { sourceId?: unknown; downloadCount?: number; unreadCount: number; chapters?: { totalCount: number }; lastReadChapter?: unknown; status?: string }, deviceCopies: number, bookmarked: boolean): LibraryTraits {
  return { downloaded: String(manga.sourceId) === "0" || (manga.downloadCount ?? 0) > 0 || deviceCopies > 0, unread: manga.unreadCount > 0,
    started: manga.chapters ? manga.chapters.totalCount > manga.unreadCount : !!manga.lastReadChapter,
    bookmarked, completed: manga.status === "COMPLETED" };
}
export function matchesLibraryPreferences(traits: LibraryTraits, filters: LibraryFilterSet): boolean {
  return (Object.keys(EMPTY_LIBRARY_FILTERS) as LibraryFilterName[]).every((key) => filters[key] === "any" || (filters[key] === "include" ? traits[key] : !traits[key]));
}
export function activeLibraryFilterCount(filters: LibraryFilterSet): number {
  return Object.values(filters).filter((choice) => choice !== "any").length;
}
export const LIBRARY_SORTS = ["title", "unread", "status", "last_read", "latest_update", "date_added", "total_chapters", "last_fetched", "shuffle"] as const;
export type LibrarySort = typeof LIBRARY_SORTS[number];
export function validLibrarySort(value: unknown): value is LibrarySort { return LIBRARY_SORTS.includes(value as LibrarySort); }
export function librarySortScope(backendKey: string, categoryId: string | number | null): string { return JSON.stringify([backendKey, categoryId === null ? "all" : String(categoryId)]); }
export interface SortableLibraryBook {
  id?: string | number; title: string; unreadCount: number; hasStartedReading: boolean;
  totalChapters?: number; lastReadAt?: number; latestUpdateAt?: number; addedAt?: number; fetchedAt?: number;
}
function sortValue(book: SortableLibraryBook, mode: LibrarySort, seed: number) {
  switch (mode) {
    case "unread": return book.unreadCount;
    case "total_chapters": return book.totalChapters;
    case "last_read": return book.lastReadAt || undefined;
    case "latest_update": return book.latestUpdateAt || undefined;
    case "last_fetched": return book.fetchedAt || undefined;
    case "date_added": return book.addedAt || undefined;
    case "status": return book.hasStartedReading ? book.unreadCount ? 0 : 1 : 2;
    case "shuffle": {
      const key = Number(book.id) ^ seed;
      const mixed = Math.imul(key ^ (key >>> 16), 0x45d9f3b);
      return Math.imul(mixed ^ (mixed >>> 16), 0x45d9f3b) >>> 0;
    }
  }
}
export function compareLibraryBooks(a: SortableLibraryBook, b: SortableLibraryBook, mode: LibrarySort, descending: boolean, seed = 0) {
  const direction = descending ? -1 : 1;
  const x = sortValue(a, mode, seed), y = sortValue(b, mode, seed);
  if (x !== y) return x == null ? 1 : y == null ? -1 : (x - y) * direction;
  return a.title.localeCompare(b.title) * (mode === "title" ? direction : 1) || String(a.id).localeCompare(String(b.id));
}
