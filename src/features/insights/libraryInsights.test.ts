import { describe, expect, it } from "vitest";
import { calendarDays, libraryStatistics, releaseEstimate, type StatisticsBook } from "./libraryInsights";
import { MangaStatus } from "../../api/graphql/generated/graphql";
const now = new Date(2026, 9, 29, 12).getTime();
const sample = (days: number[]) => days.map((day, i) => ({ chapterNumber: i + 1, uploadDate: String(new Date(2026, 9, day, 12).getTime()) }));
describe("release estimates", () => {
  it("uses distinct release days and labels overdue patterns without inventing a new date", () => {
    const estimate = releaseEstimate(sample([4, 11, 18, 25]), now)!; expect(estimate.interval).toBe(7); expect(estimate.date).toBe(Date.UTC(2026, 10, 1)); expect(estimate.overdue).toBe(false);
    expect(releaseEstimate(sample([1, 8, 15]), now)?.overdue).toBe(true);
  });
  it("ignores duplicate scanlations, future dates and unknown numbering", () => {
    const chapters = sample([4, 11, 18, 25]); expect(releaseEstimate([...chapters, ...chapters, { chapterNumber: 5, uploadDate: String(now + 86400000) }, { chapterNumber: -1, uploadDate: "0" }], now)).toEqual(releaseEstimate(chapters, now));
  });
  it("does not guess for sparse or inconsistent samples", () => {
    expect(releaseEstimate(sample([4, 25]), now)).toBeNull(); expect(releaseEstimate(sample([1, 2, 10, 28]), now)).toBeNull();
  });
  it("places leap-day and month boundaries in complete Monday-first weeks", () => {
    const dates = calendarDays(2028, 1); expect(dates.filter((value) => value !== null)).toHaveLength(29); expect(dates.length % 7).toBe(0); expect(dates[0]).toBeNull();
  });
});
it("counts completed publications only when caught up and deduplicates genres", () => {
  const book = { id: 1, lastReadChapter: { id: 10 }, chapters: { totalCount: 50 }, unreadCount: 0, status: "COMPLETED", downloadCount: 4, trackRecords: { totalCount: 2 }, genre: ["Fantasy", "Fantasy"] } as StatisticsBook;
  const stats = libraryStatistics([book, { ...book, id: 2, unreadCount: 25, status: MangaStatus.Ongoing, downloadCount: 0, trackRecords: { totalCount: 0 } }]);
  expect(stats).toMatchObject({ books: 2, started: 2, reading: 1, caughtUp: 1, completed: 1, chapters: 100, read: 75, downloaded: 4, tracked: 1 }); expect(stats.genres.get("Fantasy")).toBe(2);
});

it("counts unread chapters, normalizes overlapping genre labels and marks absent tracker data", () => {
  const books = [{id: 1, chapters: {totalCount: 8}, unreadCount: 3, genre: [" Adventure ", "Ａdventure"]},
    {id: 2, chapters: {totalCount: 4}, unreadCount: 4, genre: ["adventure"], trackRecords: {totalCount:0}}] as StatisticsBook[];
  const stats = libraryStatistics(books);
  expect(stats).toMatchObject({read: 5, unread: 7, tracked: 0, unknownTracking: 1});
  expect([...stats.genres]).toEqual([["Adventure", 2]]);
});

it("rolls an established weekly estimate into the next local year",()=>{
  const dates=[16,23,30].map((day,index)=>({chapterNumber:index+1,uploadDate:new Date(2026,11,day,14).getTime()}));
  const estimate=releaseEstimate(dates,new Date(2026,11,31).getTime());
  expect(estimate?.date).toBe(Date.UTC(2027,0,6));
});
