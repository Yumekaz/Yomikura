import { expect, it, vi } from "vitest";
import { DownloadState, DownloaderState } from "../../api/graphql/generated/graphql";
import { changeQueue, canMoveQueuedDownload, moveQueuedDownloadUp } from "./serverQueuePriority";

const row = (id: number, position: number, state = DownloadState.Queued) => ({
  chapter: { id, name: "Chapter " + id, chapterNumber: id, uploadDate: String(100-id) }, position, state, progress: 0, tries: 0,
  manga: { id: 42, sourceId: "100", source: { name: "A" }, title: "Fixture", thumbnailUrl: null },
});
const active = row(1, 0, DownloadState.Downloading);
const snapshot = [active, row(2, 1), row(3, 2)];

it("moves pending work without crossing the active download", async () => {
  expect(canMoveQueuedDownload(snapshot, 0)).toBe(false);
  expect(canMoveQueuedDownload(snapshot, 1)).toBe(false);
  const updated = [active, row(3, 1), row(2, 2)];
  const client = {
    GetDownloadStatus: vi.fn(async () => ({ downloadStatus: { state: DownloaderState.Started, queue: snapshot } })),
    MoveServerDownload: vi.fn(async () => ({ reorderChapterDownload: { downloadStatus: { queue: updated } } })),
  };
  await moveQueuedDownloadUp(client, 3, 2, () => true);
  expect(client.MoveServerDownload).toHaveBeenCalledExactlyOnceWith({ input: { chapterId: 3, to: 1 } });
});

it("rechecks the neighbor and library before sending a reorder", async () => {
  const client = {
    GetDownloadStatus: vi.fn(async () => ({ downloadStatus: { state: DownloaderState.Started, queue: snapshot } })),
    MoveServerDownload: vi.fn(async () => ({ reorderChapterDownload: null })),
  };
  await expect(moveQueuedDownloadUp(client, 3, 7, () => true)).rejects.toThrow("The queue changed");
  await expect(moveQueuedDownloadUp(client, 3, 2, () => false)).rejects.toThrow("The queue changed");
  expect(client.MoveServerDownload).not.toHaveBeenCalled();
  await expect(moveQueuedDownloadUp(client, 3, 2, () => true)).rejects.toThrow("confirm the new order");
});

function fixture() {
  const rows = [active, row(4, 1), row(5, 2), row(3, 3), row(2, 4)];
  rows[2].manga.sourceId = "200";
  rows[2].manga.id = 99;
  rows[3].manga.id = 10;
  const live = rows.slice();
  const ids = () => live.map(item => item.chapter.id);
  const sdk = {
    GetDownloadStatus: vi.fn(async () => ({ downloadStatus: { state: DownloaderState.Stopped, queue: live.slice() } })),
    MoveServerDownload: vi.fn(async ({ input }: { input: { chapterId: number; to: number } }) => {
      live.splice(input.to, 0, ...live.splice(ids().indexOf(input.chapterId), 1));
      return { reorderChapterDownload: { downloadStatus: { queue: live.slice() } } };
    }),
    CancelServerSeries: vi.fn(async ({ input }: { input: { ids: number[] } }) => ({
      dequeueChapterDownloads: { downloadStatus: { queue: live.filter(item => !input.ids.includes(item.chapter.id)) } },
    })),
  };
  return { sdk, ids, rows };
}

it.each([
  ["top", 2, [1, 2, 5, 4, 3]], ["bottom", 4, [1, 3, 5, 2, 4]],
  ["before:3", 2, [1, 4, 5, 2, 3]], ["after:2", 3, [1, 4, 5, 2, 3]],
  ["seriesTop", 1, [1, 4, 5, 2, 3]], ["seriesBottom", 4, [1, 3, 5, 4, 2]],
  ["asc", 0, [1, 2, 5, 3, 4]], ["old", 0, [1, 4, 5, 3, 2]],
  ["desc", 0, [1, 4, 5, 3, 2]], ["new", 0, [1, 2, 5, 3, 4]],
] as const)("preserves active and other source slots on %s", async (action, chapterId, expected) => {
  const { sdk, rows, ids } = fixture();
  await changeQueue(sdk, rows, action, chapterId, () => true);
  expect(ids()).toEqual(expected);
  for (const [request] of sdk.MoveServerDownload.mock.calls) expect([1, 5]).not.toContain(request.input.chapterId);
});

it("cancels exactly the confirmed series, including its active chapter", async () => {
  const { sdk, rows } = fixture();
  await changeQueue(sdk, rows, "cancelSeries", 2, () => true);
  expect(sdk.CancelServerSeries).toHaveBeenCalledExactlyOnceWith({ input: { ids: [1, 4, 2] } });
  await expect(changeQueue(sdk, rows.slice(1), "cancelSeries", 2, () => true)).rejects.toThrow("Queue changed");
  expect(sdk.CancelServerSeries).toHaveBeenCalledTimes(1);
});

it("rejects cross-source drops and stops on drift during compound moves", async () => {
  const { sdk, rows } = fixture();
  await expect(changeQueue(sdk, rows, "before:5", 2, () => true)).rejects.toThrow("Queue changed");
  expect(sdk.MoveServerDownload).not.toHaveBeenCalled();
  sdk.MoveServerDownload.mockResolvedValueOnce({ reorderChapterDownload: { downloadStatus: { queue: rows } } });
  await expect(changeQueue(sdk, rows, "top", 2, () => true)).rejects.toThrow("not confirmed");
  expect(sdk.MoveServerDownload).toHaveBeenCalledTimes(1);
});

it("requires pause for multi-step changes before any write", async () => {
  const {sdk,rows}=fixture();
  sdk.GetDownloadStatus.mockResolvedValueOnce({downloadStatus:{state:DownloaderState.Started,queue:rows}});
  await expect(changeQueue(sdk, rows,"top",2,()=>true)).rejects.toThrow("Pause");
  expect(sdk.MoveServerDownload).not.toHaveBeenCalled();
});
