// @vitest-environment happy-dom
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { bookNoteScope, getBookNoteDraft, saveBookNoteDraft } from "../../features/manga/bookNoteStorage";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { progressBackend } from "./backendIdentity";
import { readLibraryIdentity } from "./libraryIdentity";
import { assertLibrarySession, rememberLibrary } from "./librarySession";
import { getCachedChapter, getOwnedCachedPage, saveCachedChapter } from "./offlineCache";
import { enqueueProgress, getProgressOperations } from "./progressStorage";
import { relinkRemoteLibrary, remoteRelinkChoices } from "./remoteLibraryContinuity";
import { pendingRemoteLibraryMove } from "./remoteLibraryLocations";

vi.mock("./libraryIdentity", async (load) => {
  const original = await load<typeof import("./libraryIdentity")>();
  return { ...original, readLibraryIdentity: vi.fn(), verifyLibraryIdentity: vi.fn(async (server: string, expected: { marker: string }) => {
    if ((await vi.mocked(readLibraryIdentity)(server))?.marker !== expected.marker) throw new Error("The library changed during the operation.");
  }) };
});
vi.mock("../../stores/settingsStorage", () => ({ createSettingsStorage: () => localStorage }));

const from = "https://old-fixture.example/suwayomi";
const to = "https://moved-fixture.example/reading";
const marker = "8ba96cab-7676-4c6c-bbe2-d542a49391e9";
const other = "d86e08f2-f5bd-4553-a7b7-9a6f9a17be14";
const chapter = { chapterId: 8, chapterName: "Chapter 1", chapterNumber: 1, mangaId: 10, mangaTitle: "Fixture book", sourceOrder: 0, pageCount: 2 };
const pagePath = "/api/v1/manga/10/chapter/0/page/0";
const cachedUrl = from + "/device-copy/verified-page";
const noteKey = (address: string) => bookNoteScope(progressBackend(address), chapter.mangaId, chapter.mangaTitle);
const saveChapter = (address: string, name: string, libraryId: string) => saveCachedChapter({
  id: chapter.chapterId, name, mangaId: chapter.mangaId, mangaTitle: chapter.mangaTitle,
  chapterNumber: chapter.chapterNumber, sourceOrder: chapter.sourceOrder, isRead: false, pageCount: 2,
  serverBaseUrl: address, libraryId, cacheKey: "", cachedAt: 1, totalSizeBytes: 10, pages: [pagePath], cachedUrls: [cachedUrl],
  networkUrls: [address + pagePath],
});

beforeEach(async () => {
  localStorage.clear();
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("caches", { open: async () => ({ match: async (url: string) => url === cachedUrl ? new Response("saved page") : undefined }) });
  vi.stubGlobal("navigator", { locks: { request: async (_name: string, work: () => Promise<unknown>) => work() } });
  vi.mocked(readLibraryIdentity).mockImplementation(async (address) => {
    if (address === from) throw new TypeError("Failed to fetch");
    return { marker };
  });
  rememberLibrary(from, { marker });
  rememberLibrary(to, { marker });
  useSettingsStore.setState({ ...useSettingsStore.getInitialState(), serverBaseUrl: to, connectionStatus: "connected", mockMode: false });
  await saveChapter(from, chapter.chapterName, marker);
  await saveBookNoteDraft({ key: noteKey(from), value: "Retained fixture note", base: "", revision: "draft", pending: true });
  await enqueueProgress(progressBackend(from), { kind: "reading", chapter, baseline: { isRead: false, lastPageRead: 0 }, patch: { lastPageRead: 1 }, epoch: 0 });
});

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

it("reuses saved bytes and retains pending progress and notes at the verified new address", async () => {
  expect(remoteRelinkChoices(to)).toEqual([from]);
  await relinkRemoteLibrary(from, to);
  expect(await getCachedChapter(from, chapter.chapterId)).toBeNull();
  expect(await getCachedChapter(to, chapter.chapterId)).toMatchObject({ libraryId: marker, networkUrls: [to + pagePath] });
  expect(await (await getOwnedCachedPage(to + pagePath, to))?.text()).toBe("saved page");
  expect(await getBookNoteDraft(noteKey(to))).toMatchObject({ value: "Retained fixture note", pending: true });
  expect(await getProgressOperations(progressBackend(to))).toMatchObject([{ backend: { serverBaseUrl: to }, patch: { lastPageRead: 1 } }]);
  expect(await getProgressOperations(progressBackend(from))).toHaveLength(0);
  expect(remoteRelinkChoices(to)).toEqual([]);
  await expect(assertLibrarySession(from, marker)).rejects.toThrow("has moved");
});

it("declines an unrelated library that reuses the chapter ID", async () => {
  rememberLibrary(to, { marker: other });
  await saveChapter(to, "Different chapter with the same ID", other);
  expect(remoteRelinkChoices(to)).toEqual([]);
  await expect(relinkRemoteLibrary(from, to)).rejects.toThrow("Connect to the same library");
  expect(await getCachedChapter(to, chapter.chapterId)).toMatchObject({ name: "Different chapter with the same ID", libraryId: other });
  expect(await getCachedChapter(from, chapter.chapterId)).toMatchObject({ libraryId: marker });
  expect(await getProgressOperations(progressBackend(to))).toHaveLength(0);
});

it("refuses to move data while both addresses serve the same marker", async () => {
  vi.mocked(readLibraryIdentity).mockResolvedValue({ marker });
  await expect(relinkRemoteLibrary(from, to)).rejects.toThrow("still served at the old address");
  expect(await getCachedChapter(to, chapter.chapterId)).toBeNull();
  expect(pendingRemoteLibraryMove(to)).toBeUndefined();
});

it("resumes a checkpoint after the destination changes during the first attempt", async () => {
  let checks = 0;
  vi.mocked(readLibraryIdentity).mockImplementation(async (address) => {
    if (address === from) throw new TypeError("Failed to fetch");
    return { marker: ++checks === 2 ? other : marker };
  });
  await expect(relinkRemoteLibrary(from, to)).rejects.toThrow("changed during the operation");
  expect(pendingRemoteLibraryMove(to)).toMatchObject({ from, to, marker });
  await expect(assertLibrarySession(to, marker)).rejects.toThrow("address change is in progress");
  await expect(assertLibrarySession(from, marker)).rejects.toThrow("address change is in progress");
  await relinkRemoteLibrary(from, to);
  expect(pendingRemoteLibraryMove(to)).toBeUndefined();
  expect(await getProgressOperations(progressBackend(to))).toHaveLength(1);
  expect(await getBookNoteDraft(noteKey(to))).toMatchObject({ pending: true });
});
