import { chapterSection, readingPolicy, selectChapters, type ChapterPolicy, type PolicyChapter } from "../manga/chapterPolicy";
export interface ReaderSequenceChoices { skipRead: boolean; skipFiltered: boolean; skipDuplicates: boolean }
export const DEFAULT_SEQUENCE_CHOICES: ReaderSequenceChoices = { skipRead: false, skipFiltered: true, skipDuplicates: false };

export function readerChapterOrder<T extends PolicyChapter>(chapters: T[], policy: ChapterPolicy, cachedIds: ReadonlySet<number>, skipDuplicates: boolean) {
  const fullPolicy = readingPolicy({ ...policy, filter: "all", scanlator: "all" });
  const editionIds = new Map<T["id"], T["id"]>();

  const sourceOrder = selectChapters(chapters, { ...fullPolicy, sort: "source" }, cachedIds);
  const positions = new Set(sourceOrder.map(ch => ch.sourceOrder));
  const reliable = positions.size === sourceOrder.length && sourceOrder.every(ch => Number.isSafeInteger(ch.sourceOrder));
  if (!reliable) return { ordered: selectChapters(chapters, fullPolicy, cachedIds), editionIds };
  const seenNumbers = new Set<number>();
  let repeatsAcrossRuns = false;
  let previousNumber: number | undefined;
  let previousVolume: string | undefined;
  let editionId: T["id"] | undefined;
  for (const chapter of sourceOrder) {
    const number = Number.isFinite(chapter.chapterNumber) && chapter.chapterNumber > 0 && !/\b(special|extra|bonus|omake|interlude|prologue|epilogue)\b/i.test(chapter.name?.trim() ?? "") ? chapter.chapterNumber : undefined;
    const volume = chapterSection(chapter.name);
    // Work from the full source sequence, so filtering cannot merge distant releases.
    if (editionId === undefined || number === undefined || number !== previousNumber || previousVolume && volume && previousVolume !== volume) {
      editionId = chapter.id;
      previousVolume = undefined;
      if (number !== undefined) {
        repeatsAcrossRuns ||= seenNumbers.has(number);
        seenNumbers.add(number);
      }
    }
    if (skipDuplicates || policy.preferred?.length) editionIds.set(chapter.id, editionId);
    previousNumber = number;
    previousVolume = volume ?? previousVolume;
  }

  // Number sorting alone interleaves seasons whose numbering starts over.
  const ordered = fullPolicy.sort === "source" || fullPolicy.sort === "number" && repeatsAcrossRuns
    ? sourceOrder
    : selectChapters(chapters, fullPolicy, cachedIds);
  return { ordered, editionIds };
}

export function selectReaderSequence<T extends PolicyChapter>(chapters: T[], policy: ChapterPolicy, cachedIds: ReadonlySet<number>, anchorId: number, choices: ReaderSequenceChoices, order = readerChapterOrder(chapters, policy, cachedIds, choices.skipDuplicates)) {
  const eligibleIds = new Set(selectChapters(chapters, readingPolicy(choices.skipFiltered ? policy : { ...policy, filter: "all", scanlator: "all" }), cachedIds, anchorId)
    .filter((chapter) => Number(chapter.id) === anchorId || !choices.skipRead || chapter.isRead !== true).map((chapter) => chapter.id));
  const eligible = order.ordered.filter((chapter) => eligibleIds.has(chapter.id));
  if (!order.editionIds.size) return eligible;

  const anchor = chapters.find((chapter) => Number(chapter.id) === anchorId);
  const preferences = policy.preferred ?? [];
  const rank = (item: T) => {
    if (preferences.length && !item.isRead && ((item.lastPageRead ?? 0) > 0 || item.hasPosition)) return -1;
    const index = preferences.indexOf(item.scanlator ?? "");
    if (index >= 0) return index;
    return preferences.length + (item.scanlator === anchor?.scanlator ? 0 : 1);
  };
  const editions = new Map<T["id"], T>();
  for (const chapter of eligible) {
    const key = order.editionIds.get(chapter.id) ?? chapter.id;
    const chosen = editions.get(key);
    if (!chosen || Number(chapter.id) === anchorId || (
      Number(chosen.id) !== anchorId && rank(chapter) < rank(chosen)
    )) editions.set(key, chapter);
  }
  return eligible.filter(item => editions.get(order.editionIds.get(item.id) ?? item.id) === item);
}

// Shared forward order for both book-level entry points. Explicit progress wins.
export function bookSequence<T extends PolicyChapter>(chapters: T[], policy: ChapterPolicy, cached: ReadonlySet<number>, anchorId = NaN) {
  const eligible = Number.isNaN(anchorId) ? [] : selectChapters(chapters, readingPolicy(policy), cached);
  const anchor = eligible.some(c => Number(c.id) === anchorId) ? anchorId : NaN;
  return selectReaderSequence(chapters, policy, cached, anchor, DEFAULT_SEQUENCE_CHOICES);
}
