import type { SuwayomiSdk } from "../../api/graphql/client";

type QueueItem = { chapter: { id: number | string }; state: string };

export function canMoveQueuedDownload(queue: QueueItem[], index: number): boolean {
  return index > 0 && queue[index]?.state === "QUEUED" && queue[index - 1]?.state === "QUEUED";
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

export type QueueSnapshot = QueueItem & {
  chapter: { chapterNumber: number; uploadDate?: unknown };
  manga: { id: number | string; sourceId?: unknown };
};
const idOf = (item: Pick<QueueItem, "chapter">) => Number(item.chapter.id);
const sourceOf = (item: QueueSnapshot) => String(item.manga.sourceId ?? "");
const changed = () => new Error("Queue changed or not confirmed. Check the current order. Earlier moves may have applied.");

function desiredOrder(rows: QueueSnapshot[], action: string, chapterId: number) {
  const sort = ["asc", "desc", "new", "old"].includes(action);
  const selected = rows.find(row => idOf(row) === chapterId);
  if (!sort && !selected) throw changed();
  const groups = new Map<string, number[]>();
  rows.forEach((row, index) => {
    if (row.state !== "QUEUED" || (!sort && sourceOf(row) !== sourceOf(selected!))) return;
    const source = sourceOf(row);
    if (!source) throw changed();
    if (!groups.has(source)) groups.set(source, []);
    groups.get(source)!.push(index);
  });
  const result = rows.slice();
  for (const indices of groups.values()) {
    let items = indices.map(index => rows[index]);
    if (sort) {
      const key = (row: QueueSnapshot) => Number(action === "new" || action === "old" ? row.chapter.uploadDate : row.chapter.chapterNumber);
      if (items.some(item => !Number.isFinite(key(item)))) throw changed();
      const direction = action === "desc" || action === "new" ? -1 : 1;
      items.sort((a, b) => direction * (key(a) - key(b)));
    } else if (/^(before|after):\d+$/.test(action)) {
      const anchor = Number(action.split(":")[1]);
      if (!items.includes(selected!)) throw changed();
      items.splice(items.indexOf(selected!), 1);
      const index = items.findIndex(item => idOf(item) === anchor);
      if (index < 0) throw changed();
      items.splice(index + Number(action.startsWith("after")), 0, selected!);
    } else {
      if (!["top", "bottom", "seriesTop", "seriesBottom"].includes(action)) throw changed();
      const pick = (row: QueueSnapshot) => action.startsWith("series")
        ? Number(row.manga.id) === Number(selected!.manga.id) : row === selected;
      const batch = items.filter(pick);
      if (!batch.length) throw changed();
      const rest = items.filter(item => !pick(item));
      items = action === "top" || action === "seriesTop" ? batch.concat(rest) : rest.concat(batch);
    }
    indices.forEach((index, i) => { result[index] = items[i]; });
  }
  return result;
}

function matches(current: QueueItem[] | undefined, expected: QueueItem[]) {
  return current?.length === expected.length && current.every((row, i) =>
    idOf(row) === idOf(expected[i]) && row.state === expected[i].state);
}

// Both supported schemas accept a global queue index. Only submit waiting IDs,
// checking each response before continuing. Suwayomi offers no compare-and-swap.
export async function changeQueue(
  sdk: Pick<SuwayomiSdk, "GetDownloadStatus" | "MoveServerDownload" | "CancelServerSeries">,
  snapshot: QueueSnapshot[], action: string, chapterId: number, stillSelected: () => boolean,
) {
  const {queue:current,state} = (await sdk.GetDownloadStatus()).downloadStatus;
  if (!stillSelected() || !matches(current, snapshot) || new Set(current.map(idOf)).size !== current.length ||
    current.some((row, i) => sourceOf(row) !== sourceOf(snapshot[i]) || row.manga.id !== Number(snapshot[i].manga.id))) throw changed();

  if (action === "cancelSeries") {
    const selected = current.find(row => idOf(row) === chapterId);
    if (!selected || !sourceOf(selected)) throw changed();
    const ids = current.filter(row => row.manga.id === selected.manga.id && sourceOf(row) === sourceOf(selected)).map(idOf);
    const updated = (await sdk.CancelServerSeries({ input: { ids } })).dequeueChapterDownloads?.downloadStatus.queue;
    if (!updated || updated.some(row => ids.includes(idOf(row)))) throw new Error("Series cancellation unconfirmed. Refresh the queue.");
    return;
  }
  const wanted = desiredOrder(current, action, chapterId);
  const expected: QueueSnapshot[] = current.slice();
  async function move(from: number, to: number) {
    if(state==="STOPPED"){
      const latest=(await sdk.GetDownloadStatus()).downloadStatus;
      if(latest.state!=="STOPPED" || !matches(latest.queue,expected)) throw changed();
    }
    if (!stillSelected() || expected[from].state !== "QUEUED") throw changed();
    const [item] = expected.splice(from, 1);
    expected.splice(to, 0, item);
    const response = await sdk.MoveServerDownload({ input: { chapterId: idOf(item), to } });
    if (!matches(response.reorderChapterDownload?.downloadStatus.queue, expected)) throw changed();
  }
  // A long drag in a contiguous block needs only one server request.
  if (action === "top" || action === "bottom" || /^(before|after):/.test(action)) {
    const from = current.findIndex(item => idOf(item) === chapterId);
    const to = wanted.findIndex(item => idOf(item) === chapterId);
    if (from === to) return;
    const direct = expected.slice();
    direct.splice(to, 0, ...direct.splice(from, 1));
    if (from > to && matches(direct, wanted)) return move(from, to);
  }
  if (matches(current,wanted)) return;
  if (state !== "STOPPED") throw Error("Pause the queue before moving multiple positions or sorting.");
  for (let i = 0; i < wanted.length; i++) {
    if (wanted[i] === expected[i]) continue;
    const from = expected.indexOf(wanted[i], i + 1);
    // Swap slot occupants for interleaved sources. Never submit another
    // source's IDs as a side effect of a chapter or series action.
    const swap = expected.slice(i + 1, from).some(row => row.state !== "QUEUED" || sourceOf(row) !== sourceOf(wanted[i]));
    await move(from, i);
    if (swap) await move(i + 1, from);
  }
}
