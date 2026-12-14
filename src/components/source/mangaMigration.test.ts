vi.mock("../../api/suwayomi/progressGuard",()=>({supportsConditionalProgress:async()=>true}));
vi.mock("../../api/suwayomi/librarySession", async original=>({...await original<typeof import("../../api/suwayomi/librarySession")>(),rememberedLibrary:()=>({marker:"11111111-1111-4111-8111-111111111111"}),assertLibrarySession:vi.fn()}));
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { bookNoteScope, getBookNoteDraft, saveBookNoteDraft } from "../../features/manga/bookNoteStorage";
import { readBookNote } from "../../features/manga/bookNoteSync";
import { progressBackend } from "../../api/suwayomi/backendIdentity";
import { getProgressHeads } from "../../api/suwayomi/progressStorage";
import { writeChapterProgress } from "../../api/suwayomi/progressSync";
import { canReplaceMigration, executeMangaMigration, MigrationError, prepareMangaMigration } from "./mangaMigration";

const mocks = vi.hoisted(() => ({ settings: { serverBaseUrl: "http://fixture.example", mockMode: false }, sdk: {
  RefreshMigrationTarget: vi.fn(), GetMigrationManga: vi.fn(), GetMigrationChapters: vi.fn(), ToggleMangaLibrary: vi.fn(), UpdateMangaCategories: vi.fn(),
  GetMangaNotes: vi.fn(), SaveBookNoteRevision: vi.fn(),
} }));
vi.mock("../../api/graphql/client", () => ({ createGraphqlClient: vi.fn(() => mocks.sdk) }));
vi.mock("../../stores/useSettingsStore", () => ({ useSettingsStore: { getState: () => mocks.settings } }));
vi.mock("../../api/suwayomi/progressStorage", () => ({ getProgressHeads: vi.fn() }));
vi.mock("../../api/suwayomi/progressSync", () => ({ writeChapterProgress: vi.fn(), synchronizeProgress: vi.fn(), progressChapterIdentity: (chapter: any) => ({ chapterId: chapter.id, chapterName: chapter.name, chapterNumber: chapter.chapterNumber, mangaId: chapter.mangaId, mangaTitle: chapter.manga.title, sourceOrder: chapter.sourceOrder, pageCount: chapter.pageCount }) }));

