import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { libraryInventoryKey } from "../../api/suwayomi/backendIdentity";
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, HardDrive, Pin, Trash2, Wrench, X } from "lucide-react";
import { LibraryCover } from "../../components/library/LibraryCover";
import { ReadingSpirit } from "../../components/Brand";
import { StorageLocations } from "../../components/settings/StorageLocations";
import { storageSize } from "../../hooks/useStorageLocations";
import { useTranslation } from "../../hooks/useTranslation";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { canSaveBrowserChapters, useDownloadStore } from "../../stores/useDownloadStore";
import type { CachedChapter } from "../../api/suwayomi/offlineCache";
import { resolveBackendUrl } from "../../api/suwayomi/pageUrls";
import "./savedDownloads.css";

export { storageSize as formatBytes };

type Book = { id: number | string; title: string; thumbnailUrl?: string | null };

export function StoragePanel({ savedBytes, onReview }: { savedBytes: number; onReview: () => void }) {
  const { cachedChapters, storageUsage, storageQuota } = useDownloadStore();
  const complete = cachedChapters.every(chapter => chapter.totalSizeBytes > 0);
  return <div className="saved-space">
    <StorageLocations chapters={cachedChapters} />
    <aside className="storage-map">
      <header><h2>Device storage</h2><HardDrive aria-hidden="true" /></header>
      {storageQuota > 0 ? <>
        <p><strong>{storageSize(storageUsage)}</strong> of ~{storageSize(storageQuota)}</p>
        {storageUsage >= storageQuota*.9 && <p role="status">Less than 10% of estimated site storage remains. Review saved copies before downloading more.</p>}
        <progress value={storageUsage} max={storageQuota} aria-label="Estimated site storage used" />
      </> : <p role="status">Storage estimate unavailable</p>}
      <p>Offline chapters in this library <strong>{!savedBytes && !complete ? "Unknown" : (complete ? "" : "At least ") + storageSize(savedBytes)}</strong></p>
      <p>The estimated {isTauri() ? "WebView2" : "browser"} quota includes other site data. Free disk space may differ.</p>
      {cachedChapters.length > 0 && <button type="button" className="yomi-button yomi-button-secondary" onClick={onReview}>Review copies</button>}
    </aside>
  </div>;
}

