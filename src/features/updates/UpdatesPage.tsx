import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Bookmark, Play, RefreshCw } from "lucide-react";
import { createGraphqlClient } from "../../api/graphql/client";
import { ChapterOrderBy, SortOrder } from "../../api/graphql/generated/graphql";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { invalidateChapterState } from "../../api/suwayomi/chapterState";
import { getErrorMessage } from "../../api/suwayomi/errors";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";
import { isDemoCacheRecord, normalizeCacheServerUrl } from "../../api/suwayomi/offlineCache";
import { resolveBackendUrl } from "../../api/suwayomi/pageUrls";
import { getProgressHeads } from "../../api/suwayomi/progressStorage";
import { writeChapterProgress } from "../../api/suwayomi/progressSync";
import { BookLink } from "../../app/BookNavigation";
import { LibraryCover } from "../../components/library/LibraryCover";
import { LibraryUpdateButton } from "../../components/library/LibraryUpdateButton";
import { useFeedback } from "../../components/ui/FeedbackProvider";
import { ThemedSelect } from "../../components/ui/ThemedSelect";
import { useTranslation } from "../../hooks/useTranslation";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { rangeKey, useRangeSelection } from "../../hooks/useRangeSelection";
import { canSaveBrowserChapters, useDownloadStore } from "../../stores/useDownloadStore";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { formatChapterDate } from "../manga/chapterDate";
import { chapterProgressLabel } from "../manga/chapterProgressLabel";
import { isLibraryDiscovery, nextUpdatePage, updateDayBoundaries, updateGroup, updateGroups, updateTimestamp, type UpdateCursor, type UpdateDateMode } from "./updateFeed";

type ReadingFilter = "all" | "unread" | "read";
type DownloadFilter = "all" | "device" | "server" | "none";
type ChapterAction = "read" | "unread" | "bookmark" | "device" | "server";
const updateGroupLabels = { Today: "today", Yesterday: "yesterday", "Last 7 days": "last_seven_days", Older: "older", "Unknown date": "unknown_date" } as const;
const LibraryUpdateResults = lazy(() => import("./LibraryUpdateResults"));

function useUpdateDays() {
  const [today, setToday] = useState(() => updateDayBoundaries(new Date()).today);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      const days = updateDayBoundaries(new Date());
      setToday(days.today);
      clearTimeout(timer);
      timer = setTimeout(refresh, Math.min(60_000, days.next - Date.now()));
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => { clearTimeout(timer); window.removeEventListener("focus", refresh); };
  }, []);
  return useMemo(() => updateDayBoundaries(new Date(today)), [today]);
}

export default function UpdatesPage() {
  const { t } = useTranslation();
  const backend = useProgressBackend();
  if (!backend) return <Link className="yomi-text-link" to="/settings/connection">{t("connection_settings")}</Link>;
  return <UpdateFeed key={JSON.stringify([backend.key, backend.libraryId])} backend={backend} />;
}

