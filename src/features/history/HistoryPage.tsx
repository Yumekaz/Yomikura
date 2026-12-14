import { LibraryEntryDialog } from "../../components/library/LibraryEntryDialog";
import { PullRefresh } from "../../components/library/RefreshActions";
import { unfinishedBarWidth } from "../manga/chapterProgressLabel";
import { resolveBackendUrl } from "../../api/suwayomi/pageUrls";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Clock3, Heart, Loader2, Search, SkipForward, Trash2 } from "lucide-react";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { createGraphqlClient } from "../../api/graphql/client";
import { getErrorMessage } from "../../api/suwayomi/errors";
import { useFeedback } from "../../components/ui/FeedbackProvider";
import { ThemedSelect } from "../../components/ui/ThemedSelect";
import { useDownloadStore } from "../../stores/useDownloadStore";
import { isDemoCacheRecord, normalizeCacheServerUrl, hideMangaReadingHistory } from "../../api/suwayomi/offlineCache";
import { ChapterOrderBy, SortOrder } from "../../api/graphql/generated/graphql";
import { invalidateChapterState } from "../../api/suwayomi/chapterState";
import { progressBackend, type ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { isCurrentProgressBackend, readProgressHistory, writeChapterProgress } from "../../api/suwayomi/progressSync";
import { loadReadingSequence } from "../reader/readingSequence";
import { bookPolicy } from "../manga/chapterPolicy";
import { ReadingSpirit } from "../../components/Brand";
import { mergeReadingHistory, type HistoryItem } from "./historyModel";
import { findHistoryBookIds, historyChapterFilter } from "./historySearch";
import { HistoryRowMenu } from "./HistoryRowMenu";

import { libraryInventoryKey, loadLibraryInventory } from "../../components/library/libraryEntry";
import { LibraryCover } from "../../components/library/LibraryCover";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { BookLink, useBookListView } from "../../app/BookNavigation";
import { useTranslation } from "../../hooks/useTranslation";
export { parseHistoryTimestamp, shouldShowReadingEvent } from "./historyModel";

type HistoryTarget = { item: HistoryItem; backend: ProgressBackend | null };

export function localDateKey(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function dateLabel(timestamp: number, language: string): string {
  const today = new Date();
  const target = new Date(timestamp);
  const startToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const startTarget = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
  const daysAgo = Math.round((startToday - startTarget) / 86_400_000);
  if (daysAgo === 0 || daysAgo === 1) {
    const relative = new Intl.RelativeTimeFormat(language, { numeric: "auto" }).format(-daysAgo, "day");
    return relative.charAt(0).toLocaleUpperCase(language) + relative.slice(1);
  }
  return target.toLocaleDateString(language, { weekday: "long", month: "long", day: "numeric" });
}


export default function HistoryPage() {
  const { t, language } = useTranslation();
  const { confirm, notify } = useFeedback();
  const navigate = useNavigate();
  const [{ filter, libraryFilter, searchQuery, pageBudget, titleTarget }, setView] = useBookListView({ filter: "all", libraryFilter: "all", searchQuery: "", pageBudget: 5, titleTarget: 20 });
  const [openingNextId, setOpeningNextId] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ mangaId: number; title: string }>();
  const { serverBaseUrl, mockMode, chapterPolicies, connectionStatus } = useSettingsStore();
  const queryClient = useQueryClient();
  const backend = useProgressBackend();
  const canSearchServer = !!backend && (mockMode || connectionStatus === "connected" || connectionStatus === "testing" && !!backend.libraryId);
  const query = searchQuery.trim().toLowerCase();
  const [serverQuery, setServerQuery] = useState(query);
  useEffect(() => {
    const timer = window.setTimeout(() => setServerQuery(query), query ? 220 : 0);
    return () => window.clearTimeout(timer);
  }, [query]);
  const currentSearch = query === serverQuery;
  const sdk = (signal: AbortSignal) => createGraphqlClient(
    backend!.serverBaseUrl + "/api/graphql", { libraryId: backend!.libraryId ?? null, signal }, mockMode ? "demo" : "live",
  );
  const membership = useQuery({ queryKey: backend ? libraryInventoryKey(backend) : ["library-add-inventory", "unconfigured"], queryFn: ({ signal }) => loadLibraryInventory(backend!, signal), enabled: !!backend && (mockMode || connectionStatus === "connected"), retry: false });
  const membershipKnown = membership.data !== undefined;
  const libraryIds = useMemo(() => new Set(membership.data?.map((entry) => entry.id)), [membership.data]);

  const titleMatches = useQuery({
    queryKey: ["history", "titles", backend?.key, backend?.libraryId, serverQuery],
    queryFn: ({ signal }) => findHistoryBookIds(sdk(signal), serverQuery, signal),
    enabled: canSearchServer && !mockMode && currentSearch && !!serverQuery,
    retry: false,
  });
  const serverHistory = useInfiniteQuery({
    queryKey: ["history", "server", backend?.key, backend?.libraryId, mockMode ? "" : serverQuery, titleMatches.data?.ids],
    queryFn: async ({ pageParam, signal }) => {
      const result = await sdk(signal).GetHistory({
        filter: historyChapterFilter(mockMode ? "" : serverQuery, titleMatches.data?.ids ?? []),
        order: [{ by: ChapterOrderBy.LastReadAt, byType: SortOrder.Desc }, { by: ChapterOrderBy.Id, byType: SortOrder.Desc }],
        first: 40,
        after: pageParam,
      }, undefined, signal);
      const info = result.chapters.pageInfo;
      if (info.hasNextPage && (typeof info.endCursor !== "string" || !info.endCursor || info.endCursor === pageParam || !result.chapters.nodes.length)) throw new Error("History pagination did not advance. Try loading older activity again.");
      return result;
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => {
      const info = lastPage.chapters?.pageInfo;
      return info?.hasNextPage && typeof info.endCursor === "string" ? info.endCursor : undefined;
    },
    enabled: canSearchServer && (mockMode || currentSearch && (!serverQuery || titleMatches.isSuccess)),
    staleTime: 15_000,
    retry: 1,
  });

  const localHistory = useQuery({
    queryKey: ["history", "local", serverBaseUrl, mockMode, backend?.libraryId],
    queryFn: () => readProgressHistory(backend!),
    enabled: !!backend,
  });

  const serverPages = canSearchServer && (currentSearch || mockMode) ? serverHistory.data?.pages : undefined;
  const entries = useMemo(() => mergeReadingHistory(
    serverPages?.flatMap((page) => page.chapters.nodes) ?? [],
    (localHistory.data ?? []).filter((event) => event.isHidden || !query || (event.mangaTitle + " " + event.chapterName).toLowerCase().includes(query)),
    mockMode,
  ), [localHistory.data, mockMode, query, serverPages]);
  const cached = useDownloadStore(state => state.cachedChapters);
  const load = useDownloadStore(state => state.loadCachedChapters);
  useEffect(() => { if (backend && filter === "device") void load(); }, [backend, filter, load]);
  const device = useMemo(() => new Map(cached.filter(chapter => filter === "device" && backend && chapter.libraryId === backend.libraryId &&
    isDemoCacheRecord(chapter) === backend.isDemo && normalizeCacheServerUrl(chapter.serverBaseUrl) === backend.serverBaseUrl
  ).map(chapter => [String(chapter.id), chapter])), [backend, cached, filter]);
  const items = useMemo(() => {
    return entries.filter(item => {
      if (query && !`${item.manga.title} ${item.name}`.toLowerCase().includes(query)) return false;
      if (libraryFilter !== "all" && (!membershipKnown || libraryIds.has(item.mangaId) !== (libraryFilter === "library"))) return false;
      if (filter === "device") {
        const copy = device.get(item.id);
        return copy?.mangaId === item.mangaId && copy.mangaTitle === item.manga.title && copy.name === item.name;
      }
      return filter === "all" || item.isRead === (filter === "finished");
    });
  }, [entries, query, device, filter, libraryFilter, libraryIds, membershipKnown]);
  const searching = !!query && canSearchServer && (!currentSearch || titleMatches.isFetching || serverHistory.isFetching);
  const historyError = canSearchServer && currentSearch ? titleMatches.error ?? serverHistory.error : null;
  const canLoadOlder = !!serverPages && serverHistory.hasNextPage;
  const retryHistory = () => { if (titleMatches.isError) void titleMatches.refetch(); else void serverHistory.refetch(); };

  // A chapter-based backend page can contain one comic many times. Fill a
  // useful title list without an unbounded background crawl.
  useEffect(() => {
    if ((libraryFilter === "all" || membershipKnown) && items.length < titleTarget && (serverPages?.length ?? 0) < pageBudget
      && canLoadOlder && !serverHistory.isFetching && !serverHistory.isFetchNextPageError) void serverHistory.fetchNextPage();
  }, [items.length, pageBudget, titleTarget, libraryFilter, membershipKnown, serverPages?.length, canLoadOlder, serverHistory.isFetching, serverHistory.isFetchNextPageError, serverHistory.fetchNextPage]);

  const hideHistory = useMutation({
    mutationFn: async ({ item, backend: target }: HistoryTarget) => {
      if (!target || !isCurrentProgressBackend(target)) throw new Error("The selected library changed.");
      return hideMangaReadingHistory(target.serverBaseUrl, {
        libraryId: target.libraryId,
        chapterId: Number(item.id), chapterName: item.name, chapterNumber: item.chapterNumber,
        mangaId: item.mangaId, mangaTitle: item.manga.title, thumbnailUrl: item.manga.thumbnailUrl,
        lastPageRead: item.lastPageRead, pageCount: item.pageCount ?? 0, isRead: false,
        isDemo: target.isDemo,
      }, item.readAt);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["history", "local", serverBaseUrl, mockMode] }),
    onError: () => notify("The history change could not be saved on this device. Check storage and retry.", "error"),
  });

  const groups = useMemo(() => {
    const result = new Map<string, { timestamp: number; items: HistoryItem[] }>();
    for (const item of items) {
      const key = localDateKey(item.readAt);
      const group = result.get(key) ?? { timestamp: item.readAt, items: [] };
      group.items.push(item);
      result.set(key, group);
    }
    return [...result.values()].sort((a, b) => b.timestamp - a.timestamp);
  }, [items]);

  const resetProgress = useMutation({
    mutationFn: async ({ item, backend: target }: HistoryTarget) => {
      if (!target || !isCurrentProgressBackend(target)) throw new Error("The selected library changed.");
      await writeChapterProgress(target, Number(item.id), { lastPageRead: 0, isRead: false }, { hideHistory: true,
        fallback: { chapterId: Number(item.id), chapterName: item.name, chapterNumber: item.chapterNumber, mangaId: item.mangaId, mangaTitle: item.manga.title, pageCount: item.pageCount ?? 0 },
      });
    },
    onSuccess: () => {
      void invalidateChapterState(queryClient);
    },
    onError: () => notify("The reset could not be saved on this device. Check storage and retry.", "error"),
  });

  const openNextChapter = async (item: HistoryItem, resume = false) => {
    const backend = progressBackend(serverBaseUrl, mockMode);
    setOpeningNextId(item.id);
    try {
      const policy = bookPolicy(chapterPolicies, backend, item.mangaId);
      const { chapters } = await loadReadingSequence(backend, item.mangaId, item.manga.title, Number(item.id), policy);
      if (!isCurrentProgressBackend(backend)) return;
      const index = chapters.findIndex((chapter) => chapter.id === Number(item.id));
      const next = resume ? chapters.find((chapter) => chapter.isRead === false) : index >= 0 ? chapters[index + 1] : undefined;
      if (!next) { notify(resume ? "You’re caught up with this comic. Open its details to read an earlier chapter again." : "No next chapter matches this title's order and filters.", "info"); return; }
      navigate(`/reader/${next.id}`);
    } catch (error) {
      if (isCurrentProgressBackend(backend)) notify(error instanceof Error && !("response" in error) ? error.message : getErrorMessage(error), "error");
    } finally {
      setOpeningNextId(null);
    }
  };

  if (!serverBaseUrl) return <EmptyHistory title="Connect your library" detail="Reading activity appears after Yomikura connects to Suwayomi." />;
  if (!query && (serverHistory.isLoading || localHistory.isLoading || connectionStatus === "testing") && entries.length === 0) return <HistorySkeleton />;
  if (!query && entries.length === 0 && historyError) {
    return <EmptyHistory title="History is unavailable" detail="Check your connection and try again." technical={getErrorMessage(historyError)} action={<button className="yomi-button yomi-button-primary" onClick={retryHistory}>Try again</button>} />;
  }
  const refresh = <PullRefresh label="Refresh history" button scope={query}
    blocked={query ? "Clear the search to refresh history." : undefined}
    action={async () => {
      await Promise.all([localHistory.refetch({ throwOnError: true }), serverHistory.refetch({ throwOnError: true })]);
      notify("History refreshed.", "success");
    }} />;
  if (!query && canSearchServer && serverHistory.isSuccess && entries.length === 0 && !canLoadOlder) return <EmptyHistory title={t("history_empty")} detail={t("history_empty_hint")} action={<>{refresh}<Link className="yomi-button yomi-button-primary" to="/library">{t("open_library")}</Link></>} />;

  return (
    <section className="yomi-page yomi-history">
      <header className="yomi-page-header">
        <h1>{t("history")}</h1>
        {refresh}
        <Link className="yomi-button yomi-button-secondary" to="/updates">{t("updates")}</Link>
      </header>
      <div className="journal-art">
        <span>{t("reading_activity")}</span>
        <strong>{language === "en" ? <>Where you <em>left off.</em></> : t("history")}</strong>
        <p>{t(items.length === 1 ? "recently_read_one" : "recently_read_many", { count: items.length })}</p>
      </div>
      <div className="journal-tools">
        <div className="journal-tabs">
          {Object.entries({ all: language === "en" ? "All" : t("history"), reading: language === "en" ? "In progress" : t("reader_current_chapter"), finished: t("chapter_end_finished"), device: language === "en" ? "On device" : t("on_device") }).map(([value, label]) =>
            <button key={value} aria-pressed={filter === value} onClick={() => setView({ filter: value })}>{label}</button>)}
        </div>
        <ThemedSelect className="!w-auto" aria-label="Library membership" value={libraryFilter} onValueChange={(value) => setView({ libraryFilter: value })}>
          <option value="all">All titles</option>
          <option value="library" disabled={!membershipKnown}>{t("in_library")}</option>
          <option value="outside" disabled={!membershipKnown}>Outside Library</option>
        </ThemedSelect>
        <div className="flex w-full max-w-xs flex-col gap-2"><label className="yomi-search !w-full"><Search aria-hidden="true" /><span className="sr-only">{t("search_history")}</span><input type="search" maxLength={120} value={searchQuery} onChange={(event) => setView({ searchQuery: event.target.value })} placeholder={language === "en" ? "Search history…" : t("search_history") + "…"} /></label>
          {(!canSearchServer || historyError) && <p className="text-xs text-slate-400" role="status">{t("device_history_search")} {historyError && <button className="yomi-text-link" type="button" onClick={retryHistory}>{t("retry_server_history")}</button>}</p>}
          {canSearchServer && currentSearch && titleMatches.data?.capped && <p className="text-xs text-slate-400" role="status">Showing matches from the first 2,000 books. Use a longer title to narrow the search.</p>}
        </div>
      </div>

      <div className="yomi-timeline" aria-busy={searching}>
        {items.length === 0 && (filter !== "all" || libraryFilter !== "all") && !searching ? <div className="yomi-route-empty"><h2>{libraryFilter !== "all" && !membershipKnown ? membership.isFetching ? "Loading library membership…" : "Library membership is unavailable" : t("history_no_matches")}</h2><button className="yomi-button yomi-button-secondary" onClick={() => setView({ filter: "all", libraryFilter: "all", searchQuery: "" })}>{t("clear_filters")}</button></div> : items.length === 0 && (searching ? <p role="status">{t("history_searching")}</p> : <div className="yomi-route-empty"><h2>{t(query ? "history_no_matches" : "history_device_empty")}</h2><p>{t(query ? "history_try_title" : "history_reconnect")}</p>{query && <button className="yomi-button yomi-button-secondary" onClick={() => setView({ searchQuery: "" })}>{t("clear_search")}</button>}</div>)}
        {groups.map((group) => (
          <section key={localDateKey(group.timestamp)} className="yomi-timeline-group">
            <div className="yomi-timeline-date"><Clock3 aria-hidden="true" /><span>{dateLabel(group.timestamp, language)}</span></div>
            <div className="yomi-timeline-list">
              {group.items.map((item) => {
                const cover = item.manga.thumbnailUrl ? resolveBackendUrl(serverBaseUrl, item.manga.thumbnailUrl) : "identity/missing-cover.webp";
                const total = item.pageCount && item.pageCount > 0 ? item.pageCount : undefined;
                const page = Math.max(1, item.lastPageRead + 1);
                // Reaching the last page does not mean the reader finished it.
                const percentage = item.isRead ? 100 : total && page <= total ? unfinishedBarWidth(page, total) : undefined;
                return (
                  <article key={item.mangaId} className="yomi-history-row">
                    <BookLink bookId={item.mangaId} className="yomi-history-cover" aria-label={t("book_details_for", { title: item.manga.title })}>
                      <LibraryCover bookId={item.mangaId} src={cover} alt="" />
                    </BookLink>
                    <div className="yomi-history-copy">
                      <div className="yomi-history-meta"><time dateTime={new Date(item.readAt).toISOString()}>{new Date(item.readAt).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" })}</time>{item.isLocal && <span>{t("history_saved_locally")}</span>}</div>
                      <BookLink bookId={item.manga.id} className="yomi-history-title">{item.manga.title}</BookLink>
                      <p>{item.name || `Chapter ${item.chapterNumber}`}</p>
                      {percentage !== undefined && <div className="yomi-progress-line"><span style={{ width: `${percentage}%` }} /></div>}
                      <small>{item.isRead ? "Chapter read" : total && page <= total ? t("page_position", { page, total }) : t("page_number", { page })}</small>
                    </div>
                    <div className="yomi-history-actions">
                      {(mockMode || connectionStatus === "connected") && membership.isSuccess && !libraryIds.has(item.mangaId) && <button type="button" className="yomi-icon-button" data-tooltip="Add to library" aria-label={`Add ${item.manga.title} to library`} onClick={() => setAdding({ mangaId: item.mangaId, title: item.manga.title })}><Heart /></button>}
                      {item.isRead && filter !== "device" ? <button type="button" className="yomi-button yomi-button-secondary journal-resume" data-tooltip="Continue reading" disabled={openingNextId === item.id} aria-label={`Continue ${item.manga.title}`} onClick={() => void openNextChapter(item, true)}>{openingNextId === item.id ? <Loader2 className="animate-spin" /> : t("continue_reading")}</button> : <Link to={`/reader/${item.id}`} className="yomi-button yomi-button-secondary journal-resume">{item.isRead ? t("read_again") : t("update_resume_chapter", { number: item.chapterNumber })}<ChevronRight /></Link>}
                      {filter !== "device" && <button className="yomi-icon-button" data-tooltip="Open next chapter" aria-label={`Open next chapter after ${item.name}`} disabled={openingNextId === item.id} onClick={() => void openNextChapter(item)}><SkipForward /></button>}
                      <button className="yomi-icon-button danger" data-tooltip="Remove from history" aria-label={`Remove ${item.manga.title} from history`} onClick={async () => { if (await confirm({ title: "Remove from history?", detail: `Remove “${item.manga.title}” from recent activity on this device. Your reading progress will be kept.`, confirmLabel: "Remove", danger: true })) hideHistory.mutate({ item, backend }); }}><Trash2 /></button>
                      <HistoryRowMenu key={item.id} title={item.manga.title}>{(close) => <>
                        {item.isRead && filter !== "device" && <button type="button" role="menuitem" onClick={() => { close(); navigate(`/reader/${item.id}`); }}>{t("read_again")}</button>}
                        <BookLink bookId={item.mangaId} role="menuitem" tabIndex={-1} className="block min-h-[38px] rounded-md px-3 py-[9px] text-xs hover:bg-white/5 focus-visible:bg-white/5" onClick={close}>Book details</BookLink>
                        <button type="button" role="menuitem" onClick={async () => {
                          close();
                          if (await confirm({ title: "Reset reading progress?", detail: `This removes “${item.name}” from your recent activity and resets its saved position.`, confirmLabel: "Reset progress", danger: true })) resetProgress.mutate({ item, backend });
                        }}>Reset chapter progress</button>
                      </>}</HistoryRowMenu>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ))}
      </div>
      {canLoadOlder && <button className="yomi-button yomi-button-secondary mx-auto" disabled={serverHistory.isFetching} onClick={() => { setView({ pageBudget: pageBudget + 5, titleTarget: titleTarget + 20 }); void serverHistory.fetchNextPage(); }}>{serverHistory.isFetchingNextPage ? <Loader2 className="animate-spin" /> : null} {query ? "Load older matches" : "Load older activity"}</button>}
      {adding && <LibraryEntryDialog mangaId={adding.mangaId} mangaTitle={adding.title} onClose={() => setAdding(undefined)} />}
    </section>
  );
}

function EmptyHistory({ title, detail, technical, action }: { title: string; detail: string; technical?: string; action?: React.ReactNode }) {
  const { t } = useTranslation();
  return <div className="yomi-empty-state"><ReadingSpirit mood="resting" className="yomi-empty-spirit" /><h1>{title}</h1><p>{detail}</p>{action ?? <Link className="yomi-button yomi-button-primary" to="/library">{t("open_library")}</Link>}{technical && <details className="yomi-error-details mt-5"><summary>Technical details</summary><pre>{technical}</pre></details>}</div>;
}

function HistorySkeleton() {
  return <div className="yomi-page" aria-label="Loading reading history"><div className="space-y-3">{[0, 1, 2, 3].map((item) => <div key={item} className="yomi-skeleton h-24 w-full rounded-2xl" />)}</div></div>;
}