const backend = progressBackend("http://fixture.example");
const chapter = (id: number, mangaId: number, number: number, state = {}) => ({ id, mangaId, name: `Chapter ${number}`, chapterNumber: number, sourceOrder: number, pageCount: 10, lastReadAt:"0", isRead: false, isBookmarked: false, lastPageRead: 0, ...state });
let titles: Map<number, { id: number; title: string; sourceId: string; inLibrary: boolean; categories: { edges: { node: { id: number } }[] }; chapters: ReturnType<typeof chapter>[] }>;
let events: string[];
let notes: Map<number, string>;
const selected = () => new Set([101, 102]);
beforeEach(() => {
  vi.resetAllMocks(); mocks.settings.serverBaseUrl = backend.serverBaseUrl; mocks.settings.mockMode = false; events = [];
  vi.stubGlobal("indexedDB", new IDBFactory()); notes = new Map();
  const revisions = new Map<number, { key: string; value: string }[]>();
  mocks.sdk.GetMangaNotes.mockImplementation(async ({ id }) => ({ manga: {
    id, meta: [{ key: "yomikura.notes.v1", value: notes.get(id) ?? "" }, ...(revisions.get(id) ?? [])],
  } }));
  mocks.sdk.SaveBookNoteRevision.mockImplementation(async ({ input }) => {
    const { mangaIds: [mangaId], metas } = input.items[0];
    revisions.set(mangaId, [...(revisions.get(mangaId) ?? []), ...metas]);
    return { setMangaMetas: { metas: metas.map((row: { key: string; value: string }) => ({ mangaId, ...row })) } };
  });
  titles = new Map([
    [1, { id: 1, title: "Original", sourceId: "old", inLibrary: true, categories: { edges: [{ node: { id: 0 } }, { node: { id: 5 } }] }, chapters: [chapter(101, 1, 1, { isRead: true }), chapter(102, 1, 2, { isBookmarked: true, lastPageRead: 3 })] }],
    [2, { id: 2, title: "Destination", sourceId: "new", inLibrary: false, categories: { edges: [{ node: { id: 8 } }] }, chapters: [chapter(201, 2, 1), chapter(202, 2, 2)] }],
  ]);
  vi.mocked(getProgressHeads).mockResolvedValue([]);
  mocks.sdk.RefreshMigrationTarget.mockImplementation(async ({ input }) => { events.push("refresh"); return { fetchMangaAndChapters: { manga: { id: input.id }, chapters: [] } }; });
  mocks.sdk.GetMigrationManga.mockImplementation(async ({ id }) => {
    const { chapters: _chapters, ...manga } = titles.get(id)!; return { manga: { ...structuredClone(manga), categories: { nodes: manga.categories.edges.map((edge) => ({ id: edge.node.id })) } } };
  });
  mocks.sdk.GetMigrationChapters.mockImplementation(async ({ mangaId }) => {
    const nodes = structuredClone(titles.get(mangaId)!.chapters); return { chapters: { totalCount: nodes.length, pageInfo: { hasNextPage: false, endCursor: null }, nodes } };
  });
  mocks.sdk.ToggleMangaLibrary.mockImplementation(async ({ input }) => {
    events.push(`library:${input.id}:${input.patch.inLibrary}`);
    titles.get(input.id)!.inLibrary = input.patch.inLibrary;
    return { updateManga: { manga: { id: input.id, inLibrary: input.patch.inLibrary } } };
  });
  mocks.sdk.UpdateMangaCategories.mockImplementation(async ({ input }) => {
    events.push("categories"); const manga = titles.get(input.id)!;
    manga.categories.edges = [...new Set([...manga.categories.edges.map((edge) => edge.node.id), ...input.patch.addToCategories])].map((id) => ({ node: { id: Number(id) } }));
    return { updateManga: { manga: { id: input.id } } };
  });
  vi.mocked(writeChapterProgress).mockImplementation(async (_backend, id, patch) => {
    events.push(`progress:${id}`); Object.assign(titles.get(2)!.chapters.find((item) => item.id === id)!, patch); return { acknowledged: true };
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("migration review and safety", () => {
  it("copies categories alone without changing chapter progress or removing the original", async () => {
    titles.get(2)!.chapters = [];
    const review = await prepareMangaMigration(backend, 1, 2);
    await executeMangaMigration(review, new Set(), "copy", { chapters: false, categories: true });
    expect(writeChapterProgress).not.toHaveBeenCalled();
    expect(titles.get(2)!.categories.edges.map((edge) => edge.node.id)).toEqual([8, 5]);
    expect(titles.get(1)!.inLibrary).toBe(true);
  });
  it("copies chapter data alone while leaving destination categories unchanged", async () => {
    const review = await prepareMangaMigration(backend, 1, 2);
    await executeMangaMigration(review, selected(), "copy", { chapters: true, categories: false });
    expect(titles.get(2)!.chapters[0].isRead).toBe(true);
    expect(mocks.sdk.UpdateMangaCategories).not.toHaveBeenCalled();
    expect(titles.get(2)!.categories.edges).toEqual([{ node: { id: 8 } }]);
  });
  it("cannot replace a book while excluding its existing chapter state or selecting no data", async () => {
    const review = await prepareMangaMigration(backend, 1, 2);
    expect(canReplaceMigration(review, selected(), { chapters: false, categories: true })).toBe(false);
    await expect(executeMangaMigration(review, selected(), "replace", { chapters: false, categories: true })).rejects.toThrow("complete");
    await expect(executeMangaMigration(review, selected(), "copy", { chapters: false, categories: false })).rejects.toThrow("Choose chapters or categories");
    expect(mocks.sdk.ToggleMangaLibrary).not.toHaveBeenCalled();
  });
  it("merges existing notes and an unsynced original draft before removing the original", async () => {
    notes.set(1, "Original thought"); notes.set(2, "Destination thought");
    await saveBookNoteDraft({ key: bookNoteScope(backend, 1, "Original"), value: "Device thought", base: "Original thought", pending: true, revision: "draft" });
    const review = await prepareMangaMigration(backend, 1, 2);
    expect(review.notes.value).toContain("Destination thought"); expect(review.notes.value).toContain("Device thought");
    await executeMangaMigration(review, selected(), "replace");
    expect(notes.get(1)).toBe("Original thought");
    expect((await readBookNote(mocks.sdk, 2)).versions).toEqual([review.notes.value]);
    expect(await getBookNoteDraft(bookNoteScope(backend, 2, "Destination"))).toMatchObject({ value: review.notes.value, pending: false });
    expect(titles.get(1)!.inLibrary).toBe(false);
  });
  it("keeps the original when its note changes after review or the copy is unconfirmed", async () => {
    notes.set(1, "Original thought"); let review = await prepareMangaMigration(backend, 1, 2); notes.set(1, "New thought");
    await expect(executeMangaMigration(review, selected(), "replace")).rejects.toThrow("notes changed");
    expect(titles.get(1)!.inLibrary).toBe(true);
    review = await prepareMangaMigration(backend, 1, 2);
    mocks.sdk.SaveBookNoteRevision.mockResolvedValueOnce({ setMangaMetas: { metas: [] } });
    await expect(executeMangaMigration(review, selected(), "replace")).rejects.toThrow("did not confirm");
    expect(titles.get(1)!.inLibrary).toBe(true);
    expect(await getBookNoteDraft(bookNoteScope(backend, 2, "Destination"))).toMatchObject({ value: "New thought", pending: true });
  });
  it("refreshes destination data and loads every chapter page before review, without changing membership", async () => {
    mocks.sdk.GetMigrationChapters.mockImplementation(async ({ mangaId, after }) => {
      const chapters = titles.get(mangaId)!.chapters;
      return { chapters: { totalCount: 2, pageInfo: { hasNextPage: !after, endCursor: after ? null : "next" }, nodes: structuredClone(after ? chapters.slice(1) : chapters.slice(0, 1)) } };
    });
    const review = await prepareMangaMigration(backend, 1, 2);
    expect(events).toEqual(["refresh"]); expect(review.rows).toHaveLength(2);
    expect(mocks.sdk.GetMigrationChapters).toHaveBeenCalledTimes(4);
    expect(mocks.sdk.ToggleMangaLibrary).not.toHaveBeenCalled();
  });

  it("rejects self-migration before fetching or writing", async () => {
    await expect(prepareMangaMigration(backend, 1, 1)).rejects.toThrow("different title");
    expect(events).toEqual([]);
  });

  it("rejects empty targets and zero-match copies without changing library membership", async () => {
    titles.get(2)!.chapters = [];
    const review = await prepareMangaMigration(backend, 1, 2);
    expect(canReplaceMigration(review, selected())).toBe(false);
    await expect(executeMangaMigration(review, selected(), "copy")).rejects.toThrow("no safely matched");
    expect(mocks.sdk.ToggleMangaLibrary).not.toHaveBeenCalled();
  });

  it("copies selected read state, bookmarks, safe positions and category union while keeping the original", async () => {
    const review = await prepareMangaMigration(backend, 1, 2);
    const result = await executeMangaMigration(review, selected(), "copy");
    expect(result.mode).toBe("copy"); expect(titles.get(1)!.inLibrary).toBe(true); expect(titles.get(2)!.inLibrary).toBe(true);
    expect(titles.get(2)!.chapters).toMatchObject([{ isRead: true }, { isBookmarked: true, lastPageRead: 3 }]);
    expect(titles.get(2)!.categories.edges).toEqual([{ node: { id: 8 } }, { node: { id: 5 } }]);
    expect(writeChapterProgress).toHaveBeenCalledWith(backend, 201, { isRead: true }, expect.objectContaining({ requireAcknowledgment: true, fallback: expect.objectContaining({ chapterId: 201, mangaId: 2, mangaTitle: "Destination" }) }));
    expect(events).not.toContain("library:1:false");
  });

  it("removes the original only after copying and verifying every required state", async () => {
    const review = await prepareMangaMigration(backend, 1, 2);
    await executeMangaMigration(review, selected(), "replace");
    expect(events[events.length - 1]).toBe("library:1:false"); expect(titles.get(1)!.inLibrary).toBe(false);
    expect(events.indexOf("categories")).toBeGreaterThan(events.indexOf("progress:202"));
  });

  it("retains middle categories from the complete node collection", async () => {
    titles.get(1)!.categories.edges = [5, 6, 7].map((id) => ({ node: { id } }));
    const review = await prepareMangaMigration(backend, 1, 2);
    await executeMangaMigration(review, selected(), "copy");
    expect(titles.get(2)!.categories.edges.map((edge) => edge.node.id)).toEqual([8, 5, 6, 7]);
  });

  it("permits a selected partial copy and disables replacement", async () => {
    const review = await prepareMangaMigration(backend, 1, 2);
    expect(canReplaceMigration(review, new Set([101]))).toBe(false);
    await expect(executeMangaMigration(review, new Set([101]), "replace")).rejects.toThrow("complete");
    await executeMangaMigration(review, new Set([101]), "copy");
    expect(titles.get(2)!.chapters[1].isBookmarked).toBe(false); expect(titles.get(1)!.inLibrary).toBe(true);
  });

  it("blocks replacement when a partial page position cannot be mapped", async () => {
    titles.get(2)!.chapters[1].pageCount = 20;
    const review = await prepareMangaMigration(backend, 1, 2);
    expect(review.rows[1].positionSkipped).toBe(true); expect(canReplaceMigration(review, selected())).toBe(false);
    await executeMangaMigration(review, selected(), "copy");
    expect(titles.get(2)!.chapters[1]).toMatchObject({ isBookmarked: true, lastPageRead: 0 });
  });

  it("keeps the original on a partial write failure, then retries idempotently", async () => {
    const review = await prepareMangaMigration(backend, 1, 2);
    vi.mocked(writeChapterProgress).mockImplementationOnce(async (_backend, id, patch) => {
      Object.assign(titles.get(2)!.chapters.find((chapter) => chapter.id === id)!, patch); return { acknowledged: true };
    }).mockRejectedValueOnce(new Error("not acknowledged"));
    await expect(executeMangaMigration(review, selected(), "replace")).rejects.toThrow("not acknowledged");
    expect(titles.get(1)!.inLibrary).toBe(true);
    await expect(executeMangaMigration(review,selected(),"replace")).rejects.toThrow("earlier transfer");
    const retry=await prepareMangaMigration(backend,1,2);
    expect(retry.prior[0].stage).toBe("Copying chapters");
    await executeMangaMigration(retry,selected(),"replace",{categories:true,chapters:true,reconcile:true});
    expect(titles.get(1)!.inLibrary).toBe(false);
  });

  it("does not treat an acknowledgement without confirmed state as a complete transfer", async () => {
    vi.mocked(writeChapterProgress).mockResolvedValue({ acknowledged: true });
    const review = await prepareMangaMigration(backend, 1, 2);
    await expect(executeMangaMigration(review, selected(), "replace")).rejects.toThrow("not confirmed");
    expect(titles.get(1)!.inLibrary).toBe(true);
  });

  it("does not use pending target intent as proof of a server-confirmed copy", async () => {
    const targetChapter = titles.get(2)!.chapters[0];
    vi.mocked(getProgressHeads).mockResolvedValue([{ chapter: { chapterId: 201, chapterName: targetChapter.name, chapterNumber: 1, mangaId: 2, mangaTitle: "Destination", sourceOrder: 1, pageCount: 10 }, sequence: 1, acknowledgedSequence: 0, patch: { isRead: true, lastPageRead: 0 } } as any]);
    const review = await prepareMangaMigration(backend, 1, 2);
    await expect(executeMangaMigration(review, selected(), "replace")).rejects.toThrow("not confirmed");
    expect(titles.get(1)!.inLibrary).toBe(true);
  });

  it("requires server proof of a pending partial position even when the patch is already coalesced", async () => {
    titles.get(1)!.chapters[1].isBookmarked = false;
    const targetChapter = titles.get(2)!.chapters[1];
    vi.mocked(getProgressHeads).mockResolvedValue([{ chapter: { chapterId: 202, chapterName: targetChapter.name, chapterNumber: 2, mangaId: 2, mangaTitle: "Destination", sourceOrder: 2, pageCount: 10 }, sequence: 1, acknowledgedSequence: 0, patch: { isRead: false, lastPageRead: 3 } } as any]);
    const review = await prepareMangaMigration(backend, 1, 2);
    expect(review.rows[1].patch).toEqual({});
    await expect(executeMangaMigration(review, selected(), "replace")).rejects.toThrow("not confirmed");
    expect(titles.get(1)!.inLibrary).toBe(true);
  });

  it("keeps the original when destination chapters change during copying", async () => {
    const review = await prepareMangaMigration(backend, 1, 2);
    vi.mocked(writeChapterProgress).mockImplementationOnce(async (_backend, id, patch) => {
      Object.assign(titles.get(2)!.chapters.find((chapter) => chapter.id === id)!, patch);
      titles.get(2)!.chapters[0].pageCount = 15; return { acknowledged: true };
    });
    await expect(executeMangaMigration(review, selected(), "replace")).rejects.toThrow("chapters changed during");
    expect(titles.get(1)!.inLibrary).toBe(true);
  });

  it("rejects changed source progress and destination structure after review", async () => {
    const review = await prepareMangaMigration(backend, 1, 2);
    titles.get(1)!.chapters[0].lastPageRead = 4;
    await expect(executeMangaMigration(review, selected(), "replace")).rejects.toThrow("changed after");
    expect(mocks.sdk.ToggleMangaLibrary).not.toHaveBeenCalled();
    titles.get(1)!.chapters[0].lastPageRead = 0; titles.get(2)!.chapters[0].pageCount = 15;
    await expect(executeMangaMigration(review, selected(), "replace")).rejects.toThrow("changed after");
  });

  it("keeps the original if its progress changes during the copy", async () => {
    const review = await prepareMangaMigration(backend, 1, 2);
    vi.mocked(writeChapterProgress).mockImplementationOnce(async (_backend, id, patch) => {
      Object.assign(titles.get(2)!.chapters.find((chapter) => chapter.id === id)!, patch);
      titles.get(1)!.chapters[0].lastPageRead = 9; return { acknowledged: true };
    });
    await expect(executeMangaMigration(review, selected(), "replace")).rejects.toThrow("changed during");
    expect(titles.get(1)!.inLibrary).toBe(true);
  });

  it("rejects unstable pagination instead of accepting an incomplete mapping", async () => {
    mocks.sdk.GetMigrationChapters.mockImplementation(async ({ mangaId, after }) => ({ chapters: { totalCount: after ? 3 : 2, pageInfo: { hasNextPage: true, endCursor: "same" }, nodes: [structuredClone(titles.get(mangaId)!.chapters[0])] } }));
    await expect(prepareMangaMigration(backend, 1, 2)).rejects.toThrow("changed during loading");
    expect(mocks.sdk.ToggleMangaLibrary).not.toHaveBeenCalled();
  });

  it("stops further writes when the selected backend changes during copying", async () => {
    const review = await prepareMangaMigration(backend, 1, 2);
    vi.mocked(writeChapterProgress).mockImplementationOnce(async () => { mocks.settings.serverBaseUrl = "http://other.example"; return { acknowledged: true }; });
    await expect(executeMangaMigration(review, selected(), "replace")).rejects.toThrow("server changed");
    expect(events).not.toContain("library:1:false"); expect(mocks.sdk.UpdateMangaCategories).not.toHaveBeenCalled();
  });

  it("resolves a lost removal response from confirmed server membership", async () => {
    const review = await prepareMangaMigration(backend, 1, 2);
    mocks.sdk.ToggleMangaLibrary.mockImplementation(async ({ input }) => {
      titles.get(input.id)!.inLibrary = input.patch.inLibrary;
      if (!input.patch.inLibrary) throw new Error("response lost");
      return { updateManga: { manga: { id: input.id, inLibrary: true } } };
    });
    await expect(executeMangaMigration(review, selected(), "replace")).resolves.toMatchObject({ mode: "replace" });
    expect(titles.get(1)!.inLibrary).toBe(false);
  });

  it("reports uncertain membership honestly when removal and its follow-up check fail", async () => {
    const review = await prepareMangaMigration(backend, 1, 2);
    mocks.sdk.ToggleMangaLibrary.mockImplementation(async ({ input }) => {
      if (!input.patch.inLibrary) {
        mocks.sdk.GetMigrationManga.mockRejectedValue(new Error("offline")); throw new Error("response lost");
      }
      titles.get(input.id)!.inLibrary = true; return { updateManga: { manga: { id: input.id, inLibrary: true } } };
    });
    const failure = await executeMangaMigration(review, selected(), "replace").catch((error) => error);
    expect(failure).toBeInstanceOf(MigrationError); expect(failure.original).toBe("unknown");
  });
});

describe("durable migration ownership",()=>{
  it("holds an interrupted transfer across profiles and rejects a stale review after another writer advances",async()=>{
    const {startReceipt,receiptsFor,migrationScope}=await import("./migrationJournal");
    const prepared=await prepareMangaMigration(backend,1,2);
    const plan={...prepared,profile:"one"};
    const receipt=await startReceipt(plan,"copy",2);
    const scope=migrationScope(backend,"one");
    const prior=await receiptsFor(scope);
    expect(prior[0].stage).toBe("Adding destination");
    await expect(startReceipt({...plan,profile:"two",prior},"copy",2,true)).rejects.toThrow("earlier transfer");
    expect(await receiptsFor(migrationScope(backend,"two"))).toEqual([]);
    await receipt.stage("Copying chapters");
    await expect(startReceipt({...plan,prior},"copy",2,true)).rejects.toThrow("earlier transfer");
    expect((await receiptsFor(scope))[0].stage).toBe("Copying chapters");
    expect(await receiptsFor(migrationScope({...backend,libraryId:"replacement"},"one"))).toEqual([]);
    expect(mocks.sdk.ToggleMangaLibrary).not.toHaveBeenCalled();
  });
  it("never retries an uncertain original removal even with the retry checkbox",async()=>{
    const {startReceipt}=await import("./migrationJournal");
    const prepared=await prepareMangaMigration(backend,1,2);
    const receipt=await startReceipt(prepared,"replace",2);
    await receipt.stage("Removing original");
    const fresh=await prepareMangaMigration(backend,1,2);
    await expect(executeMangaMigration(fresh,selected(),"replace",{chapters:true,categories:true,reconcile:true}))
      .rejects.toThrow("earlier transfer");
    expect(mocks.sdk.ToggleMangaLibrary).not.toHaveBeenCalled();
    expect(writeChapterProgress).not.toHaveBeenCalled();
  });
  it("retains the original if the destination changes its edition under the same numeric ID",async()=>{
    const review=await prepareMangaMigration(backend,1,2);
    Object.assign(titles.get(2)!,{url:"/different-edition"});
    await expect(executeMangaMigration(review,selected(),"replace")).rejects.toThrow("changed after");
    expect(mocks.sdk.ToggleMangaLibrary).not.toHaveBeenCalled();
  });
});
