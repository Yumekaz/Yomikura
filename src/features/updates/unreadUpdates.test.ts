import { expect, it, vi } from "vitest";
import type { GetUpdatesQuery } from "../../api/graphql/generated/graphql";
import { countUnreadUpdates, recentUpdateCutoff, UNREAD_BADGE_LIMIT } from "./unreadUpdates";

const now = Date.UTC(2026, 10, 28, 12);
const since = recentUpdateCutoff(now);
const timestamp = (ms: number) => String(Math.floor(ms / 1000));
type Chapter = GetUpdatesQuery["chapters"]["nodes"][number];
function chapter(id: number, fetched = now, added = since, isRead = false): Chapter {
  return { id, name: `Chapter ${id}`, chapterNumber: id, isRead, lastPageRead: 0,
    pageCount: 10, isBookmarked: false, isDownloaded: false, uploadDate: null, fetchedAt: timestamp(fetched),
    scanlator: null, mangaId: 42, manga: { categories:{nodes:[]}, id: 42, inLibraryAt: timestamp(added), title: "Fixture", thumbnailUrl: null } };
}

it("counts recent unread library discoveries across all pages, deduplicating results", async () => {
  const GetUpdates = vi.fn()
    .mockResolvedValueOnce({ chapters: { nodes: [chapter(1), chapter(2, since, now), chapter(3, since - 2000)],
      pageInfo: { hasNextPage: true, endCursor: "next" } } })
    .mockResolvedValueOnce({ chapters: { nodes: [chapter(1), chapter(4), chapter(5, now, since, true)],
      pageInfo: { hasNextPage: false } } });
  expect(await countUnreadUpdates({ GetUpdates }, since, new AbortController().signal)).toBe(2);
  expect(GetUpdates.mock.calls[0][0].filter).toMatchObject({ inLibrary: { equalTo: true }, isRead: { equalTo: false } });
  expect(GetUpdates.mock.calls[1][0].after).toBe("next");
});

it("publishes no partial count when a continuation is invalid", async () => {
  const GetUpdates = vi.fn().mockResolvedValue({ chapters: { nodes: [chapter(1)],
    pageInfo: { hasNextPage: true, endCursor: "repeated" } } });
  await expect(countUnreadUpdates({ GetUpdates }, since, new AbortController().signal)).rejects.toThrow(/pagination/);
});

it("clears the count for an empty feed and caps a large feed", async () => {
  const GetUpdates = vi.fn()
    .mockResolvedValueOnce({ chapters: { nodes: [], pageInfo: { hasNextPage: false } } })
    .mockResolvedValueOnce({ chapters: { nodes: Array.from({ length: 100 }, (_, index) => chapter(index)),
      pageInfo: { hasNextPage: true, endCursor: "older" } } });
  const signal = new AbortController().signal;
  expect(await countUnreadUpdates({ GetUpdates }, since, signal)).toBe(0);
  expect(await countUnreadUpdates({ GetUpdates }, since, signal)).toBe(UNREAD_BADGE_LIMIT);
  expect(GetUpdates).toHaveBeenCalledTimes(2);
});
