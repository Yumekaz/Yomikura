import { Sdk } from "./generated/graphql";
import type { TrackerRecordFieldsFragment } from "./generated/graphql";

// A high-fidelity mock implementation of the Suwayomi SDK
// Keep sample activity believable whenever Demo Sandbox Mode is opened. A fixed
// calendar date made an otherwise healthy history view look as if it were using
// stale server time.
const recentDemoTimestamp = () => new Date(Date.now() - 13 * 60_000).toISOString();
const demoCover = (name: string) => new URL(`demo/${name}.webp`, typeof document === "undefined" ? "http://localhost/" : document.baseURI).href;
const demoMembership = new Map<number, boolean>();
const demoCategoryMembership = new Map<number, number[]>();
const demoCategoryNodes = (id: number) => (demoCategoryMembership.get(id) ?? [1]).map((id) => ({ id }));
const demoBookmarks = new Map<number, boolean>();
const demoNotes = new Map<number, Map<string, string>>();
const demoSignedOut = new Set<number>();
const demoLibraryPolicy = { globalUpdateInterval: 12, excludeUnreadChapters: false, excludeNotStarted: false, excludeCompleted: false, updateMangas: false };
const demoCollections = [{ id: 1, name: "Default", order: 1, default: false, includeInUpdate: "UNSET", includeInDownload: "UNSET" }, { id: 2, name: "Favorites", order: 2, default: false, includeInUpdate: "UNSET", includeInDownload: "UNSET" }];
const demoDownloadPreferences = { downloadAsCbz: false, maxSourcesInParallel: 6, autoDownloadNewChapters: false, autoDownloadNewChaptersLimit: 0, excludeEntryWithUnreadChapters: true, autoDownloadIgnoreReUploads: false };
const demoTracks = new Map<number, TrackerRecordFieldsFragment[]>();
function sampleTrack(mangaId: number, trackerId = 1, remoteId = String(mangaId + 100000), title?: string): TrackerRecordFieldsFragment {
  return { id: mangaId * 10 + trackerId, mangaId, trackerId, remoteId, title: title ?? (mangaId === 10001 ? "The Paper Garden (Synced)" : "Moonlit Courier (Synced)"),
    lastChapterRead: 1, totalChapters: 24, score: 9, displayScore: "9", status: 1, remoteUrl: "https://anilist.co", private: false };
}
function tracksFor(mangaId: number) {
  if (!demoTracks.has(mangaId)) demoTracks.set(mangaId, mangaId === 10001 || mangaId === 10002 ? [sampleTrack(mangaId)] : []);
  return demoTracks.get(mangaId)!;
}

