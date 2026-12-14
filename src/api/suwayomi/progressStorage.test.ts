import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { chapterIdentityMatches, progressBackend } from "./backendIdentity";
import { observeChapterProgress, writeStripHint, acknowledgeProgress, acquireProgressLease, AlreadyRecoveredProgress, bindLegacyLocalProgress, enqueueProgress, getProgressHead, getProgressOperations, markProgressOperation, releaseProgressLease, type ProgressIntent } from "./progressStorage";

const server = progressBackend("http://localhost:4567");
const second = progressBackend("http://localhost:4568");
const chapter = { chapterId: 12, chapterName: "Chapter 1", chapterNumber: 1, mangaId: 42, mangaTitle: "Fixture", sourceOrder: 0, pageCount: 4 };
const reading = (page: number, epoch = 0): ProgressIntent => ({ kind: "reading", chapter, epoch, baseline: { isRead: false, lastPageRead: 0 }, patch: { lastPageRead: page, isRead: page === 3 } });
beforeEach(() => { vi.stubGlobal("indexedDB", new IDBFactory()); });
afterEach(() => vi.unstubAllGlobals());

describe("progress operation identity", () => {
  it("canonicalizes equivalent endpoints without merging hosts, paths, protocols or demo data", () => {
    expect(progressBackend(" HTTP://LOCALHOST:80/suwayomi/// ").key).toBe(progressBackend("http://localhost/suwayomi").key);
    expect(server.key).not.toBe(second.key);
    expect(server.key).not.toBe(progressBackend("http://127.0.0.1:4567").key);
    expect(server.key).not.toBe(progressBackend("https://localhost:4567").key);
    expect(server.key).not.toBe(progressBackend("http://localhost:4567", true).key);
    expect(() => progressBackend("http://user:password@localhost")).toThrow();
  });

  it("checks chapter ownership beyond a reused numeric ID", () => {
    expect(chapterIdentityMatches(chapter, { ...chapter })).toBe(true);
    expect(chapterIdentityMatches(chapter, { ...chapter, mangaId: 43 })).toBe(false);
    expect(chapterIdentityMatches(chapter, { ...chapter, mangaTitle: "Different library" })).toBe(false);
    expect(chapterIdentityMatches(chapter, { ...chapter, sourceOrder: 1 })).toBe(false);
  });

  it("matches a renamed Local chapter only with its recorded path, page count and position", () => {
    const local = { ...chapter, localPath: "Book/Chapter 01.cbz" };
    const renamed = { ...local, chapterName: "Embedded title", chapterNumber: 25.5 };
    expect(chapterIdentityMatches(local, renamed)).toBe(true);
    expect(chapterIdentityMatches(chapter, renamed)).toBe(false);
    expect(chapterIdentityMatches(local, { ...renamed, sourceOrder: 1 })).toBe(false);
    expect(chapterIdentityMatches(local, { ...renamed, pageCount: 12 })).toBe(false);
    expect(chapterIdentityMatches(local, { ...local, localPath: "Book/Replacement.cbz" })).toBe(false);
  });
});

