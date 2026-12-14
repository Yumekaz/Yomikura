import { defaults, discoveryId, readLocal, seenReleases, storeLocal, useLocalValue, useUpdateScope, type Scope } from "./updateScope";
import { isMetadataSnapshot } from "../../api/suwayomi/libraryMetadata";
import { useDesktopAuthRevision } from "../../api/suwayomi/desktopAuth";
import { SettingsLink } from "../../components/SettingsLink";
import { LibraryRefresh } from "../../components/library/RefreshActions";
import { useBookListView } from "../../app/BookNavigation";
import { useLayoutEffect, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bookmark, CalendarDays, Search, Check, CircleArrowDown, Clock3, Loader2 } from "lucide-react";
import { createGraphqlClient } from "../../api/graphql/client";
import { ChapterOrderBy, DownloadState, SortOrder } from "../../api/graphql/generated/graphql";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { invalidateChapterState } from "../../api/suwayomi/chapterState";
import { getErrorMessage } from "../../api/suwayomi/errors";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";
import { isDemoCacheRecord, normalizeCacheServerUrl } from "../../api/suwayomi/offlineCache";
import { getProgressHeads } from "../../api/suwayomi/progressStorage";
import { readProgressHistory, writeChapterProgress } from "../../api/suwayomi/progressSync";
import { LibraryUpdateButton } from "../../components/library/LibraryUpdateButton";
import { useFeedback } from "../../components/ui/FeedbackProvider";
import { ThemedSelect } from "../../components/ui/ThemedSelect";
import { useTranslation } from "../../hooks/useTranslation";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { rangeKey, useRangeSelection } from "../../hooks/useRangeSelection";
import { canSaveBrowserChapters, useDownloadStore } from "../../stores/useDownloadStore";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { mergeReadingHistory } from "../history/historyModel";
import { chapterProgressLabel } from "../manga/chapterProgressLabel";
import { isLibraryDiscovery, nextUpdatePage, updateDayBoundaries, updateGroup, updateGroups, updateTimestamp, type UpdateCursor, type UpdateDateMode } from "./updateFeed";
import { UpdatesBookCard, UpdateTime, type UpdateRow } from "./UpdatesBookCard";
import "./updatesPage.css";

class UpdateIdentityError extends Error {}
async function verifyFeed(backend:ProgressBackend) {
  if (backend.isDemo || !backend.libraryId) return;
  try { await assertLibrarySession(backend.serverBaseUrl,backend.libraryId); }
  catch { throw new UpdateIdentityError("Reconnect to verify this library before viewing updates."); }
}

type ReadingFilter = "all" | "unread" | "read";
type DownloadFilter = "all" | "device" | "server" | "none";
type ChapterAction = "read" | "unread" | "bookmark" | "device" | "server";
const updateGroupLabels = { Today: "today", Yesterday: "yesterday", "Last 7 days": "last_seven_days", Older: "older", "Unknown date": "unknown_date" } as const;

function useUpdateClock() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      const time = Date.now();
      const days = updateDayBoundaries(new Date(time));
      setNow(time);
      clearTimeout(timer);
      timer = setTimeout(refresh, Math.min(60_000, days.next - time));
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => { clearTimeout(timer); window.removeEventListener("focus", refresh); };
  }, []);
  return now;
}

export default function UpdatesPage() {
  const { t } = useTranslation();
  const backend = useProgressBackend();
  const profile=useSettingsStore(s=>s.activeProfileId);
  const revision=useDesktopAuthRevision();
  if (!backend) return <SettingsLink to="/settings/connection">{t("connection_settings")}</SettingsLink>;
  return <UpdateFeed key={JSON.stringify([profile,revision,backend.key,backend.libraryId])} backend={backend} />;
}

