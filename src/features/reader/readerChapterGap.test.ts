import { describe, expect, it } from "vitest";
import type { PolicyChapter } from "../manga/chapterPolicy";
import { readerChapterGap } from "./readerChapterGap";

const from = { id: 1, chapterNumber: 8, sourceOrder: 21, name: "Chapter 8", scanlator: "A" };
const to = { id: 2, chapterNumber: 11, sourceOrder: 22, name: "Chapter 11", scanlator: "A" };

describe("reader chapter gaps", () => {
  it("counts forward gaps between confirmed source neighbors regardless of UI sort", () => {
    expect(readerChapterGap([to, from], 1, 2)).toBe(2);
    expect(readerChapterGap([to, from], 2, 1)).toBe(0);
  });

  it.each<Partial<PolicyChapter>>([
    { chapterNumber: 9 },
    { chapterNumber: 11.5 },
    { sourceOrder: undefined },
    { sourceOrder: 23 },
    { name: "Season 2 Chapter 11" },
    { name: "Chapter 11 Special" },
    { scanlator: "B" },
  ])("leaves uncertain boundaries alone (%j)", (difference) => {
    expect(readerChapterGap([from, { ...to, ...difference }], 1, 2)).toBe(0);
  });

  it("does not warn when the unfiltered list already contains a release inside the interval", () => {
    for (const chapterNumber of [8, 9, 9.5, 11]) {
      expect(readerChapterGap([from, to, { id: 3, chapterNumber, sourceOrder: 24 }], 1, 2)).toBe(0);
    }
  });
});
