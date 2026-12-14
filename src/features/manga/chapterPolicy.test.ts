import { expect, it } from "vitest";
import { bookPolicy, countPossibleMissingChapters, DEFAULT_CHAPTER_POLICY, readingPolicy, resumeChapter, selectChapters } from "./chapterPolicy";
const chapters = [
  { id: 1, chapterNumber: 1, sourceOrder: 1, isRead: true, isBookmarked: false, scanlator: "A" },
  { id: 2, chapterNumber: 2, sourceOrder: 2, isRead: false, isBookmarked: true, scanlator: "B" },
  { id: 3, chapterNumber: 2, sourceOrder: 3, isRead: false, isBookmarked: true, scanlator: "A" },
  { id: 4, chapterNumber: -1, sourceOrder: 4, isRead: false, isBookmarked: false, scanlator: "A" },
];
it("orders equal numbers deterministically and retains unknown specials at the end", () => {
  expect(selectChapters(chapters, DEFAULT_CHAPTER_POLICY, new Set()).map((chapter) => chapter.id)).toEqual([1, 2, 3, 4]);
  expect(selectChapters(chapters, { ...DEFAULT_CHAPTER_POLICY, descending: true }, new Set()).map((chapter) => chapter.id)).toEqual([3, 2, 1, 4]);
});
it("shares scanlator and unread selection while keeping a manually opened anchor navigable", () => {
  const policy = { ...DEFAULT_CHAPTER_POLICY, filter: "unread" as const, scanlator: "A" };
  expect(selectChapters(chapters, policy, new Set()).map((chapter) => chapter.id)).toEqual([3, 4]);
  expect(selectChapters(chapters, policy, new Set(), 1).map((chapter) => chapter.id)).toEqual([1, 3, 4]);
});
it("uses either local or server downloads without inventing backend flags", () => {
  expect(selectChapters(chapters, { ...DEFAULT_CHAPTER_POLICY, filter: "downloaded" }, new Set([3])).map((chapter) => chapter.id)).toEqual([3]);
  expect(selectChapters(chapters, { ...DEFAULT_CHAPTER_POLICY, filter: "bookmarked" }, new Set()).map((chapter) => chapter.id)).toEqual([2, 3]);
});
it("resumes chapter 51 after 50 completed chapters in either display direction", () => {
  const hundred = Array.from({ length: 100 }, (_, index) => ({ id: index + 1, chapterNumber: index + 1, isRead: index < 50 }));
  for (const descending of [false, true]) expect(resumeChapter(hundred, { ...DEFAULT_CHAPTER_POLICY, descending }, new Set())?.id).toBe(51);
});
it("continues an unfinished chapter and respects an explicit mark-unread", () => {
  const entries = [{ id: 50, chapterNumber: 50, isRead: false, lastPageRead: 7 }, { id: 51, chapterNumber: 51, isRead: false }];
  expect(resumeChapter(entries, { ...DEFAULT_CHAPTER_POLICY, descending: true }, new Set())?.id).toBe(50);
});
it("keeps scanlator and availability filters while separating list direction from reading direction", () => {
  const policy = { ...DEFAULT_CHAPTER_POLICY, descending: true, scanlator: "A" };
  expect(resumeChapter(chapters, policy, new Set())?.id).toBe(3);
  expect(selectChapters(chapters, readingPolicy(policy), new Set()).map((chapter) => chapter.id)).toEqual([1, 3, 4]);
  expect(resumeChapter(chapters.map((chapter) => ({ ...chapter, isRead: true })), policy, new Set())).toBeUndefined();
});

it.each([
  [[1, 2.1, 2.5, 3], 0],
  [[1, 2.5, 4], 1],
  [[1, -1, 5], 0],
  [[10, 11, 1, 2.1, 2.9, 4], 1],
  [[1, 4, 2, 3], 0],
] as const)("counts only supported whole-number gaps in %j", (numbers, count) => {
  const rows = numbers.map((chapterNumber, sourceOrder) => ({ chapterNumber, sourceOrder }));
  expect(countPossibleMissingChapters(rows.reverse())).toBe(count);
});

it("does not count gaps across a named section, a special, or ambiguous source order", () => {
  const rows = [
    { sourceOrder: 0, chapterNumber: 1, name: "Season 1 Chapter 1" },
    { sourceOrder: 1, chapterNumber: 5, name: "Season 2 Chapter 5" },
    { sourceOrder: 2, chapterNumber: 6, name: "Bonus chapter" },
    { sourceOrder: 3, chapterNumber: 8, name: "Season 2 Chapter 8" },
    { sourceOrder: 4, chapterNumber: 9, name: "Season 2 Chapter 9" },
  ];
  expect(countPossibleMissingChapters(rows)).toBe(0);
  expect(countPossibleMissingChapters([{ chapterNumber: 1, sourceOrder: 0 }, { chapterNumber: 3, sourceOrder: 0 }])).toBe(0);
  expect(countPossibleMissingChapters([{ chapterNumber: 1 }, { chapterNumber: 3 }])).toBe(0);
});

it("never inherits scanlator priority across an unverified or replaced library", () => {
  const base = { key: "live", serverBaseUrl: "https://example.org", isDemo: false };
  const value = { ...DEFAULT_CHAPTER_POLICY, preferred: ["A"], descending: true };
  const policies = { '["live","42","first"]': value, '["live","42"]': value };
  expect(bookPolicy(policies, { ...base, libraryId: "first" }, 42).preferred).toEqual(["A"]);
  expect(bookPolicy(policies, { ...base, libraryId: "second" }, 42).preferred).toBeUndefined();
  expect(bookPolicy(policies, base, 42).preferred).toBeUndefined();
  expect(bookPolicy(policies, base, 42).descending).toBe(true);
});
