import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { progressBackend } from "./backendIdentity";
import { getProgressHead, getProgressOperations, type ProgressIntent } from "./progressStorage";
import { holdChapterSync, projectChapterProgress, readProgressHistory, resolveProgressConflict, saveProgressIntent, synchronizeProgress, writeChapterProgress } from "./progressSync";
import * as storage from "./progressStorage";
import { getCachedChapter, getReadingHistory, saveCachedChapter } from "./offlineCache";
import { rememberedLibrary, assertLibrarySession } from "./librarySession";
import { supportsConditionalProgress } from "./progressGuard";
vi.mock("./librarySession", () => ({ rememberedLibrary: vi.fn(() => ({ marker: "11111111-1111-4111-8111-111111111111" })), assertLibrarySession: vi.fn() }));
vi.mock("./progressGuard", () => ({ supportsConditionalProgress: vi.fn(), rejectedConditionalInput: vi.fn() }));

const mocks = vi.hoisted(() => ({
  active: { activeProfileId: "reader", serverBaseUrl: "http://localhost:4567", mockMode: false, connectionStatus: "connected", errorMessage: "", experience: { incognito: false, duplicateReadLibraries: {} as Record<string, boolean> } },
  read: vi.fn(), update: vi.fn(), remove: vi.fn(), peers: vi.fn(), modes: [] as string[],
}));
vi.mock("../../stores/useSettingsStore", () => ({
  useSettingsStore: { getState: () => mocks.active, setState: (patch: object) => Object.assign(mocks.active, patch) }, isTauri: () => false,
}));
vi.mock("../graphql/client", () => ({ createGraphqlClient: (endpoint: string, _options: unknown, mode: string) => {
  mocks.modes.push(mode);
  const server = endpoint.replace(/\/api\/graphql$/, "");
  return { GetChapter: ({ id }: { id: number }) => mocks.read(server, id), GetReadingChapters: mocks.peers, UpdateChapterProgress: ({ input }: { input: unknown }) => mocks.update(server, input), DeleteDownloadedChapter: (input: unknown) => mocks.remove(server, input) };
} }));

const first = progressBackend("http://localhost:4567");
const second = progressBackend("http://localhost:4568");
const chapter = { chapterId: 12, chapterName: "Chapter 1", chapterNumber: 1, mangaId: 42, mangaTitle: "Fixture", sourceOrder: 1, pageCount: 4 };
const reading = (page: number, epoch = 0): ProgressIntent => ({ kind: "reading", chapter, epoch, baseline: { isRead: false, lastPageRead: 0 }, patch: { isRead: page === 3, lastPageRead: page } });
const remoteChapter = () => ({ id: 12, name: "Chapter 1", chapterNumber: 1, mangaId: 42, sourceOrder: 1, pageCount: 4, isRead: false, lastPageRead: 0,
  lastReadAt: undefined as number | undefined, isBookmarked: false, manga: { title: "Fixture" } });
