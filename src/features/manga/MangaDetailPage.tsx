import { lazy, Suspense, useMemo, useState, useEffect, useRef } from "react";
import { useParams, Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Copy, ExternalLink, Loader2, Play, RefreshCw } from "lucide-react";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { applyCoverAccentFromImage, useCoverAccentEnabled } from "../../hooks/useCoverAccent";
import { createGraphqlClient } from "../../api/graphql/client";
import { resolveBackendUrl } from "../../api/suwayomi/pageUrls";
import { SourceRecoveryPanel } from "../../components/source/SourceRecoveryPanel";
import { ChapterList, Chapter } from "./ChapterList";
import { MangaCategoryModal } from "./MangaCategoryModal";
import { TrackerPanel } from "./TrackerPanel";
import { useDownloadStore } from "../../stores/useDownloadStore";
import { SourceMigrationModal } from "../../components/source/SourceMigrationModal";
import { normalizeChapterPolicy, readingPolicy, resumeChapter, selectChapters } from "./chapterPolicy";
import { progressBackend } from "../../api/suwayomi/backendIdentity";
import { mangaReaderSettingsKey } from "../../stores/mangaReaderSettings";
import { getProgressHeads } from "../../api/suwayomi/progressStorage";
import { BookNotes } from "./BookNotes";
import { refreshBookFromSource, safeSourceUrl } from "./bookActions";
import { useFeedback } from "../../components/ui/FeedbackProvider";
import { AddToLibraryDialog } from "../../components/library/AddToLibraryDialog";
import { LibraryCover } from "../../components/library/LibraryCover";
import { DEFAULT_BOOK_COVER, missingCoverFor } from "../../theme/palettes";
import { isProtectedLibraryImage, useDesktopAuthRevision } from "../../api/suwayomi/desktopAuth";
import { isMetadataSnapshot, metadataScope } from "../../api/suwayomi/libraryMetadata";
import { BookBackLink } from "../../app/BookNavigation";
import { metadataSearchLink } from "../library/libraryMetadataSearch";
import { useCustomCover } from "../../hooks/useCustomCover";
import { useTranslation } from "../../hooks/useTranslation";

const CoverActions = lazy(() => import("./CoverActions"));
const BookShortcutAction = lazy(() => import("./BookShortcutAction"));

