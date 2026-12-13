import { chapterSection, type PolicyChapter } from "../manga/chapterPolicy";

// The full list is required. A gap in a filtered reading sequence can be an
// existing chapter the reader chose to skip.
export function readerChapterGap(chapters: readonly PolicyChapter[], fromId: number, toId: number): number {
  const from = chapters.find((chapter) => Number(chapter.id) === fromId);
  const to = chapters.find((chapter) => Number(chapter.id) === toId);
  if (!from || !to || !Number.isSafeInteger(from.sourceOrder) || to.sourceOrder !== from.sourceOrder! + 1) return 0;
  const lower = from.chapterNumber, upper = to.chapterNumber;
  if (!Number.isSafeInteger(lower) || !Number.isSafeInteger(upper) || lower < 1 || upper - lower <= 1) return 0;
  const section = chapterSection(from.name);
  const special = /\b(?:special|extra|bonus|omake|interlude|prologue|epilogue)\b/i;
  if (section !== chapterSection(to.name) || (from.scanlator?.trim() ?? "") !== (to.scanlator?.trim() ?? "") ||
      special.test(from.name ?? "") || special.test(to.name ?? "")) return 0;
  for (const entry of chapters) {
    if (entry === from || entry === to) continue;
    if (entry.sourceOrder === from.sourceOrder || entry.sourceOrder === to.sourceOrder) return 0;
    if (chapterSection(entry.name) === section && entry.chapterNumber >= lower && entry.chapterNumber <= upper) return 0;
  }
  return upper - lower - 1;
}