let servers: Map<string, ReturnType<typeof remoteChapter>>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(rememberedLibrary).mockReturnValue({ marker: "11111111-1111-4111-8111-111111111111" });
  mocks.active.experience.incognito = false;
  mocks.active.experience.duplicateReadLibraries = {};
  mocks.modes.length = 0;
  Object.assign(mocks.active, { serverBaseUrl: first.serverBaseUrl, mockMode: false, connectionStatus: "connected", errorMessage: "" });
  servers = new Map([[first.serverBaseUrl, remoteChapter()], [second.serverBaseUrl, remoteChapter()]]);
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("window", Object.assign(new EventTarget(), { setInterval, clearInterval }));
  vi.stubGlobal("navigator", {});
  mocks.read.mockImplementation(async (server: string) => ({ chapter: structuredClone(servers.get(server)!) }));
  mocks.update.mockImplementation(async (server: string, input: { id: number; patch: object }) => {
    Object.assign(servers.get(server)!, input.patch);
    return { updateChapter: { chapter: structuredClone(servers.get(server)!) } };
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("progress replay and acknowledgement", () => {
  it("quarantines an earlier library's update even when comic and chapter IDs and names match", async () => {
    await saveProgressIntent(first, reading(2));
    vi.mocked(rememberedLibrary).mockReturnValue({ marker: "22222222-2222-4222-8222-222222222222" });
    await synchronizeProgress(progressBackend(first.serverBaseUrl));
    expect(mocks.update).not.toHaveBeenCalled();
    expect((await getProgressOperations(first))[0]).toMatchObject({ status: "blocked", libraryId: "11111111-1111-4111-8111-111111111111" });
    expect((await saveProgressIntent(first, reading(1))).accepted).toBe(false);
    expect((await saveProgressIntent(first, { ...reading(1), kind: "explicit", patch: { isRead: false } })).accepted).toBe(false);
  });
  it("keeps an unverified older update for review without sending it", async () => {
    await saveProgressIntent(first, { ...reading(2), libraryId: null });
    await synchronizeProgress(first);
    expect(mocks.update).not.toHaveBeenCalled();
    expect((await getProgressOperations(first))[0].status).toBe("blocked");
  });
  it("does not send a pending update when the server marker changes before replay", async () => {
    await saveProgressIntent(first, reading(2));
    vi.mocked(assertLibrarySession).mockRejectedValueOnce(new Error("Library replaced"));
    await synchronizeProgress(first);
    expect(mocks.update).not.toHaveBeenCalled();
    expect(await getProgressOperations(first)).toHaveLength(1);
  });
  it("persists and replays a bookmark without resetting a live reader or changing its read state", async () => {
    const original = servers.get(first.serverBaseUrl)!; original.isRead = true; original.lastPageRead = 2;
    const result = await writeChapterProgress(first, 12, { isBookmarked: true });
    expect(result.acknowledged).toBe(true);
    expect(mocks.update.mock.calls[0][1].patch).toEqual({ isBookmarked: true });
    expect(original).toMatchObject({ isRead: true, lastPageRead: 2, isBookmarked: true });
    expect((await getProgressHead(first, 12))!.epoch).toBe(0);
    expect(await getReadingHistory(first.serverBaseUrl)).toEqual([]);
  });
  it("keeps an unconfirmed bookmark queued and projects only the fields that were changed", async () => {
    await saveProgressIntent(first, { kind: "explicit", chapter, baseline: { isRead: false, lastPageRead: 0 }, patch: { isBookmarked: true } });
    const remote = { ...remoteChapter(), isRead: true, lastPageRead: 3, isBookmarked: false };
    const projected = await projectChapterProgress(first, remote);
    expect(projected).toMatchObject({ isRead: true, lastPageRead: 3, isBookmarked: true });
    mocks.update.mockImplementationOnce(async () => ({ updateChapter: { chapter: { ...remote, isBookmarked: false } } }));
    await synchronizeProgress(first);
    expect(await getProgressOperations(first)).toHaveLength(1);
    await synchronizeProgress(first);
    expect(await getProgressOperations(first)).toHaveLength(0);
  });
  it("does not lose an offline bookmark when the active reader writes its next page", async () => {
    await saveProgressIntent(first, reading(1));
    await saveProgressIntent(first, { kind: "explicit", chapter, baseline: { isRead: false, lastPageRead: 0 }, patch: { isBookmarked: true } });
    expect((await saveProgressIntent(first, reading(2))).accepted).toBe(true);
    await synchronizeProgress(first);
    expect(servers.get(first.serverBaseUrl)).toMatchObject({ lastPageRead: 2, isBookmarked: true });
  });
  it("retains tracker work when a bookmark coalesces an unsent completed page", async () => {
    await saveProgressIntent(first, reading(3));
    await saveProgressIntent(first, { kind: "explicit", chapter, baseline: { isRead: false, lastPageRead: 0 }, patch: { isBookmarked: true } });
    await synchronizeProgress(first);
    expect((await getProgressHead(first, 12))!.trackingDueSequence).toBeGreaterThan(0);
  });
  it("retains progress across a failed request and replays it after reconnecting", async () => {
    await saveProgressIntent(first, reading(2));
    mocks.read.mockRejectedValueOnce(new TypeError("offline"));
    await synchronizeProgress(first);
    expect(await getProgressOperations(first)).toHaveLength(1);
    expect(mocks.update).not.toHaveBeenCalled();
    await synchronizeProgress(first);
    expect(servers.get(first.serverBaseUrl)!.lastPageRead).toBe(2);
    expect(await getProgressOperations(first)).toHaveLength(0);
    expect(mocks.modes.every((mode) => mode === "live")).toBe(true);
  });

  it("keeps a request with an interrupted acknowledgement recoverable", async () => {
    await saveProgressIntent(first, reading(2));
    mocks.update.mockImplementationOnce(async (server: string, input: { patch: object }) => {
      Object.assign(servers.get(server)!, input.patch);
      throw new TypeError("response lost after commit");
    });
    await synchronizeProgress(first);
    expect(await getProgressOperations(first)).toHaveLength(1);
    await synchronizeProgress(first);
    expect(await getProgressOperations(first)).toHaveLength(0);
    expect(servers.get(first.serverBaseUrl)!.lastPageRead).toBe(2);
  });

  it("serializes a reset behind an old response without losing the newer intent", async () => {
    let finish!: () => void;
    mocks.update.mockImplementationOnce(async (server: string, input: { patch: object }) => {
      await new Promise<void>((resolve) => { finish = resolve; });
      Object.assign(servers.get(server)!, input.patch);
      return { updateChapter: { chapter: structuredClone(servers.get(server)!) } };
    });
    await saveProgressIntent(first, reading(3));
    const pending = synchronizeProgress(first);
    await vi.waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1));
    await saveProgressIntent(first, { ...reading(0), kind: "explicit", patch: { isRead: false, lastPageRead: 0 }, hideHistory: true });
    await saveProgressIntent(first, reading(3, 0));
    expect((await getProgressHead(first, 12))!.patch).toEqual({ isRead: false, lastPageRead: 0 });
    finish();
    await pending;
    expect(mocks.update.mock.calls.map((call) => call[1].patch)).toEqual([{ isRead: true, lastPageRead: 3 }, { isRead: false, lastPageRead: 0 }]);
    expect(servers.get(first.serverBaseUrl)!).toMatchObject({ isRead: false, lastPageRead: 0 });
    expect(await getProgressOperations(first)).toHaveLength(0);
  });

  it("does not coalesce a pending unread barrier into later automatic reading", async () => {
    servers.get(first.serverBaseUrl)!.isRead = true;
    servers.get(first.serverBaseUrl)!.lastPageRead = 3;
    await saveProgressIntent(first, { ...reading(0), kind: "explicit", patch: { isRead: false, lastPageRead: 0 } });
    await saveProgressIntent(first, reading(1, 1));
    await synchronizeProgress(first);
    expect(mocks.update.mock.calls.map((call) => call[1].patch)).toEqual([{ isRead: false, lastPageRead: 0 }, { isRead: false, lastPageRead: 1 }]);
    expect(servers.get(first.serverBaseUrl)!).toMatchObject({ isRead: false, lastPageRead: 1 });
  });

  it("keeps overlapping IDs on two servers separate through a profile switch", async () => {
    await saveProgressIntent(first, reading(1));
    mocks.active.serverBaseUrl = second.serverBaseUrl;
    await synchronizeProgress(first);
    expect(mocks.update).not.toHaveBeenCalled();
    await saveProgressIntent(second, reading(2));
    await synchronizeProgress(second);
    expect(servers.get(first.serverBaseUrl)!.lastPageRead).toBe(0);
    expect(servers.get(second.serverBaseUrl)!.lastPageRead).toBe(2);
    expect(await getProgressOperations(first)).toHaveLength(1);
    mocks.active.serverBaseUrl = first.serverBaseUrl;
    await synchronizeProgress(first);
    expect(servers.get(first.serverBaseUrl)!.lastPageRead).toBe(1);
  });

  it("stops before mutation when a profile changes during preflight", async () => {
    await saveProgressIntent(first, reading(1));
    mocks.read.mockImplementationOnce(async (server: string) => {
      mocks.active.serverBaseUrl = second.serverBaseUrl;
      return { chapter: structuredClone(servers.get(server)!) };
    });
    await synchronizeProgress(first);
    expect(mocks.update).not.toHaveBeenCalled();
    expect(await getProgressOperations(first)).toHaveLength(1);
  });

  it("does not lose a reconnect requested while an old worker is releasing its lease", async () => {
    await saveProgressIntent(first, reading(1));
    mocks.read.mockImplementationOnce(async (server: string) => {
      mocks.active.serverBaseUrl = second.serverBaseUrl;
      return { chapter: structuredClone(servers.get(server)!) };
    });
    const release = storage.releaseProgressLease;
    vi.spyOn(storage, "releaseProgressLease").mockImplementationOnce(async (...args) => {
      await release(...args);
      mocks.active.serverBaseUrl = first.serverBaseUrl;
      void synchronizeProgress(first);
    });
    await synchronizeProgress(first);
    expect(servers.get(first.serverBaseUrl)!.lastPageRead).toBe(1);
    expect(await getProgressOperations(first)).toHaveLength(0);
  });

  it("projects pending local progress over an older server response", async () => {
    await saveProgressIntent(first, reading(2));
    expect(await projectChapterProgress(first, remoteChapter())).toMatchObject({ lastPageRead: 2, isRead: false, progressEpoch: 0, progressBaseline: { lastPageRead: 0, isRead: false } });
    expect(await projectChapterProgress(second, remoteChapter())).toMatchObject({ lastPageRead: 0, isRead: false });
  });

  it("retains acknowledged progress for offline fallback without overriding a fresh server response", async () => {
    await saveProgressIntent(first, reading(2));
    await synchronizeProgress(first);
    expect(await projectChapterProgress(first, remoteChapter(), { offline: true })).toMatchObject({ lastPageRead: 2 });
    expect(await projectChapterProgress(first, remoteChapter())).toMatchObject({ lastPageRead: 0 });
  });

  it("resumes the device's confirmed position when Suwayomi rolls back and leaves the server change for review", async () => {
    const server = servers.get(first.serverBaseUrl)!;
    mocks.update.mockResolvedValueOnce({ updateChapter: { chapter: { ...server, lastPageRead: 2, lastReadAt: "103" } } });
    await saveProgressIntent(first, reading(2));
    await synchronizeProgress(first);
    expect(await getProgressOperations(first)).toHaveLength(0);

    const rolledBack = { ...server, lastReadAt: "101" };
    expect(await projectChapterProgress(first, rolledBack)).toMatchObject({ lastPageRead: 2 });
    expect(mocks.update).toHaveBeenCalledTimes(1);
    await saveProgressIntent(first, reading(2));
    await synchronizeProgress(first);
    expect((await getProgressOperations(first))[0]).toMatchObject({ status: "blocked" });
    expect(server.lastPageRead).toBe(0);
    expect(mocks.update).toHaveBeenCalledTimes(1);
  });

  it("accepts an older position pulled during a verified page load without losing a pending update", async () => {
    const before = { ...remoteChapter(), lastPageRead: 2, lastReadAt: 103 };
    mocks.update.mockResolvedValueOnce({ updateChapter: { chapter: before } });
    await saveProgressIntent(first, reading(2));
    await synchronizeProgress(first);
    const received = { ...remoteChapter(), lastReadAt: 101 };
    const baseline = storage.progressHeadVersion(await getProgressHead(first, 12));
    expect(await projectChapterProgress(first, received, {
      observedVersion: baseline, beforePageLoad: { ...before, lastReadAt: 102 },
    })).toMatchObject({ lastPageRead: 2 });
    expect(await projectChapterProgress(first, received, {
      observedVersion: baseline, beforePageLoad: before,
    })).toMatchObject({ lastPageRead: 0 });
    expect(await projectChapterProgress(first, received)).toMatchObject({ lastPageRead: 0 });
    expect(await getProgressOperations(first)).toHaveLength(0);

    await saveProgressIntent(first, reading(1));
    expect(await projectChapterProgress(first, received, { beforePageLoad: before })).toMatchObject({ lastPageRead: 1 });
  });

  it.each(["104", "103", undefined])("honors a server rewind when its reading timestamp is %s", async (lastReadAt) => {
    mocks.update.mockResolvedValueOnce({ updateChapter: { chapter: { ...remoteChapter(), lastPageRead: 2, lastReadAt: "103" } } });
    await saveProgressIntent(first, reading(2));
    await synchronizeProgress(first);
    expect(await projectChapterProgress(first, { ...remoteChapter(), lastReadAt })).toMatchObject({ lastPageRead: 0 });
  });

  it("does not overwrite a server reset that happens to match the session's initial baseline", async () => {
    await saveProgressIntent(first, reading(3)); await synchronizeProgress(first);
    servers.get(first.serverBaseUrl)!.isRead = false; servers.get(first.serverBaseUrl)!.lastPageRead = 0;
    await saveProgressIntent(first, reading(1)); await synchronizeProgress(first);
    expect((await getProgressOperations(first))[0].status).toBe("blocked");
    expect(servers.get(first.serverBaseUrl)!).toMatchObject({ isRead: false, lastPageRead: 0 });
  });

  it("opens a new epoch for freshly observed server unread while fencing the old reader", async () => {
    await saveProgressIntent(first, reading(3)); await synchronizeProgress(first);
    const projected = await projectChapterProgress(first, remoteChapter());
    expect(projected).toMatchObject({ isRead: false, lastPageRead: 0, progressEpoch: 1 });
    expect((await saveProgressIntent(first, reading(3, 0))).accepted).toBe(false);
    expect((await saveProgressIntent(first, reading(1, 1))).accepted).toBe(true);
    expect((await getProgressHead(first, 12))!.patch.isRead).toBe(false);
  });

  it("does not mistake a stale metadata response for a new server reset", async () => {
    await saveProgressIntent(first, reading(3));
    const version = storage.progressHeadVersion(await getProgressHead(first, 12));
    await synchronizeProgress(first);
    expect(await projectChapterProgress(first, remoteChapter(), { observedVersion: version })).toMatchObject({ isRead: true, lastPageRead: 3, progressEpoch: 0 });
  });

  it("rejects reused IDs whose chapter ownership changed", async () => {
    await saveProgressIntent(first, reading(2));
    servers.get(first.serverBaseUrl)!.manga.title = "A different library";
    await synchronizeProgress(first);
    expect(mocks.update).not.toHaveBeenCalled();
    expect((await getProgressOperations(first))[0]).toMatchObject({ status: "blocked" });
    await expect(resolveProgressConflict(first, 12, true)).rejects.toThrow("different chapter");
  });

  it("fences an old session when a fresh server response identifies a replacement chapter", async () => {
    await saveProgressIntent(first, reading(1)); await synchronizeProgress(first);
    const replacement = { ...remoteChapter(), name: "Replacement chapter" };
    const projected = await projectChapterProgress(first, replacement);
    expect(projected.progressEpoch).toBe(1);
    await saveProgressIntent(first, { ...reading(2, projected.progressEpoch), chapter: { ...chapter, chapterName: replacement.name } });
    expect((await saveProgressIntent(first, reading(3, 0))).accepted).toBe(false);
    expect((await getProgressHead(first, 12))!.chapter.chapterName).toBe("Replacement chapter");
  });

  it("keeps an unsent old identity for explicit review instead of silently replacing it", async () => {
    await saveProgressIntent(first, reading(1));
    const result = await saveProgressIntent(first, { ...reading(2), chapter: { ...chapter, mangaTitle: "Different book" } });
    expect(result.accepted).toBe(false);
    expect((await getProgressHead(first, 12))!.chapter.mangaTitle).toBe("Fixture");
  });

  it("does not let demo progress change overlapping live cache or history IDs", async () => {
    await saveCachedChapter({ cacheKey: `${first.serverBaseUrl}::12`, serverBaseUrl: first.serverBaseUrl, id: 12, name: chapter.chapterName, chapterNumber: 1, mangaId: 42, mangaTitle: "Fixture", sourceOrder: 1, pageCount: 4, pages: ["0", "1", "2", "3"], cachedUrls: [], cachedAt: Date.now(), totalSizeBytes: 0, lastPageRead: 0, isRead: false });
    await saveProgressIntent(first, reading(1));
    const demo = progressBackend(first.serverBaseUrl, true); mocks.active.mockMode = true;
    await saveCachedChapter({ cacheKey: `demo::${first.serverBaseUrl}::12`, serverBaseUrl: first.serverBaseUrl, isDemo: true, id: 12, name: chapter.chapterName, chapterNumber: 1, mangaId: 42, mangaTitle: "[Demo] Fixture", sourceOrder: 1, pageCount: 4, pages: ["0", "1", "2", "3"], cachedUrls: [], cachedAt: Date.now(), totalSizeBytes: 0, lastPageRead: 0, isRead: false });
    await saveProgressIntent(demo, { ...reading(3), chapter: { ...chapter, mangaTitle: "[Demo] Fixture" } });
    await synchronizeProgress(demo);
    expect(await getCachedChapter(first.serverBaseUrl, 12)).toMatchObject({ isRead: false, lastPageRead: 1, mangaTitle: "Fixture" });
    expect(await getCachedChapter(first.serverBaseUrl, 12, true)).toMatchObject({ isRead: true, lastPageRead: 3, mangaTitle: "[Demo] Fixture" });
    expect((await getReadingHistory(first.serverBaseUrl))[0]).toMatchObject({ isDemo: false, lastPageRead: 1 });
    expect(await projectChapterProgress(demo, { ...remoteChapter(), manga: { title: "[Demo] Fixture" } })).toMatchObject({ isRead: true, lastPageRead: 3 });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("keeps removed history hidden while its reading progress is pending and after acknowledgement", async () => {
    await saveProgressIntent(first, reading(1));
    await storage.setProgressHistoryHidden(first, 12);
    expect((await readProgressHistory(first))[0]).toMatchObject({ isHidden: true, lastPageRead: 1 });
    await synchronizeProgress(first);
    expect((await readProgressHistory(first))[0]).toMatchObject({ isHidden: true, lastPageRead: 1 });
    expect(servers.get(first.serverBaseUrl)!.lastPageRead).toBe(1);
  });

  it.each([true, false])("pauses on competing server edits and honors explicit resolution (use saved=%s)", async (useSaved) => {
    await saveProgressIntent(first, reading(1));
    servers.get(first.serverBaseUrl)!.lastPageRead = 2;
    await synchronizeProgress(first);
    expect(mocks.update).not.toHaveBeenCalled();
    expect((await getProgressOperations(first))[0].status).toBe("blocked");
    await resolveProgressConflict(first, 12, useSaved);
    expect(await getProgressOperations(first)).toHaveLength(0);
    expect(servers.get(first.serverBaseUrl)!.lastPageRead).toBe(useSaved ? 1 : 2);
    expect(mocks.update).toHaveBeenCalledTimes(useSaved ? 1 : 0);
  });

  it("retains automatic progress for review when an offline bookmark shares its outbox record", async () => {
    await saveProgressIntent(first, reading(1));
    await saveProgressIntent(first, { ...reading(0), kind: "explicit", patch: { isBookmarked: true } });
    servers.get(first.serverBaseUrl)!.lastPageRead = 2;
    await synchronizeProgress(first);
    expect(mocks.update).not.toHaveBeenCalled();
    expect((await getProgressOperations(first))[0]).toMatchObject({ status: "blocked", patch: { lastPageRead: 1, isBookmarked: true } });
    await resolveProgressConflict(first, 12, false);
    expect(mocks.update).not.toHaveBeenCalled();
    expect(await getProgressOperations(first)).toHaveLength(0);
  });

  it("uses the exact observed state for a conditional write and retains a concurrent conflict", async () => {
    const server = servers.get(first.serverBaseUrl)!;
    server.lastReadAt = 1;
    vi.mocked(supportsConditionalProgress).mockResolvedValueOnce(true);
    mocks.update.mockImplementationOnce(async (_server, input) => {
      expect(input.expectedProgress).toEqual({ isRead: false, isBookmarked: false, lastPageRead: 0, lastReadAt: "1" });
      server.lastPageRead = 2;
      return { updateChapter: null };
    });
    await saveProgressIntent(first, reading(1));
    await synchronizeProgress(first);
    expect(server.lastPageRead).toBe(2);
    expect((await getProgressOperations(first))[0]).toMatchObject({ status: "blocked", patch: { lastPageRead: 1 } });
    expect(mocks.update).toHaveBeenCalledOnce();
  });

  it("replays an offline position when the server recorded a new visit without changing its position", async () => {
    const server = servers.get(first.serverBaseUrl)!;
    server.lastReadAt = 10;
    const { progressBaseline } = await projectChapterProgress(first, server);
    await saveProgressIntent(first, { ...reading(1), baseline: progressBaseline });
    server.lastReadAt = 12;
    await synchronizeProgress(first);
    expect(mocks.update).toHaveBeenCalledOnce();
    expect(server.lastPageRead).toBe(1);
    expect(await getProgressOperations(first)).toEqual([]);
  });

  it("does not let a delayed conflict choice overwrite a newer reset", async () => {
    await saveProgressIntent(first, reading(1));
    servers.get(first.serverBaseUrl)!.lastPageRead = 2;
    await synchronizeProgress(first);
    let finish!: () => void;
    mocks.read.mockImplementationOnce(async (server: string) => {
      await new Promise<void>((resolve) => { finish = resolve; });
      return { chapter: structuredClone(servers.get(server)!) };
    });
    const choice = resolveProgressConflict(first, 12, false);
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
    await saveProgressIntent(first, { ...reading(0), kind: "explicit", patch: { isRead: false, lastPageRead: 0 } });
    finish();
    await expect(choice).rejects.toThrow("changed while you were reviewing");
    expect((await getProgressHead(first, 12))!.patch).toEqual({ isRead: false, lastPageRead: 0 });
    expect(mocks.update).not.toHaveBeenCalled();
  });
});

it("incognito reading creates no progress, history or tracker work but explicit actions remain available", async () => {
  mocks.active.experience.incognito = true;
  expect(await saveProgressIntent(first, reading(3))).toMatchObject({ accepted: false, reason: "incognito" });
  expect(await getProgressOperations(first)).toEqual([]);
  expect(await getProgressHead(first, 12)).toBeUndefined();
  expect(await getReadingHistory(first.serverBaseUrl)).toEqual([]);
  await writeChapterProgress(first, 12, { isBookmarked: true }, { fallback: chapter });
  expect(mocks.update).toHaveBeenCalledTimes(1);
});

function duplicateFixture() {
  mocks.active.experience.duplicateReadLibraries[first.key] = true;
  const peer = { ...remoteChapter(), id: 13, name: 'Chapter 1 · B', sourceOrder: 2, lastPageRead: 2 };
  mocks.read.mockImplementation(async (_server: string, id: number) => ({ chapter: structuredClone(id === 13 ? peer : servers.get(first.serverBaseUrl)!) }));
  mocks.update.mockImplementation(async (_server: string, input: { id: number; patch: object }) => {
    const target = input.id === 13 ? peer : servers.get(first.serverBaseUrl)!;
    Object.assign(target, input.patch); return { updateChapter: { chapter: structuredClone(target) } };
  });
  mocks.peers.mockImplementation(async () => ({ chapters: { totalCount: 2, pageInfo: { hasNextPage: false }, nodes: [servers.get(first.serverBaseUrl)!, peer] } }));
  return peer;
}
it('retries duplicate discovery after an outage without losing the original completion', async () => {
  const peer = duplicateFixture(); mocks.peers.mockRejectedValueOnce(new Error('temporary lookup outage'));
  await saveProgressIntent(first, reading(3)); await synchronizeProgress(first);
  expect((await getProgressOperations(first))).toHaveLength(1); expect(servers.get(first.serverBaseUrl)!.isRead).toBe(true); expect(peer.isRead).toBe(false);
  await synchronizeProgress(first); expect(await getProgressOperations(first)).toEqual([]); expect(peer).toMatchObject({ isRead: true, lastPageRead: 2 });
  const history = await getReadingHistory(first.serverBaseUrl); expect(history.map(item => item.chapterId)).toEqual([12]);
});
it('a primary reset cancels its duplicate read while retaining a coalesced bookmark edit', async () => {
  const peer = duplicateFixture(); await saveProgressIntent(first, reading(3));
  const original = (await getProgressOperations(first))[0];
  const identity = { ...chapter, chapterId: 13, chapterName: peer.name, sourceOrder: 2 };
  await saveProgressIntent(first, { kind: 'reading', chapter: identity, baseline: { isRead: false, lastPageRead: 2 }, patch: { isRead: true }, duplicateOf: { chapterId: 12, epoch: original.epoch, sequence: original.sequence } });
  await saveProgressIntent(first, { kind: 'explicit', chapter: identity, baseline: { isRead: false, lastPageRead: 2 }, patch: { isBookmarked: true } });
  await saveProgressIntent(first, { kind: 'explicit', chapter, baseline: { isRead: false, lastPageRead: 0 }, patch: { isRead: false, lastPageRead: 0 } });
  await synchronizeProgress(first);
  expect(peer).toMatchObject({ isRead: false, lastPageRead: 2, isBookmarked: true });
  expect(mocks.update.mock.calls.filter(([, input]) => input.id === 13).map(([, input]) => input.patch)).toEqual([{ isBookmarked: true }]);
});

it("reconciles a committed migration patch after a lost response without cleanup, duplicate marking or replay",async()=>{
  mocks.active.experience.duplicateReadLibraries[first.key]=true;
  Object.assign(mocks.active.experience,{downloads:{removeAfterMarkedRead:true}});
  mocks.update.mockImplementationOnce(async()=>{
    servers.get(first.serverBaseUrl)!.isRead=true;
    throw Error("Response lost");
  });
  try {
    const result=await writeChapterProgress(first,12,{isRead:true},{fallback:chapter,migration:{check:()=>{}},
      recoveryBaseline:{isRead:false,isBookmarked:false,lastPageRead:0,lastReadAt:""}});
    expect(result.acknowledged).toBe(true);
    await synchronizeProgress(first);
    expect(await getProgressOperations(first)).toHaveLength(0);
    expect(mocks.peers).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenCalledTimes(1);
  }finally{Reflect.deleteProperty(mocks.active.experience,"downloads");}
});
it("does not send an unguarded migration position or overwrite a newer reading session",async()=>{
  const transfer={fallback:chapter,migration:{check:()=>{}},
    recoveryBaseline:{isRead:false,isBookmarked:false,lastPageRead:0,lastReadAt:""}};
  await expect(writeChapterProgress(first,12,{lastPageRead:1},transfer)).rejects.toThrow("guard page");
  servers.get(first.serverBaseUrl)!.lastPageRead=2;
  await expect(writeChapterProgress(first,12,{lastPageRead:1},transfer)).rejects.toThrow("position changed");
  expect(mocks.update).not.toHaveBeenCalled();
});

it("does not send an existing queued edit through an open KOReader review", async () => {
  await saveProgressIntent(first, reading(1));
  const release = holdChapterSync(first,12);
  try {
    await synchronizeProgress(first);
    expect(mocks.update).not.toHaveBeenCalled();
    expect(await getProgressOperations(first)).toHaveLength(1);
  } finally { release(); }
  await synchronizeProgress(first);
  expect(mocks.update).toHaveBeenCalledTimes(1);
});

it.each([true,false])("position review retains tracker consent only for the original library (same=%s)",async same=>{
  await saveProgressIntent(first, reading(3));
  const original = rememberedLibrary(first.serverBaseUrl);
  try {
    if (!same) vi.mocked(rememberedLibrary).mockReturnValue({ ...original!,marker:"22222222-2222-4222-8222-222222222222" });
    await resolveProgressConflict(first,12,true);
    const target = progressBackend(first.serverBaseUrl);
    const due = await storage.getPendingTracking(target);
    expect(due).toHaveLength(same ? 1 : 0);
    if(same) expect(due[0]).toMatchObject({ trackingProfile:"reader",trackingOrigin:"reader" });
    expect(servers.get(first.serverBaseUrl)!.isRead).toBe(true);
  } finally { vi.mocked(rememberedLibrary).mockReturnValue(original); }
});

it.each([false,true])("a recovered read only updates the reviewed chapter (lost reply=%s)",async lost=>{
  mocks.active.experience.duplicateReadLibraries[first.key]=true;
  Object.assign(mocks.active.experience,{downloads:{removeAfterMarkedRead:true,cleanupTarget:"both"}});
  if(lost)mocks.update.mockImplementationOnce(async()=>{
    Object.assign(servers.get(first.serverBaseUrl)!,{isRead:true,lastPageRead:3});
    throw Error("Reply lost");
  });
  try {
    const saved=await saveProgressIntent(first,{kind:"explicit",chapter,baseline:{isRead:false,lastPageRead:0},
      recoveryKey:"fixture",patch:{isRead:true,lastPageRead:3},
      recoveryBaseline:{isRead:false,isBookmarked:false,lastPageRead:0,lastReadAt:""}});
    expect(saved.accepted).toBe(true);
    expect((await getProgressOperations(first))[0].cleanupTarget).toBe("none");
    await synchronizeProgress(first);
    await synchronizeProgress(first);
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(mocks.peers).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(await storage.getPendingTracking(first)).toEqual([]);
    const ops=await getProgressOperations(first);
    if(lost)expect(ops[0]?.status).toBe("blocked");
    else expect(ops).toHaveLength(0);
  } finally {Reflect.deleteProperty(mocks.active.experience,"downloads");}
});
