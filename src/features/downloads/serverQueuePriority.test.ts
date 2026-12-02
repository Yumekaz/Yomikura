import { expect, it, vi } from "vitest";
import { DownloadState, DownloaderState } from "../../api/graphql/generated/graphql";
import { canMoveQueuedDownload, moveQueuedDownloadUp } from "./serverQueuePriority";

const row = (id: number, position: number, state = DownloadState.Queued) => ({
  chapter: { id, name: "Chapter " + id, chapterNumber: id }, position, state, progress: 0, tries: 0,
  manga: { id: 42, title: "Fixture", thumbnailUrl: null },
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