const mockImpl: any = {
  async YomikuraLibraryIdentity() {
    return { metas: { nodes: [{ key: "yomikura.library.identity.v1", value: "11111111-1111-4111-8111-111111111111" }] } };
  },
  async ConnectionTest() {
    return { __typename: "Query" };
  },

  async GetCategories() {
    return {
      categories: {
        nodes: demoCollections.map((item) => ({ ...item })),
      },
    };
  },

  async GetLibrary() {
    return {
      mangas: {
        pageInfo: { hasNextPage: false, endCursor: null },
        nodes: [
          {
            id: 10001,
            title: "[Demo] The Paper Garden",
            thumbnailUrl: demoCover("paper-garden"),
            unreadCount: 1,
            downloadCount: 0,
            sourceId: "mock-source", status: "COMPLETED", chapters: { totalCount: 1 }, inLibraryAt: "1780272000000",
            author: "Yomikura", artist: "Yomikura", genre: ["Demo", "Fantasy", "Indie"], source: { name: "Yomikura Playground" }, trackRecords: { totalCount: 0 },
            lastReadChapter: null,
            categories: { nodes: demoCategoryNodes(10001) },
          },
          {
            id: 10002,
            title: "[Demo] Moonlit Courier",
            thumbnailUrl: demoCover("moonlit-courier"),
            unreadCount: 1,
            downloadCount: 0,
            sourceId: "mock-source", status: "COMPLETED", chapters: { totalCount: 2 }, inLibraryAt: "1780272000001",
            author: "Yomikura", artist: "Yomikura", genre: ["Demo", "Fantasy", "Indie"], source: { name: "Yomikura Playground" }, trackRecords: { totalCount: 0 },
            lastReadChapter: {
              id: 20002, name: "Chapter 1: The Journey Begins", chapterNumber: 1,
              lastReadAt: recentDemoTimestamp(), lastPageRead: 0, pageCount: 2, isRead: false,
            },
            categories: { nodes: demoCategoryNodes(10002) },
          },
        ],
      },
    };
  },

  async GetLibraryInsights() {
    const result = await mockImpl.GetLibrary();
    return { mangas: { ...result.mangas, totalCount: result.mangas.nodes.length, nodes: result.mangas.nodes.map((book: any) => ({ ...book, genre: ["Fantasy", "Original stories"], trackRecords: { totalCount: 0 }, categories: { nodes: demoCollections.filter((item) => book.categories.nodes.some((node: any) => node.id === item.id)).map((item) => ({ id: item.id, name: item.name })) } })) } };
  },
  async GetReleaseSample() { return { chapters: { nodes: [] } }; },
  async ClearTemporaryLibraryImages({ input }: any) { return { clearCachedImages: { ...input } }; },
  async GetMangaDetails({ id }: any) {
    const isGarden = id === 10001;
    return {
      manga: {
        id,
        title: isGarden ? "[Demo] The Paper Garden" : "[Demo] Moonlit Courier",
        initialized: true,
        author: isGarden ? "Yomikura" : "Yomikura",
        artist: isGarden ? "Yomikura" : "Yomikura",
        description: isGarden
          ? "Above the old city, a gardener folds a small paper bird. By afternoon, the rooftop garden has a little more life than she remembers. An original illustrated sample, created for the Yomikura demo library."
          : "At the last mountain station, a courier receives a letter with no address. The night train is waiting. An original illustrated sample, created for the Yomikura demo library.",
        thumbnailUrl: isGarden
          ? demoCover("paper-garden")
          : demoCover("moonlit-courier"),
        status: "COMPLETED",
        genre: ["Demo", "Fantasy", "Indie"],
        inLibrary: demoMembership.get(id) ?? true,
        categories: { nodes: demoCategoryNodes(id), edges: demoCategoryNodes(id).map((node) => ({ node })) },
        source: { name: "Yomikura Playground" },
        sourceId: "mock-source",
        chapters: {
          edges: [
            {
              node: {
                id: isGarden ? 20001 : 20002,
                name: "Chapter 1: The Journey Begins",
                chapterNumber: 1,
                isRead: false,
                isBookmarked: false,
                pageCount: 2,
                lastPageRead: 0,
                sourceOrder: 1,
                isDownloaded: false,
                uploadDate: "2026-06-01",
                scanlator: "Yomikura",
              },
            },
          ],
        },
      },
    };
  },

  async GetChapter({ id }: any) {
    const isGarden = id === 20001;
    return {
      chapter: {
        id,
        name: "Chapter 1: The Journey Begins",
        isBookmarked: false,
        scanlator: null,
        uploadDate: recentDemoTimestamp(),
        chapterNumber: 1,
        isRead: false,
        lastPageRead: 0,
        lastReadAt: 0,
        pageCount: 2,
        sourceOrder: 1,
        mangaId: isGarden ? 10001 : 10002,
        manga: {
          title: isGarden ? "[Demo] The Paper Garden" : "[Demo] Moonlit Courier",
          chapters: {
            edges: [
              { node: { id, chapterNumber: 1 } },
            ],
          },
        },
      },
    };
  },

  async GetMigrationManga({ id }: any) {
    const { manga } = await mockImpl.GetMangaDetails({ id });
    return { manga: { id, title: manga.title, sourceId: "mock-source", inLibrary: demoMembership.get(id) ?? true, categories: manga.categories } };
  },
  async GetMigrationChapters({ mangaId }: any) {
    const { manga } = await mockImpl.GetMangaDetails({ id: mangaId });
    const nodes = manga.chapters.nodes.map((node: any) => ({ ...node, mangaId, pageCount: 2, lastPageRead: 0, sourceOrder: 1 }));
    return { chapters: { totalCount: nodes.length, pageInfo: { hasNextPage: false, endCursor: null }, nodes } };
  },
  async GetReadingChapters({ mangaId }: any) {
    const { chapters } = await mockImpl.GetMigrationChapters({ mangaId });
    return { chapters };
  },
  async FetchChapters({ input }: any) {
    const { chapters } = await mockImpl.GetMigrationChapters({ mangaId: input.mangaId });
    return { fetchChapters: { chapters: chapters.nodes } };
  },
  async ProgressUpdateCapability() {
    return { __type: { inputFields: [] } };
  },
  async RefreshMigrationTarget({ input }: any) {
    const { chapters } = await mockImpl.GetMigrationChapters({ mangaId: input.id });
    return { fetchMangaAndChapters: { manga: { id: input.id }, chapters: chapters.nodes.map(({ id }: any) => ({ id })) } };
  },

  async FetchChapterPages({ input }: any) {
    const title = input.chapterId === 20001 ? "paper-garden" : "moonlit-courier";
    return {
      fetchChapterPages: {
        pages: [
          demoCover(title),
          demoCover(`${title}-page`),
        ],
      },
    };
  },

  async GetExtensions() {
    return {
      extensions: {
        totalCount: 2,
        pageInfo: { hasNextPage: false, endCursor: null },
        nodes: [
          {
            pkgName: "mock.playground.manga",
            name: "Yomikura Playground Source",
            lang: "en",
            isNsfw: false,
            isInstalled: true,
            iconUrl: "",
            versionName: "1.0.0",
            versionCodeLong: "1",
          },
          {
            pkgName: "mock.playground.nsfw",
            name: "Playground 18+ Catalog",
            lang: "en",
            isNsfw: true,
            isInstalled: true,
            iconUrl: "",
            versionName: "1.0.0",
            versionCodeLong: "1",
          },
        ],
      },
    };
  },

  async GetSources() {
    return {
      sources: {
        totalCount: 1,
        nodes: [
          {
            id: "mock-source",
            name: "Yomikura Playground",
            lang: "en",
            iconUrl: "",
            supportsLatest: true,
            isNsfw: false,
            isConfigurable: false,
            extension: {
              pkgName: "mock.playground.manga",
              isInstalled: true,
            },
          },
        ],
      },
    };
  },
  async GetExtensionState({ pkgName }: any) {
    const extension = (await mockImpl.GetExtensions()).extensions.nodes.find((item: any) => item.pkgName === pkgName);
    if (!extension) throw new Error("The extension is no longer listed.");
    return { extension: { ...extension, hasUpdate: extension.hasUpdate ?? false } };
  },

  async FetchSourceManga() {
    return {
      fetchSourceManga: {
        hasNextPage: false,
        mangas: [
          {
            id: 10001,
            title: "[Demo] The Paper Garden",
            thumbnailUrl: demoCover("paper-garden"),
            inLibrary: true,
            status: "COMPLETED",
          },
          {
            id: 10002,
            title: "[Demo] Moonlit Courier",
            thumbnailUrl: demoCover("moonlit-courier"),
            inLibrary: true,
            status: "ONGOING",
          },
        ],
      },
    };
  },

  async GetUpdates({ includeResume }: { includeResume?: boolean } = {}) {
    const { mangas } = await mockImpl.GetLibrary() as Awaited<ReturnType<Sdk["GetLibrary"]>>;
    const nodes = mangas.nodes.filter(({ id }) => demoMembership.get(id) ?? true).map((book, index) => ({
      id: book.id === 10001 ? 20001 : 20002,
      name: "Chapter 1: The Journey Begins",
      chapterNumber: 1,
      isRead: false,
      lastPageRead: 0,
      pageCount: 2,
      isDownloaded: false,
      uploadDate: new Date(Date.now() - (index + 1) * 3_600_000).toISOString(),
      fetchedAt: new Date(Date.now() - (index + 1) * 3_600_000).toISOString(),
      scanlator: "Yomikura",
      mangaId: book.id,
      manga: {
        id: book.id,
        title: book.title,
        inLibraryAt: String(Date.now() - 86_400_000),
        thumbnailUrl: book.thumbnailUrl,
        lastReadChapter: includeResume ? book.lastReadChapter : undefined,
      },
    }));
    return { chapters: { pageInfo: { hasNextPage: false, endCursor: null }, nodes } };
  },

  async GetHistory() {
    return {
      chapters: {
        pageInfo: { hasNextPage: false, endCursor: null },
        edges: [
          {
            node: {
              id: 20002,
              name: "Chapter 1: The Journey Begins",
              chapterNumber: 1,
              isRead: false,
              lastPageRead: 0,
              lastReadAt: recentDemoTimestamp(),
              scanlator: "Yomikura",
              mangaId: 10002,
              manga: {
                id: 10002,
                title: "[Demo] Moonlit Courier",
                thumbnailUrl: demoCover("moonlit-courier"),
              },
            },
          },
        ],
      },
    };
  },

  // Dummy actions returning default types
  async CreateBackup() {
    return { createBackup: { url: "" } };
  },
  async RestoreBackup() {
    return { restoreBackup: { status: { state: "SUCCESS" } } };
  },
  async ToggleMangaLibrary({ input }: any) {
    demoMembership.set(input.id, input.patch.inLibrary);
    return { updateManga: { manga: { id: input.id, inLibrary: input.patch.inLibrary } } };
  },
  async CreateCategory({ input }: any) {
    const category = { id: Math.max(0, ...demoCollections.map((item) => item.id)) + 1, name: input.name, order: demoCollections.length + 1, default: false, includeInUpdate: "UNSET", includeInDownload: "UNSET" };
    demoCollections.push(category);
    return { createCategory: { category: { ...category } } };
  },
  async DeleteCategory({ input }: any) {
    const index = demoCollections.findIndex((item) => item.id === input.categoryId);
    if (index < 0) throw new Error("Collection no longer exists");
    demoCollections.splice(index, 1); demoCollections.forEach((item, index) => { item.order = index + 1; });
    return { deleteCategory: { clientMutationId: input.clientMutationId } };
  },
  async UpdateCategory({ input }: any) {
    const item = demoCollections.find((item) => item.id === input.id); if (!item) throw new Error("Collection no longer exists");
    Object.assign(item, input.patch); return { updateCategory: { category: { ...item } } };
  },
  async UpdateCategoryOrder({ input }: any) {
    const index = demoCollections.findIndex((item) => item.id === input.id); if (index < 0) throw new Error("Collection no longer exists");
    const [item] = demoCollections.splice(index, 1); demoCollections.splice(input.position - 1, 0, item); demoCollections.forEach((item, index) => { item.order = index + 1; });
    return { updateCategoryOrder: { categories: demoCollections.map((item) => ({ ...item })) } };
  },
  async UpdateMangaCategories({ input }: any) {
    const categories = new Set(input.patch.clearCategories ? [] : demoCategoryNodes(input.id).map(({ id }) => id));
    for (const id of input.patch.removeFromCategories ?? []) categories.delete(id);
    for (const id of input.patch.addToCategories ?? []) categories.add(id);
    demoCategoryMembership.set(input.id, [...categories]);
    return { updateMangaCategories: { manga: { id: input.id } } };
  },
  async AddExtensionStore({ input }: any) {
    return { addExtensionStore: { extensionStore: { name: "Demo Store", indexUrl: input.indexUrl, isLegacy: false, signingKey: "demo", badgeLabel: "DEMO" } } };
  },
  async RemoveExtensionStore() {
    return { removeExtensionStore: { extensionStore: null } };
  },
  async FetchExtensionCatalog() {
    return { fetchExtensions: { extensions: [] } };
  },
  async ToggleExtensionInstall({ input }: any) {
    return { updateExtension: { extension: { pkgName: input.id, isInstalled: !!input.patch?.install } } };
  },
  async UpdateExtensions({ input }: any) {
    return {
      updateExtensions: {
        extensions: (input.ids || []).map((id: string) => ({
          pkgName: id,
          isInstalled: true,
          hasUpdate: false,
          versionName: "1.0.0",
        })),
      },
    };
  },
  async GetLibraryUpdateStatus() {
    return {
      lastUpdateTimestamp: { timestamp: "0" },
      libraryUpdateStatus: {
        jobsInfo: {
          isRunning: false,
          finishedJobs: 0,
          totalJobs: 0,
          skippedMangasCount: 0,
        },
      },
    };
  },
  async UpdateLibrary() {
    return {
      updateLibrary: {
        updateStatus: {
          jobsInfo: {
            isRunning: false,
            finishedJobs: 2,
            totalJobs: 2,
            skippedMangasCount: 0,
          },
        },
      },
    };
  },
  async GetServerSettings() {
    return { settings: { localSourcePath: "/mock/local", globalUpdateInterval: demoLibraryPolicy.globalUpdateInterval } };
  },
  async GetLibraryPolicy() { return { settings: { ...demoLibraryPolicy }, categories: { nodes: demoCollections.map((item) => ({ ...item })) } }; },
  async SetLibraryPolicy({ input }: any) { Object.assign(demoLibraryPolicy, input.settings); return { setSettings: { settings: { ...demoLibraryPolicy } } }; },
  async SetCollectionPolicy({ input }: any) { const item = demoCollections.find((item) => item.id === input.id); if (!item) throw new Error("Collection no longer exists"); Object.assign(item, input.patch); return { updateCategory: { category: { ...item } } }; },
  async StopLibraryUpdate({ input }: any) { return { updateStop: { clientMutationId: input.clientMutationId } }; },
  async GetServerDownloadPreferences() { return { settings: { ...demoDownloadPreferences } }; },
  async SetServerDownloadPreferences({ input }: any) { Object.assign(demoDownloadPreferences, input.settings); return { setSettings: { settings: { ...demoDownloadPreferences } } }; },
  async UpdateChapterProgress({ input }: any) {
    if (typeof input.patch?.isBookmarked === "boolean") demoBookmarks.set(input.id, input.patch.isBookmarked);
    return { updateChapter: { chapter: { id: input.id, isRead: !!input.patch?.isRead, isBookmarked: demoBookmarks.get(input.id) ?? false, lastPageRead: input.patch?.lastPageRead || 0, lastReadAt: 0 } } };
  },
  async GetBookmarkedLibraryChapters() {
    const nodes = [...demoBookmarks].filter(([, marked]) => marked).map(([id]) => ({ id, mangaId: id === 20001 ? 10001 : 10002 }));
    return { chapters: { nodes, totalCount: nodes.length, pageInfo: { hasNextPage: false, endCursor: null } } };
  },
  async GetMangaNotes({ id }: any) {
    return { manga: { id, meta: [...(demoNotes.get(id) ?? [])].map(([key, value]) => ({ key, value })) } };
  },
  async GetCleanupChapterContext({ id }: any) { const { chapter } = await mockImpl.GetChapter({ id }); return { chapter: { ...chapter, isDownloaded: false, isBookmarked: demoBookmarks.get(id) ?? false, manga: { ...chapter.manga, categories: { nodes: [] } } } }; },
  async SaveBookNoteRevision({ input }: { input: { items: { mangaIds: number[]; metas: { key: string; value: string }[] }[] } }) {
    const saved = input.items.flatMap(({ mangaIds, metas }) => mangaIds.flatMap((mangaId) => {
      const metadata = demoNotes.get(mangaId) ?? new Map<string, string>();
      for (const { key, value } of metas) metadata.set(key, value);
      demoNotes.set(mangaId, metadata);
      return metas.map((meta) => ({ mangaId, ...meta }));
    }));
    return { setMangaMetas: { metas: saved } };
  },
  async GetDownloadStatus() {
    return { downloadStatus: { state: "STOPPED", queue: [] } };
  },
  async StartDownloader() {
    return { startDownloader: { downloadStatus: { state: "RUNNING" } } };
  },
  async StopDownloader() {
    return { stopDownloader: { downloadStatus: { state: "STOPPED" } } };
  },
  async ClearDownloader() {
    return { clearDownloader: { downloadStatus: { state: "STOPPED" } } };
  },
  async DequeueChapterDownload() {
    return { dequeueChapterDownload: { downloadStatus: { state: "STOPPED" } } };
  },
  async EnqueueChapterDownload() {
    return { enqueueChapterDownload: { downloadStatus: { state: "STARTED", queue: [] } } };
  },
  async DeleteDownloadedChapter({ input }: any) {
    return { deleteDownloadedChapter: { chapters: { id: input.id, isDownloaded: false } } };
  },
  async GetExtensionStores() {
    return { extensionStores: { totalCount: 0, nodes: [] } };
  },
  async GetSourcePreferences() {
    return { source: { id: "mock-source", name: "Yomikura Playground", isConfigurable: false, preferences: [] } };
  },
  async GetSourceFilters({ id }: any) {
    return { aboutServer: { version: "demo" }, source: { id, name: "Yomikura Playground", filters: [] } };
  },
  async UpdateSourcePreference() {
    return { updateSourcePreference: { preferences: [] } };
  },
  async GetTrackers() {
    return {
      trackers: {
        nodes: [
          {
            id: 1,
            name: "AniList",
            icon: "https://anilist.co/img/icons/favicon-32x32.png",
            isLoggedIn: !demoSignedOut.has(1),
            isTokenExpired: false,
            supportsPrivateTracking: true,
            authUrl: "",
            scores: ["10", "9", "8", "7", "6", "5"],
            statuses: [
              { name: "Reading", value: 1 },
              { name: "Completed", value: 2 },
              { name: "On Hold", value: 3 },
              { name: "Dropped", value: 4 },
              { name: "Plan to Read", value: 5 },
            ],
          },
          {
            id: 2,
            name: "MyAnimeList",
            icon: "https://myanimelist.net/favicon.ico",
            isLoggedIn: false,
            isTokenExpired: false,
            supportsPrivateTracking: false,
            authUrl: "https://myanimelist.net",
            scores: ["10", "9", "8", "7", "6", "5"],
            statuses: [
              { name: "Reading", value: 1 },
              { name: "Completed", value: 2 },
            ],
          },
        ],
      },
    };
  },
  async GetMangaTrackers({ mangaId }: any) {
    const { manga } = await mockImpl.GetMangaDetails({ id: mangaId });
    return { ...(await mockImpl.GetTrackers()), manga: { id: mangaId, title: manga.title, trackRecords: { nodes: tracksFor(mangaId) } }, chapters: { nodes: mangaId === 10001 || mangaId === 10002 ? [{ chapterNumber: 1 }] : [] } };
  },
  async LogoutTracker({ input }: any) {
    const tracker = (await mockImpl.GetTrackers()).trackers.nodes.find((item: any) => item.id === input.trackerId);
    if (!tracker?.isLoggedIn) throw new Error("The tracker is already signed out.");
    demoSignedOut.add(input.trackerId); return { logoutTracker: { tracker: { id: input.trackerId, isLoggedIn: false } } };
  },
  async SearchTracker({ input }: any) {
    return { searchTracker: { trackSearches: [0, 1].map((index) => ({ id: index + 1, trackerId: input.trackerId, remoteId: String(700000 + index), title: `[Demo] ${input.query}${index ? " — alternative edition" : ""}`, coverUrl: "", summary: "Sample search results stay in the demo sandbox.", totalChapters: 24, lastChapterRead: 0, trackingUrl: "https://anilist.co", private: false, publishingType: "Manga", publishingStatus: "Sample" })) } };
  },
  async BindTrackerWork({ input }: any) {
    const record = { ...sampleTrack(input.mangaId, input.trackerId, input.remoteId, "[Demo] Linked work"), private: input.private ?? false };
    demoTracks.set(input.mangaId, [...tracksFor(input.mangaId).filter((item) => item.trackerId !== input.trackerId), record]);
    return { bindTrack: { trackRecord: record } };
  },
  async RefreshTrackerRecord({ input }: any) {
    const record = [...demoTracks.values()].flat().find((item) => item.id === input.recordId);
    if (!record) throw new Error("The demo tracker record is no longer linked.");
    return { fetchTrack: { trackRecord: record } };
  },
  async TrackProgress({ input }: any) {
    return { trackProgress: { trackRecords: tracksFor(input.mangaId) } };
  },
  async UnbindTrack({ input }: any) {
    const record = [...demoTracks.values()].flat().find((item) => item.id === input.recordId);
    if (record) demoTracks.set(record.mangaId, tracksFor(record.mangaId).filter((item) => item.id !== record.id));
    return { unbindTrack: { trackRecord: record ? { id: record.id, mangaId: record.mangaId } : null } };
  },
  async UpdateTrack({ input }: any) {
    const record = [...demoTracks.values()].flat().find((item) => item.id === input.recordId);
    if (!record) throw new Error("The demo tracker record is no longer linked.");
    Object.assign(record, {
      ...(input.lastChapterRead != null ? { lastChapterRead: input.lastChapterRead } : {}),
      ...(input.status != null ? { status: input.status } : {}),
      ...(input.scoreString != null ? { score: Number(input.scoreString), displayScore: input.scoreString } : {}),
      ...(input.private != null ? { private: input.private } : {}),
    });
    return { updateTrack: { trackRecord: record } };
  },

};

// These demo records retain their legacy literal layout above; SDK consumers
// read complete node collections, just as the real backend provides them.
const demoMangaDetails = mockImpl.GetMangaDetails;
mockImpl.GetMangaDetails = async (variables: unknown) => {
  const { manga } = await demoMangaDetails(variables);
  return { manga: { ...manga, categories: { ...manga.categories, nodes: manga.categories.edges.map((edge: any) => edge.node) }, chapters: { ...manga.chapters, nodes: manga.chapters.edges.map((edge: any) => ({ ...edge.node, isBookmarked: demoBookmarks.get(edge.node.id) ?? false })) } } };
};
const demoHistory = mockImpl.GetHistory;
mockImpl.GetHistory = async (...args: unknown[]) => {
  const { chapters } = await demoHistory(...args);
  return { chapters: { ...chapters, nodes: chapters.edges.map((edge: any) => edge.node) } };
};
export const mockSdk: Sdk = mockImpl as unknown as Sdk;