export function SavedDownloads({ activeOnly, chapters, activeDownloads, repairAvailable, onRepair, onHold, onPin, onCancel, onRetry, onDelete }: {
  activeOnly?: boolean;
  chapters: CachedChapter[];
  activeDownloads: ReturnType<typeof useDownloadStore.getState>["activeDownloads"];
  repairAvailable: boolean;
  onRepair: (chapter: CachedChapter) => Promise<void>;
  onHold: (id:number, resume:boolean) => Promise<void>;
  onPin: (chapter:CachedChapter) => Promise<void>;
  onCancel: (id: number) => void;
  onRetry: (id: number) => Promise<void>;
  onDelete: (chapter: CachedChapter) => Promise<void>;
}) {
  const { t } = useTranslation();
  const active = Object.entries(activeDownloads);

  const { serverBaseUrl, mockMode, activeProfileId } = useSettingsStore();
  const backend = useProgressBackend();
  const library = useQueryClient().getQueryData<{ mangas: { nodes: Book[] } }>(libraryInventoryKey(serverBaseUrl, mockMode, backend?.libraryId, activeProfileId));
  const books = useMemo(() => {
    const groups = new Map<number, CachedChapter[]>();
    for (const chapter of chapters) {
      const group = groups.get(chapter.mangaId);
      if (group) group.push(chapter);
      else groups.set(chapter.mangaId, [chapter]);
    }
    for (const group of groups.values()) group.sort((a, b) => a.chapterNumber - b.chapterNumber || b.sourceOrder - a.sourceOrder);
    return groups;
  }, [chapters]);
  const covers = useMemo(() => new Map(library?.mangas?.nodes?.map(book => [Number(book.id), book])), [library]);
  if (activeOnly && !active.length) return null;
  return <section className="space-y-3 saved-copies">
    <div className="flex items-center justify-between gap-3">
      <h2>{activeOnly ? "Offline saves" : t("saved_chapters")}</h2>
      {!activeOnly && <small>{t("offline_count", { count: chapters.length })}</small>}
    </div>
    {active.map(([id, progress]) => {
      const label = [progress.mangaTitle, progress.chapterName].filter(Boolean).join(" · ") || "Chapter download";
      return <div key={id} className="yomi-commandbar"><div className="yomi-commandbar-copy"><span className={`status ${progress.status === "error" ? "is-error" : progress.status === "queued" ? "is-idle" : ""}`} /><div><strong>{progress.pausing ? "Pausing…" : progress.userPaused ? "Paused on this device" : progress.waitingForNetwork ? "Waiting for an unmetered connection" : progress.status === "queued" ? "Queued" : progress.status === "error" ? progress.repair ? "Repair needs attention" : "Download needs attention" : progress.repair ? "Repairing" : "Saving"} · {label}</strong><span>{progress.total ? `${progress.progress} of ${progress.total} pages` : "Preparing pages"}{progress.attempts ? ` · attempt ${progress.attempts}` : ""}{progress.error ? ` · ${progress.error}` : ""}</span>{progress.total > 0 && <progress value={progress.progress} max={progress.total} aria-label={label} />}</div></div><div className="flex items-center gap-2">{progress.status!=="error" && <button type="button" className="yomi-button yomi-button-secondary"
        disabled={progress.pausing} aria-label={(progress.userPaused?"Resume save · ":"Pause save · ")+label}
        onClick={()=>void onHold(Number(id),!!progress.userPaused)}>{progress.userPaused?"Resume":"Pause"}</button>}
      {progress.status === "error" && <button className="yomi-button yomi-button-secondary" onClick={() => void onRetry(Number(id))}>Retry</button>}<button className="yomi-icon-button danger" aria-label={`Cancel download · ${label}`} onClick={() => onCancel(Number(id))}><X /></button></div></div>;
    })}

    {!activeOnly && !chapters.length && !active.length && <div className="yomi-route-empty"><div>
      <ReadingSpirit mood="resting" className="yomi-empty-spirit" />
      <h2>{t("none_saved_chapters")}</h2>
      <p>{isTauri() || canSaveBrowserChapters() ? t("save_chapters_hint") : t("browser_save_hint")}</p>
      <Link to="/library" className="yomi-button yomi-button-primary mt-5">{t("choose_book")}</Link>
    </div></div>}
    {!activeOnly && Array.from(books, ([id, group]) => {
      const first = group[0];
      const book = covers.get(id);
      const url = book?.title === first.mangaTitle && book.thumbnailUrl;
      return <div className="saved-book" key={JSON.stringify([first.libraryId, first.serverBaseUrl, first.isDemo, id])}>
        <div className="saved-book-head">
          <LibraryCover bookId={id} loading="lazy" src={url ? resolveBackendUrl(serverBaseUrl, url) : undefined} alt="" />
          <Link className="yomi-row-title" to={`/manga/${id}`}>{first.mangaTitle}</Link>
        </div>
        <details open={group.length === 1}>
          <summary>{group.length} {group.length === 1 ? "chapter" : "chapters"} <ChevronDown aria-hidden="true" /></summary>
          {group.map(chapter => <div className="saved-chapter" key={chapter.cacheKey}>
            <div>
              <strong>{chapter.name}</strong>
              <small>{chapter.pinned ? "Pinned · " : ""}{chapter.pageCount} pages · {chapter.totalSizeBytes ? storageSize(chapter.totalSizeBytes) : "Size unknown"}</small>
            </div>
            <button type="button" className="yomi-icon-button" aria-pressed={!!chapter.pinned}
              aria-label={"Keep offline · "+chapter.name} data-tooltip="Protect from automatic cleanup"
              onClick={()=>void onPin(chapter)}><Pin aria-hidden="true" className={chapter.pinned?"fill-current text-yomi-jade":""}/></button>
            <Link to={`/reader/${chapter.id}`}>Read</Link>
            <button type="button" className="yomi-icon-button" disabled={!repairAvailable || !!activeDownloads[chapter.id]}
              aria-label={`Repair download of ${chapter.name}`} data-tooltip={repairAvailable ? "Repair download" : "Reconnect to repair the download"}
              onClick={() => void onRepair(chapter)}><Wrench aria-hidden="true" /></button>
            <button type="button" className="yomi-icon-button danger" aria-label={`Remove offline download ${chapter.name}`}
              onClick={() => void onDelete(chapter)}><Trash2 aria-hidden="true" /></button>
          </div>)}
        </details>
      </div>;
    })}
  </section>;
}
