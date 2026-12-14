import {releaseEstimate} from "../insights/libraryInsights";
import { LibraryEntryDialog } from "../../components/library/LibraryEntryDialog";
import { PullRefresh } from "../../components/library/RefreshActions";
import { lazy, Suspense, useMemo, useState, useEffect, useRef, type CSSProperties } from "react";
import { useParams, Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, ArrowRightLeft, Check, Copy, ExternalLink, Link2, Loader2, MoreHorizontal, Play, RefreshCw, Tag } from "lucide-react";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { useCoverAccent } from "../../hooks/useCoverAccent";
import { createGraphqlClient } from "../../api/graphql/client";
import { resolveBackendUrl } from "../../api/suwayomi/pageUrls";
import { SourceRecoveryPanel } from "../../components/source/SourceRecoveryPanel";
import { ChapterList, Chapter } from "./ChapterList";
import { BookDetailDialog } from "./BookDetailDialog";
import { useDownloadStore } from "../../stores/useDownloadStore";
import { SourceMigrationModal } from "../../components/source/SourceMigrationModal";
import { bookSequence } from "../reader/readerSequencePolicy";
import { progressBackend } from "../../api/suwayomi/backendIdentity";
import { bookPolicy } from "../manga/chapterPolicy";
import { getProgressHeads } from "../../api/suwayomi/progressStorage";
import { BookNotes } from "./BookNotes";
import { refreshBookFromSource, safeSourceUrl } from "./bookActions";
import { useFeedback } from "../../components/ui/FeedbackProvider";

import { LibraryCover } from "../../components/library/LibraryCover";
import { DEFAULT_BOOK_COVER, missingCoverFor } from "../../theme/palettes";
import { useDesktopAuthRevision } from "../../api/suwayomi/desktopAuth";
import { isMetadataSnapshot, metadataScope } from "../../api/suwayomi/libraryMetadata";
import { BookBackLink } from "../../app/BookNavigation";
import { metadataSearchLink } from "../library/libraryMetadataSearch";
import { useCustomCover } from "../../hooks/useCustomCover";
import { useTranslation } from "../../hooks/useTranslation";

import { LibraryToolbarPanel } from "../library/LibraryToolbarPanel";
import { chapterProgressLabel } from "./chapterProgressLabel";
import "./bookDetails.css";

const TrackerPanel = lazy(() => import("./TrackerPanel").then(({ TrackerPanel }) => ({ default: TrackerPanel })));
const BookExtras = lazy(() => import("./BookExtras"));
const CoverActions = lazy(() => import("./CoverActions"));
const MangaCategoryModal = lazy(() => import("./MangaCategoryModal"));
const BookTags = lazy(() => import("./BookTags"));
const BookShortcutAction = lazy(() => import("./BookShortcutAction"));


