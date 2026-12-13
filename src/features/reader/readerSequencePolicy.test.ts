import { expect, it } from "vitest";
import { DEFAULT_CHAPTER_POLICY } from "../manga/chapterPolicy";
import { bookSequence, DEFAULT_SEQUENCE_CHOICES, selectReaderSequence } from "./readerSequencePolicy";
const chapters = [
  { id: 1, chapterNumber: 1, sourceOrder: 1, scanlator: "A", isRead: true },
  { id: 2, chapterNumber: 1, sourceOrder: 2, scanlator: "B", isRead: false },
  { id: 3, chapterNumber: 2, sourceOrder: 3, scanlator: "A", isRead: false },
  { id: 4, chapterNumber: 2, sourceOrder: 4, scanlator: "B", isRead: false },
  { id: 5, chapterNumber: -1, sourceOrder: 5, scanlator: "A", isRead: false },
  { id: 6, chapterNumber: -1, sourceOrder: 6, scanlator: "A", isRead: false },
];
it("separates skip-read from list filters and preserves an explicitly opened anchor", () => {
  const policy = { ...DEFAULT_CHAPTER_POLICY, scanlator: "A", descending: true };
  const select = (choices: typeof DEFAULT_SEQUENCE_CHOICES) => selectReaderSequence(chapters, policy, new Set(), 1, choices).map((chapter) => chapter.id);
  expect(select(DEFAULT_SEQUENCE_CHOICES)).toEqual([1, 3, 5, 6]);
  expect(select({ ...DEFAULT_SEQUENCE_CHOICES, skipFiltered: false })).toEqual([1, 2, 3, 4, 5, 6]);
  expect(selectReaderSequence(chapters, DEFAULT_CHAPTER_POLICY, new Set(), 3, { ...DEFAULT_SEQUENCE_CHOICES, skipRead: true }).map((chapter) => chapter.id)).toEqual([2, 3, 4, 5, 6]);
});
it("keeps the anchor edition and prefers its scanlator for duplicate chapter numbers", () => {
  const selected = selectReaderSequence(chapters, DEFAULT_CHAPTER_POLICY, new Set(), 2, { ...DEFAULT_SEQUENCE_CHOICES, skipDuplicates: true });
  expect(selected.map((chapter) => chapter.id)).toEqual([2, 4, 5, 6]);
});
it("does not remove an opened chapter hidden by both filters and read status", () => {
  const selected = selectReaderSequence(chapters, { ...DEFAULT_CHAPTER_POLICY, scanlator: "B", filter: "bookmarked" }, new Set(), 1, { ...DEFAULT_SEQUENCE_CHOICES, skipRead: true });
  expect(selected.map((chapter) => chapter.id)).toEqual([1]);
});

it("keeps later seasons in source order when chapter numbers restart", () => {
  const seasons = [1, 2, 1, 1, 2].map((chapterNumber, index) => ({
    id: index + 1, sourceOrder: index + 1, chapterNumber, scanlator: index === 2 ? "B" : "A",
  }));
  const choices = { ...DEFAULT_SEQUENCE_CHOICES, skipDuplicates: true };
  for (const sort of ["source", "number"] as const) {
    const selected = selectReaderSequence([...seasons].reverse(), { ...DEFAULT_CHAPTER_POLICY, sort }, new Set(), 4, choices);
    expect(selected.map((chapter) => chapter.id)).toEqual([1, 2, 4, 5]);
  }
});

it("does not join separate chapter runs when a chapter between them is filtered out", () => {
  const seasons = [
    { id: 1, sourceOrder: 1, chapterNumber: 1, isBookmarked: true },
    { id: 2, sourceOrder: 2, chapterNumber: 2, isBookmarked: false },
    { id: 3, sourceOrder: 3, chapterNumber: 1, isBookmarked: true },
  ];
  const selected = selectReaderSequence(seasons, { ...DEFAULT_CHAPTER_POLICY, sort: "source", filter: "bookmarked" }, new Set(), 3, { ...DEFAULT_SEQUENCE_CHOICES, skipDuplicates: true });
  expect(selected.map((chapter) => chapter.id)).toEqual([1, 3]);
});

it("preserves adjacent repeated chapter numbers when their volume labels differ", () => {
  const volumes = [
    { id: 1, sourceOrder: 1, chapterNumber: 1, name: "Vol. 1 Chapter 1", scanlator: "B" },
    { id: 2, sourceOrder: 2, chapterNumber: 1, name: "Volume 01 Chapter 1", scanlator: "A" },
    { id: 3, sourceOrder: 3, chapterNumber: 1, name: "Volume 2 Chapter 1", scanlator: "A" },
  ];
  const selected = selectReaderSequence(volumes, DEFAULT_CHAPTER_POLICY, new Set(), 3, { ...DEFAULT_SEQUENCE_CHOICES, skipDuplicates: true });
  expect(selected.map((chapter) => chapter.id)).toEqual([2, 3]);
});

const ranked = { ...DEFAULT_CHAPTER_POLICY, preferred: ["B", "A"] };
it("keeps manual and in-progress editions ahead of ranked alternatives", () => {
  const items = chapters.map(c => ({ ...c, lastPageRead: c.id === 3 ? 4 : 0 }));
  expect(bookSequence(items, ranked, new Set()).map(c => c.id)).toEqual([2,3,5,6]);
  expect(bookSequence(chapters, ranked, new Set(), 1).map(c => c.id)).toEqual([1,4,5,6]);
  expect(bookSequence(chapters, {...ranked,filter:"downloaded"},new Set([3]),4).map(c=>c.id)).toEqual([3]);
});
it("keeps chronology of the chosen release rather than the first alternative", () => {
  const items = [1,2,1].map((n,i)=>({id:i+1,chapterNumber:n,sourceOrder:[1,3,2][i],scanlator:["A",null,"B"][i],uploadDate:1000+i}));
  expect(bookSequence(items,{...ranked,sort:"date"},new Set()).map(c=>c.id)).toEqual([2,3]);
});
it("does not collapse extras, uncertain positions or interleave restarted seasons", () => {
  const items = [1,2,1,1,2].map((n,i)=>({id:i+1,sourceOrder:i,chapterNumber:n,name:i===3?"Chapter 1 — Extra":"Chapter "+n}));
  expect(bookSequence(items,ranked,new Set()).map(c=>c.id)).toEqual([1,2,3,4,5]);
  expect(bookSequence(items.map(c=>({...c,sourceOrder:0})),ranked,new Set())).toHaveLength(5);
  expect(bookSequence(items,DEFAULT_CHAPTER_POLICY,new Set()).map(c=>c.id)).toEqual([1,2,3,4,5]);
});

it("keeps the first-page artwork anchor on an unfinished release", () => {
  const items = chapters.map(c => ({ ...c, lastPageRead: 0, hasPosition: c.id === 3 }));
  expect(bookSequence(items, ranked, new Set()).map(c => c.id)).toEqual([2,3,5,6]);
});
