import type { GetLibraryInsightsQuery, GetLibraryQuery } from "../../api/graphql/generated/graphql";
import { parseChapterTimestamp } from "../manga/chapterDate";
import { inCompletedCollection, inReadingCollection, libraryTraits } from "../library/libraryPreferences";
export type InsightBook = GetLibraryInsightsQuery["mangas"]["nodes"][number];
export type StatisticsBook = GetLibraryQuery["mangas"]["nodes"][number];
const DAY = 86400000;
export function libraryStatistics(books: StatisticsBook[]) {
  const labels = new Map<string, string>();
  const result = { books: books.length, unread: 0, unknownTracking: 0, started: 0, reading: 0, caughtUp: 0, completed: 0, chapters: 0, read: 0, downloaded: 0, tracked: 0, genres: new Map<string, number>() };
  for (const book of books) {
    const chapters = Math.max(0, book.chapters?.totalCount ?? 0), read = Math.max(0, chapters - Math.max(0, book.unreadCount));
    result.unread += chapters - read; result.chapters += chapters; result.read += read; result.downloaded += Math.max(0, book.downloadCount ?? 0);
    const traits = libraryTraits(book, 0, false);
    if (traits.started) result.started++;
    if (inReadingCollection(book)) result.reading++;
    if (inCompletedCollection(book)) {
      result.caughtUp++;
      if (chapters > 0 && traits.completed) result.completed++;
    }
    const tracks = book.trackRecords?.totalCount;
    if (!Number.isSafeInteger(tracks) || tracks < 0) result.unknownTracking++;
    else if (tracks > 0) result.tracked++;
    const genres = new Set<string>();
    for (const raw of book.genre ?? []) {
      const name = raw.trim(), key = name.normalize("NFKC").toLowerCase();
      if (!key || genres.has(key)) continue;
      genres.add(key);
      const label = labels.get(key) ?? name;
      labels.set(key, label);
      result.genres.set(label, (result.genres.get(label) ?? 0) + 1);
    }
  }
  return result;
}
// Encode the reader's local calendar date at UTC midnight. Calendar math and
// display then use the same day even where the local clock skips or repeats hours.
export function localCalendarDay(time: number) {
  const date = new Date(time);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}
export function releaseEstimate(chapters: { chapterNumber: number; uploadDate: unknown }[], now = Date.now()) {
  const numbers = new Map<number, number>();
  for (const chapter of chapters) {
    if (typeof chapter.uploadDate !== "string" && typeof chapter.uploadDate !== "number") continue;
    const time = parseChapterTimestamp(chapter.uploadDate);
    if (!time || time <= 0 || time > now || chapter.chapterNumber <= 0) continue;
    numbers.set(chapter.chapterNumber, Math.min(numbers.get(chapter.chapterNumber) ?? time, time));
  }
  const days = [...new Set([...numbers.values()].map(localCalendarDay))].sort((a, b) => b - a).slice(0, 10);
  if (days.length < 3) return null;
  const gaps = days.slice(1).map((day, index) => (days[index] - day) / DAY).sort((a, b) => a - b);
  const interval = gaps[Math.floor((gaps.length - 1) / 2)];
  if (interval < 1 || interval > 90 || gaps.filter((gap) => Math.abs(gap - interval) <= Math.max(1, interval * 0.4)).length / gaps.length < 0.7) return null;
  const date = days[0] + interval * DAY;
  return { date, interval, samples: days.length, overdue: date < localCalendarDay(now) };
}
export function calendarDays(year: number, month: number) {
  const leading = (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return Array.from({ length: Math.ceil((leading + count) / 7) * 7 }, (_, index) => index < leading || index >= leading + count ? null : Date.UTC(year, month, index - leading + 1));
}

export function shiftCalendarMonth(day: number, offset: number) {
  const date = new Date(day);
  const year = date.getUTCFullYear(), month = date.getUTCMonth() + offset;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return Date.UTC(year, month, Math.min(date.getUTCDate(), lastDay));
}

export function calendarKeyboardDay(day: number, key: string) {
  const weekday = (new Date(day).getUTCDay() + 6) % 7;
  switch (key) {
    case "ArrowLeft": return day - DAY;
    case "ArrowRight": return day + DAY;
    case "ArrowUp": return day - 7 * DAY;
    case "ArrowDown": return day + 7 * DAY;
    case "Home": return day - weekday * DAY;
    case "End": return day + (6 - weekday) * DAY;
    case "PageUp": return shiftCalendarMonth(day, -1);
    case "PageDown": return shiftCalendarMonth(day, 1);
    default: return undefined;
  }
}
