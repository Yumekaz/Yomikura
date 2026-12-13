import { subscribeDesktopAuth } from "../../api/suwayomi/desktopAuth";
import { LIBRARY_SESSION_EVENT } from "../../api/suwayomi/librarySession";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { useDownloadStore } from "../../stores/useDownloadStore";
import { createGraphqlClient } from "../../api/graphql/client";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { useChapterGroups } from "../manga/useChapterGroups";
import { useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, Download } from "lucide-react";
import { useTranslation } from "../../hooks/useTranslation";
import type { PolicyChapter } from "../manga/chapterPolicy";

export interface ChapterPickerProps {
  download?: {backend: ProgressBackend; profile:string; mangaId:number; title:string};
  chapters?: readonly (Pick<PolicyChapter, "isDownloaded" | "sourceOrder" | "name" | "chapterNumber" | "scanlator" | "pageCount" | "lastPageRead"> & { id: number })[];
  activeChapterId: number;
  currentPage: number;
  pending: boolean;
  failed: boolean;
  onRetry: () => void;
}

export default function ReaderChapterPicker({ download, chapters, activeChapterId, currentPage, pending, failed, onRetry, onClose }: ChapterPickerProps & { onClose: () => void }) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const activeRow = useRef<HTMLButtonElement>(null);
  const cached = useDownloadStore(state => state.cachedChapterIds);
  const [saving, setSaving] = useState<number>();
  const [message, setMessage] = useState("");
  const request = useRef<AbortController>();
  const [requested,setRequested] = useState<number[]>([]);
  useLayoutEffect(() => {
    const abort = () => request.current?.abort();
    const unsubscribe = useSettingsStore.subscribe((state, prior) => {
      if (state.activeProfileId !== prior.activeProfileId || state.serverBaseUrl !== prior.serverBaseUrl ||
          state.mockMode !== prior.mockMode || state.connectionStatus !== "connected") abort();
    });
    const auth = subscribeDesktopAuth(abort);
    window.addEventListener(LIBRARY_SESSION_EVENT,abort);
    return () => { unsubscribe(); auth(); window.removeEventListener(LIBRARY_SESSION_EVENT,abort); abort(); };
  }, []);
  const device = isTauri();
  const queue = async (chapter: NonNullable<ChapterPickerProps["chapters"]>[number]) => {
    if (!download || request.current) return;
    const {backend,profile,mangaId,title} = download;
    const controller = new AbortController();
    request.current = controller;
    const signal = AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]);
    setSaving(chapter.id);
    setMessage("");
    try {
      const sdk = createGraphqlClient(backend.serverBaseUrl + "/api/graphql", {libraryId:backend.libraryId, signal},"live");
      const {chapter:item} = await sdk.GetRemovalChapter({id:chapter.id});
      if (signal.aborted || !isSelectedLibrary(backend) || profile !== useSettingsStore.getState().activeProfileId ||
          item.id !== chapter.id || item.name !== chapter.name || item.chapterNumber !== chapter.chapterNumber ||
          item.mangaId !== mangaId || item.manga.title !== title || item.sourceOrder !== chapter.sourceOrder ||
          (item.scanlator ?? "") !== (chapter.scanlator ?? "") || (!device && String(item.manga.sourceId) === "0")) throw new Error();
      if (device) {
        if (!useDownloadStore.getState().cachedChapterIds.has(item.id))
          await useDownloadStore.getState().downloadChapter(item.id,title,backend);
      } else if (!item.isDownloaded) {
        const {downloadStatus} = await sdk.GetDownloadStatus();
        signal.throwIfAborted();
        if (!downloadStatus.queue.some(job => job.chapter.id === item.id))
          await sdk.EnqueueChapterDownload({input:{id:item.id}});
      }
      signal.throwIfAborted();
      if (!isSelectedLibrary(backend) || profile !== useSettingsStore.getState().activeProfileId) return;
      setRequested(ids => [...ids, item.id]);
      setMessage(item.name + " · Check Downloads for progress.");
    } catch {
      if (!controller.signal.aborted) setMessage("Download unconfirmed. Check Downloads before retrying.");
    } finally {
      request.current = undefined;
      setSaving(undefined);
    }
  };
  const normalized = query.trim().toLowerCase();
  const matches = chapters?.filter((chapter) => !normalized || `${chapter.name ?? ""} ${chapter.chapterNumber} ${chapter.scanlator ?? ""}`.toLowerCase().includes(normalized));

  const { rows: visible, pager, index } = useChapterGroups(matches ?? [], JSON.stringify([activeChapterId, normalized]), normalized ? undefined : activeChapterId);

  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0;
    if (!normalized && list.current && activeRow.current) list.current.scrollTop = Math.max(0, activeRow.current.offsetTop - 54);
  }, [activeChapterId, chapters, normalized, index]);

  if (!chapters && failed) return <div role="alert" className="space-y-2">
    <p>{t("reader_continuation_failed")}</p><button type="button" className="yomi-text-link" onClick={onRetry}>{t("reader_retry_chapter_list")}</button>
  </div>;
  if (!chapters && pending) return <p role="status">{t("loading_chapters")}</p>;
  if (!chapters?.length) return <p>{t("chapter_list_empty")}</p>;

  return <>
    <input type="search" className="yomi-field w-full" aria-label={t("search_chapters")} placeholder={t("search_chapters")}
      value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
    {pager}
    {message && <p className="text-xs" role="status">{message}</p>}
    {visible.length ? <div className="yomi-reader-chapter-list" ref={list}>
      {visible.map((chapter) => {
        const current = chapter.id === activeChapterId;
        const page = current ? currentPage : chapter.lastPageRead ?? 0;
        const details = [chapter.scanlator, chapter.pageCount && page < chapter.pageCount
          ? page > 0 || current ? t("page_position", { page: page + 1, total: chapter.pageCount }) : t("reader_chapter_page_count", { count: chapter.pageCount })
          : undefined].filter(Boolean).join(" · ");
        const contents = <span><strong>{chapter.name}</strong>{details && <small>{details}</small>}</span>;
        const saved = cached.has(chapter.id);
        return <div className="flex min-w-0 items-center gap-1" key={chapter.id}>{current
          ? <button type="button" className="yomi-reader-chapter-option" key={chapter.id} ref={activeRow} aria-current="true" onClick={onClose}>
            {contents}<small className="yomi-reader-current-chapter">{t("reader_current_chapter")}</small></button>
          : <Link className="yomi-reader-chapter-option" key={chapter.id} to={`/reader/${chapter.id}`}>
            {contents}<ChevronRight aria-hidden="true" /></Link>}
          {saved || chapter.isDownloaded && !device ? <small className="shrink-0 text-xs">{saved ? "On device" : "On server"}</small>
            : requested.includes(chapter.id) ? <small>Requested</small> : download && <button className="yomi-icon-button shrink-0" type="button"
              aria-label={(device ? "Save on device · " : "Download on server · ") + chapter.name}
              disabled={saving !== undefined} onClick={()=>void queue(chapter)}><Download aria-hidden="true"/></button>}
        </div>;
      })}
    </div> : <p role="status">{t("chapter_no_filter_matches")}</p>}
  </>;
}