export default function MangaDetailPage() {
  const { t } = useTranslation();
  const { mangaId } = useParams<{ mangaId: string }>();
  const { serverBaseUrl, mockMode, activeProfileId, chapterPolicies, experience, connectionStatus, colorPalette, coverDynamicTheme: coverAccentEnabled } = useSettingsStore();
  const { notify } = useFeedback();
  const [synopsisOpen, setSynopsisOpen] = useState(false), [refreshing, setRefreshing] = useState(false);
  const [fullTitle, setFullTitle] = useState(false);
  const overview = useRef<HTMLElement>(null);
  const [panel, setPanel] = useState<"cover" | "notes" | "tracking" | "categories" | "membership" | "add" | "migration" | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);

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

  const projectedChapters = useMemo(() => {
    if (!localProgress.data?.length) return chapters;
    const heads = new Map(localProgress.data.filter((head) =>
      head.chapter.mangaId === parsedMangaId && head.chapter.mangaTitle === manga?.title
    ).map((head) => [head.chapter.chapterId, head]));
    return chapters.map((chapter) => {
      const saved = heads.get(Number(chapter.id));
      if (!saved || saved.chapter.chapterName !== chapter.name || saved.chapter.chapterNumber !== chapter.chapterNumber) return chapter;
      if (!isOfflineMode && !mockMode && saved.sequence <= saved.acknowledgedSequence) {
        const hint = saved.stripHint;
        if (!chapter.isRead && !saved.hideHistory && saved.hasActivity && hint && hint.fraction > 0 &&
            hint.page === chapter.lastPageRead && hint.sequence === saved.sequence &&
            saved.chapter.sourceOrder === chapter.sourceOrder && saved.chapter.pageCount === chapter.pageCount)
          return { ...chapter, hasPosition: true };
        return chapter;
      }
      return {
        ...chapter,
        hasPosition: !!saved.hasActivity && !saved.hideHistory && (saved.lastKind === "reading" || !saved.dirtyFields?.includes("lastPageRead")),
        ...(mockMode || saved.dirtyFields?.includes("isRead") ? { isRead: saved.patch.isRead } : {}),
        ...(saved.dirtyFields?.includes("lastPageRead") || isOfflineMode || mockMode ? { lastPageRead: saved.patch.lastPageRead } : {}),
        ...(saved.patch.isBookmarked !== undefined ? { isBookmarked: saved.patch.isBookmarked } : {}),
      };
    });
  }, [chapters, localProgress.data, parsedMangaId, manga?.title, isOfflineMode, mockMode]);

  // Use the same chapter state for the main action, count, filters and rows.
  const continuation = useMemo(() => {
    const policy = bookPolicy(chapterPolicies, policyBackend, mangaId!);
    if (experience.downloadedOnly) policy.filter = "downloaded";
    const eligible = bookSequence(projectedChapters, policy, cachedChapterIds);
    const unread = eligible.find((chapter) => !chapter.isRead);
    const started = projectedChapters.some((chapter) => chapter.isRead &&
      (policy.scanlator === "all" || chapter.scanlator === policy.scanlator));
    const hasPosition = unread && ((unread.lastPageRead ?? 0) > 0 || unread.hasPosition);
    const action = hasPosition ? "resume_reading" : started ? "continue_chapter" : "start_reading";
    return { unread, first: eligible[0], action } as const;
  }, [projectedChapters, chapterPolicies, serverBaseUrl, mockMode, mangaId, cachedChapterIds, experience.downloadedOnly]);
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
  const coverSource = customCover?.url ?? imageUrl;
  const coverKey = JSON.stringify([policyBackend.key, policyBackend.libraryId, mangaId, coverSource, authRevision, colorPalette]);
  const fallbackCover = missingCoverFor(colorPalette);
  const displayedCover = decodedCover?.key === coverKey ? decodedCover.url : undefined;
  const coverArt = displayedCover ?? fallbackCover;
  const accentKey = customCover || manga?.thumbnailUrl
    ? JSON.stringify([policyBackend.key, coverScope, mangaId, imageUrl, customCover?.revision, authRevision])
    : undefined;
  const { color, sampleCover, sampleCoverBlob } = useCoverAccent(accentKey);
  const coverAccent = coverAccentEnabled ? color : undefined;
  useEffect(() => {
    setFullTitle(false); setSynopsisOpen(false); setPanel(null); setMoreOpen(false);
    if (overview.current) overview.current.scrollTop = 0;
    const root = overview.current?.closest<HTMLElement>(".yomi-manga-detail");
    const hero = root?.querySelector(".folio-banner");
    if (!root || !hero) return;
    root.scrollTop = 0;
    const observer = new IntersectionObserver(([entry]) => {
      root.toggleAttribute("data-pinned", !entry.isIntersecting && entry.boundingClientRect.top < 0);
    });
    observer.observe(hero);
    return () => observer.disconnect();
  }, [mangaId, policyBackend.key, policyBackend.libraryId, !!manga, isLoading]);
  const sourceUrl = safeSourceUrl(data?.manga?.realUrl);
  const refreshBook = async () => {
    if (refreshing || isOfflineMode) return;
    setRefreshing(true);
    try {
      await refreshBookFromSource(sdk, parsedMangaId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["updates", policyBackend.key, policyBackend.libraryId] }),
        queryClient.invalidateQueries({ queryKey: ["manga", mangaId, serverBaseUrl, mockMode] }),
        queryClient.invalidateQueries({ queryKey: ["library"] }),
      ]);
      notify("Book details and chapters refreshed.", "success");
    }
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

  const reading = firstUnreadChapter ?? continuation.first;
  const position = reading ? chapterProgressLabel(reading, t) : "";
  const estimate = !isOfflineMode && manga.inLibrary && ["ONGOING","PUBLISHING_FINISHED"].includes(manga.status)
    ? releaseEstimate(projectedChapters) : null;
  const canOrganize = manga.inLibrary && !isOfflineMode;
  const displayKey = policyBackend.libraryId || mockMode
    ? JSON.stringify([activeProfileId, policyBackend.key, policyBackend.libraryId, manga.id]) : undefined;
  const showTags = canOrganize && (mockMode || !!policyBackend.libraryId);

  return (
    <div className="yomi-manga-detail min-h-screen overflow-x-clip pb-20 lg:pb-0"
      data-pure-black={experience.pureBlack || undefined} data-cover-sampled={!!coverAccent || undefined}
      style={coverAccent ? { "--book-cover-color": coverAccent } as CSSProperties : undefined}>
      {!panel && !moreOpen && <PullRefresh label={t("refresh_book")} scope={mangaId} blocked={refreshing || isOfflineMode ? "Book refresh unavailable." : undefined} action={refreshBook} />}
      {coverAccentEnabled && <div key={accentKey} className="yomi-book-wash" aria-hidden="true" />}
      <div className="folio-banner">
        {displayedCover && !experience.pureBlack && <img className="folio-art" alt="" aria-hidden="true" src={mockMode && !customCover && Number(manga.id) === 10002 ? "demo/moonlit-courier-page.webp" : coverArt} />}
        <BookBackLink className="yomi-button yomi-button-secondary yomi-book-back">
          {destination => <><ArrowLeft aria-hidden="true" /><span>{destination[0].toUpperCase() + destination.slice(1)}</span></>}
        </BookBackLink>
        <div className="yomi-book-actions" role="group" aria-label="Book actions">
          <button type="button" className="yomi-icon-button" aria-label="Notes" data-tooltip=""
            aria-haspopup="dialog" onClick={() => setPanel("notes")}><BookNotesIcon /></button>
          {canOrganize && <>
            <button type="button" className="yomi-icon-button" aria-label={t("migrate_source")} data-tooltip="" aria-haspopup="dialog"
              onClick={() => setPanel("migration")}><ArrowRightLeft aria-hidden="true" /></button>
            <button type="button" className="yomi-icon-button" aria-label="Edit categories" data-tooltip="" aria-haspopup="dialog"
              onClick={() => setPanel("categories")}><Tag aria-hidden="true" /></button>
          </>}
          <button type="button" className="yomi-icon-button" aria-label={t("refresh_book")} data-tooltip={isOfflineMode ? "Reconnect to refresh this book and its chapters" : t("refresh_book")} disabled={refreshing || isOfflineMode} onClick={() => void refreshBook()}><RefreshCw aria-hidden="true" className={refreshing ? "animate-spin" : ""} /></button>
        </div>
            <div className="yomi-book-intro">
              <div className="yomi-book-intro-cover">
                <button type="button" className="yomi-manga-cover relative block w-full aspect-[2/3] overflow-hidden" data-tooltip=""
                  aria-label="Preview cover" aria-haspopup="dialog" onClick={() => setPanel("cover")}>
                  <LibraryCover key={coverKey} src={coverSource} alt="" className="absolute inset-0 h-full w-full object-cover"
                    onCoverBlob={customCover || color ? undefined : sampleCoverBlob} onLoad={({ currentTarget }) => {
                      const url = currentTarget.currentSrc;
                      if (!url.endsWith(fallbackCover)) sampleCover(currentTarget);
                      setDecodedCover(current => current?.key === coverKey && current.url === url ? current : { key: coverKey, url });
                    }} />
                </button>
              </div>
              <div className="folio-copy">
              <div className="yomi-book-identity">
                {mockMode && <div className="folio-credit">Yomikura Original</div>}
                <h1 id="book-title" data-short={manga.title.length > 60 && !fullTitle || undefined} className="max-w-3xl [overflow-wrap:anywhere] text-3xl font-semibold tracking-[-0.035em] lg:text-4xl">
                  {manga.title}
                </h1>
                {manga.title.length > 60 && <button type="button" className="folio-title-toggle" aria-expanded={fullTitle} aria-controls="book-title" onClick={() => setFullTitle(!fullTitle)}>{fullTitle ? t("show_less") : "Show full title"}</button>}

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

              </div>

            <div className="yomi-book-primary-actions">
              {isChaptersLoading ? (
                <button disabled className="yomi-button yomi-button-secondary yomi-book-read">
                  <Loader2 aria-hidden="true" className="animate-spin" />{t("loading_chapters")}
                </button>
              ) : firstUnreadChapter ? (
                <Link to={`/reader/${firstUnreadChapter.id}`} aria-label={t(continuation.action)}
                  className="yomi-button yomi-button-primary yomi-book-read" data-tooltip={firstUnreadChapter.name}>
                  <Play aria-hidden="true" fill="currentColor" />
                  <span>{t(continuation.action)}{firstUnreadChapter.chapterNumber > 0 && ` · Ch. ${firstUnreadChapter.chapterNumber}`}</span>
                </Link>
              ) : continuation.first ? (
                <Link to={`/reader/${continuation.first.id}`} className="yomi-button yomi-button-secondary yomi-book-read">
                  <Play aria-hidden="true" />{t("read_again")}
                </Link>
              ) : <button disabled className="yomi-button yomi-button-secondary yomi-book-read">{t("no_chapters")}</button>}
              <button type="button" aria-haspopup="dialog" onClick={() => setPanel(manga.inLibrary ? "membership" : "add")} disabled={isOfflineMode}
                data-tooltip={isOfflineMode ? "Reconnect to change library membership or categories" : undefined}
                className="yomi-button yomi-button-secondary">
                {manga.inLibrary && <Check aria-hidden="true" />}
                {t(manga.inLibrary ? "in_library" : "add_to_library")}
              </button>
              {(sourceUrl || (!isOfflineMode && policyBackend.libraryId)) &&
                <LibraryToolbarPanel label="More book actions" open={moreOpen} onOpenChange={setMoreOpen}
                  panelClass="yomi-book-more" trigger={<MoreHorizontal aria-hidden="true" />}>
                  <div className="yomi-toolbar-actions">
                    {sourceUrl && <>
                      <a className="yomi-button yomi-button-secondary" aria-label={t("open_book_source")} href={sourceUrl} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden="true" />{t("open_book_source")}</a>
                      <button type="button" onClick={async () => {
                        try { await navigator.clipboard.writeText(sourceUrl); notify(t("book_link_copied"), "success"); }
                        catch { notify("The link couldn’t be copied. Open the source website to share its address.", "error"); }
                      }}><Copy aria-hidden="true" />{t("copy_book_link")}</button>
                      {typeof navigator.share === "function" && <button type="button" className="yomi-button yomi-button-secondary" onClick={async () => {
                        setMoreOpen(false);
                        try { await navigator.share({title: manga.title, url: sourceUrl}); }
                        catch (error) { if (!(error instanceof Error && error.name === "AbortError")) notify("Sharing is unavailable. Copy the source link instead.", "error"); }
                      }}>Share book link</button>}
                    </>}
                    {!isOfflineMode && !!policyBackend.libraryId && <Suspense fallback={null}>
                      <BookShortcutAction key={`${policyBackend.key}:${manga.id}`} id={manga.id} title={manga.title} />
                    </Suspense>}
                  </div>
                </LibraryToolbarPanel>}
            </div>

            {firstUnreadChapter && position && <small className="folio-position">{position}</small>}
              </div>
          </div>
      </div>
      <div className="yomi-book-layout">
        <section ref={overview} className="yomi-book-overview yomi-book-scroll" aria-label="Book information" tabIndex={0}>
          <div className="yomi-detail-summary">
            {reading && !isChaptersLoading && <div className="folio-anchor">
              <div><Link to={`/reader/${reading.id}`} className="folio-card">
                <img src={coverArt} alt="" />
                <span><strong>{manga.title}</strong><small>{firstUnreadChapter ? t(continuation.action) : t("read_again")} · {reading.chapterNumber > 0 ? "Ch. " + reading.chapterNumber : reading.name}{firstUnreadChapter && position ? " · " + position : ""}</small></span>
                <ArrowRight aria-hidden="true" />
              </Link></div>
            </div>}
            {loadingDetails && <p className="mt-4 text-sm text-slate-400" role="status">Getting book details…</p>}
            {estimate && !estimate.overdue && <p className="mb-4 text-sm text-slate-300">
              <Link className="yomi-text-link" to="/upcoming">Estimated next release · {new Date(estimate.date).toLocaleDateString(undefined,{month:"short",day:"numeric",timeZone:"UTC"})}</Link>
              <small className="block">Usually every {estimate.interval} days · Based on {estimate.samples} release days</small>
            </p>}
            {detailsFailed && <div className="mt-4 text-sm text-slate-400" role="status">Book details couldn’t be loaded. You can still read the available chapters. <button type="button" onClick={() => void retryDetails()} className="ml-1 text-yomi-jade underline underline-offset-4">Retry book details</button></div>}
            {(manga.description || !!manga.genre?.length || showTags) && <div className="yomi-book-synopsis">
              {manga.description && <>
                <h2>About the story</h2>
                <p id="book-synopsis" className={`whitespace-pre-line ${synopsisOpen || manga.description.length <= 280 ? "" : "line-clamp-3"}`}>{manga.description}</p>
                {manga.description.length > 280 && <button className="yomi-text-link mt-2 text-xs" aria-controls="book-synopsis" aria-expanded={synopsisOpen}
                  onClick={() => setSynopsisOpen(!synopsisOpen)}>{t(synopsisOpen ? "show_less" : "read_synopsis")}</button>}
              </>}
              {!!manga.genre?.length && <div className="yomi-book-genres">
                {manga.genre.map((genre) => <Link key={genre} className="yomi-chip" to={metadataSearchLink("genre", genre)}>{genre}</Link>)}
              </div>}
              {showTags && <Suspense fallback={null}>
                <BookTags key={[policyBackend.key, policyBackend.libraryId, manga.id].join(":")}
                  backend={policyBackend} mangaId={manga.id} title={manga.title} />
              </Suspense>}
            </div>}
            {displayKey && <Suspense fallback={null}><BookExtras key={displayKey} displayKey={displayKey} backend={policyBackend} book={manga} /></Suspense>}
            <div className="yomi-book-shortcuts">
              <button type="button" aria-label="My notes" aria-haspopup="dialog" onClick={() => setPanel("notes")}>
                <BookNotesIcon /><strong>My notes</strong><span>Thoughts, reminders and little details</span>
              </button>
              {canOrganize && <button type="button" aria-haspopup="dialog" onClick={() => setPanel("categories")}><Tag aria-hidden="true" /><strong>Collections</strong></button>}
              <button type="button" aria-label="Book tracking" aria-haspopup="dialog" onClick={() => setPanel("tracking")}>
                <Link2 aria-hidden="true" /><strong>Tracking</strong><span>Link trackers and sync progress</span>
              </button>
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
              <ChapterList key={displayKey ?? parsedMangaId} displayKey={displayKey} sourceId={manga.sourceId == null ? undefined : String(manga.sourceId)}
                onAdd={!isOfflineMode && manga.inLibrary === false ? () => setPanel("add") : undefined} chapters={projectedChapters} mangaTitle={manga.title} mangaId={parsedMangaId} offline={isOfflineMode} />
            )}
          </div>

        </div>
      </div>

      {panel === "cover" && <BookDetailDialog title="Cover preview" subtitle={manga.title} variant="cover" onClose={() => setPanel(null)}>
        <img className="yomi-book-cover-preview" src={coverArt} alt={manga.title} draggable={false} />
        {coverScope && <Suspense fallback={null}>
          <CoverActions key={`${coverScope}:${manga.id}`} scope={coverScope} book={manga.id} title={manga.title}
            source={manga.thumbnailUrl ? imageUrl : undefined} custom={customCover?.blob} />
        </Suspense>}
      </BookDetailDialog>}
      {panel === "notes" && <BookDetailDialog title="My notes" subtitle={manga.title} onClose={() => setPanel(null)}>
        <BookNotes backend={policyBackend} mangaId={manga.id} title={manga.title} />
      </BookDetailDialog>}
      {panel === "tracking" && <BookDetailDialog title="Tracking" subtitle={`Sync completed chapters for ${manga.title}.`}
        action={<Link to="/settings/advanced#tracker-accounts" className="yomi-button yomi-button-secondary" onClick={() => setPanel(null)}>Tracker settings</Link>}
        onClose={() => setPanel(null)}>
        <Suspense fallback={<p role="status">Loading trackers…</p>}>
          <TrackerPanel mangaId={manga.id} mangaTitle={manga.title} />
        </Suspense>
      </BookDetailDialog>}

      {(panel === "categories" || panel === "membership") && canOrganize && <Suspense fallback={null}>
        <MangaCategoryModal key={[policyBackend.key, policyBackend.libraryId, manga.id].join(":")} backend={policyBackend}
          onClose={() => setPanel(null)} mangaId={manga.id} title={manga.title}
          currentCategoryIds={currentCategoryIds} allowRemoval={panel === "membership"} />
      </Suspense>}
      {panel === "add" && !isOfflineMode && <LibraryEntryDialog mangaId={manga.id} mangaTitle={manga.title} onClose={() => setPanel(null)} />}
      <SourceMigrationModal
        isOpen={panel === "migration"}
        originSource={manga.sourceId==null?undefined:String(manga.sourceId)}
        onClose={() => setPanel(null)}
        mangaId={manga.id}
        mangaTitle={manga.title}
        sourceName={manga.source?.name || "Unknown"}
      />
    </div>
  );
}

