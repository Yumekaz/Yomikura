import { expect, it, vi } from "vitest";
import { findHistoryBookIds, historyChapterFilter } from "./historySearch";

const page = (ids: number[], hasNextPage: boolean, endCursor?: string) => ({
  mangas: { nodes: ids.map((id) => ({ id })), pageInfo: { hasNextPage, endCursor: endCursor ?? null } },
});

it("collects title matches from multiple pages and asks for read chapters only", async () => {
  const query = vi.fn()
    .mockResolvedValueOnce(page([43, 44], true, "page-2"))
    .mockResolvedValueOnce(page([44, 45], false));
  const signal = new AbortController().signal;
  const matches = await findHistoryBookIds({ FindHistoryBookIds: query }, "old story", signal);
  expect(matches).toEqual({ ids: [43, 44, 45], capped: false });
  expect(query).toHaveBeenNthCalledWith(2, { title: "old story", first: 100, after: "page-2" }, undefined, signal);
  expect(historyChapterFilter("old story", matches.ids)).toEqual({
    lastReadAt: { greaterThan: "0" }, or: [{ name: { includesInsensitive: "old story" } }, { mangaId: { in: [43, 44, 45] } }],
  });
});

it("rejects a non-advancing title search and reports when a broad query is capped", async () => {
  const stalled = vi.fn(async () => page([1], true, "repeat"));
  await expect(findHistoryBookIds({ FindHistoryBookIds: stalled }, "sample")).rejects.toThrow("did not advance");
  expect(stalled).toHaveBeenCalledTimes(2);
  let cursor = 0;
  const broad = vi.fn(async () => page([++cursor], true, String(cursor)));
  expect(await findHistoryBookIds({ FindHistoryBookIds: broad }, "a")).toMatchObject({ capped: true });
  expect(broad).toHaveBeenCalledTimes(20);
});
