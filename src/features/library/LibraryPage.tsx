import { useQuickDraft } from "../../app/quickDraft";
import { bookPolicy } from "../manga/chapterPolicy";
import { bookSequence } from "../reader/readerSequencePolicy";
import { ThemedSelect } from "../../components/ui/ThemedSelect";
import { groupLibrary, isGroup, librarySearch, type Grouping } from "./libraryFacets";
import { SettingsLink } from "../../components/SettingsLink";
import { LibraryRefresh } from "../../components/library/RefreshActions";
import { lazy, Suspense, useState, useMemo, useEffect } from "react";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { useTranslation } from "../../hooks/useTranslation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, RotateCcw, Search, ServerCrash, Settings } from "lucide-react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { useDownloadStore } from "../../stores/useDownloadStore";
import { createGraphqlClient } from "../../api/graphql/client";
import { fetchAllLibrary } from "../../api/library/fetchAllLibrary";
import { LibraryFilters } from "./LibraryFilters";
import { LibraryGrid, LibraryManga } from "./LibraryGrid";

import { BulkCategoryModal } from "../../components/library/BulkCategoryModal";
import { LibraryList } from "./LibraryList";
import { ContinueReading } from "./ContinueReading";
import { invalidateChapterState } from "../../api/suwayomi/chapterState";
import { libraryInventoryKey, progressBackend, type ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { readProgressHistory, writeChapterProgress } from "../../api/suwayomi/progressSync";
import { useFeedback } from "../../components/ui/FeedbackProvider";
import { availabilityCounts, deviceChapterCounts, isAvailabilityFilter, matchesAvailability } from "./downloadAvailability";
import { EMPTY_LIBRARY_FILTERS, normalizeLibraryFilters, type LibraryFilterSet } from "../../stores/experiencePreferences";
import { activeLibraryFilterCount, compareLibraryBooks, inCompletedCollection, inReadingCollection, librarySortScope, libraryTraits, matchesLibraryPreferences, validLibrarySort } from "./libraryPreferences";
import { getProgressHeads } from "../../api/suwayomi/progressStorage";
import { fetchBookmarkMembership } from "../../api/library/fetchBookmarkMembership";
import { parseHistoryTimestamp } from "../history/historyModel";
import { isMetadataSnapshot, markMetadataSnapshot } from "../../api/suwayomi/libraryMetadata";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";
import { useBookListView } from "../../app/BookNavigation";
import { useRangeSelection } from "../../hooks/useRangeSelection";
import { LibraryMetadataFilters } from "./LibraryMetadataFilters";
import { libraryCardReading } from "./libraryCardReading";
import { filterLibraryMetadata, hasMetadataFilters, metadataFilters, type LibraryMetadataFilters as MetadataFilters } from "./libraryMetadataSearch";

const CategoryDialog = lazy(async () => ({ default: (await import("./CategoryDialog")).CategoryDialog }));
const FirstShelf = lazy(() => import("./FirstShelf"));

interface BulkCategorySelection {
  backend: ProgressBackend;
  books: { id: number; title: string; categoryIds: number[] }[];
  categories: { id: number; name: string }[];
}

export default function LibraryPage() {
  const { t } = useTranslation();
  const { notify } = useFeedback();
  const navigate = useNavigate();
  const location = useLocation();
  const { connectionStatus, activeProfileId, serverBaseUrl, testConnection, mockMode, libraryViewMode, setLibraryViewMode, librarySortMode, setLibrarySortMode, librarySortDescending, setLibrarySortDescending, experience, updateExperience } = useSettingsStore();
  const backendKey = useMemo(() => progressBackend(serverBaseUrl, mockMode).key, [serverBaseUrl, mockMode]);
  const { cachedChapters, cachedChapterIds, loadCachedChapters, downloadChapter } = useDownloadStore();
  const queryClient = useQueryClient();

  const backend = useProgressBackend();
  const shelfKey = JSON.stringify([activeProfileId, backendKey, backend?.libraryId]);
  const searchScope = JSON.stringify([activeProfileId, backendKey]);
  const [{ searchQuery, searchProfile, activeCategoryId, grouping, shuffleSeed, toolsFor, compact }, setView] = useBookListView({
    searchProfile: searchScope, shuffleSeed: Date.now(), grouping: "collections" as Grouping, compact: false, toolsFor: "", searchQuery: "", activeCategoryId: null as string | number | null });
  if (searchProfile !== searchScope) setView({ searchQuery: "", activeCategoryId: null, searchProfile: searchScope });
  useQuickDraft(searchQuery => setView({ searchQuery }));
  const [searchParams, setSearchParams] = useSearchParams();
  const metadata = useMemo(() => metadataFilters(searchParams), [searchParams]);
  const detailFilters = Object.values(metadata).filter(Boolean).length;
  const metadataActive = hasMetadataFilters(metadata);
  const changeMetadata = (patch: Partial<MetadataFilters>) => setSearchParams((current) => {
    const next = new URLSearchParams(current);
    for (const [field, value] of Object.entries(patch)) {
      if (value) next.set(field, value);
      else next.delete(field);
    }
    return next;
  }, { replace: true, preventScrollReset: true });
  const canScope = mockMode || !!backend?.libraryId;
  const separate = canScope && experience.perCategoryFilters && /^\d+$/.test(String(activeCategoryId));
  const filterKey = separate ? librarySortScope(shelfKey, activeCategoryId) : backendKey;
  const filterChoices = normalizeLibraryFilters(experience.libraryFilters[filterKey]);
  if (experience.downloadedOnly) filterChoices.downloaded = "include";
  const activeFilterCount = activeLibraryFilterCount(filterChoices);
  const changeFilters = (value: LibraryFilterSet) => updateExperience(current => {
    const downloadedOnly = current.downloadedOnly && value.downloaded === "include";
    const downloaded = downloadedOnly ? current.libraryFilters[filterKey]?.downloaded ?? "any" : value.downloaded;
    return { downloadedOnly, libraryFilters: { ...current.libraryFilters, [filterKey]: { ...value, downloaded } } };
  });
  const sortScope = librarySortScope(backendKey, isGroup(activeCategoryId) ? "smart:" + grouping : activeCategoryId);
  const savedSort = experience.perCategorySort ? experience.categorySorts[sortScope] : undefined;
  const sortMode = validLibrarySort(savedSort?.mode) ? savedSort.mode : validLibrarySort(librarySortMode) ? librarySortMode : "title";
  const sortDescending = savedSort?.descending ?? librarySortDescending;
  const changeSortMode = (mode: typeof librarySortMode) => experience.perCategorySort ? updateExperience((current) => ({ categorySorts: { ...current.categorySorts, [sortScope]: { mode, descending: sortDescending } } })) : setLibrarySortMode(mode);
  const changeSortDirection = (descending: boolean) => experience.perCategorySort ? updateExperience((current) => ({ categorySorts: { ...current.categorySorts, [sortScope]: { mode: sortMode, descending } } })) : setLibrarySortDescending(descending);
  const clearLibraryFilters = () => {
    setView({ searchQuery: "", activeCategoryId: separate && (activeFilterCount || metadataActive || searchQuery) ? activeCategoryId : null });
    if (activeFilterCount) changeFilters({ ...EMPTY_LIBRARY_FILTERS });
    if (metadataActive) changeMetadata({ creator: "", genre: "", source: "", tracking: "" });
  };
  const [isCategoryDialogOpen, setIsCategoryDialogOpen] = useState(false);

  // Bulk Select States
  const [downloadLimit, setDownloadLimit] = useState("0");
  const [isSelectMode, setIsSelectMode] = useState(false);
  const [bulkCategories, setBulkCategories] = useState<BulkCategorySelection | null>(null);

  useEffect(() => {
    loadCachedChapters();
  }, [loadCachedChapters]);

  // Recreate SDK instance if URL changes
  const sdk = useMemo(() => {
    const cleanUrl = serverBaseUrl.replace(/\/$/, "");
    return createGraphqlClient(`${cleanUrl}/api/graphql`, undefined, mockMode ? "demo" : "live");
  }, [serverBaseUrl, mockMode, backend?.libraryId]);

  // Fetch Categories
  const { data: catData, isLoading: catLoading } = useQuery({
    queryKey: ["categories", serverBaseUrl, mockMode, backend?.libraryId],
    queryFn: () => sdk.GetCategories(),
    retry: (attempt) => cachedChapters.length === 0 && attempt < 2,
    enabled: !!serverBaseUrl,
    staleTime: 1000 * 60 * 5,
  });

  // Fetch Library
  const {
    data: libData,
    isLoading: libLoading,
    isError: libError,
    refetch: refetchLibrary,
  } = useQuery({
    queryKey: libraryInventoryKey(serverBaseUrl, mockMode, backend?.libraryId, activeProfileId),
    structuralSharing: false,
    retry: (attempt) => cachedChapters.length === 0 && attempt < 2,
    queryFn: async () => {
      const nodes = await fetchAllLibrary(sdk, {
        inLibrary: { equalTo: true },
      });
      const value = { mangas: { nodes } };
      return isMetadataSnapshot(nodes) ? markMetadataSnapshot(value) : value;
    },
    enabled: !!serverBaseUrl,
  });

  const isLoading = catLoading || libLoading;

  // Extract and format categories
  const categories = useMemo(() => {
    if (!catData?.categories?.nodes) return [];
    const uniqueById = new Map<string | number, NonNullable<typeof catData.categories.nodes[number]>>();
    for (const node of catData.categories.nodes) {
      if (!node || uniqueById.has(node.id)) continue;
      uniqueById.set(node.id, node);
    }

    const cats = Array.from(uniqueById.values());

    return cats.sort((a, b) => (a.order || 0) - (b.order || 0)).map(cat => ({
      id: cat.id,
      name: cat.name
    }));
  }, [catData]);

  const isOfflineMode = isMetadataSnapshot(libData) || !!(libError && cachedChapters.length > 0);
  const openBulkCategories = () => {
    if (isOfflineMode || !libData || !catData || isMetadataSnapshot(catData)) {
      notify("Reconnect to load your current collections before editing them.", "info");
      return;
    }
    const ids = new Set(visibleSelection.map(Number));
    const books = libData.mangas.nodes.filter((book) => ids.has(book.id)).map((book) => ({
      id: book.id,
      title: book.title,
      categoryIds: book.categories.nodes.map((category) => category.id),
    }));
    if (!books.length || books.length !== ids.size) {
      notify("Select titles that are still in your library before editing collections.", "info");
      return;
    }
    setBulkCategories({
      backend: progressBackend(serverBaseUrl, mockMode),
      books,
      categories: categories.map(({ id, name }) => ({ id: Number(id), name })).filter(({ id }) => id > 0),
    });
  };
  const downloadedFallback = isOfflineMode && !libData;
  const demoProgress = useQuery({
    queryKey: mockMode ? ["progress-local", backendKey] : ["demo-progress-inactive"],
    queryFn: () => getProgressHeads(progressBackend(serverBaseUrl, true)),
    enabled: mockMode, retry: false,
  });
  const serverBookmarks = useQuery({ queryKey: ["library-bookmarks", backendKey, shelfKey], queryFn: ({ signal }) => fetchBookmarkMembership(sdk, signal), enabled: !mockMode && filterChoices.bookmarked !== "any" && !isOfflineMode, retry: false });
  const bookmarks = mockMode ? demoProgress : serverBookmarks;
  const bookmarkedIds = useMemo(() => mockMode
    ? new Set(demoProgress.data?.filter((head) => head.patch.isBookmarked).map((head) => head.chapter.mangaId))
    : serverBookmarks.data, [mockMode, demoProgress.data, serverBookmarks.data]);
  const localDownloadCounts = useMemo(() => deviceChapterCounts(cachedChapters), [cachedChapters]);
  const downloadCounts = useMemo(() => {
    const totals: Record<string,number> = {"":0,"smart:reading":0,"smart:completed":0,"smart:plan_to_read":0};
    for (const c of categories) totals[c.id] = 0;
    for (const book of libData?.mangas.nodes ?? []) {
      if (!book) continue;
      totals[""]++;
      if (inReadingCollection(book)) totals["smart:reading"]++;
      if (!book.lastReadChapter) totals["smart:plan_to_read"]++;
      if (inCompletedCollection(book)) totals["smart:completed"]++;
      const ids = book.categories?.nodes?.map(c => c.id) ?? [];
      for (const id of ids.length ? ids : [0]) totals[id] = (totals[id] ?? 0) + 1;
    }
    return { ...(downloadedFallback ? {} : totals), ...availabilityCounts(downloadedFallback
    ? [...new Set(cachedChapters.map((chapter) => chapter.mangaId))].map((id) => ({ id, downloadCount: 0 }))
    : (libData?.mangas.nodes ?? []).filter((manga): manga is NonNullable<typeof manga> => !!manga), localDownloadCounts), ...(isOfflineMode ? { "smart:on_server": undefined } : {}) };
  }, [categories,isOfflineMode, downloadedFallback, cachedChapters, libData, localDownloadCounts]);

  const needsBookmarks = filterChoices.bookmarked !== "any" && !downloadedFallback;
  const bookmarksUnavailable = needsBookmarks && (isOfflineMode || !bookmarkedIds || bookmarks.isError);
  const groups = useMemo(() => groupLibrary(libData?.mangas.nodes ?? [], grouping), [libData, grouping]);
  const matchesSearch = useMemo(() => searchQuery.trim() ? librarySearch(searchQuery, categories) : undefined, [searchQuery, categories]);

  // Extract and filter mangas
  const mangas: LibraryManga[] = useMemo(() => {
    if (bookmarksUnavailable || (isOfflineMode && filterChoices.completed !== "any")) return [];
    if (downloadedFallback) {
      if (metadataActive || (activeCategoryId !== null && !isAvailabilityFilter(activeCategoryId))) return [];
      const byId = new Map<number, LibraryManga & { bookmarked: boolean }>();
      for (const chapter of cachedChapters) {
        const id = chapter.mangaId;
        const book = byId.get(id) ?? { id, title: chapter.mangaTitle, thumbnailUrl: undefined,
          unreadCount: 0, totalChapters: 0, hasStartedReading: false, bookmarked: false };
        book.totalChapters = (book.totalChapters ?? 0) + 1;
        if (chapter.isRead) book.hasStartedReading = true;
        else book.unreadCount++;
        if (chapter.isBookmarked) book.bookmarked = true;
        byId.set(id, book);
      }
      return [...byId.values()].filter(book => activeCategoryId !== "smart:on_server" &&
        (!matchesSearch || matchesSearch(book)) &&
        matchesLibraryPreferences({ downloaded: true, unread: book.unreadCount > 0, started: book.hasStartedReading,
          bookmarked: book.bookmarked, completed: false }, filterChoices));
    }

    if (!libData?.mangas?.nodes) return [];

    const uniqueById = new Map<string | number, NonNullable<typeof libData.mangas.nodes[number]>>();
    for (const node of libData.mangas.nodes) {
      if (!node || uniqueById.has(node.id)) continue;
      // Each demo title has a single chapter. The mock server never receives local edits.
      const saved = mockMode && demoProgress.data?.find(({ chapter }) =>
        chapter.mangaId === node.id && chapter.mangaTitle === node.title);
      uniqueById.set(node.id, saved ? { ...node, unreadCount: saved.patch.isRead ? 0 : 1 } : node);
    }

    let filtered = filterLibraryMetadata(Array.from(uniqueById.values()), metadata);

    // Apply front-end category filtering
    if (activeCategoryId !== null && activeCategoryId !== undefined) {
      if (isGroup(activeCategoryId)) {
        const group = groups.buckets.get(String(activeCategoryId));
        filtered = filtered.filter(book => group?.members.has(book.id));
      } else if (activeCategoryId === "smart:reading") {
        filtered = filtered.filter(inReadingCollection);
      } else if (activeCategoryId === "smart:plan_to_read") {
        filtered = filtered.filter((m) => m.lastReadChapter === null || m.lastReadChapter === undefined);
      } else if (activeCategoryId === "smart:completed") {
        filtered = filtered.filter(inCompletedCollection);
      } else if (isAvailabilityFilter(activeCategoryId)) {
        filtered = filtered.filter((m) => matchesAvailability(activeCategoryId, (localDownloadCounts.get(String(m.id)) ?? 0) > 0, (m.downloadCount ?? 0) > 0));
      } else {
        filtered = filtered.filter((m) => {
          const catIds = m.categories?.nodes?.map(c => c?.id) || [];
          if (activeCategoryId === 0 || activeCategoryId === "0") {
            return catIds.length === 0 || catIds.includes(0);
          } else {
            return catIds.some(id => String(id) === String(activeCategoryId));
          }
        });
      }
    }

    // Apply front-end search filter
    filtered = filtered.filter(manga => {
      if (filterChoices.completed !== "any" && (!manga.status || manga.status === "UNKNOWN")) return false;
      const copies = localDownloadCounts.get(String(manga.id)) ?? 0;
      return matchesLibraryPreferences(libraryTraits(manga, copies, bookmarkedIds?.has(manga.id) ?? false), filterChoices);
    });
    if (matchesSearch) filtered = filtered.filter(matchesSearch);

    return filtered.map((m) => ({
      id: m.id,
      title: m.title,
      thumbnailUrl: m.thumbnailUrl,
      unreadCount: m.unreadCount,
      hasStartedReading: !!m.lastReadChapter?.id,
      totalChapters: m.chapters?.totalCount,
      lastReadAt: parseHistoryTimestamp(m.latestReadChapter?.lastReadAt),
      latestUpdateAt: parseHistoryTimestamp(m.latestUploadedChapter?.uploadDate),
      fetchedAt: parseHistoryTimestamp(m.latestFetchedChapter?.fetchedAt),
      addedAt: parseHistoryTimestamp(m.inLibraryAt),
    }));
  }, [libData, groups, matchesSearch, bookmarksUnavailable, isOfflineMode, downloadedFallback, cachedChapters, activeCategoryId, localDownloadCounts, mockMode, demoProgress.data, bookmarkedIds, metadata, metadataActive, JSON.stringify(filterChoices)]);

  const gridReading = !experience.incognito && libraryViewMode === "grid" && !isSelectMode;
  const { data: readingHistory } = useQuery({
    queryKey: ["history", "local", serverBaseUrl, mockMode],
    queryFn: () => readProgressHistory(progressBackend(serverBaseUrl, mockMode)),
    enabled: gridReading && !!serverBaseUrl,
  });
  const cardReading = useMemo(() => gridReading
    ? libraryCardReading(downloadedFallback ? mangas : libData?.mangas.nodes ?? [], readingHistory ?? [], mockMode)
    : undefined, [gridReading, downloadedFallback, mangas, libData, readingHistory, mockMode]);

  const displayMangas = useMemo(() => {
    return [...mangas].sort((a, b) => compareLibraryBooks(a, b, sortMode, sortDescending, shuffleSeed));
  }, [sortDescending, sortMode, mangas, shuffleSeed]);

  const visibleIds = useMemo(() => displayMangas.map(({ id }) => id), [displayMangas]);
  const { selected: selectedMangaIds, visible: visibleSelection, allVisible, toggle, toggleVisible, remove, clear } = useRangeSelection(visibleIds,
    JSON.stringify([shelfKey, searchQuery, activeCategoryId, filterChoices, metadata, sortMode, sortDescending, shuffleSeed]));

  // A range must never carry over to another profile with overlapping book IDs.
  const [selectionOwner, setSelectionOwner] = useState(shelfKey);
  if (selectionOwner !== shelfKey) {
    setSelectionOwner(shelfKey);
    setIsSelectMode(false);
    setBulkCategories(null);
    setDownloadLimit("0");
    clear();
  }

  const handleToggleSelectManga = (mangaId: string | number, extend = false) => {
    setIsSelectMode(true);
    toggle(mangaId, extend);
  };

  const handleClearSelection = () => {
    setIsSelectMode(false);
    setDownloadLimit("0");
    clear();
  };

  const finishVisibleSelection = () => {
    remove(visibleSelection);
    if (selectedMangaIds.size === visibleSelection.length) setIsSelectMode(false);
  };

  const bulkDownloadSelected = async () => {
    const backend = progressBackend(serverBaseUrl, mockMode);
    const device = isTauri() || backend.isDemo;
    const limit = Number(downloadLimit);
    finishVisibleSelection();
    setDownloadLimit("0");
    let requested = 0, failures = 0;
    const pending = new Set<number>();
    if (!device) {
      try {
        const { downloadStatus } = await sdk.GetDownloadStatus();
        for (const job of downloadStatus.queue) pending.add(job.chapter.id);
      } catch {
        notify("Couldn’t check the download queue. No requests sent.", "error");
        return;
      }
    }
    for (const mangaId of visibleSelection) {
      if (!isSelectedLibrary(backend)) return;
      try {
        const details = await sdk.GetMangaDetails({ id: Number(mangaId) });
        const book = details.manga;
        if (!book || book.id !== Number(mangaId) || !book.inLibrary || isMetadataSnapshot(details)) {
          failures++;
          continue;
        }
        if (!device && String(book.sourceId) === "0") continue;
        const nodes = book.chapters.nodes;
        const policy = bookPolicy(useSettingsStore.getState().chapterPolicies, backend, mangaId);
        const ordered = limit ? bookSequence(nodes.map(ch => ({ ...ch, uploadDate: String(ch.uploadDate ?? "") })), { ...policy, filter: "unread" }, cachedChapterIds) : nodes;
        let sent = 0;
        for (const ch of ordered) {
          if (!isSelectedLibrary(backend)) return;
          const { cachedChapterIds: saved, activeDownloads } = useDownloadStore.getState();
          const active = activeDownloads[ch.id]?.status;
          if (ch.isRead || pending.has(ch.id) || (device ? saved.has(ch.id) || active === "queued" || active === "downloading" : ch.isDownloaded)) continue;
          await downloadChapter(ch.id, book.title, backend);
          pending.add(ch.id);
          requested++;
          if (++sent === limit) break;
        }
      } catch {
        failures++;
      }
    }
    if (!isSelectedLibrary(backend)) return;
    if (failures) notify("Couldn’t finish requesting downloads for " + failures + " title(s). Check Downloads before retrying.", "error");
    else notify(requested ? "Download requests sent. Check Downloads for progress." : "No eligible unread chapters to download.", "info");
  };

  const bulkMarkReadStatus = async (isRead: boolean) => {
    const currentProfile = () => activeProfileId === useSettingsStore.getState().activeProfileId;
    const backend = progressBackend(serverBaseUrl, mockMode);
    let failed = 0;
    finishVisibleSelection();
    
    for (const mangaId of visibleSelection) {
      if (!currentProfile() || !isSelectedLibrary(backend)) return;
      try {
        const details = await sdk.GetMangaDetails({ id: parseInt(String(mangaId)) });
        if (!currentProfile() || !isSelectedLibrary(backend)) return;
        const nodes = details.manga?.chapters?.nodes ?? [];
        const targetChapters = nodes.filter(n => n.isRead !== isRead);
        
        await Promise.all(
          targetChapters.map(async (ch) => {
            const patch = { isRead, lastPageRead: isRead ? Math.max(0, (ch.pageCount || 1) - 1) : 0 };
            await writeChapterProgress(backend, Number(ch.id), patch);
          })
        );
      } catch (err) {
        failed += 1;
        console.error("Bulk mark read status failed for manga:", mangaId, err);
      }
    }
    
    await invalidateChapterState(queryClient);
    if (failed) notify(`Progress changes could not be saved for ${failed} title${failed === 1 ? "" : "s"}. Check storage and the server connection, then retry.`, "error");
  };

  if (!serverBaseUrl) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-ink-950 p-6 text-center text-slate-300">
        <ServerCrash className="mb-4 h-12 w-12 text-slate-600" />
        <p className="text-lg font-medium">Connect your library</p>
        <p className="mt-2 max-w-md text-sm text-slate-500">
          Set up a connection in Settings to bring your books into Yomikura.
        </p>
        <SettingsLink
          to="/settings/connection"
          className="mt-5 inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-yomi-jade px-4 text-sm font-semibold text-ink-950 transition hover:bg-yomi-jade/90"
        >
          <Settings className="h-4 w-4" />
          Open settings
        </SettingsLink>
      </div>
    );
  }

  if (libError && !isOfflineMode) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-ink-950 p-6 text-center text-red-400">
        <ServerCrash className="mb-4 h-12 w-12 opacity-80" />
        <p className="text-lg font-medium" role="alert">{t("library_unreachable")}</p>
        <p className="mt-2 max-w-md text-sm leading-6 text-red-400/70">
          {t("library_check_connection")}
        </p>
        <div className="mt-5 flex flex-col gap-3 sm:flex-row">
          <button
            onClick={() => refetchLibrary()}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-yomi-jade px-4 text-sm font-semibold text-ink-950 transition hover:bg-yomi-jade/90"
          >
            <RotateCcw className="h-4 w-4" />
            {t("retry")}
          </button>
          <SettingsLink
            to="/settings/connection"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-white/10 px-4 text-sm font-semibold text-red-200 transition hover:bg-white/5"
          >
            <Settings className="h-4 w-4" />
            Server settings
          </SettingsLink>
        </div>
      </div>
    );
  }

  const count = displayMangas.length;
  const filtersApplied = searchQuery.trim() || metadataActive || activeCategoryId !== null || activeFilterCount > 0;
  // Only a complete live inventory can establish a first shelf.
  const inventory = libData?.mangas.nodes;
  if (inventory && inventory.length <= 1 && inventory.length === count && toolsFor !== shelfKey &&
      !isLoading && !libError && !isOfflineMode && !mockMode && connectionStatus === "connected" &&
      backend?.libraryId && !filtersApplied && !isSelectMode && !isCategoryDialogOpen && !bulkCategories &&
      (!count || libraryViewMode === "grid")) {
    const book = inventory[0];
    return <Suspense fallback={<div className="yomi-launch" role="status">Opening library…</div>}>
      <LibraryRefresh />
      <FirstShelf key={shelfKey} book={book} reading={book && cardReading?.get(book.id)} tools={() => setView({ toolsFor: shelfKey })} />
    </Suspense>;
  }
  const search = <label className="yomi-search"><Search aria-hidden="true" /><input type="search" aria-label={t("search_library")} placeholder={isOfflineMode ? "Search titles…" : "Search title or creator…"} value={searchQuery} onChange={(event) => setView({ searchQuery: event.target.value })} /></label>;
  const countLabel = filtersApplied ? count === 1 ? "library_shown_one" : "library_shown_many"
    : downloadedFallback ? count === 1 ? "library_saved_one" : "library_saved_many"
    : count === 1 ? "library_collection_one" : "library_collection_many";

  return (
    <div className="yomi-library-page">
      <header className="yomi-library-header">
        <div>
          <h1>{t("library")}</h1>
          <p className="sr-only">{isOfflineMode && activeCategoryId === "smart:on_server" ? t("library_server_offline") : t(countLabel, { count })}</p>
        </div>
        {!isSelectMode && search}
        <Link className="yomi-button yomi-button-primary" to="/browse/sources" aria-label={t("add_books")}><Plus aria-hidden="true" /><span>{t("add_books")}</span></Link>
      </header>
      {!isSelectMode && !String(activeCategoryId).startsWith("smart:") && !searchQuery && !metadataActive && !activeFilterCount && !experience.incognito && <ContinueReading key={shelfKey} compact={compact} toggle={() => setView({ compact: !compact })} offline={isOfflineMode} cachedChapterIds={cachedChapterIds} books={downloadedFallback ? mangas : libData?.mangas.nodes ?? []} />}
      <LibraryFilters
        search={search} count={count}
        bookDetails={<LibraryMetadataFilters value={metadata} books={libData?.mangas.nodes} onChange={changeMetadata} offline={isOfflineMode} />}
        detailFilters={detailFilters}
        onClearDetails={() => changeMetadata({ creator: "", genre: "", source: "", tracking: "" })}
        onPickBook={() => {
          const choice = displayMangas[Math.floor(Math.random() * displayMangas.length)];
          if (choice) navigate("/manga/" + choice.id, { state: { bookList: location.pathname + location.search } });
        }}
        filterChoices={filterChoices}
        onFilterChoicesChange={changeFilters}
        perCategorySort={experience.perCategorySort}
        onPerCategorySortChange={(enabled) => updateExperience({ perCategorySort: enabled })}
        filtered={!!searchQuery.trim() || metadataActive || activeFilterCount > 0}
        serverAvailable={!isOfflineMode}
        downloadCounts={{ ...downloadCounts, ...groups.counts }}
        groupViews={groups.views}
        grouping={grouping}
        onGroupChange={grouping => setView({ grouping, activeCategoryId: null })}
        canScope={canScope}
        shuffle={() => setView({ shuffleSeed: shuffleSeed + 1 })}
        categories={categories}
        activeCategoryId={activeCategoryId}
        onCategorySelect={(activeCategoryId) => setView({ activeCategoryId, grouping: activeCategoryId && !isGroup(activeCategoryId) ? "collections" : grouping })}
        onManageCategories={() => isOfflineMode ? notify("Reconnect to change your collections. Your saved collections remain available.", "info") : setIsCategoryDialogOpen(true)}
        isSelectMode={isSelectMode}
        selectedCount={visibleSelection.length}
        hiddenSelectionCount={selectedMangaIds.size - visibleSelection.length}
        allVisibleSelected={allVisible}
        hasVisibleBooks={visibleIds.length > 0}
        onSelectAll={toggleVisible}
        onCancelSelect={handleClearSelection}
        onStartSelect={() => setIsSelectMode(true)}
        viewMode={libraryViewMode}
        sortMode={sortMode}
        sortDescending={sortDescending}
        onViewModeChange={setLibraryViewMode}
        onSortModeChange={changeSortMode}
        onSortDirectionChange={changeSortDirection}
      />


      {/* Main Grid Area */}
      <div className="flex-1 overflow-visible">
        {isOfflineMode && (
          <div className="yomi-saved-library-notice">
            <span>{t(downloadedFallback ? "library_showing_device" : "library_saved_offline")}</span>
            <button
              onClick={async () => {
                await testConnection();
              }}
              className="yomi-text-link"
            >
              Reconnect to this server
            </button>
          </div>
        )}
        {needsBookmarks && isOfflineMode ? (
          <div className="yomi-route-empty">
            <h2>Connect to check bookmarks</h2>
            <button className="yomi-button yomi-button-secondary" onClick={() => changeFilters({ ...filterChoices, bookmarked: "any" })}>Clear bookmark filter</button>
          </div>
        ) : isOfflineMode && filterChoices.completed !== "any" ? <div className="yomi-route-empty"><h2>Connect to check publication status</h2><p>Saved chapters don’t include a book’s current publication status.</p><button className="yomi-button yomi-button-secondary" onClick={() => changeFilters({ ...filterChoices, completed: "any" })}>Clear publication filter</button></div> : needsBookmarks && bookmarks.isError ? <div className="yomi-route-empty"><h2>Bookmarks couldn’t be checked</h2><p>Your filter is kept. Reconnect and try again.</p><button className="yomi-button yomi-button-secondary" onClick={() => void bookmarks.refetch()}>Retry bookmarks</button></div> : isLoading || needsBookmarks && bookmarks.isPending ? (
          <div className="yomi-launch yomi-library-loading" role="status" aria-label="Loading library">
            <img src="yomikura-logo.png" alt="" />
          </div>
        ) : (
          libraryViewMode === "grid" ? <LibraryGrid mangas={displayMangas} reading={cardReading} offlineChapterIds={isOfflineMode ? cachedChapterIds : undefined} filtered={!!filtersApplied} onClearFilters={clearLibraryFilters} serverBaseUrl={serverBaseUrl} isSelectMode={isSelectMode} selectedMangaIds={selectedMangaIds} onToggleSelectManga={handleToggleSelectManga} /> : <LibraryList mangas={displayMangas} filtered={!!filtersApplied} onClearFilters={clearLibraryFilters} serverBaseUrl={serverBaseUrl} isSelectMode={isSelectMode} selectedMangaIds={selectedMangaIds} onToggleSelectManga={handleToggleSelectManga} />
        )}
      </div>

      {/* Floating Batch Actions Bar */}
      {isSelectMode && (
        <div className="shelf-bulk">
          <div className="shelf-bulk-actions">
            <ThemedSelect className="yomi-field" aria-label="Unread chapters per book" value={downloadLimit} onValueChange={setDownloadLimit}>
              <option value="0">All unread</option><option value="1">Next unread</option>
              <option value="3">Next 3 unread</option><option value="5">Next 5 unread</option>
              <option value="10">Next 10 unread</option>
            </ThemedSelect>
            <button
              onClick={bulkDownloadSelected}
              disabled={isOfflineMode || !visibleSelection.length}
              className="yomi-button yomi-button-secondary"
            >
              Download
            </button>
            <button
              onClick={openBulkCategories}
              disabled={!visibleSelection.length}
              className="yomi-button yomi-button-secondary"
            >
              Categories
            </button>
            <button
              onClick={() => bulkMarkReadStatus(true)}
              disabled={!visibleSelection.length}
              className="yomi-button yomi-button-secondary"
            >
              Mark Read
            </button>
            <button
              onClick={() => bulkMarkReadStatus(false)}
              disabled={!visibleSelection.length}
              className="yomi-button yomi-button-secondary"
            >
              Mark Unread
            </button>
          </div>
        </div>
      )}

      {/* Categories management dialog */}
      {isCategoryDialogOpen && <Suspense fallback={null}><CategoryDialog
        isOpen
        onClose={() => setIsCategoryDialogOpen(false)}
        categories={categories}
      /></Suspense>}

      {/* Bulk category modal */}
      {bulkCategories && isSelectedLibrary(bulkCategories.backend) && <BulkCategoryModal
        {...bulkCategories}
        onClose={() => {
          setBulkCategories(null);
          handleClearSelection();
        }}
      />}
    </div>
  );
}