// Fluent System Icons, Note Edit 24 Regular. See the bundled MIT notice.
function BookNotesIcon() {
  return <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M3 17.75C3 19.5449 4.45507 21 6.25 21H11.1651L11.5209 19.5768C11.5273 19.5511 11.534 19.5255 11.541 19.5H6.25C5.2835 19.5 4.5 18.7165 4.5 17.75V11H7.75L7.93442 10.9949C9.64354 10.8992 11 9.48303 11 7.75V4.5H17.75C18.7165 4.5 19.5 5.2835 19.5 6.25V11.2324C19.9789 11.0419 20.4935 10.9685 21 11.0122V6.25C21 4.45507 19.5449 3 17.75 3H10.8713C10.2746 3 9.70229 3.23705 9.28033 3.65901L3.65901 9.28033C3.23705 9.70229 3 10.2746 3 10.8713V17.75ZM7.75 9.5H5.561L9.5 5.561V7.75L9.4942 7.89353C9.42119 8.79289 8.66817 9.5 7.75 9.5ZM19.0999 12.6695L13.1974 18.5719C12.8533 18.916 12.6092 19.3472 12.4911 19.8194L12.0334 21.6501C11.8344 22.4462 12.5556 23.1674 13.3517 22.9683L15.1824 22.5106C15.6545 22.3926 16.0857 22.1485 16.4299 21.8043L22.3323 15.9019C23.2249 15.0093 23.2249 13.5621 22.3323 12.6695C21.4397 11.7768 19.9925 11.7768 19.0999 12.6695Z" />
  </svg>;
}
