import { LibraryCover } from "../../components/library/LibraryCover";
import { useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowUp, Loader2, Download, Play, Pause, Trash2, CheckCircle2, RefreshCw, BookOpen, Wrench, X } from "lucide-react";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { createGraphqlClient } from "../../api/graphql/client";
import { getErrorMessage } from "../../api/suwayomi/errors";
import { useTranslation } from "../../hooks/useTranslation";
import { useFeedback } from "../../components/ui/FeedbackProvider";
import { canSaveBrowserChapters, useDownloadStore } from "../../stores/useDownloadStore";
import type { CachedChapter } from "../../api/suwayomi/offlineCache";
import { resolveBackendUrl } from "../../api/suwayomi/pageUrls";
import { progressBackend, type ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { ReadingSpirit } from "../../components/Brand";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";
import { isCurrentProgressBackend } from "../../api/suwayomi/progressSync";
import { canMoveQueuedDownload, moveQueuedDownloadUp } from "./serverQueuePriority";

const downloadClient = (backend: ProgressBackend) => createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live");

interface DownloadItem {
  position: number;
  progress: number;
  state: "PENDING" | "DOWNLOADING" | "COMPLETED" | "ERROR" | string;
  tries: number;
  chapter: {
    id: string;
    name: string;
    chapterNumber: number;
  };
  manga: {
    id: string;
    title: string;
    thumbnailUrl?: string | null;
  };
}

export default function DownloadsPage() {
  const { t } = useTranslation();
  const { confirm, notify } = useFeedback();
  const { cachedChapters, activeDownloads, loadCachedChapters, deleteChapter, cancelDownload, retryDownload, repairChapter, restoreDownloadJobs, recoveryError } = useDownloadStore();
  const savedBytes = cachedChapters.reduce((sum, chapter) => sum + chapter.totalSizeBytes, 0);
  const { serverBaseUrl, connectionStatus, mockMode } = useSettingsStore();
  const queryClient = useQueryClient();
  const target = useMemo(() => progressBackend(serverBaseUrl, mockMode), [serverBaseUrl, mockMode]);
  const isUnconnected = (connectionStatus === "error" || connectionStatus === "disconnected") && !mockMode;

  useEffect(() => { void loadCachedChapters(); }, [loadCachedChapters, serverBaseUrl]);

  // Fetch Download Queue and Downloader state
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["downloads", target.key, target.libraryId],
    queryFn: ({ signal }) => createGraphqlClient(`${target.serverBaseUrl}/api/graphql`, { signal, libraryId: target.libraryId ?? null }, target.isDemo ? "demo" : "live").GetDownloadStatus(),
    enabled: !!serverBaseUrl && !isUnconnected,
    refetchInterval: isUnconnected ? undefined : 3000, // Poll every 3 seconds while active
  });

  const downloaderState = data?.downloadStatus?.state || "STOPPED";
  const queue = (data?.downloadStatus?.queue || []) as unknown as DownloadItem[];

  // Mutations to control downloader
  const { mutate: startDownloader, isPending: starting } = useMutation({
    mutationFn: (backend: ProgressBackend) => downloadClient(backend).StartDownloader({ input: {} }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["downloads"] });
    },
  });

  const { mutate: stopDownloader, isPending: stopping } = useMutation({
    mutationFn: (backend: ProgressBackend) => downloadClient(backend).StopDownloader({ input: {} }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["downloads"] });
    },
  });

  const { mutate: clearDownloader, isPending: clearing } = useMutation({
    mutationFn: (backend: ProgressBackend) => downloadClient(backend).ClearDownloader({ input: {} }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["downloads"] });
    },
  });

  const { mutate: dequeueChapter, isPending: dequeuing } = useMutation({
    mutationFn: ({ chapterId, backend }: { chapterId: string; backend: ProgressBackend }) =>
      downloadClient(backend).DequeueChapterDownload({
        input: { id: parseInt(chapterId) },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["downloads"] });
    },
  });

  const priority = useMutation({
    mutationFn: async ({ backend, chapterId, aheadOf }: { backend: ProgressBackend; chapterId: number; aheadOf: number }) => {
      await assertLibrarySession(backend.serverBaseUrl, backend.libraryId);
      await moveQueuedDownloadUp(downloadClient(backend), chapterId, aheadOf, () => isCurrentProgressBackend(backend));
    },
    onSuccess: (_, { backend }) => { if (isCurrentProgressBackend(backend)) notify("Download moved up.", "success"); },
    onError: (problem, { backend }) => {
      if (isCurrentProgressBackend(backend)) notify(problem instanceof Error ? problem.message : getErrorMessage(problem), "error");
    },
    onSettled: (_, __, { backend }) => queryClient.invalidateQueries({ queryKey: ["downloads", backend.key, backend.libraryId] }),
  });
  const isActionPending = starting || stopping || clearing || dequeuing || priority.isPending;
  const saved = <><SavedDownloads chapters={cachedChapters} activeDownloads={activeDownloads}
    repairAvailable={mockMode || connectionStatus === "connected" && !!target.libraryId && (isTauri() || canSaveBrowserChapters())}
    onRepair={(chapter) => repairChapter(chapter.id, chapter.mangaTitle, target).catch((error) => { notify(error instanceof Error ? error.message : "Repair could not start.", "error"); })}
    onCancel={(id) => cancelDownload(id, target)} onRetry={(id) => retryDownload(id, undefined, target).catch((error) => { notify(error instanceof Error ? error.message : "Download retry could not start.", "error"); })} onDelete={async (chapter) => {
    if (await confirm({ title: "Remove saved chapter?", detail: `Delete the offline pages for “${chapter.name}”?`, confirmLabel: "Remove download", danger: true })) {
      try { await deleteChapter(chapter.id, target); } catch (error) { notify(error instanceof Error ? error.message : "Saved chapter could not be removed.", "error"); }
    }
  }} />
    {recoveryError && <div role="alert" className="rounded-lg border border-amber-200/20 p-3 text-sm text-slate-300">{recoveryError}<button type="button" className="ml-3 text-yomi-jade underline" onClick={() => void restoreDownloadJobs()}>Retry saved jobs</button></div>}</>;

  if (!serverBaseUrl) {
    return (
      <div className="yomi-workspace"><div className="yomi-route-empty"><div>
        <Download /><h2>Downloads need a local engine</h2><p>Server not configured.</p>
      </div></div></div>
    );
  }

  if (isUnconnected) {
    return (
      <div className="yomi-workspace space-y-7">
        <DownloadsHeader savedCount={cachedChapters.length} savedBytes={savedBytes} />
        {saved}
        <div className="yomi-commandbar"><div className="yomi-commandbar-copy"><span className="status is-idle" /><div><strong>Server queue unavailable</strong><span>Reconnect Suwayomi to resume queued downloads. Saved chapters remain readable.</span></div></div></div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="yomi-workspace space-y-7"><DownloadsHeader savedCount={cachedChapters.length} savedBytes={savedBytes} />{saved}<div className="flex min-h-[20vh] items-center justify-center" role="status"><Loader2 className="h-8 w-8 animate-spin text-yomi-jade" /><span className="ml-3 text-sm text-slate-400">{t("loading_server_queue")}</span></div></div>
    );
  }

  if (isError) {
    return (
      <div className="yomi-workspace space-y-7"><DownloadsHeader savedCount={cachedChapters.length} savedBytes={savedBytes} />{saved}<div className="yomi-route-empty"><div>
        <Download /><h2>{t("queue_unavailable")}</h2><p>{getErrorMessage(error)}</p>
        <button onClick={() => refetch()} className="yomi-button yomi-button-primary mt-5"><RefreshCw />Retry</button>
      </div></div></div>
    );
  }

  return (
    <div className="yomi-workspace space-y-7">
      <div className="yomi-workspace-head">
        <div><h1>{t("downloads")}</h1><p>{t("downloads_hint")}</p></div>
        {queue.length > 0 && <div className="flex items-center gap-2 shrink-0">
          {downloaderState === "STARTED" ? (
            <button
              onClick={() => stopDownloader(target)}
              disabled={isActionPending}
              className="yomi-button yomi-button-secondary text-red-200 disabled:opacity-50"
            >
              <Pause className="h-4 w-4" />
              Pause Downloader
            </button>
          ) : (
            <button
              onClick={() => startDownloader(target)}
              disabled={isActionPending}
              className="yomi-button yomi-button-primary disabled:opacity-50"
            >
              <Play className="h-4 w-4 fill-current" />
              Resume Downloader
            </button>
          )}

          <button
            onClick={async () => {
              if (await confirm({ title: "Clear the server queue?", detail: "This asks Suwayomi to remove every item from its active download queue, including unfinished items.", confirmLabel: "Clear queue", danger: true })) clearDownloader(target);
            }}
            disabled={isActionPending || queue.length === 0}
            className="yomi-button yomi-button-secondary disabled:opacity-50"
            data-tooltip="Clear server queue"
          >
            Clear queue
          </button>
        </div>}
      </div>

      {saved}

      <div className="yomi-commandbar">
        <div className="yomi-commandbar-copy"><span className={`status ${downloaderState === "STARTED" ? "" : "is-idle"}`} />
          <div><strong>{queue.length === 0 ? "Server queue is clear" : downloaderState === "STARTED" ? "Downloader is working" : "Downloader is paused"}</strong><span>{queue.length === 0 ? "New server-managed downloads will start here." : `Suwayomi queue · ${queue.length} item${queue.length === 1 ? "" : "s"}`}</span></div>
        </div>
        <span className={`yomi-chip ${downloaderState === "STARTED" ? "is-live" : ""}`}>{downloaderState}</span>
      </div>

      <section className="space-y-3" aria-labelledby="server-queue-title">
        <div className="flex items-end justify-between gap-4"><div><span className="yomi-eyebrow">Suwayomi engine</span><h2 id="server-queue-title" className="text-lg font-semibold text-slate-100">{t("server_queue")}</h2></div><span className="text-sm text-slate-400">{queue.length} active item{queue.length === 1 ? "" : "s"}</span></div>
      {queue.length === 0 ? (
        <div className="yomi-surface p-5"><div className="flex items-center gap-4"><div className="yomi-catalog-icon"><CheckCircle2 /></div><div><h3 className="text-sm font-semibold text-slate-100">{t("no_queued_chapters")}</h3><p className="mt-1 text-sm text-slate-400">Server-managed chapter downloads will appear here. Locally saved chapters stay above.</p></div></div></div>
      ) : (
        <div className="yomi-surface">
          {queue.map((item, index) => {
            const coverUrl = item.manga.thumbnailUrl ? resolveBackendUrl(serverBaseUrl, item.manga.thumbnailUrl) : "identity/missing-cover.webp";

            return (
              <div
                key={item.chapter.id}
                className="yomi-surface-row"
              >
                {/* Cover */}
                <Link
                  to={`/manga/${item.manga.id}`}
                  className="yomi-cover-sm"
                >
                  <LibraryCover cache={false} loading="lazy" src={coverUrl} alt={item.manga.title} className="h-full w-full object-cover" />
                </Link>

                {/* Info & Progress */}
                <div className="yomi-row-copy">
                  <div className="flex items-center justify-between gap-4">
                    <Link
                      to={`/manga/${item.manga.id}`}
                      className="yomi-row-title"
                    >
                      {item.manga.title}
                    </Link>
                    <span className={`yomi-chip ${item.state === "DOWNLOADING" ? "is-live" : ""}`}>
                      {item.state}
                    </span>
                  </div>

                  <p>{item.chapter.name}</p>

                  {/* Progress Bar */}
                  <div className="yomi-progress-line mt-3 w-full">
                    <div
                      className="bg-[rgb(var(--yomi-signature))] h-full rounded-full transition-[width] duration-300"
                      style={{ width: `${item.progress}%` }}
                    />
                  </div>

                  <div className="flex items-center gap-4 text-xs text-slate-500 mt-2">
                    <span>Progress: {Math.round(item.progress)}%</span>
                    {item.tries > 0 && <span>Tries: {item.tries}</span>}
                    {item.position > 0 && <span>Position: #{item.position}</span>}
                  </div>
                </div>

                <button type="button" className="yomi-icon-button shrink-0 aria-disabled:opacity-40" aria-label={"Move up " + item.chapter.name}
                  aria-disabled={isActionPending || target.isDemo || !target.libraryId || !canMoveQueuedDownload(queue, index)}
                  data-tooltip="Move queued download up"
                  onClick={() => {
                    if (isActionPending || target.isDemo || !target.libraryId || !canMoveQueuedDownload(queue, index)) return;
                    priority.mutate({ backend: target, chapterId: Number(item.chapter.id), aheadOf: Number(queue[index - 1].chapter.id) });
                  }}><ArrowUp aria-hidden="true" /></button>
                <button
                  onClick={async () => {
                    if (await confirm({ title: "Remove this download?", detail: `Remove “${item.chapter.name}” from the server queue?`, confirmLabel: "Remove", danger: true })) dequeueChapter({ chapterId: item.chapter.id, backend: target });
                  }}
                  disabled={isActionPending}
                  className="yomi-utility-button danger disabled:opacity-50"
                  aria-label={"Remove " + item.chapter.name + " from queue"} data-tooltip="Remove from Queue"
                >
                  <Trash2 className="h-5 w-5" />
                </button>
              </div>
            );
          })}
        </div>
      )}</section>
    </div>
  );
}

