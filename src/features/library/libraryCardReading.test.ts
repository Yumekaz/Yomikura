import { expect, it } from "vitest";
import type { ReadingHistoryEvent } from "../../api/suwayomi/offlineCache";
import { libraryCardReading } from "./libraryCardReading";

const timestamp = 1_700_000_000_000;
const title = { id: 1, title: "A quiet train" };
const chapter = { id: 9, name: "Arrivals", chapterNumber: 2, lastReadAt: String(timestamp), lastPageRead: 3, pageCount: 10, isRead: false };
const recent: ReadingHistoryEvent = {
  historyKey: "newer-chapter", serverBaseUrl: "http://localhost:4567", chapterId: 10,
  chapterName: "Departures", chapterNumber: 3, mangaId: 1, mangaTitle: title.title,
  lastPageRead: 1, pageCount: 4, isRead: false, readAt: timestamp + 1000,
};

it("uses the observed chapter's page count with one-based displayed pages", () => {
  expect(libraryCardReading([{ ...title, lastReadChapter: chapter }], [], false).get(1))
    .toEqual({ chapterId: 9, isRead: false, position: { page: 4, total: 10 } });
});

it("offers no progress bar at the initial or final page, for completed chapters, or without a known page count", () => {
  for (const changes of [{ lastPageRead: 0 }, { lastPageRead: 9 }, { isRead: true }, { pageCount: 0 }]) {
    expect(libraryCardReading([{ ...title, lastReadChapter: { ...chapter, ...changes } }], [], false).get(1))
      .toMatchObject({ chapterId: 9, position: undefined });
  }
  expect(libraryCardReading([{ ...title, lastReadChapter: { ...chapter, lastReadAt: "0", lastPageRead: 0 } }], [], false).size).toBe(0);
});

it("uses newer local reading, including for libraries with older saved metadata", () => {
  for (const book of [title, { ...title, lastReadChapter: chapter }]) {
    expect(libraryCardReading([book], [recent], false).get(1))
      .toEqual({ chapterId: 10, isRead: false, position: { page: 2, total: 4 } });
  }
});

it("ignores activity from another title or older chapter, and does not fall back from a finished latest chapter", () => {
  const books = [{ ...title, lastReadChapter: chapter }];
  expect(libraryCardReading(books, [{ ...recent, mangaTitle: "Other title" }], false).get(1)?.chapterId).toBe(9);
  expect(libraryCardReading(books, [{ ...recent, readAt: timestamp - 1000 }], false).get(1)?.chapterId).toBe(9);
  expect(libraryCardReading(books, [{ ...recent, isRead: true }], false).get(1))
    .toEqual({ chapterId: 10, isRead: true, position: undefined });
});