export default function MangaDetailPage() {
  const { t } = useTranslation();
  const { mangaId } = useParams<{ mangaId: string }>();
  const { serverBaseUrl, mockMode, chapterPolicies, experience, connectionStatus, colorPalette } = useSettingsStore();
  const coverAccentEnabled = useCoverAccentEnabled();
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [isMigrationOpen, setIsMigrationOpen] = useState(false);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const { notify } = useFeedback();
  const [synopsisOpen, setSynopsisOpen] = useState(false), [stickyResume, setStickyResume] = useState(false), [refreshing, setRefreshing] = useState(false);
  const actionsRef = useRef<HTMLDivElement>(null);
  useEffect(() => { setIsCategoryModalOpen(false); setIsMigrationOpen(false); setIsAddOpen(false); }, [mangaId]);

  const { loadCachedChapters, cachedChapters, cachedChapterIds } = useDownloadStore();

  useEffect(() => {
    void loadCachedChapters();
  }, [loadCachedChapters]);

  const graphqlEndpoint = useMemo(() => {
    const cleanUrl = serverBaseUrl.replace(/\/$/, "");
    return cleanUrl ? `${cleanUrl}/api/graphql` : "";
  }, [serverBaseUrl]);

  const sdk = useMemo(() => {
    return createGraphqlClient(graphqlEndpoint, undefined, mockMode ? "demo" : "live");
  }, [graphqlEndpoint, mockMode]);

  const queryClient = useQueryClient();
  const policyBackend = useMemo(() => progressBackend(serverBaseUrl, mockMode), [serverBaseUrl, mockMode]);
  const localProgress = useQuery({ queryKey: ["progress-local", policyBackend.key], queryFn: () => getProgressHeads(policyBackend), retry: false });

  const { data, isLoading, isError } = useQuery({
    queryKey: ["manga", mangaId, serverBaseUrl, mockMode],
    structuralSharing: false,
    retry: (attempt) => !cachedChapters.some((chapter) => String(chapter.mangaId) === mangaId) && attempt < 2,
    queryFn: () => sdk.GetMangaDetails({ id: parseInt(mangaId!) }),
    enabled: !!serverBaseUrl && !!mangaId,
  });
  const isOfflineMode = !mockMode && (connectionStatus !== "connected" || isMetadataSnapshot(data) || isError);

  const { isFetching: loadingDetails, isError: detailsFailed, refetch: retryDetails } = useQuery({
    queryKey: ["manga-initialization", mangaId, serverBaseUrl],
    enabled: !mockMode && !isOfflineMode && !isError && data?.manga?.initialized === false,
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: Infinity,
    queryFn: async ({ signal }) => {
      const id = Number(mangaId);
      await sdk.FetchMangaDetails({ input: { id } }, undefined, signal);
      const refreshed = await sdk.GetMangaDetails({ id }, undefined, signal);
      if (!refreshed.manga.initialized) throw new Error("Book details are not available yet.");
      // This key belongs to the backend that started the request, even if the
      // reader switches profiles before the source responds.
      queryClient.setQueryData(["manga", mangaId, serverBaseUrl, false], refreshed);
      return refreshed;
    },
  });

  const parsedMangaId = useMemo(() => (mangaId ? parseInt(mangaId) : NaN), [mangaId]);

  const offlineChapters = useMemo(() => {
    if (isNaN(parsedMangaId)) return [];
    return cachedChapters.filter((ch) => ch.mangaId === parsedMangaId);
  }, [cachedChapters, parsedMangaId]);

  const manga = useMemo(() => {
    if (!data?.manga && offlineChapters.length > 0) {
      const firstCached = offlineChapters[0];
      return {
        id: parsedMangaId,
        title: firstCached?.mangaTitle || "Offline Manga",
        thumbnailUrl: null,
        inLibrary: false,
        author: null,
        artist: null,
        status: "UNKNOWN",
        source: { name: "Saved on this device" },
        sourceId: undefined,
        genre: [],
        description: "Viewing in offline mode. Only cached chapters are available.",
        categories: { nodes: [] },
        chapters: { nodes: [] },
      };
    }
    return data?.manga;
  }, [data?.manga, isOfflineMode, offlineChapters, parsedMangaId]);

  const { isLoading: chaptersLoading } = useQuery({
    queryKey: ["manga-chapter-discovery", mangaId, serverBaseUrl],
    // Initial discovery can fetch from the source. Later state changes read
    // the stored chapter list, including changes triggered by download cleanup.
    enabled: !!data?.manga && !data.manga.chapters?.nodes?.length && !isOfflineMode && !mockMode,
    refetchOnWindowFocus: false,
    retry: false,
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const result = await sdk.FetchChapters({ input: { mangaId: parsedMangaId } }, undefined, signal);
      if (result.fetchChapters?.chapters.length) {
        await queryClient.invalidateQueries({ queryKey: ["manga", mangaId, serverBaseUrl, false], exact: true });
      }
      return result;
    },
  });

  const currentCategoryIds = useMemo(() => {
    if (!manga?.categories?.nodes) return [];
    return manga.categories.nodes
      .map((node) => node.id)
      .filter((id): id is number => id != null)
      .map(id => parseInt(String(id)));
  }, [manga]);

  const chapters: Chapter[] = useMemo(() => {
    if (!data?.manga && offlineChapters.length > 0) {
      return offlineChapters.map((c) => ({
        id: c.id,
        name: c.name,
        chapterNumber: c.chapterNumber,
        sourceOrder: c.sourceOrder,
        isRead: !!c.isRead,
        isBookmarked: c.isBookmarked ?? false,
        isDownloaded: false,
        uploadDate: String(c.uploadDate ?? ""),
        scanlator: c.scanlator ?? null,
        lastPageRead: c.lastPageRead, pageCount: c.pageCount,
      }));
    }

    return (manga?.chapters?.nodes ?? []).filter((node): node is NonNullable<typeof node> => node != null)
      .map((c) => ({
        id: c.id,
        name: c.name,
        chapterNumber: c.chapterNumber,
        sourceOrder: c.sourceOrder,
        isRead: c.isRead,
        isBookmarked: c.isBookmarked,
        isDownloaded: c.isDownloaded,
        uploadDate: String(c.uploadDate),
        scanlator: c.scanlator,
        lastPageRead: c.lastPageRead, pageCount: c.pageCount,
      }));
  }, [manga, offlineChapters, data]);

  const isChaptersLoading = isOfflineMode ? false : chaptersLoading;

  // Find the first unread chapter to resume reading
  const continuation = useMemo(() => {
    const policy = normalizeChapterPolicy(chapterPolicies[mangaReaderSettingsKey(progressBackend(serverBaseUrl, mockMode), mangaId!)]);
    if (experience.downloadedOnly) policy.filter = "downloaded";
    const projected = chapters.map((chapter) => {
      const head = localProgress.data?.find((head) => head.chapter.chapterId === Number(chapter.id) && head.chapter.mangaId === Number(mangaId) && head.chapter.chapterName === chapter.name && head.chapter.mangaTitle === manga?.title);
      return head && head.dirtyFields?.includes("isRead") && (isOfflineMode || mockMode || head.sequence > head.acknowledgedSequence) ? { ...chapter, isRead: head.patch.isRead } : chapter;
    });
    return { unread: resumeChapter(projected, policy, cachedChapterIds), first: selectChapters(projected, readingPolicy(policy), cachedChapterIds)[0] };
  }, [chapters, chapterPolicies, serverBaseUrl, mockMode, mangaId, cachedChapterIds, localProgress.data, manga?.title, isOfflineMode, experience.downloadedOnly]);
  const firstUnreadChapter = continuation.unread;

  const imageUrl = useMemo(() => {
    if (!manga?.thumbnailUrl) return DEFAULT_BOOK_COVER;
    return resolveBackendUrl(serverBaseUrl, manga.thumbnailUrl);
  }, [manga?.thumbnailUrl, serverBaseUrl]);

  const authRevision = useDesktopAuthRevision();
  let coverScope: string | undefined;
  try { coverScope = !mockMode && manga ? metadataScope(serverBaseUrl) : undefined; } catch { /* Invalid profiles remain editable. */ }
  const customCover = useCustomCover(coverScope, manga?.id);
  const [decodedCover, setDecodedCover] = useState<{ key: string; url: string }>();
  const coverKey = JSON.stringify([imageUrl, serverBaseUrl, authRevision]);
  const needsAuth = !mockMode && isProtectedLibraryImage(imageUrl, serverBaseUrl);
  const sourceCover = needsAuth ? (decodedCover?.key === coverKey ? decodedCover.url : "") : imageUrl;
  const coverArt = customCover?.url ?? (sourceCover === DEFAULT_BOOK_COVER ? missingCoverFor(colorPalette) : sourceCover);
  useEffect(() => {
    return applyCoverAccentFromImage(coverArt, coverAccentEnabled);
  }, [coverArt, coverAccentEnabled]);
  useEffect(() => { setSynopsisOpen(false); setStickyResume(false); }, [mangaId, policyBackend.key]);
  useEffect(() => {
    const node = actionsRef.current; if (!node) return;
    const observer = new IntersectionObserver(([entry]) => setStickyResume(!entry.isIntersecting && entry.boundingClientRect.top < (entry.rootBounds?.top ?? 60)), { rootMargin: "-60px 0px 0px 0px" });
    observer.observe(node); return () => observer.disconnect();
  }, [manga?.id, isLoading, isOfflineMode]);
  const sourceUrl = safeSourceUrl(data?.manga?.realUrl);
  const refreshBook = async () => {
    setRefreshing(true);
    try { await refreshBookFromSource(sdk, parsedMangaId); await Promise.all([queryClient.invalidateQueries({ queryKey: ["manga", mangaId, serverBaseUrl, mockMode] }), queryClient.invalidateQueries({ queryKey: ["library"] })]); notify("Book details and chapters refreshed.", "success"); }
    catch { notify("The source couldn’t refresh this book. Your saved progress is kept.", "error"); }
    finally { setRefreshing(false); }
  };

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ink-950">
        <Loader2 className="h-8 w-8 animate-spin text-yomi-jade/60" />
      </div>
    );
  }

  if (!manga || (isError && !isOfflineMode)) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-ink-950 text-slate-300">
        <p className="text-lg">{t("book_unavailable")}</p>
        <BookBackLink className="mt-4 text-yomi-jade hover:underline">Go back</BookBackLink>
      </div>
    );
  }

  const handleLibraryClick = () => {
    if (manga.inLibrary) {
      setIsCategoryModalOpen(true);
    } else {
      setIsAddOpen(true);
    }
  };

  return (
    <div className="yomi-manga-detail min-h-screen overflow-x-clip pb-20 lg:pb-0">
      <div className="yomi-book-toolbar">
        <BookBackLink className="yomi-icon-button"><ArrowLeft aria-hidden="true" /></BookBackLink>
        <span className={stickyResume ? "" : "is-quiet"}>{manga.title}</span>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {stickyResume && (firstUnreadChapter || continuation.first) && <Link to={`/reader/${(firstUnreadChapter || continuation.first)!.id}`} aria-label={`Resume ${manga.title}`} className="yomi-button yomi-button-primary"><Play />{t(firstUnreadChapter ? "resume_reading" : "read_again")}</Link>}
          <button type="button" className="yomi-icon-button" aria-label={t("refresh_book")} title={isOfflineMode ? "Reconnect to refresh this book and its chapters" : t("refresh_book")} disabled={refreshing || isOfflineMode} onClick={() => void refreshBook()}><RefreshCw className={refreshing ? "animate-spin" : ""} /></button>
          {sourceUrl && <>
            <a className="yomi-icon-button" aria-label={t("open_book_source")} title={t("open_book_source")} href={sourceUrl} target="_blank" rel="noopener noreferrer"><ExternalLink /></a>
            <button type="button" className="yomi-icon-button" aria-label={t("copy_book_link")} title={t("copy_book_link")} onClick={async () => { try { await navigator.clipboard.writeText(sourceUrl); notify(t("book_link_copied"), "success"); } catch { notify("The link couldn’t be copied. Open the source website to share its address.", "error"); } }}><Copy /></button>
          </>}
        </div>
      </div>
      <div className="yomi-book-layout">
        <section className="yomi-book-overview relative" aria-labelledby="book-title">
          {/* Blurred background */}
          <div
            className="yomi-manga-backdrop absolute inset-0 z-0 h-full w-full bg-cover bg-center"
            style={{ backgroundImage: coverArt ? `url(${coverArt})` : undefined }}
          />

          {/* Content Container */}
          <div className="yomi-detail-summary relative z-10">
            <div className="yomi-book-intro">
              {/* Cover Image */}
              <div className="yomi-book-intro-cover">
                <div className="yomi-manga-cover relative aspect-[2/3] overflow-hidden">
                  <LibraryCover src={customCover?.url ?? imageUrl} alt={manga.title} className="absolute inset-0 h-full w-full object-cover" onLoad={needsAuth && !customCover ? (event) => setDecodedCover({ key: coverKey, url: event.currentTarget.currentSrc }) : undefined} />
                </div>
                {coverScope && <Suspense fallback={null}>
                  <CoverActions key={`${coverScope}:${manga.id}`} scope={coverScope} book={manga.id} title={manga.title} source={manga.thumbnailUrl ? imageUrl : undefined} custom={customCover?.blob} />
                </Suspense>}
              </div>

              {/* Manga Info */}
              <div className="min-w-0 flex-1 flex flex-col justify-end">
                <h1 id="book-title" className="max-w-3xl [overflow-wrap:anywhere] text-3xl font-semibold tracking-[-0.035em] text-white lg:text-4xl">
                  {manga.title}
                </h1>

                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm font-medium text-slate-300">
                  {manga.author && <Link className="yomi-text-link" to={metadataSearchLink("creator", manga.author)}>{manga.author}</Link>}
                  {manga.artist && manga.artist.trim().toLocaleLowerCase() !== manga.author?.trim().toLocaleLowerCase() &&
                    <Link className="yomi-text-link" to={metadataSearchLink("creator", manga.artist)}>Art: {manga.artist}</Link>}
                  {manga.status && manga.status !== "UNKNOWN" && (
                    <span className="rounded bg-white/10 px-2 py-0.5 text-xs text-slate-200">
                      {manga.status.replace(/_/g, " ")}
                    </span>
                  )}
                  {manga.source?.name && (manga.sourceId != null
                    ? <Link className="yomi-text-link" to={metadataSearchLink("source", String(manga.sourceId))}>{manga.source.name}</Link>
                    : <span>{manga.source.name}</span>)}
                </div>

                {/* Action Buttons */}
                <div ref={actionsRef} className="mt-6 flex flex-wrap gap-3">
                  {isChaptersLoading ? (
                    <button
                      disabled
                      className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-white/10 px-6 py-3 font-semibold text-slate-400 sm:flex-none"
                    >
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {t("loading_chapters")}
                    </button>
                  ) : firstUnreadChapter ? (
                    <Link
                      to={`/reader/${firstUnreadChapter.id}`}
                      className="yomi-button yomi-button-primary flex-1 sm:flex-none"
                    >
                      <Play className="h-4 w-4 fill-current" />
                      {t("resume_reading")}
                    </Link>
                  ) : continuation.first ? (
                    <Link to={`/reader/${continuation.first.id}`} className="yomi-button yomi-button-secondary flex-1 sm:flex-none"><Play className="h-4 w-4" />{t("read_again")}</Link>
                  ) : (
                    <button
                      disabled
                      className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-white/10 px-6 py-3 font-semibold text-slate-400 sm:flex-none"
                    >
                      {t("no_chapters")}
                    </button>
                  )}
                  <button
                    onClick={handleLibraryClick}
                    disabled={isOfflineMode}
                    title={isOfflineMode ? "Reconnect to change library membership or categories" : undefined}
                    className={`yomi-button flex-1 sm:flex-none ${
                      manga.inLibrary
                        ? "yomi-button-secondary"
                        : "yomi-button-secondary text-yomi-jade"
                    }`}
                  >
                    {t(manga.inLibrary ? "in_library" : "add_to_library")}
                  </button>
                  {manga.inLibrary && !isOfflineMode && (
                    <button
                      onClick={() => setIsMigrationOpen(true)}
                      className="yomi-button yomi-button-secondary flex-1 sm:flex-none"
                    >
                      {t("migrate_source")}
                    </button>
                  )}
                </div>

                {!isOfflineMode && (
                  <Suspense fallback={null}><BookShortcutAction key={`${policyBackend.key}:${manga.id}`} id={manga.id} title={manga.title} /></Suspense>
                )}

                {/* Genres */}
                {manga.genre && manga.genre.length > 0 && (
                  <div className="mt-6 flex flex-wrap gap-2">
                    {manga.genre.map((g) => (
                      <Link
                        key={g}
                        to={metadataSearchLink("genre", g)}
                        className="rounded-full border border-white/5 bg-ink-850 px-3 py-1.5 text-xs text-slate-300 hover:border-white/10 hover:text-white transition duration-200"
                      >
                        {g}
                      </Link>
                    ))}
                  </div>
                )}

                {/* Description */}
                {loadingDetails && <p className="mt-5 text-sm text-slate-400" role="status">Getting book details…</p>}
                {detailsFailed && <div className="mt-5 text-sm text-slate-400" role="status">Book details couldn’t be loaded. You can still read the available chapters. <button type="button" onClick={() => void retryDetails()} className="ml-1 text-yomi-jade underline underline-offset-4">Retry book details</button></div>}
                {manga.description && (
                  <div className="mt-6"><p id="book-synopsis" className={`whitespace-pre-line text-sm leading-relaxed text-slate-400 ${synopsisOpen ? "" : "line-clamp-3"}`}>{manga.description}</p>{manga.description.length > 280 && <button className="yomi-text-link mt-2 text-xs" aria-controls="book-synopsis" aria-expanded={synopsisOpen} onClick={() => setSynopsisOpen(!synopsisOpen)}>{t(synopsisOpen ? "show_less" : "read_synopsis")}</button>}</div>
                )}
              </div>
            </div>
          </div>
        </section>

        <div className="yomi-book-chapters">
          <div className="yomi-content-surface rounded-xl">
            {isChaptersLoading ? (
              <div className="flex min-h-48 items-center justify-center text-slate-400">
                <Loader2 className="mr-3 h-5 w-5 animate-spin text-yomi-jade" />
                Loading chapters...
              </div>
            ) : chapters.length === 0 ? (
              <div className="p-5">
                <SourceRecoveryPanel
                  title={t("source_no_chapters")}
                  detail={t("recovery_other_source")}
                  sourceName={manga.source?.name}
                  searchedTitle={manga.title}
                  className="border-white/5 bg-ink-950/40 shadow-none"
                />
              </div>
            ) : (
              <ChapterList key={parsedMangaId} chapters={chapters} mangaTitle={manga.title} mangaId={parsedMangaId} offline={isOfflineMode} />
            )}
          </div>

          <BookNotes backend={policyBackend} mangaId={manga.id} title={manga.title} />
          <TrackerPanel mangaId={manga.id} mangaTitle={manga.title} />
        </div>
      </div>

      {/* Categories Selection Modal */}
      <MangaCategoryModal
        isOpen={isCategoryModalOpen}
        onClose={() => setIsCategoryModalOpen(false)}
        mangaId={manga.id}
        currentCategoryIds={currentCategoryIds}
      />
      {isAddOpen && !isOfflineMode && <AddToLibraryDialog mangaId={manga.id} mangaTitle={manga.title} onClose={() => setIsAddOpen(false)} />}

      {/* Migration Modal */}
      <SourceMigrationModal
        isOpen={isMigrationOpen}
        onClose={() => setIsMigrationOpen(false)}
        mangaId={manga.id}
        mangaTitle={manga.title}
        sourceName={manga.source?.name || "Unknown"}
      />
    </div>
  );
}