function DownloadsHeader({ savedCount, savedBytes }: { savedCount: number; savedBytes: number }) {
  const { t } = useTranslation();
  return <div className="yomi-workspace-head"><div><span className="yomi-eyebrow">{t("offline_reading_label")}</span><h1 className="yomi-workspace-title"><Download />{t("downloads")}</h1><p className="yomi-workspace-subtitle">{t("saved_reading_hint")}</p></div><span className="yomi-status-chip">{savedCount} saved · {formatBytes(savedBytes)}</span></div>;
}

function SavedDownloads({ chapters, activeDownloads, repairAvailable, onRepair, onCancel, onRetry, onDelete }: {
  chapters: CachedChapter[];
  activeDownloads: ReturnType<typeof useDownloadStore.getState>["activeDownloads"];
  repairAvailable: boolean;
  onRepair: (chapter: CachedChapter) => Promise<void>;
  onCancel: (id: number) => void;
  onRetry: (id: number) => Promise<void>;
  onDelete: (chapter: CachedChapter) => Promise<void>;
}) {
  const { t } = useTranslation();
  const active = Object.entries(activeDownloads);
  return <section className="space-y-3" aria-labelledby="saved-downloads-title">
    <div className="flex items-end justify-between gap-4"><div><span className="yomi-eyebrow">{t("on_device")}</span><h2 id="saved-downloads-title" className="text-lg font-semibold text-slate-100">{t("saved_chapters")}</h2></div><span className="text-sm text-slate-400">{t("offline_count", { count: chapters.length })}</span></div>
    {active.map(([id, progress]) => {
      const label = [progress.mangaTitle, progress.chapterName].filter(Boolean).join(" · ") || "Chapter download";
      return <div key={id} className="yomi-commandbar"><div className="yomi-commandbar-copy"><span className={`status ${progress.status === "error" ? "is-error" : progress.status === "queued" ? "is-idle" : ""}`} /><div><strong>{progress.waitingForNetwork ? "Waiting for an unmetered connection" : progress.status === "queued" ? "Queued" : progress.status === "error" ? progress.repair ? "Repair needs attention" : "Download needs attention" : progress.repair ? "Repairing" : "Saving"} · {label}</strong><span>{progress.total ? `${progress.progress} of ${progress.total} pages` : "Preparing pages"}{progress.attempts ? ` · attempt ${progress.attempts}` : ""}{progress.error ? ` · ${progress.error}` : ""}</span></div></div><div className="flex items-center gap-2">{progress.status === "error" && <button className="yomi-button yomi-button-secondary" onClick={() => void onRetry(Number(id))}>Retry</button>}<button className="yomi-icon-button danger" aria-label={`Cancel download · ${label}`} onClick={() => onCancel(Number(id))}><X /></button></div></div>;
    })}
    {chapters.length === 0 && active.length === 0 ? <div className="yomi-route-empty"><div><ReadingSpirit mood="resting" className="yomi-empty-spirit" /><h2>{t("none_saved_chapters")}</h2><p>{isTauri() || canSaveBrowserChapters() ? t("save_chapters_hint") : t("browser_save_hint")}</p><Link to="/library" className="yomi-button yomi-button-primary mt-5">{t("choose_book")}</Link></div></div> : chapters.length > 0 && <div className="yomi-surface">{chapters.map((chapter) => <div className="yomi-surface-row" key={chapter.cacheKey}><div className="yomi-catalog-icon"><BookOpen /></div><div className="yomi-row-copy"><Link className="yomi-row-title" to={`/manga/${chapter.mangaId}`}>{chapter.mangaTitle}</Link><p>{chapter.name} · {chapter.pageCount} pages · {chapter.totalSizeBytes ? formatBytes(chapter.totalSizeBytes) : "size managed by browser"}</p></div><Link className="yomi-button yomi-button-secondary" to={`/reader/${chapter.id}`}>Read</Link><button type="button" className="yomi-icon-button shrink-0" disabled={!repairAvailable || !!activeDownloads[chapter.id]} aria-label={`Repair download of ${chapter.name}`} data-tooltip={repairAvailable ? "Repair download" : "Reconnect to repair the download"} onClick={() => void onRepair(chapter)}><Wrench aria-hidden="true" /></button><button className="yomi-icon-button danger" aria-label={`Remove offline download ${chapter.name}`} onClick={() => void onDelete(chapter)}><Trash2 /></button></div>)}</div>}
  </section>;
}

function formatBytes(bytes: number) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** index).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}
