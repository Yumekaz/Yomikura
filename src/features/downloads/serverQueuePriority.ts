import type { SuwayomiSdk } from "../../api/graphql/client";

type QueueItem = { chapter: { id: number | string }; state: string };

export function canMoveQueuedDownload(queue: QueueItem[], index: number): boolean {
  return index > 0 && queue[index]?.state === "QUEUED" && queue[index - 1]?.state === "QUEUED"
    && !queue.slice(index + 1).some((item) => item.state === "DOWNLOADING");
}

export async function moveQueuedDownloadUp(
  sdk: Pick<SuwayomiSdk, "GetDownloadStatus" | "MoveServerDownload">,
  chapterId: number, aheadOf: number, stillSelected: () => boolean,
) {
  const { downloadStatus } = await sdk.GetDownloadStatus();
  const queue = downloadStatus.queue;
  const index = queue.findIndex((item) => Number(item.chapter.id) === chapterId);
  if (!stillSelected() || !canMoveQueuedDownload(queue, index) || Number(queue[index - 1].chapter.id) !== aheadOf) {
    throw new Error("The queue changed. Check the new order before moving this chapter.");
  }
  const result = await sdk.MoveServerDownload({ input: { chapterId, to: index - 1 } });
  const updated = result.reorderChapterDownload?.downloadStatus.queue ?? [];
  const moved = updated.findIndex((item) => Number(item.chapter.id) === chapterId);
  const former = updated.findIndex((item) => Number(item.chapter.id) === aheadOf);
  if (moved < 0 || former < 0 || moved >= former) {
    throw new Error("Suwayomi couldn’t confirm the new order. Check the refreshed queue.");
  }
}