describe("durable ordered progress", () => {
  it.each([true, false])("preserves acknowledged bookmarks only for the demo's local record (demo=%s)", async (isDemo) => {
    const backend = progressBackend("http://localhost:4567", isDemo);
    await acquireProgressLease(backend, "test");
    const save = async (intent: ProgressIntent) => {
      await enqueueProgress(backend, intent);
      const [operation] = await getProgressOperations(backend);
      expect(await acknowledgeProgress(operation, "test", operation.patch)).toBe(true);
    };
    await save(reading(3));
    await save({ ...reading(0), kind: "explicit", patch: { isBookmarked: true } });
    if (isDemo) expect((await getProgressHead(backend, chapter.chapterId))?.patch).toEqual({
      isBookmarked: true, lastPageRead: 3, isRead: true,
    });
    for (const marked of [true, false]) {
      await save({ ...reading(0), kind: "explicit", patch: { isBookmarked: marked } });
      await save(reading(1));
      const head = await getProgressHead(backend, chapter.chapterId);
      expect(head?.patch.isBookmarked).toBe(isDemo ? marked : undefined);
      expect(head?.dirtyFields).not.toContain("isBookmarked");
    }
    await save({ ...reading(0), kind: "explicit", patch: { isBookmarked: true } });
    await save({ ...reading(1, 1), chapter: { ...chapter, mangaId: 99 } });
    expect((await getProgressHead(backend, chapter.chapterId))?.patch.isBookmarked).toBeUndefined();
  });

  it("binds a Local file to matching queued records without changing their order or sync state", async () => {
    const backend = { ...server, libraryId: "11111111-1111-4111-8111-111111111111" };
    await enqueueProgress(backend, { ...reading(0), kind: "explicit", libraryId: backend.libraryId });
    const { head } = await enqueueProgress(backend, { ...reading(2, 1), libraryId: backend.libraryId });
    const before = await getProgressOperations(backend);
    expect(before).toHaveLength(2);
    const verified = { ...chapter, localPath: "Fixture/Chapter 01.cbz" };
    await expect(bindLegacyLocalProgress(backend, head, verified, () => true)).resolves.toBe(true);
    expect(await getProgressHead(backend, chapter.chapterId)).toEqual({ ...head, chapter: verified });
    expect(await getProgressOperations(backend)).toEqual(before.map((operation) => ({ ...operation, chapter: verified })));
  });

  it("retains unproven Local progress and allows a changed or active queue to settle before binding", async () => {
    const backend = { ...server, libraryId: "11111111-1111-4111-8111-111111111111" };
    const { head: earlier } = await enqueueProgress(backend, { ...reading(1), libraryId: backend.libraryId });
    const { head } = await enqueueProgress(backend, { ...reading(2), libraryId: backend.libraryId });
    const verified = { ...chapter, localPath: "Fixture/Chapter 01.cbz" };
    const selected = () => true;
    const replaced = { ...backend, libraryId: "22222222-2222-4222-8222-222222222222" };
    await expect(bindLegacyLocalProgress(replaced, head, verified, selected)).resolves.toBe(false);
    await expect(bindLegacyLocalProgress(backend, head, verified, () => false)).resolves.toBe(false);
    await expect(bindLegacyLocalProgress(backend, earlier, verified, selected)).resolves.toBe(false);
    for (const different of [{ pageCount: 0 }, { sourceOrder: 2 }, { chapterName: "Revised" }, { chapterNumber: 2.5 }, { mangaTitle: "Other" }]) {
      await expect(bindLegacyLocalProgress(backend, head, { ...verified, ...different }, selected)).resolves.toBe(false);
    }

    const [operation] = await getProgressOperations(backend);
    await acquireProgressLease(backend, "worker");
    await markProgressOperation(operation, "worker", "sending");
    await expect(bindLegacyLocalProgress(backend, head, verified, selected)).resolves.toBe(false);
    expect(await getProgressHead(backend, chapter.chapterId)).toEqual(head);
    await markProgressOperation(operation, "worker", "blocked", "Review pending");
    await releaseProgressLease(backend, "worker");
    await expect(bindLegacyLocalProgress(backend, head, verified, selected)).resolves.toBe(true);
    expect(await getProgressOperations(backend)).toEqual([{ ...operation, chapter: verified, status: "blocked", error: "Review pending" }]);
  });

  it("keeps a recovery receipt across acknowledgments and protects newer device progress on retry", async () => {
    const recovery = { ...reading(2), kind: "explicit" as const, recoveryKey: "archive-fixture:chapter-12" };
    await enqueueProgress(server, recovery);
    const [first] = await getProgressOperations(server);
    await acquireProgressLease(server, "worker");
    await acknowledgeProgress(first, "worker", first.patch);
    await enqueueProgress(server, reading(1, 1));
    await expect(enqueueProgress(server, recovery)).rejects.toBeInstanceOf(AlreadyRecoveredProgress);
    expect((await getProgressOperations(server)).map((operation) => operation.patch.lastPageRead)).toEqual([1]);
  });

  it("persists a pending operation and coalesces unsent automatic positions", async () => {
    await enqueueProgress(server, reading(1));
    const saved = await enqueueProgress(server, reading(2));
    expect(await getProgressHead(server, 12)).toMatchObject({ sequence: saved.head.sequence, patch: { lastPageRead: 2, isRead: false } });
    expect(await getProgressOperations(server)).toHaveLength(1);
    expect((await getProgressOperations(server))[0].patch.lastPageRead).toBe(2);
  });

  it("keeps overlapping chapter IDs isolated across backends", async () => {
    await enqueueProgress(server, reading(1));
    await enqueueProgress(second, reading(3));
    expect((await getProgressHead(server, 12))!.patch.lastPageRead).toBe(1);
    expect((await getProgressHead(second, 12))!.patch.lastPageRead).toBe(3);
    expect((await getProgressOperations(server))[0].backend).toEqual(server);
  });

  it("does not let an old acknowledgement remove a newer reset", async () => {
    await enqueueProgress(server, reading(3));
    const older = (await getProgressOperations(server))[0];
    expect(await acquireProgressLease(server, "worker")).toBe(true);
    await markProgressOperation(older, "worker", "sending");
    const reset = await enqueueProgress(server, { ...reading(0), kind: "explicit", patch: { isRead: false, lastPageRead: 0 }, hideHistory: true });
    await acknowledgeProgress(older, "worker", older.patch);
    expect((await getProgressHead(server, 12))!).toMatchObject({ sequence: reset.head.sequence, epoch: 1, patch: { isRead: false, lastPageRead: 0 }, hideHistory: true });
    expect((await getProgressOperations(server)).map((operation) => operation.sequence)).toEqual([reset.head.sequence]);
  });

  it("rejects a delayed reading callback from before reset or mark-unread", async () => {
    await enqueueProgress(server, reading(3));
    await enqueueProgress(server, { ...reading(0), kind: "explicit", patch: { isRead: false, lastPageRead: 0 } });
    const stale = await enqueueProgress(server, reading(3, 0));
    expect(stale.accepted).toBe(false);
    expect((await getProgressHead(server, 12))!.patch).toEqual({ isRead: false, lastPageRead: 0 });
  });

  it("keeps an unread/reset barrier before new automatic reading", async () => {
    await enqueueProgress(server, reading(3));
    await enqueueProgress(server, { ...reading(0), kind: "explicit", patch: { isRead: false, lastPageRead: 0 } });
    await enqueueProgress(server, reading(1, 1));
    const queue = await getProgressOperations(server);
    expect(queue.map((operation) => operation.kind)).toEqual(["explicit", "reading"]);
    expect(queue.map((operation) => operation.patch.isRead)).toEqual([false, false]);
  });

  it("records fresh activity when reopening a reset chapter at the same page", async () => {
    await enqueueProgress(server, { ...reading(0), kind: "explicit", patch: { isRead: false, lastPageRead: 0 }, hideHistory: true });
    const reopened = await enqueueProgress(server, reading(0, 1));
    expect(reopened.head).toMatchObject({ hideHistory: false, hasActivity: true, lastKind: "reading" });
    expect((await getProgressOperations(server)).map((operation) => operation.kind)).toEqual(["explicit", "reading"]);
  });

  it("preserves completion while allowing a deliberate reread position", async () => {
    await enqueueProgress(server, reading(3));
    await enqueueProgress(server, reading(1));
    expect((await getProgressHead(server, 12))!.patch).toEqual({ isRead: true, lastPageRead: 1 });
  });

  it("keeps acknowledged completion when moving backward in the same reading session", async () => {
    await enqueueProgress(server, reading(3));
    const operation = (await getProgressOperations(server))[0];
    await acquireProgressLease(server, "worker"); await acknowledgeProgress(operation, "worker", operation.patch);
    await enqueueProgress(server, reading(1));
    expect((await getProgressHead(server, 12))!.patch).toEqual({ isRead: true, lastPageRead: 1 });
  });

  it("fences stale workers and leaves unacknowledged changes recoverable", async () => {
    await enqueueProgress(server, reading(2));
    const operation = (await getProgressOperations(server))[0];
    expect(await acquireProgressLease(server, "first")).toBe(true);
    expect(await acquireProgressLease(server, "second")).toBe(false);
    expect(await acknowledgeProgress(operation, "second", operation.patch)).toBe(false);
    expect(await getProgressOperations(server)).toHaveLength(1);
    await releaseProgressLease(server, "first");
    expect(await acquireProgressLease(server, "second")).toBe(true);
    expect(await acknowledgeProgress(operation, "second", operation.patch)).toBe(true);
    expect(await getProgressOperations(server)).toHaveLength(0);
  });

  it("recovers an abandoned process lease immediately when a browser Web Lock is held", async () => {
    await enqueueProgress(server, reading(2));
    const operation = (await getProgressOperations(server))[0];
    await acquireProgressLease(server, "exited-process");
    expect(await acquireProgressLease(server, "new-process")).toBe(false);
    expect(await acquireProgressLease(server, "new-process", true)).toBe(true);
    expect(await acknowledgeProgress(operation, "exited-process", operation.patch)).toBe(false);
    expect(await acknowledgeProgress(operation, "new-process", operation.patch)).toBe(true);
  });

  it("surfaces unavailable storage instead of confirming a local save", async () => {
    vi.stubGlobal("indexedDB", { open: () => { throw new DOMException("full", "QuotaExceededError"); } });
    await expect(enqueueProgress(server, reading(2))).rejects.toThrow("full");
  });
});