function UpdateFeed({ backend }: { backend: ProgressBackend }) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<UpdateDateMode>("discovered");
  const [reading, setReading] = useState<ReadingFilter>("all");
  const [download, setDownload] = useState<DownloadFilter>("all");
  const [selecting, setSelecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const connected = useSettingsStore((state) => state.connectionStatus === "connected");
  const { cachedChapters, loadCachedChapters, downloadChapter, saveChapterToDevice } = useDownloadStore();
  const { notify } = useFeedback();
  const queryClient = useQueryClient();
  const days = useUpdateDays();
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
  const feed = useInfiniteQuery({
    queryKey: ["updates", backend.key, backend.libraryId, mode],
    initialPageParam: { after: undefined, seen: [] } as UpdateCursor,
    queryFn: async ({ pageParam, signal }) => {
      const by = mode === "discovered" ? ChapterOrderBy.FetchedAt : ChapterOrderBy.UploadDate;
      const connection = (await sdk.GetUpdates({ filter: { inLibrary: { equalTo: true } },
        order: [{ by, byType: SortOrder.Desc }, { by: ChapterOrderBy.Id, byType: SortOrder.Desc }],
        first: 100, after: pageParam.after }, undefined, signal)).chapters;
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
    return [...nodes.values()].filter((item) => mode === "published" || isLibraryDiscovery(item)).map((item) => {
      const saved = heads.get(item.id), cached = device.get(item.id);
      const pending = saved && (backend.isDemo || saved.sequence > saved.acknowledgedSequence) &&
        saved.chapter.mangaId === item.mangaId && saved.chapter.mangaTitle === item.manga.title &&
        saved.chapter.chapterName === item.name && saved.chapter.chapterNumber === item.chapterNumber ? saved : undefined;
      const chapter = { ...item,
        isRead: pending?.dirtyFields.includes("isRead") ? pending.patch.isRead : item.isRead,
        lastPageRead: pending?.dirtyFields.includes("lastPageRead") ? pending.patch.lastPageRead : item.lastPageRead,
      };
      const onDevice = !!cached && cached.mangaId === item.mangaId && cached.name === item.name && cached.mangaTitle === item.manga.title;
      return { chapter, onDevice, time: updateTimestamp(item, mode) };
    });
  }, [local.data, cachedChapters, feed.data, backend, mode]);

  const visible = rows.filter(({ chapter, onDevice }) => (reading === "all" || chapter.isRead === (reading === "read")) &&
    (download === "all" || (download === "device" ? onDevice : download === "server" ? chapter.isDownloaded : !onDevice && !chapter.isDownloaded)));
  const groups = new Map<string, typeof visible>();
  for (const row of visible) {
    const group = updateGroup(row.time, days);
    const items = groups.get(group);
    if (items) items.push(row);
    else groups.set(group, [row]);
  }
  const selection = useRangeSelection(visible.map(({ chapter }) => chapter.id), JSON.stringify([mode, reading, download]));
  const selected = visible.filter(({ chapter }) => selection.selected.has(chapter.id));
  const deviceTargets = selected.filter(({ onDevice }) => !onDevice);
  const serverTargets = selected.filter(({ chapter }) => !chapter.isDownloaded);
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
        if (!isSelectedLibrary(backend)) throw new Error("The selected library changed.");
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
    if (failure) notify(`${applied.length} of ${targets.length} chapters applied. ${failure}`, "error");
    else if (awaitingSync) notify(`${awaitingSync} chapter changes saved on this device are waiting to sync.`, "info");
    else notify(action === "device" || action === "server" ? `${applied.length} added to the ${action} download queue.`
      : `${applied.length} chapter${applied.length === 1 ? "" : "s"} updated.`, "success");
  };

  return <div className="yomi-workspace">
    <header className="yomi-workspace-head">
      <div><h1>{t("updates")}</h1><p>{t(mode === "discovered" ? "updates_discovered_hint" : "updates_published_hint")}</p></div>
      <span className="yomi-status-chip" role="status">{t(visible.length === rows.length ? "updates_loaded" : "updates_visible", { count: visible.length, total: rows.length })}</span>
    </header>
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <LibraryUpdateButton showLastCheck />
      <Link className="yomi-button yomi-button-secondary" to="/upcoming">{t("release_calendar")}</Link>
      <button type="button" className="yomi-button yomi-button-secondary" onClick={() => void feed.refetch()} disabled={feed.isFetching || busy}><RefreshCw aria-hidden="true" />{t("refresh_feed")}</button>
    </div>
    {!backend.isDemo && <details className="yomi-surface mb-5 p-4" onToggle={(event) => setShowResults(event.currentTarget.open)}>
      <summary className="cursor-pointer font-semibold">{t("update_results")}</summary>
      {showResults && <Suspense fallback={<p role="status" className="mt-3 text-sm">{t("update_loading_results")}</p>}>
        <LibraryUpdateResults backend={backend} sdk={sdk} />
      </Suspense>}
    </details>}
    <div className="mb-4 flex flex-wrap items-center gap-2" role="group" aria-label={t("update_filters")}>
      <ThemedSelect aria-label={t("update_date")} disabled={busy} value={mode} onValueChange={(value) => { selection.clear(); setMode(value as UpdateDateMode); }}>
        <option value="discovered">{t("discovery_date")}</option><option value="published">{t("publication_date")}</option>
      </ThemedSelect>
      <ThemedSelect aria-label={t("reading_status")} disabled={busy} value={reading} onValueChange={(value) => setReading(value as ReadingFilter)}>
        <option value="all">{t("any_reading_status")}</option><option value="unread">{t("unread")}</option><option value="read">{t("read_status")}</option>
      </ThemedSelect>
      <ThemedSelect aria-label={t("download_status")} disabled={busy} value={download} onValueChange={(value) => setDownload(value as DownloadFilter)}>
        <option value="all">{t("any_download_status")}</option><option value="device">{t("on_device")}</option>
        <option value="server">{t("on_server")}</option><option value="none">{t("not_downloaded")}</option>
      </ThemedSelect>
      {(visible.length > 0 || selecting) && <button type="button" className="yomi-button yomi-button-secondary" disabled={busy}
        onClick={() => { selection.clear(); setSelecting(!selecting); }}>{t(selecting ? "done_selecting" : "select_chapters")}</button>}
    </div>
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
      <p className="mt-2 text-sm text-slate-400">{reading === "all" && download === "all"
        ? t("no_updates_hint")
        : t("update_filter_hint")}</p>
    </div>}
    <div className="space-y-9">{updateGroups.map((name) => {
      const items = groups.get(name);
      if (!items?.length) return null;
      return <section key={name} aria-label={t(updateGroupLabels[name])}>
        <h2 className="yomi-section-label">{t(updateGroupLabels[name])}</h2>
        <div className="yomi-surface">{items.map(({ chapter, onDevice, time }) => {
          const cover = chapter.manga.thumbnailUrl ? resolveBackendUrl(backend.serverBaseUrl, chapter.manga.thumbnailUrl) : "identity/missing-cover.webp";
          const progress = chapterProgressLabel(chapter, t);
          return <div key={chapter.id} className="yomi-surface-row" role="group" aria-label={`${chapter.manga.title} · ${chapter.name}`}>
            <BookLink bookId={chapter.manga.id} className="yomi-cover-sm" aria-label={t("book_details_for", { title: chapter.manga.title })}>
              <LibraryCover cache={false} loading="lazy" src={cover} alt="" className="h-full w-full object-cover" />
            </BookLink>
            <div className="yomi-row-copy min-w-0 break-words">
              <div className="yomi-row-overline"><span>{chapter.scanlator || "Library update"}</span></div>
              <BookLink bookId={chapter.manga.id} className="yomi-row-title">{chapter.manga.title}</BookLink>
              <p>{chapter.name}</p>
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-400">
                {progress && <span>{progress}</span>}{onDevice && <span>{t("on_device")}</span>}{chapter.isDownloaded && <span>{t("on_server")}</span>}
              </div>
              <small>{time && time > 0 ? formatChapterDate(time) : t("unknown_date")}</small>
            </div>
            {selecting
              ? <input type="checkbox" checked={selection.selected.has(chapter.id)} disabled={busy} className="h-5 w-5 accent-yomi-jade"
                aria-label={`Select ${chapter.name} from ${chapter.manga.title}`}
                onClick={(event) => selection.toggle(chapter.id, event.shiftKey)}
                onChange={() => undefined}
                onKeyDown={(event) => { if (rangeKey(event)) selection.toggle(chapter.id, true); }} />
              : <div className="yomi-row-actions">
                <Link to={`/reader/${chapter.id}`} className="yomi-icon-button" aria-label={t("read_chapter", { chapter: chapter.name })}><Play className="h-4 w-4 fill-current" /></Link>
                <BookLink bookId={chapter.manga.id} className="yomi-icon-button hidden sm:inline-grid" aria-label={`Manga details for ${chapter.name}`}><BookOpen className="h-4 w-4" /></BookLink>
              </div>}
          </div>;
        })}</div>
      </section>;
    })}</div>
    {feed.hasNextPage && <button type="button" className="yomi-button yomi-button-secondary mt-6" disabled={feed.isFetchingNextPage || busy}
      onClick={() => void feed.fetchNextPage()}>{t(feed.isFetchingNextPage ? "loading_older_chapters" : "load_older_chapters")}</button>}
  </div>;
}
