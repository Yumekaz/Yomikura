import { stripRecorder, withStripHint } from "./stripHint";
import { lazy, Suspense, useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef, type CSSProperties } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useTranslation } from "../../hooks/useTranslation";
import { isTauri, useSettingsStore, FitMode, PageSpread, ReaderMode } from "../../stores/useSettingsStore";
import { useDownloadStore } from "../../stores/useDownloadStore";
import { classifySourceProblem, getErrorMessage } from "../../api/suwayomi/errors";
import { buildSuwayomiPageUrl, resolveBackendUrl } from "../../api/suwayomi/pageUrls";
import { SourceRecoveryPanel } from "../../components/source/SourceRecoveryPanel";
import { ReaderImage } from "./ReaderImage";
import { ReaderOverlay } from "./ReaderOverlay";
import { createProgressSnapshot, type ProgressSnapshot } from "./readerProgress";
import { progressBackend, type ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { useActiveReadingTime } from "./useActiveReadingTime";
import { saveProgressIntent } from "../../api/suwayomi/progressSync";
import { loadReaderChapter, loadReaderChapterDetails, loadReaderChapterPages, type ReaderChapter } from "./readerChapter";
import { WebtoonPage } from "./WebtoonPage";
import { useWebtoonNavigation, type ReaderCursor } from "./useWebtoonNavigation";
import { isCurrentProgressBackend } from "../../api/suwayomi/progressSync";
import { mangaReaderSettingsKey } from "../../stores/mangaReaderSettings";
import type { ImageFilters, MangaOverride } from "../../stores/useSettingsStore";
import { bookPolicy, type ChapterPolicy } from "../manga/chapterPolicy";
import { loadReadingSequence } from "./readingSequence";
import { effectiveReaderKeys, readerShortcutAllowed } from "./readerKeyboard";
import { useReaderDisplay } from "./useReaderDisplay";
import { ReaderHints } from "./ReaderHints";
import { readerTapAction, readerTapZones } from "./tapNavigation";
import { ReaderShortcutHelp } from "./ReaderShortcutHelp";
import { ReaderPageTools } from "./ReaderPageTools";
import { ReaderRefreshFlash } from "./ReaderRefreshFlash";
import { ChapterEndBoundary } from "./ChapterEndBoundary";
import { allowDeviceDownload, allowedPreloadPages } from "../../api/suwayomi/networkPolicy";
import { useConnectionInformation } from "../../hooks/useConnectionInformation";
import { ReaderZoomContext, useReaderZoom, type ReaderZoom } from "./useReaderZoom";
import { ReaderEndStatus } from "./ReaderEndStatus";
import { ReaderStartStatus } from "./ReaderStartStatus";
import { readerChapterGap } from "./readerChapterGap";
import { useFeedback } from "../../components/ui/FeedbackProvider";
import { hasDesktopAuth, useDesktopAuthRevision } from "../../api/suwayomi/desktopAuth";
import { deriveReaderEndState } from "./readerEndState";
import { atPageEdge, useVerticalPager } from "./useVerticalPager";
import { FIT_MODES, MAX_STRIP_PAGE_GAP, scrollsPagedImage } from "../../stores/readerExperience";

const canTapReadingSurface = (target: EventTarget) => target instanceof Element &&
  !target.closest("button,a,input,textarea,select,summary,.yomi-reader-chrome,.yomi-reader-vertical-nav,[role=dialog],[role=alert],[role=listbox]");
const ReaderChapterActions = lazy(() => import("./ReaderChapterActions"));

export default function ReaderPage() {
  const { chapterId } = useParams<{ chapterId: string }>();
  const location = useLocation();
  const profile = useSettingsStore(s => s.activeProfileId);
  const incognitoAtEntry = useSettingsStore((state) => state.experience.incognito);
  const newToken = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
  const [session, setSession] = useState(() => ({ startId: chapterId!, token: newToken(), entryKey: location.key }));
  if (location.key !== session.entryKey && location.state?.readerSession !== session.token) {
    setSession({ startId: chapterId!, token: newToken(), entryKey: location.key });
    return null;
  }
  return <ReaderSession key={`${profile}:${session.token}:${incognitoAtEntry}`} incognitoAtEntry={incognitoAtEntry} startChapterId={session.startId} sessionToken={session.token} />;
}

function ReaderSession({ startChapterId: chapterId, sessionToken, incognitoAtEntry }: { startChapterId: string; sessionToken: string; incognitoAtEntry: boolean }) {
  const { t, language } = useTranslation();
  const { confirm, notify } = useFeedback();
  const { chapterId: routeChapterId } = useParams<{ chapterId: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  
  // Settings store global values & setters
  const { 
    serverBaseUrl, 
    mockMode,
    connectionStatus,
    readerMode: globalReaderMode, 
    setReaderMode: setGlobalReaderMode, 
    fitMode: globalFitMode, 
    setFitMode: setGlobalFitMode, 
    pageSpread: globalPageSpread, 
    setPageSpread: setGlobalPageSpread,
    mangaSettingsOverrides,
    chapterPolicies,
    setMangaOverride,
    clearMangaOverride,
    autoScrollSpeed,
    autoDownloadCount,
    customKeybinds,
    autoDeleteReadChapters,
    infiniteChapterReading,
    imageFilters: globalImageFilters,
    setImageFilters: setGlobalImageFilters,
    cropBorders: globalCropBorders,
    setCropBorders: setGlobalCropBorders,
    pageTransition: globalPageTransition,
    setPageTransition: setGlobalPageTransition,
    setAutoDownloadCount: setGlobalAutoDownloadCount,
    readerNavigationMode,
    experience,
    updateExperience,
  } = useSettingsStore();
  const profile = useSettingsStore(state => state.activeProfileId);
  const readerPreferences = experience.reader;
  const network = useConnectionInformation();
  const preloadCount = allowedPreloadPages(experience.downloads, network.connection);

  const { downloadChapter, cachedChapters } = useDownloadStore();

  const [showOverlay, setShowOverlay] = useState(!readerPreferences.startHidden);
  const [chapterBookmarks, setChapterBookmarks] = useState<Record<number, boolean>>({});
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [footerHeight, setFooterHeight] = useState(62);
  const footerObserver = useRef<ResizeObserver>();
  const onFooterRef = useCallback((element: HTMLDivElement | null) => {
    footerObserver.current?.disconnect(); if (!element) return;
    const measure = () => setFooterHeight(Math.ceil(element.getBoundingClientRect().height));
    footerObserver.current = new ResizeObserver(measure); footerObserver.current.observe(element); measure();
  }, []);
  useEffect(() => () => footerObserver.current?.disconnect(), []);
  const [transitionTarget, setTransitionTarget] = useState<number>();
  const [pageToolsOpen, setPageToolsOpen] = useState(false);
  const [pageToolsTarget, setPageToolsTarget] = useState<{ ownerProfile: string; spread?: {page:number;url:string}[]; url: string; title: string; page: number; chapter: ReaderChapter; backend: ProgressBackend }>();
  const closePageTools = useCallback(() => setPageToolsOpen(false), []);
  useLayoutEffect(() => {
    setPageToolsOpen(false);
    setPageToolsTarget(undefined);
  }, [profile,serverBaseUrl,mockMode]);
  useEffect(() => { if (!showOverlay) setPageToolsOpen(false); }, [showOverlay]);
  const display = useReaderDisplay(readerPreferences, setShowOverlay);
  const pointerClickTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(pointerClickTimer.current), []);
  const [currentPage, setCurrentPage] = useState(0);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [isAutoScrolling, setIsAutoScrolling] = useState(false);
  const tapStoppedScroll = useRef(false);
  const openShortcuts = useCallback(() => {
    clearTimeout(pointerClickTimer.current);
    setIsAutoScrolling(false);
    setShowShortcuts(true);
  }, []);
  const lastSavedPagesRef = useRef(new Map<number, string>());
  const [progressSaveError, setProgressSaveError] = useState("");
  const failedProgressRef = useRef<{ backend: ProgressBackend; progress: ProgressSnapshot } | null>(null);
  const scrollRef = useRef<number | null>(null);
  const bingeLoadingRef = useRef(false);

  type StreamChapter = ReaderChapter;
  const readyPagesRef = useRef(new Set<string>());
  const failedPagesRef = useRef(new Set<string>());
  const [readyPageVersion, setReadyPageVersion] = useState(0);
  const zoomProgressFence = useRef<ReaderZoom | null>(null);
  const zoomSettledTimer = useRef<ReturnType<typeof setTimeout>>();
  const pageIdentity = useCallback((id: number, index: number) => `${serverBaseUrl}::${id}::${index}`, [serverBaseUrl]);
  const [streamChapters, setStreamChapters] = useState<StreamChapter[]>([]);
  const [activeChapterId, setActiveChapterId] = useState<number | null>(null);
  const [wideImages, setWideImages] = useState<Record<string, boolean>>({});
  const [splitCursor, setSplitCursor] = useState({ key: "", half: 0 as 0 | 1 });
  const partStates = useRef(new Map<string, "loading" | "ready" | "error">());
  const completionParts = useRef(new Map<string, boolean>());
  const splitPolicy = useRef({ vertical: false, wide: wideImages });
  const activeChapter = streamChapters.find((item) => item.id === activeChapterId) ?? streamChapters[0];
  const initialized = useRef(false);
  const syncResumePages = useRef(new Map<number, number>());
  const [reviewedSync, setReviewedSync] = useState<ReadonlySet<number>>(new Set());
  const streamRef = useRef(streamChapters); streamRef.current = streamChapters;
  const cursorRef = useRef<ReaderCursor>({ chapterId: Number(chapterId), pageIndex: 0 });
  const locationRef = useRef(location); locationRef.current = location;
  const lastWrittenCursor = useRef("");
  const transitionTimer = useRef<ReturnType<typeof setTimeout>>();
  const [appendError, setAppendError] = useState("");
  const [appending, setAppending] = useState(false);
  const [showPagedStart, setShowPagedStart] = useState(false);
  const [reachedEnds, setReachedEnds] = useState<ReadonlySet<number>>(new Set());
  const tailAnchor = useRef<HTMLDivElement>(null);
  const sessionController = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController(); sessionController.current = controller;
    return () => { controller.abort(); if (sessionController.current === controller) sessionController.current = null; };
  }, []);
  const progressTarget = useMemo(() => progressBackend(serverBaseUrl, mockMode), [serverBaseUrl, mockMode]);
  const visiblePageReady = !!activeChapter && readyPagesRef.current.has(pageIdentity(activeChapter.id, currentPage));
  useActiveReadingTime(progressTarget, visiblePageReady, incognitoAtEntry || experience.incognito);

  // Fetch chapter details
  const { data: chapterData, isLoading: chapterLoading, isError: chapterError, error: chapterErrorObject } = useQuery({
    queryKey: ["chapter", chapterId, progressTarget.key, sessionToken],
    queryFn: async ({ signal }) => ({ chapter: await loadReaderChapterDetails(progressTarget, Number(chapterId), signal) }),
    enabled: !!serverBaseUrl && !!chapterId,
  });

  const chapter = chapterData?.chapter;
  const mangaId = activeChapter?.mangaId ?? chapter?.mangaId;

  // Resolve Overrides
  const overrideKey = mangaId !== undefined ? mangaReaderSettingsKey(progressTarget, mangaId) : undefined;
  const override = overrideKey !== undefined ? mangaSettingsOverrides[overrideKey] : undefined;
  const hasOverride = override !== undefined;
  const readerMode = override?.readerMode ?? globalReaderMode;
  useEffect(() => setIsAutoScrolling(false), [profile, readerMode]);
  splitPolicy.current = { vertical: readerMode === "WEBTOON" && readerPreferences.wideWebtoon === "split", wide: wideImages };
  const fitMode = override?.fitMode ?? globalFitMode;
  const pageSpread = override?.pageSpread ?? globalPageSpread;
  const stripPageGap = Math.max(0, Math.min(MAX_STRIP_PAGE_GAP, override?.stripPageGap ?? readerPreferences.stripPageGap));
  const pageTransition = override?.pageTransition ?? globalPageTransition;
  const effectiveAutoDownloadCount = override?.autoDownloadCount ?? autoDownloadCount;
  const effectiveImageFilters = override?.imageFilters
    ? { ...globalImageFilters, ...override.imageFilters }
    : globalImageFilters;
  const effectiveCropBorders = override?.cropBorders ?? globalCropBorders;
  const splitKey = `${activeChapter?.id}:${currentPage}`;
  const splitHalf = splitCursor.key === splitKey ? splitCursor.half : 0;
  const splitWide = readerMode !== "WEBTOON" && pageSpread === "SINGLE" && readerPreferences.widePages === "split" && wideImages[splitKey] === true;
  const rememberDimensions = useCallback((id: number, index: number, width: number, height: number) => {
    if (width <= 0 || height <= 0) return;
    const key = `${id}:${index}`, wide = width > height;
    setWideImages((previous) => previous[key] === wide ? previous : { ...previous, [key]: wide });
  }, []);

  const handleReaderModeChange = useCallback((mode: ReaderMode) => {
    if (mangaId !== undefined && hasOverride) {
      setMangaOverride(mangaId, { readerMode: mode }, progressTarget);
    } else {
      setGlobalReaderMode(mode);
    }
  }, [mangaId, hasOverride, setMangaOverride, setGlobalReaderMode, progressTarget]);

  const handleFitModeChange = useCallback((mode: FitMode) => {
    if (mangaId !== undefined && hasOverride) {
      setMangaOverride(mangaId, { fitMode: mode }, progressTarget);
    } else {
      setGlobalFitMode(mode);
    }
  }, [mangaId, hasOverride, setMangaOverride, setGlobalFitMode, progressTarget]);

  const handlePageSpreadChange = useCallback((spread: PageSpread) => {
    if (mangaId !== undefined && hasOverride) {
      setMangaOverride(mangaId, { pageSpread: spread }, progressTarget);
    } else {
      setGlobalPageSpread(spread);
    }
  }, [mangaId, hasOverride, setMangaOverride, setGlobalPageSpread, progressTarget]);

  const changeTitleSetting = useCallback((patch: MangaOverride) => {
    if (mangaId !== undefined && hasOverride) setMangaOverride(mangaId, patch, progressTarget);
    else {
      const { stripPageGap } = patch;
      if (patch.tapLayout) updateExperience(current => ({reader:{...current.reader,tapLayout:patch.tapLayout!}}));
      if (patch.imageFilters) setGlobalImageFilters(patch.imageFilters);
      if (patch.cropBorders !== undefined) setGlobalCropBorders(patch.cropBorders);
      if (patch.pageTransition !== undefined) setGlobalPageTransition(patch.pageTransition);
      if (patch.autoDownloadCount !== undefined) setGlobalAutoDownloadCount(patch.autoDownloadCount);
      if (stripPageGap !== undefined) updateExperience((current) => ({ reader: { ...current.reader, stripPageGap } }));
    }
  }, [mangaId, hasOverride, progressTarget, setMangaOverride, setGlobalImageFilters, setGlobalCropBorders, setGlobalPageTransition, setGlobalAutoDownloadCount, updateExperience]);

  const handleToggleOverride = useCallback(() => {
    if (mangaId === undefined) return;
    if (hasOverride) {
      clearMangaOverride(mangaId, progressTarget);
    } else {
      setMangaOverride(mangaId, {
        tapLayout: readerPreferences.tapLayout,
        readerMode,
        fitMode,
        pageSpread,
        stripPageGap,
        pageTransition,
        autoDownloadCount: effectiveAutoDownloadCount,
        imageFilters: effectiveImageFilters,
        cropBorders: effectiveCropBorders,
      }, progressTarget);
    }
  }, [
    mangaId,
    hasOverride,
    clearMangaOverride,
    setMangaOverride,
    readerPreferences.tapLayout,
    readerMode,
    fitMode,
    pageSpread,
    stripPageGap,
    pageTransition,
    effectiveAutoDownloadCount,
    effectiveImageFilters,
    effectiveCropBorders,
    progressTarget,
  ]);

  const { data: pagesData, isLoading: pagesLoading, isError: pagesError, error: pagesErrorObject } = useQuery({
    queryKey: ["reader-pages", chapterId, progressTarget.key, sessionToken, incognitoAtEntry],
    queryFn: async ({ signal }) => {
      const loaded = await loadReaderChapterPages(progressTarget, Number(chapterId), chapter!, signal);
      return incognitoAtEntry || readerMode !== "WEBTOON" ? loaded : withStripHint(progressTarget, loaded);
    },
    enabled: !!chapter, staleTime: Infinity, refetchOnWindowFocus: false,
  });

  const updateProgress = useCallback(async (backend: ProgressBackend, progress: ProgressSnapshot) => {
    if (incognitoAtEntry) return;
    try {
      const atEnd = progress.canComplete !== false && progress.pageCount > 0 && progress.pageIndex >= progress.pageCount - 1;
      const result = await saveProgressIntent(backend, {
        kind: "reading", chapter: { chapterId: progress.chapterId, chapterName: progress.chapterName, chapterNumber: progress.chapterNumber, mangaId: progress.mangaId, mangaTitle: progress.mangaTitle, pageCount: progress.pageCount, sourceOrder: progress.sourceOrder, localPath: progress.localPath },
        epoch: progress.progressEpoch, baseline: progress.baseline, libraryId: progress.libraryId,
        patch: { lastPageRead: progress.pageIndex, isRead: progress.wasRead || atEnd },
        deleteAfterAck: autoDeleteReadChapters && atEnd,
      });
      if (!result.accepted) {
        if (result.reason === "incognito") { failedProgressRef.current = null; setProgressSaveError(""); return; }
        setProgressSaveError(result.reason === "identity" ? "The saved progress belongs to an earlier chapter record. Review pending progress before saving this chapter." : "Progress was reset in another view. Reopen this chapter to begin a new reading session.");
        return;
      }
      failedProgressRef.current = null;
      setProgressSaveError("");
      return result.head;
    } catch {
      failedProgressRef.current = { backend, progress };
      lastSavedPagesRef.current.delete(progress.chapterId);
      setProgressSaveError("Reading progress could not be saved on this device. Check storage and retry before closing the reader.");
    }
  }, [autoDeleteReadChapters, incognitoAtEntry]);


  const pages = activeChapter?.pages ?? pagesData?.pages ?? [];
  const pageProblem = chapterError || pagesError ? classifySourceProblem(chapterErrorObject ?? pagesErrorObject) : null;

  const retryReaderLoad = useCallback(() => {
    navigate(`/reader/${routeChapterId}`, { replace: true, state: null });
  }, [navigate, routeChapterId]);

  // Freeze the eligible sequence at entry: completing an unread chapter must not remove its anchor.
  const sequencePolicy = useRef<ChapterPolicy>();
  if (chapter && !sequencePolicy.current) sequencePolicy.current = bookPolicy(chapterPolicies, progressTarget, chapter.mangaId);
  const readingSequence = useQuery({
    queryKey: ["reading-sequence", progressTarget.key, sessionToken],
    queryFn: async ({ signal }) => {
      const result = await loadReadingSequence(progressTarget, chapter!.mangaId, chapter!.manga?.title ?? "Unknown Manga", Number(chapterId), sequencePolicy.current!, signal, readerPreferences);
      // Refresh discovery without deleting the anchors of chapters already
      // entered in this continuous session after their read state changes.
      const entered = new Set(streamRef.current.map((item) => item.id));
      const ids = new Set([...result.chapters.map((item) => item.id), ...entered]);
      return { ...result, chapters: result.knownChapters.filter((item) => ids.has(item.id)) };
    },
    enabled: !!chapter,
    staleTime: Infinity,
    refetchOnWindowFocus: "always",
    refetchInterval: connectionStatus === "connected" && streamChapters.length > 0 && reachedEnds.has(streamChapters[streamChapters.length - 1].id) ? 60_000 : false,
  });
  // A cached fallback is only authoritative while the library is unavailable.
  // Refresh it on recovery without replacing the active chapter or reading cursor.
  useEffect(() => {
    if (connectionStatus === "connected" && readingSequence.data?.offline) void readingSequence.refetch();
  }, [connectionStatus, readingSequence.data?.offline, readingSequence.refetch]);
  const siblingChapters = useMemo(() => {
    return readingSequence.data?.chapters ?? [];
  }, [readingSequence.data]);
  const pickerChapters = useMemo(() => {
    const chapters = readingSequence.data?.knownChapters;
    if (connectionStatus === "error") return chapters?.filter((entry) => entry.id === activeChapter?.id || entry.savedOnDevice);
    if (experience.downloadedOnly) return chapters?.filter((entry) => entry.id === activeChapter?.id || entry.availableOffline);
    return chapters;
  }, [readingSequence.data, connectionStatus, experience.downloadedOnly, activeChapter?.id]);

  const { prevChapterId, nextChapterId } = useMemo(() => {
    if (!activeChapter || siblingChapters.length === 0) return {};
    const idx = siblingChapters.findIndex(c => c.id === activeChapter.id);
    return {
      prevChapterId: idx > 0 ? siblingChapters[idx - 1].id : undefined,
      nextChapterId: idx >= 0 && idx < siblingChapters.length - 1 ? siblingChapters[idx + 1].id : undefined,
    };
  }, [activeChapter, siblingChapters]);

  const onlineChapters = navigator.onLine !== false && connectionStatus === "connected" && !readingSequence.isError && !readingSequence.data?.offline
    ? readingSequence.data?.knownChapters : undefined;
  const getGap = useCallback((from?: number, to?: number) => onlineChapters && from !== undefined && to !== undefined
    ? readerChapterGap(onlineChapters, from, to) : 0, [onlineChapters]);
  const activeGap = useMemo(() => getGap(activeChapter?.id, nextChapterId), [getGap, activeChapter?.id, nextChapterId]);
  const pendingGap = useRef(false);
  const nextForConfirmation = useRef(nextChapterId);
  nextForConfirmation.current = nextChapterId;
  const confirmNextGap = useCallback(async () => {
    if (!activeGap || !activeChapter || !nextChapterId || pendingGap.current) return;
    pendingGap.current = true;
    const signal = sessionController.current?.signal;
    setIsAutoScrolling(false);
    try {
      if (await confirm({
        title: t(activeGap === 1 ? "chapter_missing_one" : "chapter_missing_many", { count: activeGap }),
        detail: t("reader_end_next_detail"),
        confirmLabel: t("continue_reading"),
        cancelLabel: t("reader_stay_here"),
      }) && !signal?.aborted && cursorRef.current.chapterId === activeChapter.id && nextForConfirmation.current === nextChapterId &&
        isCurrentProgressBackend(progressTarget)) navigate(`/reader/${nextChapterId}`);
    } finally {
      pendingGap.current = false;
    }
  }, [activeChapter, activeGap, nextChapterId, confirm, navigate, progressTarget, t]);

  // Auto-Download Queue effect
  useEffect(() => {
    const available = readingSequence.data?.downloadChapters ?? [];
    if (!activeChapter || effectiveAutoDownloadCount <= 0 || !available.length || isTauri() && !mockMode && !allowDeviceDownload(experience.downloads, network.connection)) return;

    const idx = available.findIndex(c => c.id === activeChapter.id);
    if (idx === -1) return;
    const saved = (id: number) => cachedChapters.some((chapter) => chapter.id === id) || available.some((chapter) => chapter.id === id && chapter.isDownloaded);
    if (!available[idx + 1] || !saved(activeChapter.id) || !saved(available[idx + 1].id)) return;
    const nextChapters = available.slice(idx + 1, idx + 1 + effectiveAutoDownloadCount);

    const triggerDownloads = async () => {
      for (const ch of nextChapters) {
        if (!isCurrentProgressBackend(progressTarget)) break;
        const isAlreadyDownloaded = saved(ch.id);
        if (!isAlreadyDownloaded) {
          try {
            await downloadChapter(ch.id, activeChapter.mangaTitle, progressTarget);
          } catch (err) {
            console.error("Failed background auto-download for chapter:", ch.id, err);
          }
        }
      }
    };

    void triggerDownloads();
  }, [activeChapter?.id, effectiveAutoDownloadCount, readingSequence.data, cachedChapters, downloadChapter, progressTarget, experience.downloads, network.connection, network.revision]);

  const getNextSiblingId = useCallback(
    (afterChapterId: number) => {
      const idx = siblingChapters.findIndex((c) => c.id === afterChapterId);
      if (idx < 0 || idx >= siblingChapters.length - 1) return undefined;
      return siblingChapters[idx + 1].id;
    },
    [siblingChapters]
  );

  const tailId = streamChapters[streamChapters.length - 1]?.id;
  const tailNextId = tailId === undefined ? undefined : getNextSiblingId(tailId);
  const tailGap = useMemo(() => getGap(tailId, tailNextId), [getGap, tailId, tailNextId]);

  const appendNextBingeChapter = useCallback(async () => {
    const tail = streamChapters[streamChapters.length - 1];
    if (!tail || bingeLoadingRef.current) return;
    const nextId = getNextSiblingId(tail.id);
    if (!nextId || getGap(tail.id, nextId)) return;
    const signal = sessionController.current?.signal;

    bingeLoadingRef.current = true;
    setAppending(true);
    setAppendError("");
    try {
      const next = await loadReaderChapter(progressTarget, nextId, signal);
      const root = streamRef.current[0];
      if (root && (next.mangaId !== root.mangaId || next.mangaTitle !== root.mangaTitle)) throw new Error("The title changed while loading the next chapter. Reopen the reader to continue.");
      setStreamChapters((prev) => prev.some((item) => item.id === nextId) ? prev : [...prev, next]);
    } catch (err) {
      if (signal?.aborted) return;
      setIsAutoScrolling(false);
      console.error("Failed to append binge chapter:", err);
      setAppendError(err instanceof Error && !(err as Error & { response?: unknown }).response ? err.message : getErrorMessage(err));
    } finally {
      bingeLoadingRef.current = false;
      setAppending(false);
    }
  }, [streamChapters, getNextSiblingId, getGap, progressTarget]);

  const chapterEndAvailability = useCallback((streamChapter: StreamChapter) => {
    const lastKey = pageIdentity(streamChapter.id, streamChapter.pages.length - 1);
    const ready = readyPagesRef.current.has(lastKey)
      && ![...completionParts.current].some(([part, settled]) => part.startsWith(`${lastKey}:`) && !settled);
    const failed = streamChapter.pages.some((_, index) => failedPagesRef.current.has(pageIdentity(streamChapter.id, index)));
    return { ready, failed };
  }, [pageIdentity]);

  const recorder = useRef<ReturnType<typeof stripRecorder>>();
  const restored = useRef<ReaderCursor>();
  useEffect(() => {
    const flush = () => recorder.current?.finish();
    window.addEventListener("pagehide", flush);
    return () => { window.removeEventListener("pagehide", flush); flush(); };
  }, []);
  // Commit immediately. Only network synchronization is debounced by the app shell.
  const saveProgress = useCallback((streamChapter: StreamChapter, pageIndex: number, canComplete = true) => {
    const gesture = zoomProgressFence.current;
    if (gesture?.pinching.current || Date.now() < (gesture?.suppressUntil.current ?? 0)) return;
    if (!readyPagesRef.current.has(pageIdentity(streamChapter.id, pageIndex))) return;
    const resumePage = syncResumePages.current.get(streamChapter.id);
    if (resumePage !== pageIndex) syncResumePages.current.delete(streamChapter.id);
    let complete = false;
    if (canComplete && resumePage !== pageIndex && pageIndex === streamChapter.pages.length - 1) {
      const { ready, failed } = chapterEndAvailability(streamChapter);
      complete = ready && !failed;
    }
    const savedKey = `${pageIndex}:${complete}`;
    if (lastSavedPagesRef.current.get(streamChapter.id) === savedKey) return;
    lastSavedPagesRef.current.set(streamChapter.id, savedKey);

    const progress = createProgressSnapshot(streamChapter, streamChapter.mangaTitle, pageIndex);
    const version = updateProgress(progressTarget, { ...progress, canComplete: complete });
    recorder.current?.finish();
    recorder.current = incognitoAtEntry || complete ? undefined : stripRecorder(progressTarget, streamChapter, pageIndex, version);
  }, [updateProgress, pageIdentity, progressTarget, chapterEndAvailability, incognitoAtEntry]);

  const publishCursor = useCallback((cursor: ReaderCursor, ready: boolean, endVisible = true, offset?: number, deliberate = false) => {
    const owner = streamRef.current.find((item) => item.id === cursor.chapterId);
    if (!owner) return;
    const previous = cursorRef.current;
    cursorRef.current = cursor;
    if (previous.chapterId !== cursor.chapterId) setActiveChapterId(cursor.chapterId);
    if (previous.pageIndex !== cursor.pageIndex) setCurrentPage(cursor.pageIndex);
    const key = `${cursor.chapterId}:${cursor.pageIndex}`;
    if (lastWrittenCursor.current !== key || locationRef.current.state?.readerSession !== sessionToken) {
      lastWrittenCursor.current = key;
      navigate(`/reader/${cursor.chapterId}`, { replace: true, preventScrollReset: true, state: { readerSession: sessionToken, readerPage: cursor.pageIndex } });
    }
    const gesture = zoomProgressFence.current;
    if (ready && !gesture?.pinching.current && Date.now() >= (gesture?.suppressUntil.current ?? 0)) {
      if (restored.current?.chapterId !== cursor.chapterId || restored.current.pageIndex !== cursor.pageIndex ||
          (deliberate && endVisible)) {
        restored.current = undefined;
        saveProgress(owner, cursor.pageIndex, endVisible);
      }
      if (offset !== undefined && !incognitoAtEntry) recorder.current?.sample(offset);
    }
  }, [navigate, saveProgress, sessionToken, incognitoAtEntry]);
  // Keep artwork and the chapter-end threshold at the same position when the controls hide.
  const visibleFooterInset = footerHeight + 16;
  const webtoon = useWebtoonNavigation(readerMode === "WEBTOON", publishCursor, visibleFooterInset, canTapReadingSurface);
  const aligningStrip = !!webtoon.target;
  const tapTop = showOverlay ? webtoon.headerHeight : 0;
  const tapBottom = showOverlay ? footerHeight : 0;
  const readingSurface = useRef<HTMLDivElement | null>(null);
  const pagedPosition = useRef<"turn" | "layout" | "jump">("turn");
  const alignToPageEnd = useRef(false);
  const zoom = useReaderZoom(readingSurface, readerMode === "WEBTOON", readerPreferences.disableZoomOut, () => { webtoon.cancel(); clearTimeout(pointerClickTimer.current); }, readerPreferences.doubleTapZoom);
  const setReadingSurface = useCallback((element: HTMLDivElement | null) => {
    readingSurface.current = element;
    zoom.onSurfaceRef(element);
  }, [zoom.onSurfaceRef]);
  zoomProgressFence.current = zoom;
  const reselectAfterZoom = useCallback(() => {
    clearTimeout(zoomSettledTimer.current);
    zoomSettledTimer.current = setTimeout(() => { webtoon.onLayout(); setReadyPageVersion((value) => value + 1); }, 400);
  }, [webtoon.onLayout]);
  useEffect(() => { reselectAfterZoom(); return () => clearTimeout(zoomSettledTimer.current); }, [zoom.scale, zoom.panX, reselectAfterZoom]);

  useLayoutEffect(() => {
    if (initialized.current || !pagesData?.pages.length) return;
    initialized.current = true;
    const root = pagesData;
    if (root.syncedPosition) syncResumePages.current.set(root.id, root.lastPageRead);
    streamRef.current = [root];
    setStreamChapters([root]);
    setActiveChapterId(root.id); setCurrentPage(root.lastPageRead);
    cursorRef.current = { chapterId: root.id, pageIndex: root.lastPageRead };
    if (readerMode === "WEBTOON") {
      if (root.stripHint && !incognitoAtEntry) {
        restored.current = cursorRef.current;
        recorder.current = stripRecorder(progressTarget, root, root.lastPageRead, Promise.resolve({sequence: root.stripHint.sequence, stripRevision: root.stripHint.revision}));
      }
      webtoon.jump(root.id, root.lastPageRead, incognitoAtEntry ? undefined : root.stripHint?.fraction);
    }
    else {
      if (root.lastPageRead > 0) pagedPosition.current = "layout";
      publishCursor(cursorRef.current, false);
    }
  }, [pagesData, readerMode, webtoon.jump, publishCursor]);

  const previousLayout = useRef({ readerMode, pageSpread, fitMode });
  useLayoutEffect(() => {
    const previous = previousLayout.current;
    previousLayout.current = { readerMode, pageSpread, fitMode };
    if (previous.readerMode === readerMode && previous.pageSpread === pageSpread && previous.fitMode === fitMode) return;
    // A new layout can expose another page of a spread. Only reading or
    // navigating should move the position beyond the selected page.
    pagedPosition.current = "layout";
    alignToPageEnd.current = false;
    clearTimeout(transitionTimer.current); setIsTransitioning(false);
    if (previous.readerMode === readerMode) return;
    restored.current = undefined;
    const cursor = cursorRef.current;
    if (readerMode === "WEBTOON") webtoon.jump(cursor.chapterId, cursor.pageIndex);
    else {
      webtoon.cancel();
      setIsAutoScrolling(false);
      if (previous.readerMode === "WEBTOON") window.scrollTo(0, 0);
    }
  }, [readerMode, pageSpread, fitMode, webtoon.jump, webtoon.cancel]);
  useLayoutEffect(() => {
    if (readerMode === "WEBTOON") webtoon.realign();
  }, [stripPageGap, readerMode, readerPreferences.sidePadding, visibleFooterInset, webtoon.realign]);

  useEffect(() => {
    if (!initialized.current || location.state?.readerSession !== sessionToken) return;
    const id = Number(routeChapterId);
    const page = Number(location.state.readerPage ?? 0);
    if (!streamRef.current.some((item) => item.id === id)) return;
    if (cursorRef.current.chapterId === id && cursorRef.current.pageIndex === page) return;
    lastWrittenCursor.current = "";
    cursorRef.current = { chapterId: id, pageIndex: page }; setActiveChapterId(id); setCurrentPage(page);
    if (readerMode === "WEBTOON") webtoon.jump(id, page);
    else { pagedPosition.current = "layout"; alignToPageEnd.current = false; }
  }, [routeChapterId, location.key, location.state, readerMode, sessionToken, webtoon.jump]);
  useEffect(() => () => clearTimeout(transitionTimer.current), []);

  const handleCompletionState = useCallback((owner: StreamChapter, index: number, variant: string, ready: boolean | undefined) => {
    const key = `${pageIdentity(owner.id, index)}:${variant}`;
    if (completionParts.current.get(key) === ready) return;
    if (ready === undefined) completionParts.current.delete(key); else completionParts.current.set(key, ready);
    setReadyPageVersion((value) => value + 1);
  }, [pageIdentity]);
  const handlePageState = useCallback((owner: StreamChapter, index: number, variant: string, state: "loading" | "ready" | "error" | "unmounted") => {
    const key = pageIdentity(owner.id, index);
    const partKey = `${key}:${variant}`;
    if (state === "unmounted") partStates.current.delete(partKey); else partStates.current.set(partKey, state);
    const expected = splitPolicy.current.vertical && splitPolicy.current.wide[`${owner.id}:${index}`] ? ["half-0", "half-1"] : ["full"];
    const ready = expected.every((part) => partStates.current.get(`${key}:${part}`) === "ready");
    const failed = expected.some((part) => partStates.current.get(`${key}:${part}`) === "error");
    const absent = expected.every((part) => !partStates.current.has(`${key}:${part}`));
    const previouslyFailed = failedPagesRef.current.has(key);
    if (failed) failedPagesRef.current.add(key); else if (ready) failedPagesRef.current.delete(key);
    webtoon.onImageState(owner.id, index, ready ? "ready" : failed ? "error" : absent ? "unmounted" : "loading");
    if (readyPagesRef.current.has(key) === ready && previouslyFailed === failedPagesRef.current.has(key)) return;
    if (ready) readyPagesRef.current.add(key); else readyPagesRef.current.delete(key);
    setReadyPageVersion((value) => value + 1);
  }, [pageIdentity, webtoon.onImageState]);

  // Page Transitions Engine
  const changePageWithTransition = useCallback((nextIndex: number, options: { fromEnd?: boolean; exactPage?: boolean; instant?: boolean } = {}) => {
    if (readerMode === "WEBTOON" && activeChapter) { restored.current = undefined; webtoon.jump(activeChapter.id, nextIndex); return; }
    clearTimeout(transitionTimer.current);
    const applyPage = () => {
      setShowPagedStart(false);
      pagedPosition.current = options.exactPage ? "jump" : "turn";
      alignToPageEnd.current = !!options.fromEnd && scrollsPagedImage(fitMode);
      if (readingSurface.current) readingSurface.current.scrollTop = 0;
      setCurrentPage(nextIndex);
      if (activeChapter) publishCursor({ chapterId: activeChapter.id, pageIndex: nextIndex }, false);
      window.scrollTo(0, 0);
      setIsTransitioning(false);
    };
    if (pageTransition === "none" || options.instant) applyPage();
    else {
      setIsTransitioning(true);
      transitionTimer.current = setTimeout(applyPage, 150);
    }
  }, [pageTransition, readerMode, fitMode, activeChapter, webtoon.jump, publishCursor]);

  // Compute current spread indices A and B
  const { idxA, idxB } = useMemo(() => {
    if (readerMode === "WEBTOON" || pageSpread === "SINGLE") {
      return { idxA: currentPage, idxB: null };
    }
    if (pageSpread === "DOUBLE") {
      const idxA = currentPage % 2 === 0 ? currentPage : currentPage - 1;
      const idxB = idxA + 1;
      return { idxA, idxB };
    }
    // DOUBLE_COVER
    if (currentPage === 0) {
      return { idxA: 0, idxB: null };
    }
    const idxA = currentPage % 2 !== 0 ? currentPage : currentPage - 1;
    const idxB = idxA + 1;
    return { idxA, idxB };
  }, [currentPage, readerMode, pageSpread]);

  // Sync progress for single/spread modes
  useEffect(() => {
    if (readerMode === "WEBTOON" || !pages.length || !activeChapter) return;
    const displayed = [idxA, idxB].filter((index): index is number => index !== null && index < pages.length);
    if (displayed.every((index) => readyPagesRef.current.has(pageIdentity(activeChapter.id, index)))) {
      if (alignToPageEnd.current && readingSurface.current) {
        readingSurface.current.scrollTop = readingSurface.current.scrollHeight;
        alignToPageEnd.current = false;
      }
      if (readerPreferences.widePages === "split" && pageSpread === "SINGLE" && wideImages[splitKey] === undefined) return;
      const readingPage = pagedPosition.current === "turn" ? displayed[displayed.length - 1] : currentPage;
      saveProgress(activeChapter, readingPage, pagedPosition.current !== "layout" && (!splitWide || splitHalf === 1));
    }
  }, [idxA, idxB, currentPage, readerMode, fitMode, pages.length, saveProgress, activeChapter, readyPageVersion, pageIdentity, readerPreferences.widePages, pageSpread, wideImages, splitKey, splitWide, splitHalf]);

  // Navigation Logic
  const navigatePage = useCallback((dir: -1 | 1) => {
    if (isTransitioning) return false;
    if (splitWide && ((dir > 0 && splitHalf === 0) || (dir < 0 && splitHalf === 1))) {
      pagedPosition.current = "turn";
      if (readingSurface.current) readingSurface.current.scrollTop = 0;
      setShowPagedStart(false);
      setSplitCursor({ key: splitKey, half: splitHalf === 0 ? 1 : 0 });
      return true;
    }
    const next = dir > 0 ? (idxB ?? idxA) + 1 : idxA === 0 ? -1 : Math.max(0, idxA - (idxB === null ? 1 : 2));

    if (next >= 0 && next < pages.length) {
      if (dir < 0 && readerPreferences.widePages === "split" && pageSpread === "SINGLE" && wideImages[`${activeChapter?.id}:${next}`]) setSplitCursor({ key: `${activeChapter?.id}:${next}`, half: 1 });
      changePageWithTransition(next, { fromEnd: readerMode === "VERTICAL" && dir < 0 });
    } else if (next >= pages.length && nextChapterId) {
      if (activeGap) { void confirmNextGap(); return true; }
      if (readerPreferences.pauseBetweenChapters && transitionTarget !== nextChapterId) { setTransitionTarget(nextChapterId); setShowOverlay(true); }
      else navigate(`/reader/${nextChapterId}`);
    } else if (next < 0) {
      if (prevChapterId !== undefined) navigate(`/reader/${prevChapterId}`);
      else if (readerMode !== "WEBTOON") setShowPagedStart(true);
      else return false;
    } else return false;
    return true;
  }, [idxA, idxB, readerMode, pageSpread, pages.length, nextChapterId, prevChapterId, activeGap, confirmNextGap, navigate, changePageWithTransition, readerPreferences.pauseBetweenChapters, transitionTarget, splitWide, splitHalf, splitKey, readerPreferences.widePages, wideImages, activeChapter?.id, isTransitioning]);
  const turnByGesture = (direction: -1 | 1) => {
    const half = splitWide && splitHalf === (direction > 0 ? 0 : 1);
    if (!half && !readerPreferences.swipeAcrossChapters && (direction < 0 ? idxA === 0 : (idxB ?? idxA) >= pages.length - 1)) return false;
    return navigatePage(direction);
  };
  useVerticalPager(readingSurface, readerMode === "VERTICAL" && !!pages.length && !showShortcuts, turnByGesture, canTapReadingSurface, zoom.scale > 1);
  const swipeStart = useRef<{x:number; y:number; id:number; time:number}>();

  const { invertTapZones, webtoonTapNavigation } = readerPreferences;
  const tapLayout = override?.tapLayout ?? readerPreferences.tapLayout;
  const tapZones = useMemo(() => readerTapZones(readerMode, readerNavigationMode, { tapLayout, invertTapZones, webtoonTapNavigation }),
    [readerMode, readerNavigationMode, tapLayout, invertTapZones, webtoonTapNavigation]);
  // A status banner can resize the header after a pointer click. The queued tap
  // already has the geometry from the click and should still run.
  useEffect(() => () => clearTimeout(pointerClickTimer.current), [tapZones]);

  const handlePageClick = useCallback((e: React.MouseEvent) => {
    clearTimeout(pointerClickTimer.current);
    const stopped = tapStoppedScroll.current;
    tapStoppedScroll.current = false;
    if (stopped || e.defaultPrevented || e.detail > 1 && readerPreferences.doubleTapZoom || !canTapReadingSurface(e.target)) return;
    const x = e.clientX, y = e.clientY;
    const run = () => {
      const { clientWidth, clientHeight } = document.documentElement;
      const action = readerTapAction(tapZones, x, y - tapTop, clientWidth, clientHeight - tapTop - tapBottom);
      if (action === "controls") setShowOverlay((value) => !value);
      else if (readerMode === "WEBTOON") { webtoon.intent.current = true; window.scrollBy({ top: window.innerHeight * .8 * (action === "next" ? 1 : -1), behavior: "instant" }); }
      else navigatePage(action === "next" ? 1 : -1);
    };
    if (readerPreferences.doubleTapZoom) pointerClickTimer.current = setTimeout(run, 220); else run();
  }, [navigatePage, readerMode, tapZones, tapTop, tapBottom, readerPreferences.doubleTapZoom]);

  const handleJumpToPage = useCallback((pageIndex: number, instant = false) => {
    const target = Math.min(Math.max(0, pageIndex), pages.length - 1);
    changePageWithTransition(target, { exactPage: true, instant });
  }, [pages.length, changePageWithTransition]);

  const syncConflict = activeChapter && !reviewedSync.has(activeChapter.id) ? activeChapter.syncConflict : undefined;
  const reviewSync = (pageIndex?: number) => {
    if (!activeChapter) return;
    setReviewedSync((current) => new Set(current).add(activeChapter.id));
    if (pageIndex !== undefined) {
      syncResumePages.current.set(activeChapter.id, pageIndex);
      handleJumpToPage(pageIndex, true);
    }
  };

  const prefetchDirectly = readerMode !== "WEBTOON" && (mockMode ||
    connectionStatus === "connected" && !readingSequence.data?.offline && !hasDesktopAuth(serverBaseUrl));
  const pageUrl = useCallback((owner: StreamChapter, pageIndex: number) => mockMode
    ? resolveBackendUrl(serverBaseUrl, owner.pages[pageIndex])
    : buildSuwayomiPageUrl({ serverBaseUrl, mangaId: owner.mangaId, chapterSourceOrder: owner.sourceOrder, pageIndex }),
  [mockMode, serverBaseUrl]);
  const authRevision = useDesktopAuthRevision();
  // Protected webtoon pages prefetch through their viewport. Direct browser
  // preloads cannot use the native session.
  useEffect(() => {
    if (!prefetchDirectly || pages.length === 0 || !activeChapter || !serverBaseUrl) return;

    const preloadedImages: HTMLImageElement[] = [];

    for (let j = 1; j <= preloadCount; j++) {
      const nextIdx = currentPage + j;
      if (nextIdx < pages.length) {
        const img = new Image();
        img.fetchPriority = "low";
        img.src = pageUrl(activeChapter, nextIdx);
        preloadedImages.push(img);
      }
    }

    return () => {
      preloadedImages.forEach((img) => {
        img.src = "";
      });
    };
  }, [currentPage, pages, activeChapter, pageUrl, serverBaseUrl, preloadCount, prefetchDirectly, authRevision]);

  // Webtoon infinite-scroll binge (append chapters or navigate)
  const cancelBoundary = useRef<() => void>();
  const holdBoundary = useRef(false);
  const nearEnd = () => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 80;
  const pauseReading = () => {
    if (readerMode === "WEBTOON" && nearEnd()) holdBoundary.current = true;
    cancelBoundary.current?.();
    setIsAutoScrolling(false);
  };
  const resumeReading = () => {
    holdBoundary.current = false;
    setIsAutoScrolling(true);
  };
  const autoAdvanceReadiness = infiniteChapterReading ? 0 : readyPageVersion;
  useEffect(() => {
    if (readerMode !== "WEBTOON") return;
    const tail = streamChapters[streamChapters.length - 1];
    const nextId = tail ? getNextSiblingId(tail.id) : undefined;
    if (!tail || !nextId || webtoon.target || getGap(tail.id, nextId)) return;
    if (readerPreferences.pauseBetweenChapters) return;

    if (infiniteChapterReading && !readerPreferences.pauseBetweenChapters) {
      if (!tailAnchor.current || appendError) return;
      const observer = new IntersectionObserver(([entry]) => {
        if (entry.isIntersecting && !bingeLoadingRef.current) void appendNextBingeChapter();
      }, { rootMargin: "0px 0px 800px 0px", threshold: 0 });
      observer.observe(tailAnchor.current);
      return () => observer.disconnect();
    }

    let nextTimer: ReturnType<typeof setTimeout> | undefined;
    const canAdvance = () => {
      if (profile !== useSettingsStore.getState().activeProfileId || !isCurrentProgressBackend(progressTarget)) return false;
      if (document.hidden || !document.hasFocus() || document.querySelector('[aria-modal="true"], .yomi-privacy-curtain, .yomi-context-menu, .yomi-reader-panel:not([data-panel="scroll"]):not([data-panel="pages"])')) return false;
      const gesture = zoomProgressFence.current;
      if (gesture?.pinching.current || Date.now() < (gesture?.suppressUntil.current ?? 0)) return false;
      if (holdBoundary.current || !nearEnd()) return false;
      const { ready, failed } = chapterEndAvailability(tail);
      return ready && !failed;
    };
    const handleWebtoonScroll = () => {
      if (!nearEnd()) holdBoundary.current = false;
      if (!canAdvance()) {
        clearTimeout(nextTimer);
        nextTimer = undefined;
        return;
      }
      if (nextTimer !== undefined) return;
      nextTimer = setTimeout(() => {
        nextTimer = undefined;
        if (canAdvance() && isCurrentProgressBackend(progressTarget)) navigate(`/reader/${nextId}`);
      }, 800);
    };

    const cancelAdvance = () => { clearTimeout(nextTimer); nextTimer = undefined; };
    cancelBoundary.current = cancelAdvance;
    window.addEventListener("blur", cancelAdvance);
    document.addEventListener("visibilitychange", cancelAdvance);
    window.addEventListener("scroll", handleWebtoonScroll, { passive: true });
    handleWebtoonScroll();
    return () => { cancelBoundary.current = undefined; window.removeEventListener("scroll", handleWebtoonScroll); window.removeEventListener("blur", cancelAdvance); document.removeEventListener("visibilitychange", cancelAdvance); cancelAdvance(); };
  }, [
    readerMode,
    navigate,
    infiniteChapterReading,
    appendNextBingeChapter,
    streamChapters,
    getNextSiblingId,
    getGap,
    appendError,
    webtoon.target,
    progressTarget,
    readerPreferences.pauseBetweenChapters,
    chapterEndAvailability,
    autoAdvanceReadiness, isAutoScrolling, profile,
  ]);

  // Only schedule a full interval after the visible page (both halves of a spread) is ready.
  const displayedPages = idxB !== null && idxB < pages.length ? [idxA,idxB] : [idxA];
  const turnReady = !!activeChapter && displayedPages.every(i => readyPagesRef.current.has(pageIdentity(activeChapter.id, i)));
  const turnFailed = !!activeChapter && displayedPages.some(i => failedPagesRef.current.has(pageIdentity(activeChapter.id, i)));
  const blocked = !!(showShortcuts || pageToolsOpen || transitionTarget || syncConflict || progressSaveError || zoom.scale > 1);
  const automaticBlocked = (verify = true) => document.visibilityState !== "visible" || !document.hasFocus() ||
    useSettingsStore.getState().activeProfileId !== profile || (verify && !isCurrentProgressBackend(progressTarget)) ||
    zoomProgressFence.current?.pinching.current || Date.now() < (zoomProgressFence.current?.suppressUntil.current ?? 0) ||
    !!document.querySelector('[aria-modal="true"], .yomi-privacy-curtain, .yomi-context-menu, .yomi-reader-panel:not([data-panel="scroll"]), input:focus:not([data-pace]), textarea:focus, [contenteditable=true]:focus');
  const turn = useRef(navigatePage);
  turn.current = navigatePage;
  useEffect(() => {
    if (!isAutoScrolling) return;
    if (blocked || turnFailed || automaticBlocked()) { setIsAutoScrolling(false); return; }
    if (readerMode === "WEBTOON" || !turnReady || isTransitioning) return;
    let timer: number;
    const tick = () => {
      if (automaticBlocked() || !activeChapter || !displayedPages.every(i => readyPagesRef.current.has(pageIdentity(activeChapter.id, i)))) { setIsAutoScrolling(false); return; }
      const surface = readingSurface.current;
      if (surface && !atPageEdge(surface, 1)) {
        surface.scrollBy({top:Math.max(1, surface.clientHeight * .8), behavior:"instant"});
        timer = window.setTimeout(tick, readerPreferences.turnSeconds * 1000);
        return;
      }
      // A timed turn must never accept a chapter boundary, gap or confirmation.
      if ((idxB ?? idxA) + 1 >= pages.length && !(splitWide && splitHalf === 0)) {
        setIsAutoScrolling(false);
        return;
      }
      if (!turn.current(1)) setIsAutoScrolling(false);
    };
    timer = window.setTimeout(tick, readerPreferences.turnSeconds * 1000);
    return () => clearTimeout(timer);
  }, [isAutoScrolling, readerMode, blocked, turnReady, turnFailed, isTransitioning, progressTarget, activeChapter?.id,
    currentPage, idxA, idxB, pages.length, splitWide, splitHalf, readerPreferences.turnSeconds]);

  // Auto-scroll loop
  useEffect(() => {
    if (!isAutoScrolling || readerMode !== "WEBTOON" || aligningStrip || blocked || turnFailed || !turnReady) {
      if (scrollRef.current) {
        cancelAnimationFrame(scrollRef.current);
        scrollRef.current = null;
      }
      return;
    }

    // A synchronous storage read every frame makes smooth scrolling expensive.
    let lastTime = performance.now(), checkedAt = 0;
    const interruptSession = () => { if (!isCurrentProgressBackend(progressTarget)) pauseReading(); };
    window.addEventListener("storage", interruptSession);
    
    const scrollLoop = (time: number) => {
      const elapsed = Math.min(64, time - lastTime);
      lastTime = time;
      
      const verify = time - checkedAt >= 500;
      if (verify) checkedAt = time;
      if (automaticBlocked(verify)) { pauseReading(); return; }
      const step = (autoScrollSpeed * elapsed) / 16; // Adjust speed denominator for frame pacing
      webtoon.intent.current = true;
      window.scrollBy(0, step);

      const scrolledToBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 5;
      if (scrolledToBottom) {
        // Wait for an in-flight append at the end of the strip. A successful
        // append restarts the loop when appending changes, and a failure pauses it.
        if (!bingeLoadingRef.current && (infiniteChapterReading || !nextChapterId || activeGap || readerPreferences.pauseBetweenChapters)) setIsAutoScrolling(false);
      } else {
        scrollRef.current = requestAnimationFrame(scrollLoop);
      }
    };

    scrollRef.current = requestAnimationFrame(scrollLoop);

    return () => {
      window.removeEventListener("storage", interruptSession);
      if (scrollRef.current) {
        cancelAnimationFrame(scrollRef.current);
      }
    };
  }, [isAutoScrolling, readerMode, blocked, turnReady, turnFailed, aligningStrip, autoScrollSpeed, appending, nextChapterId, activeGap, infiniteChapterReading, readerPreferences.pauseBetweenChapters]);

  // Pause scroll on user manual actions
  useEffect(() => {
    if (!isAutoScrolling) return;

    const stopScroll = pauseReading;

    const interrupt = (event: Event) => {
      if (event.target instanceof Element && event.target.closest('[data-panel="scroll"]')) return;
      if (event.type === "pointerdown" && event.target && canTapReadingSurface(event.target)) return;
      stopScroll();
    };
    window.addEventListener("blur", stopScroll);
    document.addEventListener("visibilitychange", stopScroll);
    document.addEventListener("pointerdown", interrupt, true);
    document.addEventListener("focusin", interrupt, true);
    window.addEventListener("wheel", stopScroll, { passive: true });
    window.addEventListener("touchmove", stopScroll, { passive: true });

    return () => {
      window.removeEventListener("blur", stopScroll);
      document.removeEventListener("visibilitychange", stopScroll);
      document.removeEventListener("pointerdown", interrupt, true);
      document.removeEventListener("focusin", interrupt, true);
      window.removeEventListener("wheel", stopScroll);
      window.removeEventListener("touchmove", stopScroll);
    };
  }, [isAutoScrolling]);

  // Keyboard binding listener
  const activeKeys = useMemo(() => effectiveReaderKeys(customKeybinds, readerMode), [customKeybinds, readerMode]);
  const focusedShortcuts = readerPreferences.keyboardScope === "focused";
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (showShortcuts || pageToolsOpen || !readerShortcutAllowed(e, focusedShortcuts ? readingSurface.current : undefined)) return;
      const key = e.key.toLowerCase();
      if (key === "?") {
        e.preventDefault();
        if (!e.repeat) openShortcuts();
        return;
      }
      if (key === "f11" && isTauri()) {
        e.preventDefault();
        if (!e.repeat) void display.toggleFullscreen();
        return;
      }
      const action = activeKeys.get(key);
      if (!action || readerMode === "WEBTOON" && (action === "cycleFit" || action === "cycleSpread")) return;
      e.preventDefault();
      if (transitionTarget) {
        if (action === "toggleOverlay") setTransitionTarget(undefined);
        return;
      }
      if (e.repeat && (action !== "nextPage" && action !== "prevPage" ||
          ((action === "nextPage") !== (readerMode === "RTL") ? (idxB ?? idxA) >= pages.length - 1 : idxA === 0))) return;
      if (action === "autoplay") {
        if (isAutoScrolling) pauseReading(); else if (turnReady && !blocked) resumeReading();
        return;
      }
      if (action === "slower" || action === "faster") {
        const delta = action === "faster" ? 1 : -1;
        if (readerMode === "WEBTOON") {
          const speed = Math.max(1, Math.min(10, autoScrollSpeed + delta));
          useSettingsStore.getState().setAutoScrollSpeed(speed);
          notify("Scroll speed · " + speed + "×", "info");
        } else {
          const turnSeconds = Math.min(60, Math.max(2, readerPreferences.turnSeconds - delta));
          updateExperience(current => ({reader:{...current.reader,turnSeconds}}));
          notify("Page turn · " + turnSeconds + " seconds", "info");
        }
        return;
      }
      setIsAutoScrolling(false);
      if (action === "firstPage" || action === "lastPage") {
        if (pages.length && !isTransitioning) handleJumpToPage(action === "firstPage" ? 0 : pages.length-1);
      } else if (action === "previousChapter" || action === "nextChapter") {
        const id = action === "previousChapter" ? prevChapterId : nextChapterId;
        if (id == null) { setShowOverlay(true); return; }
        if (action === "nextChapter" && activeGap) { void confirmNextGap(); return; }
        if (action === "nextChapter" && readerPreferences.pauseBetweenChapters) {
          setTransitionTarget(id); setShowOverlay(true);
        } else navigate("/reader/" + id);
      } else if (action === "nextPage" || action === "prevPage") {
        const direction = (action === "nextPage") !== (readerMode === "RTL") ? 1 : -1;
        const surface = readingSurface.current;
        if (readerMode === "VERTICAL" && (key === "arrowup" || key === "arrowdown") && surface && !atPageEdge(surface, direction)) {
          surface.scrollBy({ top: surface.clientHeight * 0.8 * direction });
        } else {
          navigatePage(direction);
        }
      } else if (action === "toggleOverlay") {
        if (showOverlay) navigate(activeChapter?.mangaId ? `/manga/${activeChapter.mangaId}` : "/library");
        else setShowOverlay(true);
      } else if (action === "cycleFit") {
        handleFitModeChange(FIT_MODES[(FIT_MODES.indexOf(fitMode) + 1) % FIT_MODES.length]);
      } else {
        const spreads: PageSpread[] = ["SINGLE", "DOUBLE", "DOUBLE_COVER"];
        handlePageSpreadChange(spreads[(spreads.indexOf(pageSpread) + 1) % spreads.length]);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    readerMode, 
    fitMode, 
    pageSpread, 
    navigatePage, 
    navigate, 
    activeChapter?.mangaId,
    handleFitModeChange, 
    handlePageSpreadChange, 
    activeKeys,
    openShortcuts,
    showOverlay,
    showShortcuts,
    focusedShortcuts, isAutoScrolling, transitionTarget, pageToolsOpen, turnReady, blocked, display.toggleFullscreen, notify, autoScrollSpeed, updateExperience, readerPreferences.turnSeconds,
    pages.length, idxA, idxB, isTransitioning, handleJumpToPage, prevChapterId, nextChapterId, activeGap, confirmNextGap, readerPreferences.pauseBetweenChapters,
  ]);

  if (!serverBaseUrl) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-black px-6 text-center text-slate-300">
        <p className="text-lg font-semibold">No Suwayomi server configured.</p>
        <p className="mt-3 max-w-xl text-sm leading-6 text-slate-500">
          Connect Yomikura to your Suwayomi server before opening reader routes.
        </p>
        <div className="mt-5 flex gap-3">
          <button onClick={() => navigate("/")} className="rounded-md bg-yomi-jade px-4 py-2 text-sm font-semibold text-ink-950">
            Connect server
          </button>
          <button onClick={() => navigate("/settings")} className="rounded-md border border-white/10 px-4 py-2 text-sm text-yomi-jade">
            Settings
          </button>
        </div>
      </div>
    );
  }

  if (!activeChapter && (chapterLoading || pagesLoading || !!pagesData?.pages.length)) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-ink-950">
        <Loader2 className="h-8 w-8 animate-spin text-slate-500" />
        <span role="status" className="mt-4 text-sm text-slate-400">{t("loading_chapter")}</span>
      </div>
    );
  }

  if (!activeChapter && (chapterError || pagesError || !chapter)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ink-950 px-6 py-10 text-slate-300">
        <SourceRecoveryPanel
          problem={pageProblem}
          sourceId={chapter?.manga.sourceId}
          title={(language === "en" && pageProblem?.title) || t(pageProblem?.kind === "app-network" ? "library_unreachable" : "reader_load_failed")}
          detail={(language === "en" && pageProblem?.detail) || t(pageProblem?.kind === "app-network" ? "library_check_connection" : "chapter_metadata_unavailable")}
          searchedTitle={chapter?.manga?.title}
          onRetry={retryReaderLoad}
          retryLabel={t("reader_retry")}
          className="bg-ink-950/90"
        />
      </div>
    );
  }

  if (!activeChapter || pages.length === 0) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ink-950 px-6 py-10 text-slate-300">
        <SourceRecoveryPanel
          title={t("reader_no_pages")}
          detail={t("reader_no_pages_detail")}
          searchedTitle={chapter?.manga?.title || null}
          onRetry={retryReaderLoad}
          retryLabel={t("reader_retry_pages")}
          className="bg-ink-950/90"
        />
      </div>
    );
  }

  const showB = idxB !== null && idxB < pages.length;
  const pageIndices = showB
    ? (readerMode === "RTL" ? [idxB, idxA] : [idxA, idxB])
    : [idxA];

  const buildPageUrl = (pageIndex: number) => pageUrl(activeChapter, pageIndex);
  const pageToolsFor = (owner: StreamChapter, pageIndex: number) => ({
    ownerProfile:profile, spread: showB && owner === activeChapter ? pageIndices.map(i => ({page:i+1,url:pageUrl(owner,i)})) : undefined,
    url: pageUrl(owner, pageIndex), title: owner.mangaTitle, page: pageIndex + 1, chapter: owner, backend: progressTarget,
  });
  const openPageTools = (owner: StreamChapter, index: number) => {
    setIsAutoScrolling(false);
    setPageToolsTarget(pageToolsFor(owner, index));
    setShowOverlay(true);
    setPageToolsOpen(true);
  };
  const renderArtwork = (owner: StreamChapter, index: number, mode: "webtoon" | "single", half?: 0 | 1) => {
    const variant = mode === "webtoon" && half !== undefined ? `half-${half}` : "full";
    return <ReaderImage
      key={variant}
      url={pageUrl(owner, index)}
      fallbackUrl={resolveBackendUrl(serverBaseUrl, owner.pages[index])}
      pageNumber={index}
      announceError={owner.id === activeChapter.id && index === currentPage && (mode === "single" || half !== 1)}
      onLoadStateChange={(state) => handlePageState(owner, index, variant, state)}
      onCompletionReadyChange={(ready) => handleCompletionState(owner, index, variant, ready)}
      mode={mode}
      fitMode={fitMode}
      imageFilters={effectiveImageFilters}
      cropBorders={effectiveCropBorders}
      rtl={readerMode === "RTL"}
      splitHalf={half}
      onDimensions={(width, height) => rememberDimensions(owner.id, index, width, height)}
      onPageActions={() => openPageTools(owner, index)}
    />;
  };

  const stripMode = readerMode === "WEBTOON";
  const startingChapter = stripMode ? streamChapters[0] : activeChapter;
  const startingSequenceIndex = siblingChapters.findIndex((entry) => entry.id === startingChapter.id);
  const startingKnownIndex = readingSequence.data?.knownChapterIds.indexOf(startingChapter.id) ?? -1;
  const firstPageKey = pageIdentity(startingChapter.id, 0);
  const beginning = startingSequenceIndex <= 0
    ? <ReaderStartStatus
      chapterName={startingChapter.name}
      firstPageReady={readyPagesRef.current.has(firstPageKey)}
      firstPageFailed={failedPagesRef.current.has(firstPageKey)}
      offline={navigator.onLine === false || connectionStatus === "error" || !!readingSequence.data?.offline}
      failed={readingSequence.isError}
      loading={readingSequence.isPending}
      knownIndex={startingKnownIndex}
      pagedTop={stripMode ? undefined : webtoon.headerInset}
    />
    : null;

  // Determine transition animations
  const endingChapter = readerMode === "WEBTOON" ? streamChapters[streamChapters.length - 1] : activeChapter;
  const endingIndex = endingChapter.pages.length - 1;
  const { ready: endingReady, failed: endingFailed } = chapterEndAvailability(endingChapter);
  const endingNextId = getNextSiblingId(endingChapter.id);
  const endingGap = readerMode === "WEBTOON" ? tailGap : activeGap;
  const endState = deriveReaderEndState({ chapterId: endingChapter.id, nextChapterId: endingNextId, knownChapterIds: readingSequence.data?.knownChapterIds, listStatus: readingSequence.isError ? "error" : readingSequence.data ? "confirmed" : "loading", offline: readingSequence.data?.offline || connectionStatus === "error" });
  const ending = <ReaderEndStatus chapterName={endingChapter.name} mangaId={endingChapter.mangaId} state={endState} finished={readerMode === "WEBTOON" ? reachedEnds.has(endingChapter.id) : pageIndices.includes(endingIndex)} pagesReady={endingReady} pagesFailed={endingFailed} checking={readingSequence.isFetching} gapCount={endingGap} onCheck={() => void readingSequence.refetch()} onNext={() => { if (endingNextId) navigate(`/reader/${endingNextId}`); }} />;

  let transitionClass = "transition-[opacity,transform] duration-150";
  if (isTransitioning) {
    if (pageTransition === "fade") transitionClass += " opacity-0";
    else if (pageTransition === "slide") transitionClass += readerMode === "VERTICAL" ? " transform translate-y-8 opacity-0" : " transform translate-x-8 opacity-0";
  } else {
    if (pageTransition === "fade") transitionClass += " opacity-100";
    else if (pageTransition === "slide") transitionClass += " transform translate-x-0 opacity-100";
  }

  return (
    <ReaderZoomContext.Provider value={zoom}>
    {showShortcuts && <ReaderShortcutHelp mode={readerMode} onClose={() => setShowShortcuts(false)} />}
    <div className="min-h-screen yomi-reader-surface" data-reader-session style={{ "--reader-background": readerPreferences.background === "black" ? "#000" : readerPreferences.background === "paper" ? "#f4ecdc" : readerPreferences.background === "gray" ? "#303030" : "var(--ink-950)", "--reader-end-height": `max(320px, calc(100dvh - ${webtoon.headerInset}px - ${visibleFooterInset}px))` } as CSSProperties}
      onClick={handlePageClick}
      onPointerDown={(event) => {
        clearTimeout(pointerClickTimer.current);
        tapStoppedScroll.current = isAutoScrolling && canTapReadingSurface(event.target);
        if (tapStoppedScroll.current) pauseReading();
      }}
      onPointerCancel={() => clearTimeout(pointerClickTimer.current)}
      onWheel={() => clearTimeout(pointerClickTimer.current)}
    >
      <ReaderHints mode={readerMode} preferences={readerPreferences} zones={tapZones} top={tapTop} bottom={tapBottom} />
      {isAutoScrolling && <button type="button" className="yomi-auto-stop" data-panel="scroll" onClick={pauseReading}>Pause {readerMode === "WEBTOON" ? "scrolling" : "page turns"}</button>}
      {experience.incognito && showOverlay && <p role="status" className="yomi-reader-capability-note">{t("reader_incognito")}</p>}
      <ReaderRefreshFlash enabled={readerPreferences.eInkFlash} position={`${activeChapter.id}:${currentPage}:${splitHalf}`} />
      {readerPreferences.verticalNavigator && showOverlay && pages.length > 1 && <div
        className={`yomi-reader-vertical-nav ${readerPreferences.navigatorLeft ? "on-left" : ""}`}
        style={{ top: `calc(50% + ${(tapTop - tapBottom) / 2}px)`, height: `min(${readerPreferences.navigatorHeight}dvh, max(64px, calc(100dvh - ${tapTop + tapBottom + 16}px)))` }}>
        <span aria-hidden="true">{currentPage + 1}</span>
        <input type="range" aria-label={t("reader_vertical_navigator")} aria-orientation="vertical"
          aria-valuetext={t("page_position", { page: currentPage + 1, total: pages.length })}
          min={0} max={pages.length - 1} value={currentPage} onChange={(event) => handleJumpToPage(event.currentTarget.valueAsNumber, true)} />
        <span aria-hidden="true">{pages.length}</span>
      </div>}
      {transitionTarget && <section className="yomi-chapter-transition" aria-label={t("reader_transition_region")}><h2>{t("reader_transition_ready")}</h2><p>{t("reader_transition_detail", { chapter: activeChapter.name })}</p><div><button className="yomi-button yomi-button-secondary" onClick={() => setTransitionTarget(undefined)}>{t("reader_stay_here")}</button><button className="yomi-button yomi-button-primary" onClick={() => { if (activeGap && transitionTarget === nextChapterId) void confirmNextGap(); else navigate(`/reader/${transitionTarget}`); }}>{t("continue_reading")}</button></div></section>}
      {readerPreferences.showPageNumber && !showOverlay && <output className="yomi-reader-page-number" aria-label={t("reader_position")}>{currentPage + 1} / {pages.length}{splitWide ? ` · ${splitHalf + 1}/2` : ""}</output>}
      {showOverlay && (display.fullscreenFailed || display.wakeState === "unavailable") && <p className="yomi-reader-capability-note" role="status">{t(display.fullscreenFailed ? "reader_fullscreen_unavailable" : "reader_awake_unavailable")}</p>}
      {readingSequence.isError && <div role="alert" className="fixed bottom-5 left-4 z-[60] max-w-md rounded-lg border border-amber-300/30 bg-ink-950 p-3 text-sm text-slate-200"><p>{t("reader_continuation_failed")}</p><button type="button" className="mt-2 text-yomi-jade underline" onClick={() => void readingSequence.refetch()}>{t("reader_retry_chapter_list")}</button></div>}
      {readingSequence.data?.offline && <p role="status" className="fixed bottom-3 left-3 z-30 rounded bg-ink-950/90 px-3 py-1 text-xs text-slate-300">{t("reader_saved_continuation")}</p>}
      {syncConflict && <section aria-label="KOReader" className="yomi-reader-sync-notice">
        <p>{t("reader_koreader_position", { device: syncConflict.deviceName, page: syncConflict.pageIndex + 1 })}</p>
        <div>
          <button type="button" className="yomi-button yomi-button-secondary" onClick={() => reviewSync()}>{t("reader_stay_here")}</button>
          <button type="button" className="yomi-button yomi-button-primary" onClick={() => reviewSync(syncConflict.pageIndex)}>{t("reader_koreader_resume", { page: syncConflict.pageIndex + 1 })}</button>
        </div>
      </section>}
      {progressSaveError && <div role="alert" className="fixed left-4 top-20 z-[60] max-w-md rounded-lg border border-red-400/30 bg-ink-950 p-3 text-sm text-slate-200">
        <p>{language === "en" ? progressSaveError : t("reader_progress_failed")}</p>
        <button type="button" className="mt-2 text-yomi-jade underline" onClick={() => {
          const failed = failedProgressRef.current;
          if (failed) void updateProgress(failed.backend, failed.progress);
          else window.location.reload();
        }}>{t(failedProgressRef.current ? "reader_retry_progress" : "reader_reopen_chapter")}</button>
      </div>}
      <ReaderOverlay
        show={showOverlay}
        mangaId={activeChapter.mangaId}
        mangaTitle={activeChapter.mangaTitle}
        chapterName={activeChapter.name}
        chapterPicker={{
          chapters: pickerChapters,
          download: !mockMode && !activeChapter.localPath && connectionStatus === "connected" && progressTarget.libraryId && !readingSequence.data?.offline
            ? {backend: progressTarget, profile, mangaId:activeChapter.mangaId, title:activeChapter.mangaTitle} : undefined,
          activeChapterId: activeChapter.id, currentPage, pending: readingSequence.isPending,
          failed: readingSequence.isError, onRetry: () => void readingSequence.refetch(),
        }}
        railOnLeft={readerPreferences.verticalNavigator && !readerPreferences.navigatorLeft && pages.length > 1}
        currentPage={currentPage}
        previewRadius={Math.min(preloadCount, 2)}
        totalPages={pages.length}
        readerMode={readerMode}
        onModeChange={handleReaderModeChange}
        fitMode={fitMode}
        onFitModeChange={handleFitModeChange}
        pageSpread={pageSpread}
        onPageSpreadChange={handlePageSpreadChange}
        stripPageGap={stripPageGap}
        tapLayout={tapLayout} onTapLayoutChange={tapLayout => changeTitleSetting({tapLayout})}
        onStripPageGapChange={(stripPageGap) => changeTitleSetting({ stripPageGap })}
        imageFilters={effectiveImageFilters}
        onImageFiltersChange={(filters: Partial<ImageFilters>) => changeTitleSetting({ imageFilters: filters })}
        cropBorders={effectiveCropBorders}
        onCropBordersChange={(cropBorders) => changeTitleSetting({ cropBorders })}
        pageTransition={pageTransition}
        onPageTransitionChange={(pageTransition) => changeTitleSetting({ pageTransition })}
        autoDownloadCount={effectiveAutoDownloadCount}
        onAutoDownloadCountChange={(autoDownloadCount) => changeTitleSetting({ autoDownloadCount })}
        nextChapterId={nextChapterId}
        onNext={activeGap ? () => void confirmNextGap() : undefined}
        prevChapterId={prevChapterId}
        hasOverride={hasOverride}
        onToggleOverride={handleToggleOverride}
        buildPageUrl={buildPageUrl}
        onJumpToPage={handleJumpToPage}
        onHeaderRef={webtoon.onHeaderRef}
        onFooterRef={onFooterRef}
        isAutoScrolling={isAutoScrolling}
        onToggleAutoScroll={() => isAutoScrolling ? pauseReading() : resumeReading()}
        fullscreen={display.fullscreen}
        onToggleFullscreen={() => void display.toggleFullscreen()}
        onOpenShortcuts={openShortcuts}
        chapterActions={<Suspense fallback={null}><ReaderChapterActions key={activeChapter.id} chapter={activeChapter}
          backend={progressTarget} bookmarked={chapterBookmarks[activeChapter.id] ?? activeChapter.isBookmarked}
          isActive={() => cursorRef.current.chapterId === activeChapter.id}
          onBookmark={(id, bookmarked) => setChapterBookmarks((current) => ({ ...current, [id]: bookmarked }))} /></Suspense>}
        zoomControls={<div className="yomi-reader-zoom" role="group" aria-label={t("reader_zoom")}><button type="button" aria-label={t("reader_zoom_out")} data-tooltip="" disabled={zoom.scale <= (readerPreferences.disableZoomOut ? 1 : .5)} onClick={() => zoom.change(zoom.scale / 1.2)}>−</button><button type="button" aria-label={t("reader_zoom_reset")} data-tooltip={t("reader_zoom_reset_hint")} onClick={zoom.reset}>{Math.round(zoom.scale * 100)}%</button><button type="button" aria-label={t("reader_zoom_in")} data-tooltip="" disabled={zoom.scale >= 4} onClick={() => zoom.change(zoom.scale * 1.2)}>+</button></div>}
        pageTools={readerPreferences.pageActions && <ReaderPageTools {...(pageToolsTarget ?? pageToolsFor(activeChapter, currentPage))} open={pageToolsOpen} onToggle={() => { if (!pageToolsOpen) setPageToolsTarget(pageToolsFor(activeChapter, currentPage)); setPageToolsOpen(!pageToolsOpen); }} onClose={closePageTools} onRotate={() => updateExperience((current) => ({ reader: { ...current.reader, rotation: ((current.reader.rotation + 90) % 360) as 0 | 90 | 180 | 270 } }))} />}
      />

      {!stripMode && showPagedStart && idxA === 0 && beginning}

      {/* Pages Container */}
      <div 
        ref={setReadingSurface}
        className={`w-full cursor-pointer ${
          readerMode === "WEBTOON" 
            ? "mx-auto flex max-w-4xl flex-col"
            : scrollsPagedImage(fitMode)
              ? "h-dvh overflow-y-auto"
              : "flex h-dvh items-center justify-center overflow-hidden"
        } ${transitionClass}`}
        role="region"
        data-reading-surface
        aria-label={t("reading_surface")}
        aria-busy={readerMode === "WEBTOON" && aligningStrip}
        aria-describedby="reader-keyboard-help"
        tabIndex={0}
        onPointerUp={reselectAfterZoom}
        onTouchStart={event => {
          swipeStart.current = undefined;
          if (stripMode || readerMode === "VERTICAL" || !readerPreferences.swipePages || event.touches.length !== 1 ||
              zoom.scale > 1 || !canTapReadingSurface(event.target)) return;
          const touch = event.touches[0];
          if (touch.clientX < 28 || touch.clientX > innerWidth - 28) return;
          swipeStart.current = {x:touch.clientX,y:touch.clientY,id:touch.identifier,time:Date.now()};
        }}
        onTouchCancel={() => { swipeStart.current = undefined; }}
        onTouchEnd={event => {
          const start = swipeStart.current;
          swipeStart.current = undefined;
          const touch = event.changedTouches[0];
          if (start && touch && touch.identifier === start.id && !event.touches.length && Date.now()-start.time < 550 &&
              zoom.scale <= 1 && Date.now() >= (zoom.suppressUntil.current ?? 0) && !pageToolsOpen && !showShortcuts && !transitionTarget) {
            const dx = start.x-touch.clientX;
            if (Math.abs(dx) > Math.max(60,Math.abs(start.y-touch.clientY)*1.6)) {
              clearTimeout(pointerClickTimer.current);
              turnByGesture((dx>0) !== (readerMode==="RTL") ? 1 : -1);
              return;
            }
          }
          reselectAfterZoom();
        }}
        onKeyDown={(event) => { if (showShortcuts || !readerShortcutAllowed(event.nativeEvent)) return; if (["+", "=", "-", "0"].includes(event.key)) { event.preventDefault(); event.stopPropagation(); if (event.key === "0") zoom.reset(); else zoom.change(zoom.scale * (event.key === "-" ? 1 / 1.2 : 1.2)); return; } if (readerPreferences.pageActions && (event.key === "ContextMenu" || event.shiftKey && event.key === "F10")) { event.preventDefault(); event.stopPropagation(); openPageTools(activeChapter, currentPage); } }}
      >
        <p id="reader-keyboard-help" className="sr-only">{t("keyboard_reader_help")}</p>
        {readerMode === "WEBTOON" ? (
          <div className="flex flex-col w-full" style={{ paddingTop: webtoon.headerInset, paddingBottom: visibleFooterInset, paddingInline: `${readerPreferences.sidePadding}%` }}>
            {beginning}
            {streamChapters.map((streamCh, ci) => (
              <div key={streamCh.id} className="flex w-full flex-col">
                {ci > 0 && (
                  <div className="border-t border-white/5 bg-ink-950/80 py-2 text-center text-xs font-semibold uppercase tracking-widest text-slate-500">
                    {streamCh.name}
                  </div>
                )}
                <div className="flex flex-col" style={{ rowGap: stripPageGap }}>
                  {streamCh.pages.map((_, i) => (
                    <WebtoonPage key={`${streamCh.id}-${i}`} chapterId={streamCh.id} pageIndex={i}
                      scale={zoom.scale}
                      preloadMargin={preloadCount > 0 && (streamCh.id === activeChapter.id
                        ? Math.abs(i - currentPage) <= preloadCount
                        : streamCh.id === nextChapterId && pages.length - currentPage + i <= preloadCount) ? 1200 : 0}
                      forceVisible={webtoon.target?.chapterId === streamCh.id && webtoon.target.pageIndex === i}
                      onAnchor={webtoon.onAnchor} onLayout={webtoon.onLayout}>
                      {readerPreferences.wideWebtoon === "split" && wideImages[`${streamCh.id}:${i}`]
                        ? [renderArtwork(streamCh, i, "webtoon", 0), renderArtwork(streamCh, i, "webtoon", 1)]
                        : renderArtwork(streamCh, i, "webtoon")}
                    </WebtoonPage>
                  ))}
                </div>
                <ChapterEndBoundary readiness={readyPageVersion} bottomInset={visibleFooterInset} onReached={() => {
                  const gesture = zoomProgressFence.current;
                  if (gesture?.pinching.current || Date.now() < (gesture?.suppressUntil.current ?? 0)) return;
                  const { ready, failed } = chapterEndAvailability(streamCh);
                  if (ready && !failed) { setReachedEnds((current) => current.has(streamCh.id) ? current : new Set([...current, streamCh.id])); saveProgress(streamCh, streamCh.pages.length - 1, true); }
                }} />
              </div>
            ))}
            <div ref={tailAnchor} aria-hidden="true" className="h-px" />
            {appending && <p role="status" className="p-5 text-center text-sm text-slate-400">Loading next chapter…</p>}
            {appendError && <div role="alert" className="space-y-3 border-t border-white/10 bg-ink-950 p-5 text-center text-sm text-slate-300">
              <p>{language === "en" ? appendError : t("reader_next_unavailable")}</p><button type="button" className="yomi-button yomi-button-secondary" onClick={(event) => { event.stopPropagation(); void appendNextBingeChapter(); }}>{t("reader_retry_next")}</button>
            </div>}

            {!appending && !appendError && (endState !== "next" || !!endingGap || !infiniteChapterReading || readerPreferences.pauseBetweenChapters) && ending}
          </div>
        ) : (
          // Single/Double page mode
          <div
            className={`mx-auto flex w-full max-w-4xl justify-center gap-1 md:gap-2 ${scrollsPagedImage(fitMode) ? "items-start" : "h-full items-center"}`}
            style={scrollsPagedImage(fitMode) ? { paddingBlock: `${webtoon.headerInset}px ${visibleFooterInset}px` } : undefined}
          >
            {pageIndices.map((idx) => {
              const isDouble = pageIndices.length > 1;
              return (
                <div 
                  key={`${activeChapter.id}:${idx}`}
                  className={`${isDouble ? "w-1/2" : "w-full"} min-w-0`}
                >
                  {renderArtwork(activeChapter, idx, "single", splitWide ? splitHalf : undefined)}
                </div>
              );
            })}
          </div>
        )}
      </div>
      {readerMode !== "WEBTOON" && pageIndices.includes(endingIndex) && ending}
    </div></ReaderZoomContext.Provider>
  );
}