describe("device-only long-strip position", () => {
  async function setup() {
    const backend = progressBackend("http://localhost:4567", true);
    await acquireProgressLease(backend, "owner");
    const { head } = await enqueueProgress(backend, reading(1));
    const hint = { epoch: 0, sequence: head.sequence, revision: 0, hash: "fixture", page: 1, fraction: .7, stamp: 100 };
    const [job] = await getProgressOperations(backend);
    return { backend, job, hint };
  }

  it("survives its own ACK and rejects stale samples without creating progress work", async () => {
    const { backend, job, hint } = await setup();
    await writeStripHint(backend, 12, hint, () => true);
    expect(await acknowledgeProgress(job, "owner", job.patch, 100)).toBe(true);
    await writeStripHint(backend, 12, { ...hint, stamp: 90, fraction: .2 }, () => true);
    await writeStripHint(backend, 12, { ...hint, stamp: 120, fraction: .8 }, () => false);
    expect((await getProgressHead(backend, 12))?.stripHint).toEqual(hint);
    expect(await getProgressOperations(backend)).toEqual([]);
  });

  it("retires stale fractions on newer same-page server observations before offline reuse", async () => {
    const { backend, job, hint } = await setup();
    await acknowledgeProgress(job, "owner", job.patch, 100);
    await writeStripHint(backend, 12, hint, () => true);
    await observeChapterProgress(backend, chapter, { ...job.patch, lastReadAt: 101 });
    await writeStripHint(backend, 12, { ...hint, stamp: 150 }, () => true);
    const head = await getProgressHead(backend, 12);
    expect(head?.stripHint).toBeUndefined();
    expect(head?.lastAcknowledged?.lastReadAt).toBe(100);
    expect(head?.patch).toEqual(job.patch);
  });

  it("rejects old tabs after unread reset and an identical subsequent page number", async () => {
    const { backend, hint } = await setup();
    await enqueueProgress(backend, { ...reading(0), kind: "explicit" });
    await enqueueProgress(backend, reading(1, 1));
    await writeStripHint(backend, 12, hint, () => true);
    expect((await getProgressHead(backend, 12))?.stripHint).toBeUndefined();
  });
});

it("keeps the original cleanup location through offline progress coalescing",async()=>{
  await enqueueProgress(server,{...reading(3),deleteAfterAck:true,cleanupTarget:"device"});
  await enqueueProgress(server,{kind:"explicit",chapter,baseline:{isRead:true,lastPageRead:3},patch:{isBookmarked:true},cleanupTarget:"both"});
  const pending=await getProgressOperations(server);
  expect(pending).toHaveLength(1);
  expect(pending[0]).toMatchObject({deleteAfterAck:true,cleanupTarget:"device"});
});