function UpdateFeed({ backend }: { backend: ProgressBackend }) {
  const { t, language } = useTranslation();
  const scope=useUpdateScope(backend);
  const mounted=useRef(false);
  useLayoutEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
  const current=()=>mounted.current && scope.current();
  const privacy=useSettingsStore(s=>s.experience.incognito || s.experience.privacyCurtain);
  const [openFilters,setOpenFilters]=useState(false);
  const [unseenOnly,setUnseenOnly]=useState(false);
  const [temporary,setTemporary]=useState<Scope>();
  useEffect(()=>setTemporary(undefined),[privacy]);
  const rules=temporary ?? scope.scope;
  const seenKey=scope.owner && !privacy && scope.raw!=="unavailable" ? "yomi-updates-seen:"+scope.owner : "";
  const seenRaw=useLocalValue(seenKey);
  const seen=useMemo(()=>seenReleases(seenRaw),[seenRaw]);
  const [{ mode, reading, download, marked, search, expanded }, setView] = useBookListView<{
    expanded: number[]; marked: boolean; search: string; mode: UpdateDateMode; reading: ReadingFilter; download: DownloadFilter;
  }>({ expanded: [], marked: false, search: "", mode: "discovered", reading: "all", download: "all" },JSON.stringify([scope.owner,scope.profile,scope.auth,backend.key]));
  const [selecting, setSelecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const connected = useSettingsStore((state) => state.connectionStatus === "connected");
  const { cachedChapters, activeDownloads, loadCachedChapters, downloadChapter, saveChapterToDevice } = useDownloadStore();
  const downloadRequests = useRef(new Set<number>());
  const [requesting, setRequesting] = useState<ReadonlySet<number>>(() => new Set());
  const { notify,confirm } = useFeedback();
  const queryClient = useQueryClient();
  const now = useUpdateClock();
  const days = useMemo(() => updateDayBoundaries(new Date(now)), [now]);
  const storesOnDevice = backend.isDemo || isTauri();
  const canSaveOnDevice = storesOnDevice || !!backend.libraryId && canSaveBrowserChapters();
  const canAct = backend.isDemo || !!backend.libraryId && connected;
  const sdk = useMemo(() => createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`,
    { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live"), [backend]);

  useEffect(() => { void loadCachedChapters(); }, [backend, loadCachedChapters]);
  const local = useQuery({
    queryKey: ["progress-local", backend.key, backend.libraryId],
    queryFn: () => getProgressHeads(backend), retry: false,
  });
  const history = useQuery({
    queryKey: ["history", "local", backend.serverBaseUrl, backend.isDemo, backend.libraryId],
    queryFn: () => readProgressHistory(backend), retry: false,
  });
  const queueKey = useMemo(() => ["downloads", backend.key, backend.libraryId], [backend]);
  const serverDownloads = useQuery({
    queryKey: queueKey,
    queryFn: ({ signal }) => sdk.GetDownloadStatus(undefined, undefined, signal),
    enabled: canAct && !backend.isDemo,
    refetchInterval: (query) => query.state.data?.downloadStatus?.queue?.some(({ state }) =>
      state === DownloadState.Queued || state === DownloadState.Downloading) ? 3000 : 15000,
    retry: false,
  });
  const serverQueue = useMemo(() => {
    return new Map((serverDownloads.data?.downloadStatus?.queue ?? []).map((item) => [Number(item.chapter.id), item]));
  }, [serverDownloads.data]);
  const previousQueue = useRef(serverQueue);
  useEffect(() => {
    const previous = previousQueue.current;
    previousQueue.current = serverQueue;
    // A job can disappear when it finishes. Refresh catalog flags before showing a check mark.
    if ([...previous].some(([id, item]) => item.state !== DownloadState.Finished &&
      (!serverQueue.has(id) || serverQueue.get(id)?.state === DownloadState.Finished))) {
      void queryClient.invalidateQueries({ queryKey: ["updates", backend.key, backend.libraryId] });
    }
  }, [backend, serverQueue, queryClient]);

  const collections=useQuery({
    queryKey:["categories",backend.serverBaseUrl,backend.isDemo,backend.libraryId,scope.profile,scope.auth,"updates"],
    queryFn:({signal})=>sdk.GetCategories(undefined,undefined,signal),
    enabled:(openFilters || !!rules.include.length || !!rules.exclude.length) && (backend.isDemo || connected), retry:false,
  });
  const feed = useInfiniteQuery({
    queryKey: ["updates", backend.key, backend.libraryId, mode, scope.profile, scope.auth],
    initialPageParam: { after: undefined, seen: [] } as UpdateCursor,
    queryFn: async ({ pageParam, signal }) => {
      await verifyFeed(backend);
      signal.throwIfAborted();
      const by = mode === "discovered" ? ChapterOrderBy.FetchedAt : ChapterOrderBy.UploadDate;
      const connection = (await sdk.GetUpdates({ filter: { inLibrary: { equalTo: true } },
        order: [{ by, byType: SortOrder.Desc }, { by: ChapterOrderBy.Id, byType: SortOrder.Desc }],
        first: 100, after: pageParam.after, includeResume: true }, undefined, signal)).chapters;
      await verifyFeed(backend);
      signal.throwIfAborted();
      return { ...connection, next: nextUpdatePage(connection.pageInfo, pageParam) };
    },
    getNextPageParam: (last) => last.next,
  });

  const rows = useMemo(() => {
    const heads = new Map(local.data?.map((head) => [head.chapter.chapterId, head]));
    const device = new Map(cachedChapters.filter((chapter) => chapter.libraryId === backend.libraryId &&
      isDemoCacheRecord(chapter) === backend.isDemo && normalizeCacheServerUrl(chapter.serverBaseUrl) === backend.serverBaseUrl)
      .map((chapter) => [chapter.id, chapter]));
    const nodes = new Map(feed.data?.pages.flatMap((page) => page.nodes.map((node) => [node.id, node] as const)));
    return [...nodes.values()].map((item) => {
      const saved = heads.get(item.id), cached = device.get(item.id);
      const pending = saved && (backend.isDemo || saved.sequence > saved.acknowledgedSequence) &&
        saved.chapter.mangaId === item.mangaId && saved.chapter.mangaTitle === item.manga.title &&
        saved.chapter.chapterName === item.name && saved.chapter.chapterNumber === item.chapterNumber ? saved : undefined;
      const chapter = { ...item,
        isBookmarked: pending?.patch.isBookmarked !== undefined && (backend.isDemo || pending.dirtyFields.includes("isBookmarked")) ? pending.patch.isBookmarked : item.isBookmarked,
        isRead: pending && (backend.isDemo || pending.dirtyFields.includes("isRead")) ? pending.patch.isRead : item.isRead,
        lastPageRead: pending && (backend.isDemo || pending.dirtyFields.includes("lastPageRead")) ? pending.patch.lastPageRead : item.lastPageRead,
      };
      const onDevice = !!cached && cached.mangaId === item.mangaId && cached.name === item.name && cached.mangaTitle === item.manga.title;
      return { chapter, onDevice, time: updateTimestamp(item, mode) };
    });
  }, [local.data, cachedChapters, feed.data, backend, mode]);

  const resumeByBook = useMemo(() => {
    const books = new Map(rows.map(({ chapter }) => [chapter.manga.id, chapter.manga]));
    const remote = [...books.values()].flatMap((manga) => manga.lastReadChapter
      ? [{ ...manga.lastReadChapter, mangaId: manga.id, manga }] : []);
    const saved = (history.data ?? []).filter((event) => books.get(event.mangaId)?.title === event.mangaTitle);
    return new Map(mergeReadingHistory(remote, saved, backend.isDemo).map((item) => [item.mangaId, item]));
  }, [rows, history.data, backend.isDemo]);

  const discovered = rows.filter(({ chapter }) => mode === "published" || isLibraryDiscovery(chapter));
  const query = search.trim().toLowerCase();
  const scoped = !!(rules.include.length || rules.exclude.length || rules.respectGroups && Object.keys(scope.policies).length);
  const identityFailed=feed.error instanceof UpdateIdentityError;
  const staleRules=!temporary && !scope.valid || [...rules.include,...rules.exclude].some(id=>id!==0 &&
    (!collections.data || collections.isError || isMetadataSnapshot(collections.data) || !collections.data.categories.nodes.some(c=>c.id===id)));
  const seenFilter=!!seenKey && mode==="discovered" && unseenOnly;
  const filtered = scoped || seenFilter || !!query || marked || reading !== "all" || download !== "all";
  const books = new Map<number, UpdateRow[]>();
  for (const row of discovered) {
    const { chapter, onDevice } = row;
    if (identityFailed || staleRules || !scope.allows(chapter, rules) || seenFilter && seen.has(discoveryId(chapter))) continue;
    if (marked && !chapter.isBookmarked) continue;
    if (query && !chapter.manga.title.toLowerCase().includes(query)) continue;
    if (reading !== "all" && chapter.isRead !== (reading === "read")) continue;
    if (download !== "all" && !(download === "device" ? onDevice : download === "server" ? chapter.isDownloaded : !onDevice && !chapter.isDownloaded)) continue;
    const book = books.get(chapter.mangaId);
    if (book) book.push(row);
    else books.set(chapter.mangaId, [row]);
  }
  const groups = new Map<string, UpdateRow[][]>();
  for (const book of books.values()) {
    const group = updateGroup(book[0].time, days);
    const entries = groups.get(group);
    if (entries) entries.push(book);
    else groups.set(group, [book]);
  }
  const visible = updateGroups.flatMap((group) => groups.get(group) ?? []).flat();
  const fresh=visible.filter(({chapter})=>!seen.has(discoveryId(chapter)));
  const updateRules=(next:Scope)=>{
    selection.clear();
    if (!scope.key || privacy || scope.raw==="unavailable") {setTemporary(next);return;}
    try { storeLocal(scope.key,next); setTemporary(undefined); }
    catch {notify("Could not save the release filters on this device.","error");}
  };
  const markSeen=async()=>{
    const save=async()=>{
      if(!backend.isDemo) await assertLibrarySession(backend.serverBaseUrl,backend.libraryId);
      const state=useSettingsStore.getState();
      if(!current() || !seenKey || state.experience.incognito || state.experience.privacyCurtain ||
         !state.hasHydrated || (!backend.isDemo && state.connectionStatus!=="connected")) return;
      if(!mounted.current || !scope.valid)return;
      const stored=readLocal(seenKey);
      if(stored==="unavailable") throw Error();
      const merged=seenReleases(stored);
      for(const {chapter} of [...fresh].reverse())merged.add(discoveryId(chapter));
      storeLocal(seenKey,[...merged].slice(-5000));
    };
    try { if(navigator.locks) await navigator.locks.request(seenKey,save); else await save(); }
    catch {notify("Could not save seen chapters.","error");}
  };
  // Walk past fully hidden pages without silently draining an entire catalogue.
  const autoPages=useRef(0);
  useEffect(()=>{autoPages.current=0;},[scope.raw,temporary,mode,seenFilter]);
  useEffect(()=>{
    if (!staleRules && (scoped || seenFilter) && !visible.length && feed.hasNextPage && !feed.isError && !feed.isFetching &&
        !busy && autoPages.current<4) { autoPages.current++; void feed.fetchNextPage(); }
  },[scoped,staleRules,seenFilter,visible.length,feed.hasNextPage,feed.isError,feed.isFetching,busy,feed.fetchNextPage,scope.raw,temporary]);
  const selection = useRangeSelection(visible.map(({ chapter }) => chapter.id), JSON.stringify([mode, reading, download, marked, query, rules, seenFilter]));
  const selected = visible.filter(({ chapter }) => selection.selected.has(chapter.id));
  const deviceTargets = selected.filter(({ chapter,onDevice }) => !onDevice && (!activeDownloads[chapter.id] || activeDownloads[chapter.id].status==="error"));
  const serverTargets = selected.filter(({ chapter }) => !chapter.isDownloaded && !serverQueue.has(chapter.id));
  const hidden = selection.selected.size - selected.length;

  const apply = async (action: ChapterAction) => {
    const targets = action === "device" ? deviceTargets : action === "server" ? serverTargets : selected;
    if (busy || !canAct || !targets.length) return;
    setBusy(true);
    const applied: number[] = [];
    let awaitingSync = 0;
    let failure = "";
    try {
      if (!backend.isDemo) await assertLibrarySession(backend.serverBaseUrl, backend.libraryId);
      for (const { chapter } of targets) {
        if (!current()) throw new Error("The selected library changed.");
        try {
          if (action === "server") await downloadChapter(chapter.id, chapter.manga.title, backend);
          else if (action === "device") await saveChapterToDevice(chapter.id, chapter.manga.title, backend);
          else {
            const patch = action === "bookmark" ? { isBookmarked: true }
              : action === "read" ? { isRead: true } : { isRead: false, lastPageRead: 0 };
            if (!(await writeChapterProgress(backend, chapter.id, patch)).acknowledged) awaitingSync++;
          }
          applied.push(chapter.id);
        } catch (error) { failure ||= getErrorMessage(error); }
      }
    } catch (error) {
      failure ||= getErrorMessage(error);
    } finally {
      selection.remove(applied);
      if (action === "server") await queryClient.invalidateQueries({ queryKey: ["downloads"] });
      await invalidateChapterState(queryClient);
      setBusy(false);
    }
    if(!current())return;
    if (failure) notify(`${applied.length} of ${targets.length} chapters applied. ${failure}`, "error");
    else if (awaitingSync) notify(`${awaitingSync} chapter changes saved on this device are waiting to sync.`, "info");
    else notify(action === "device" || action === "server" ? `${applied.length} added to the ${action} download queue.`
      : `${applied.length} chapter${applied.length === 1 ? "" : "s"} updated.`, "success");
  };

  const downloadOne = async (chapter: UpdateRow["chapter"], onDevice: boolean) => {
    if (busy || !canAct || !current() || downloadRequests.current.has(chapter.id)) return;
    downloadRequests.current.add(chapter.id);
    setRequesting(new Set(downloadRequests.current));
    try {
      if (!backend.isDemo) await assertLibrarySession(backend.serverBaseUrl, backend.libraryId);
      if (!current()) throw new Error("The selected library changed.");
      const failedJob=serverQueue.get(chapter.id);
      if(!onDevice && failedJob?.state===DownloadState.Error) {
        if(!await confirm({title:"Retry this chapter?",detail:"Suwayomi can resume other waiting downloads too.",confirmLabel:"Retry on server"}))return;
        if(!current())return;
        const {downloadStatus}=await sdk.GetDownloadStatus();
        const row=downloadStatus.queue.find(item=>item.chapter.id===chapter.id);
        if(!current() || row?.state!==DownloadState.Error || row.tries!==failedJob.tries ||
            row.manga.id!==chapter.mangaId || row.chapter.name!==chapter.name || row.manga.title!==chapter.manga.title)
          throw Error("Queue changed. Check Downloads before retrying.");
      }
      const enqueue = onDevice ? saveChapterToDevice : downloadChapter;
      await enqueue(chapter.id, chapter.manga.title, backend);
      if (!onDevice) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: queueKey }),
          queryClient.invalidateQueries({ queryKey: ["updates", backend.key, backend.libraryId] }),
        ]);
      }
    } catch (error) {
      notify(getErrorMessage(error), "error");
    } finally {
      downloadRequests.current.delete(chapter.id);
      setRequesting(new Set(downloadRequests.current));
    }
  };

  const renderChapter = ({ chapter, onDevice, time }: UpdateRow) => {
    const progress = chapterProgressLabel(chapter, t);
    const job = activeDownloads[chapter.id];
    const deviceState = job?.mangaTitle === chapter.manga.title && (!job.chapterName || job.chapterName === chapter.name)
      ? job.status : undefined;
    const queuedJob = serverQueue.get(chapter.id);
    const serverState = queuedJob && Number(queuedJob.manga?.id) === chapter.mangaId && queuedJob.chapter.name === chapter.name
      ? queuedJob.state : undefined;
    const downloading = deviceState === "downloading" || serverState === DownloadState.Downloading;
    const queued = deviceState === "queued" || serverState === DownloadState.Queued || requesting.has(chapter.id);
    const onDeviceTarget = storesOnDevice || (deviceState === "error" && canSaveOnDevice);
    const failed = onDeviceTarget ? deviceState === "error" : serverState === DownloadState.Error;
    const saved = onDevice || chapter.isDownloaded;
    const actionLabel = t(failed ? "chapter_retry_download" : "update_download_chapter", { chapter: chapter.name });
    const status = saved
      ? t(onDevice && chapter.isDownloaded ? "update_download_both" : onDevice ? "chapter_saved_on_device" : "chapter_downloaded_on_server")
      : t(downloading ? "update_download_active" : "update_download_queued");
    const StatusIcon = saved ? Check : downloading ? Loader2 : Clock3;

    return <div key={chapter.id} className="yomi-update-chapter" data-read={chapter.isRead || undefined}
      role="group" aria-label={chapter.name}>
      <div className="yomi-update-chapter-copy">
        {selecting ? <span>{chapter.name}</span>
          : <Link to={`/reader/${chapter.id}`} aria-label={t("read_chapter", { chapter: chapter.name })}>{chapter.name}</Link>}
        {chapter.scanlator && <small className="text-slate-400">{chapter.scanlator}</small>}
        {!!seenKey && mode==="discovered" && seen.has(discoveryId(chapter)) && <small> · Seen</small>}
        {(progress || onDevice || chapter.isDownloaded || chapter.isBookmarked) && <div className="yomi-update-chapter-meta">
          {chapter.isBookmarked && <span>{t("chapter_bookmarked")}</span>}
          {progress && <span>{progress}</span>}{onDevice && <span>{t("on_device")}</span>}{chapter.isDownloaded && <span>{t("on_server")}</span>}
        </div>}
      </div>
      <div className="yomi-update-chapter-actions">
        <UpdateTime time={time} now={now} />
        {selecting
          ? <input type="checkbox" checked={selection.selected.has(chapter.id)} disabled={busy} className="h-5 w-5 accent-yomi-jade"
            aria-label={`Select ${chapter.name} from ${chapter.manga.title}`}
            onClick={(event) => selection.toggle(chapter.id, event.shiftKey)}
            onChange={() => undefined}
            onKeyDown={(event) => { if (rangeKey(event)) selection.toggle(chapter.id, true); }} />
          : deviceState && job.userPaused ? <Link className="yomi-text-link" to="/downloads">Paused</Link> : saved || downloading || queued
            ? <span className="yomi-update-download" data-saved={saved || undefined} role="img" aria-label={status} data-tooltip="">
              <StatusIcon aria-hidden="true" className={!saved && downloading ? "animate-spin" : undefined} />
            </span>
            : <button type="button" className="yomi-icon-button yomi-update-download" aria-label={actionLabel}
              data-tooltip={!canAct ? t("update_download_reconnect") : failed ? actionLabel : t(onDeviceTarget ? "save_on_device" : "download_on_server")}
              disabled={busy || !canAct} onClick={() => void downloadOne(chapter, onDeviceTarget)}><CircleArrowDown aria-hidden="true" /></button>}
      </div>
    </div>;
  };

  return <div className="yomi-workspace yomi-updates">
    <header className="yomi-workspace-head">
      <h1>{t("updates")}</h1>
      {!selecting && <LibraryRefresh />}
      <div className="yomi-updates-header-actions">
        <Link className="yomi-button yomi-button-secondary" to="/history" aria-label={t("history")} data-tooltip=""><Clock3 aria-hidden="true" /><span>{t("history")}</span></Link>
        <Link className="yomi-button yomi-button-secondary" to="/upcoming" aria-label={t("release_calendar")} data-tooltip=""><CalendarDays aria-hidden="true" /><span>{t("release_calendar")}</span></Link>
        <LibraryUpdateButton showLastCheck primary />
      </div>
    </header>
    <div className="journal-art">
      <span>{language === "en" && mode === "discovered" ? "Library arrivals" : t(mode === "discovered" ? "discovery_date" : "publication_date")}</span>
      <strong>{language === "en" ? <>Fresh <em>chapters.</em></> : t("updates")}</strong>
      <p>{language === "en" && feed.data && !feed.isError
          ? `${visible.filter(row => !row.chapter.isRead).length} unread · ${books.size} ${books.size === 1 ? "title" : "titles"}${feed.hasNextPage ? " shown" : ""}`
          : t(mode === "discovered" ? "updates_discovered_hint" : "updates_published_hint")}</p>
    </div>
    <div className="journal-tools">
      <div className="journal-tabs">
        <button disabled={busy} aria-pressed={!marked && reading === "all" && download === "all"} onClick={() => setView({ reading: "all", marked: false, download: "all" })}>{language === "en" ? "All" : t("all_chapters")}</button>
        <button disabled={busy} aria-pressed={reading === "unread"} onClick={() => setView({ reading: reading === "unread" ? "all" : "unread" })}>{t("unread")}</button>
        <button disabled={busy} aria-pressed={marked} onClick={() => setView({ marked: !marked })}>{t("chapter_bookmarked")}</button>
        <button disabled={busy} aria-pressed={download === "device"} onClick={() => setView({ download: download === "device" ? "all" : "device" })}>{language === "en" ? "On device" : t("on_device")}</button>
      </div>
      <label className="yomi-search"><Search aria-hidden="true" /><input type="search" aria-label={language === "en" ? "Search titles" : t("search_library")} placeholder={language === "en" ? "Search titles…" : t("search_library")} disabled={busy} value={search} onChange={event => setView({ search: event.target.value })} /></label>
    </div>
    <div className="yomi-updates-filters" role="group" aria-label={t("update_filters")}>
      <ThemedSelect aria-label={t("update_date")} disabled={busy} value={mode} onValueChange={(value) => { selection.clear(); setView({ mode: value as UpdateDateMode }); }}>
        <option value="discovered">{t("discovery_date")}</option><option value="published">{t("publication_date")}</option>
      </ThemedSelect>
      <ThemedSelect aria-label={t("reading_status")} disabled={busy} value={reading} onValueChange={(value) => setView({ reading: value as ReadingFilter })}>
        <option value="all">{t("any_reading_status")}</option><option value="unread">{t("unread")}</option><option value="read">{t("read_status")}</option>
      </ThemedSelect>
      <ThemedSelect aria-label={t("download_status")} disabled={busy} value={download} onValueChange={(value) => setView({ download: value as DownloadFilter })}>
        <option value="all">{t("any_download_status")}</option><option value="device">{t("on_device")}</option>
        <option value="server">{t("on_server")}</option><option value="none">{t("not_downloaded")}</option>
      </ThemedSelect>
      {(visible.length > 0 || selecting) && <button type="button" className="yomi-button yomi-button-secondary" disabled={busy}
        onClick={() => { selection.clear(); setSelecting(!selecting); }}>{t(selecting ? "done_selecting" : "select_chapters")}</button>}
    </div>
    <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
      <button className="yomi-text-link" disabled={busy} aria-expanded={openFilters} onClick={()=>setOpenFilters(!openFilters)}>
        Release filters{rules.include.length+rules.exclude.length ? " · "+(rules.include.length+rules.exclude.length) : ""}
      </button>
      <button className="yomi-text-link" disabled={busy || feed.isFetching} onClick={()=>void feed.refetch()}>Refresh feed</button>
      {seenKey && mode==="discovered" && <>
        <label className="flex items-center gap-2"><input type="checkbox" disabled={busy} checked={unseenOnly} onChange={e=>setUnseenOnly(e.target.checked)}/>Unseen only</label>
        <button className="yomi-text-link" disabled={busy || !scope.valid || !fresh.length || feed.isFetching || !canAct || feed.isError}
          onClick={()=>void markSeen()}>Mark listed as seen ({fresh.length})</button>
      </>}
    </div>
    {staleRules && !collections.isFetching && <p className="mb-3 text-sm" role="alert">Release filters need review. Reconnect or reset the filters to continue.</p>}
    {openFilters && <fieldset disabled={busy} className="yomi-surface mb-5 space-y-3 p-4 text-sm">
      <p>{scope.key && !privacy && scope.raw!=="unavailable" ? "Collections and scanlator choices also filter chapter notices and the unread badge on this device." : "Temporary filters for this feed."} Exclusions win.</p>
      <label className="flex items-center gap-2"><input type="checkbox" checked={rules.respectGroups} onChange={e=>updateRules({...rules,respectGroups:e.target.checked})}/>Use each book’s scanlator filter</label>
      <div className="flex flex-wrap items-center gap-2">
        {collections.data && !isMetadataSnapshot(collections.data) && !collections.isError &&
          [{id:0,name:"Uncategorized"},...collections.data.categories.nodes.filter(c=>c.id!==0)].map(({id,name})=>{
            const included=rules.include.includes(id), excluded=rules.exclude.includes(id);
            return <button key={id} type="button" className="yomi-button yomi-button-secondary" onClick={()=>{
              const include=rules.include.filter(k=>k!==id), exclude=rules.exclude.filter(k=>k!==id);
              if(included) exclude.push(id); else if(!excluded) include.push(id);
              updateRules({...rules,include,exclude});
            }}>{name} · {included?"Include":excluded?"Exclude":"Any"}</button>;
          })}
        {(collections.isError || !!collections.data && isMetadataSnapshot(collections.data)) && <p>Reconnect to load collections.</p>}
        <button className="yomi-text-link" type="button" onClick={()=>updateRules(defaults)}>Reset release filters</button>
      </div>
      <p>Refresh feed reloads the list. Check for updates checks the eligible library. Marking listed chapters seen includes collapsed groups and keeps your reading progress.</p>
    </fieldset>}
    {selecting && <div className="yomi-surface mb-5 flex flex-wrap items-center gap-2 p-3" role="group" aria-label="Selected update actions">
      <p className="w-full text-sm" role="status">{selected.length} visible selected{hidden > 0 && ` · ${hidden} hidden by filters`}</p>
      <button type="button" className="yomi-button yomi-button-secondary" disabled={busy || !visible.length} onClick={selection.toggleVisible}>{selection.allVisible ? "Deselect visible" : "Select visible"}</button>
      <button type="button" className="yomi-button yomi-button-secondary" disabled={!canAct || busy || !selected.length} onClick={() => void apply("read")}>{t("mark_read")}</button>
      <button type="button" className="yomi-button yomi-button-secondary" disabled={!canAct || busy || !selected.length} onClick={() => void apply("unread")}>{t("mark_unread")}</button>
      <button type="button" className="yomi-button yomi-button-secondary" disabled={!canAct || busy || !selected.length} onClick={() => void apply("bookmark")}><Bookmark aria-hidden="true" />{t("bookmark_chapter")}</button>
      {canSaveOnDevice && <button type="button" className="yomi-button yomi-button-secondary" disabled={!canAct || busy || !deviceTargets.length} onClick={() => void apply("device")}>{t("save_on_device")}</button>}
      {!storesOnDevice && <button type="button" className="yomi-button yomi-button-secondary" disabled={!canAct || busy || !serverTargets.length} onClick={() => void apply("server")}>{t("download_on_server")}</button>}
      {busy && <span role="status" className="text-sm">Applying changes…</span>}
      {!canAct && <p className="text-sm">Connect to your library to apply chapter actions.</p>}
    </div>}
    {feed.isLoading && <p role="status" className="py-10 text-center text-slate-400">{t("loading_updates")}</p>}
    {feed.isError && <div role="alert" className="yomi-surface mb-4 p-4 text-sm text-amber-200">
      <p>{getErrorMessage(feed.error)}</p>
      <button type="button" className="yomi-button yomi-button-secondary mt-3" onClick={() => void (feed.isFetchNextPageError ? feed.fetchNextPage() : feed.refetch())}>{t("retry_updates")}</button>
    </div>}
    {!feed.isLoading && !feed.isError && !visible.length && <div className="yomi-surface p-6">
      <h2 className="text-lg text-slate-200">{t("no_loaded_chapters")}</h2>
      <p className="mt-2 text-sm text-slate-400">{!filtered
        ? t("no_updates_hint")
        : t("update_filter_hint")}</p>
    </div>}
    <div className="yomi-updates-feed">{updateGroups.map((name) => {
      const entries = groups.get(name);
      if (!entries?.length) return null;
      return <section className="yomi-update-day" key={name} aria-label={t(updateGroupLabels[name])}>
        <h2 className="yomi-section-label">{t(updateGroupLabels[name])}</h2>
        {entries.map(book => {
          const id = book[0].chapter.mangaId;
          const open = expanded.includes(id);
          return <UpdatesBookCard key={id} rows={book} now={now} selecting={selecting} filtered={filtered}
            expanded={open} toggle={() => setView({ expanded: open ? expanded.filter(value => value !== id) : [...expanded, id] })}
            serverBaseUrl={backend.serverBaseUrl} resume={resumeByBook.get(id)} renderChapter={renderChapter} />;
        })}
      </section>;
    })}</div>
    {feed.hasNextPage && <button type="button" className="yomi-button yomi-button-secondary mt-6" disabled={feed.isFetchingNextPage || busy}
      onClick={() => void feed.fetchNextPage()}>{t(feed.isFetchingNextPage ? "loading_older_chapters" : "load_older_chapters")}</button>}
  </div>;
}
