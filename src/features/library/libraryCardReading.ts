import type { GetLibraryQuery } from "../../api/graphql/generated/graphql";
import type { ReadingHistoryEvent } from "../../api/suwayomi/offlineCache";
import { mergeReadingHistory } from "../history/historyModel";

type BookActivity = {
  id: string | number;
  title: string;
  lastReadChapter?: GetLibraryQuery["mangas"]["nodes"][number]["lastReadChapter"];
};

export interface LibraryCardReading {
  chapterId: number;
  isRead: boolean;
  position?: { page: number; total: number };
}

/** Project the last reading activity per title before checking whether that chapter is partial. */
export function libraryCardReading(
  books: readonly BookActivity[], history: readonly ReadingHistoryEvent[], mockMode: boolean,
): Map<number, LibraryCardReading> {
  const titles = new Map(books.map((book) => [Number(book.id), book.title]));
  const local = history.filter((event) => titles.get(event.mangaId) === event.mangaTitle);
  const remote = books.flatMap(({ id, title, lastReadChapter }) => {
    if (!lastReadChapter) return [];
    const manga = { id: Number(id), title };
    return [{ ...lastReadChapter, mangaId: manga.id, manga }];
  });
  const reading = new Map<number, LibraryCardReading>();
  for (const chapter of mergeReadingHistory(remote, local, mockMode)) {
    const chapterId = Number(chapter.id);
    if (!Number.isSafeInteger(chapterId) || chapterId <= 0) continue;
    const page = chapter.lastPageRead + 1;
    const total = chapter.pageCount ?? 0;
    // Zero is the server's initial page index. Match the chapter list's progress indicator.
    const partial = !chapter.isRead && Number.isSafeInteger(page) && Number.isSafeInteger(total) && page > 1 && page < total;
    reading.set(chapter.mangaId, { chapterId, isRead: chapter.isRead, position: partial ? { page, total } : undefined });
  }
  return reading;
}
