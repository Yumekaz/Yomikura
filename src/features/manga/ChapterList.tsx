import type { Removal, CopyTarget } from "../downloads/manualRemoval";
import { useChapterGroups } from "./useChapterGroups";
import { ThemedSelect } from "../../components/ui/ThemedSelect";
import { lazy, Suspense, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Bookmark, Check, Download, Grid2X2, List, Loader2, MoreHorizontal, Search, X } from "lucide-react";
import { Link } from "react-router-dom";
import { canSaveBrowserChapters, useDownloadStore } from "../../stores/useDownloadStore";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { useFeedback } from "../../components/ui/FeedbackProvider";
import { formatChapterDate } from "./chapterDate";
import { invalidateChapterState } from "../../api/suwayomi/chapterState";
import { progressBackend } from "../../api/suwayomi/backendIdentity";
import { writeChapterProgress } from "../../api/suwayomi/progressSync";
import { useTranslation } from "../../hooks/useTranslation";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { rangeKey, useRangeSelection } from "../../hooks/useRangeSelection";
import { bookPolicy, countPossibleMissingChapters, selectChapters, type ChapterFilter } from "./chapterPolicy";
import { LibraryToolbarPanel } from "../library/LibraryToolbarPanel";
import { ChapterRowFrame } from "./ChapterRowFrame";
import { chapterProgressLabel, unfinishedBarWidth } from "./chapterProgressLabel";

const Presets = lazy(()=>import("../downloads/DownloadPresets"));
const RemoveCopies = lazy(() => import("../downloads/RemoveCopies"));

export interface Chapter {
  id: string | number;
  name: string;
  chapterNumber: number;
  isRead: boolean;
  isBookmarked: boolean;
  isDownloaded: boolean;
  uploadDate: string | number;
  scanlator?: string | null;
  sourceOrder?: number;
  lastPageRead?: number;
  hasPosition?: boolean;
  pageCount?: number;
}

interface ChapterListProps {
  chapters: Chapter[];
  mangaTitle?: string;
  mangaId?: number;
  offline?: boolean; displayKey?: string; sourceId?: string; onAdd?: () => void;
}

export function ChapterList({ chapters, mangaTitle, mangaId, displayKey, sourceId, onAdd, offline = false }: ChapterListProps) {
  // Locale and display format can change while this list stays mounted.
  const { t } = useTranslation();
  useSettingsStore((state) => state.experience.chapterDateFormat);
  const { notify } = useFeedback();
  const queryClient = useQueryClient();
  const { serverBaseUrl, activeProfileId, mockMode, chapterPolicies, setChapterPolicy, experience, updateExperience } = useSettingsStore();
  const keepsLocalCopy = isTauri() || mockMode;
  const { activeDownloads, cachedChapterIds, downloadChapter, saveChapterToDevice, retryDownload, cancelDownload, cachedChapters = [] } = useDownloadStore();
  const [presets, showPresets] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [query, setQuery] = useState("");
  const [tempLayout, temp] = useState<"list" | "grid">("list");
  const layout = displayKey ? experience.bookDisplay[displayKey]?.grid ? "grid" : "list" : tempLayout;
  const setLayout = (value: "list" | "grid") => displayKey ? updateExperience(current => ({
    bookDisplay: {...current.bookDisplay, [displayKey]: {...current.bookDisplay[displayKey], grid: value === "grid"}}
  })) : temp(value);
  const [prompt, setPrompt] = useState<"new" | "offer" | "closed">("new");
  const [review, setReview] = useState<Removal>();
  const [traits, setTraits] = useState(["any","any","any"]);
  const [unknown, setUnknown] = useState(false);
  const compound = traits.some(t => t !== "any") || unknown;
  const copies = useMemo(() => new Map(cachedChapters.map(c => [c.id,c])), [cachedChapters]);
  const [selecting, setSelecting] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkMoreOpen, setBulkMoreOpen] = useState(false);

  const backend = useProgressBackend();
  const browserDeviceCopies = !keepsLocalCopy && !!backend?.libraryId && canSaveBrowserChapters();
  const storedPolicy = bookPolicy(chapterPolicies, backend ?? undefined, mangaId ?? "");
  const policy = experience.downloadedOnly ? { ...storedPolicy, filter: "downloaded" as const } : storedPolicy;
  const { filter, scanlator, preferred = [] } = policy;
  const headingId = useId();
  const chapterRows = useRef<HTMLDivElement>(null);
  const changePolicy = (patch: Partial<typeof policy>) => { if (patch.filter !== undefined && experience.downloadedOnly) updateExperience({ downloadedOnly: false }); if (backend && mangaId !== undefined) setChapterPolicy(mangaId, { ...storedPolicy, ...patch }, backend); };
  const scanlators = useMemo(() => [...new Set(chapters.map((chapter) => chapter.scanlator).filter((value): value is string => !!value))].sort(), [chapters]);
  // Device-only and retained listings may cover only part of the source list.
  const missingCount = useMemo(() => offline ? 0 : countPossibleMissingChapters(chapters), [chapters, offline]);
  const traitKey = traits.join(",");
  const candidates = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const range = /^(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)$/.exec(normalized);
    return chapters.filter(chapter => {
      if (unknown ? chapter.scanlator?.trim() : scanlator !== "all" && chapter.scanlator !== scanlator) return false;
      const values = [chapter.isRead, chapter.isBookmarked, chapter.isDownloaded || cachedChapterIds.has(Number(chapter.id))];
      if (!traits.every((value,i) => value === "any" || (value === "yes") === values[i])) return false;
      if (range) return chapter.chapterNumber >= Math.min(+range[1], +range[2]) && chapter.chapterNumber <= Math.max(+range[1], +range[2]);
      return !normalized || (chapter.name + " " + chapter.chapterNumber + " " + (chapter.scanlator || "")).toLowerCase().includes(normalized);
    });
  }, [cachedChapterIds, chapters, scanlator, unknown, query, traitKey]);
  const matches = useMemo(() => selectChapters(candidates, {...policy, scanlator:"all"}, cachedChapterIds),
    [candidates, cachedChapterIds, policy.sort, policy.descending, filter]);
  const scope = JSON.stringify([query, filter, scanlator, policy.sort, policy.descending, traitKey, unknown]);
  const { rows: visibleChapters, pager, index } = useChapterGroups(matches, scope, undefined, bulkBusy);
  useLayoutEffect(() => {
    const rows = chapterRows.current;
    if (!rows) return;
    rows.scrollTop = 0;
    const root = rows.closest(".yomi-manga-detail");
    const panel = rows.parentElement;
    if (!root || !panel) return;
    const delta = panel.getBoundingClientRect().top - (root.scrollTop ? root.getBoundingClientRect().top : 0);
    if (delta < -1) {
      if (root.scrollTop) root.scrollTop += delta;
      else window.scrollBy(0, delta);
    }
  }, [scope, layout, index]);
  const counts = useMemo(() => {
    const totals = { all: 0, unread: 0, bookmarked: 0, downloaded: 0 };
    for (const chapter of candidates) {
      totals.all++;
      if (!chapter.isRead) totals.unread++;
      if (chapter.isBookmarked) totals.bookmarked++;
      if (chapter.isDownloaded || cachedChapterIds.has(Number(chapter.id))) totals.downloaded++;
    }
    return totals;
  }, [candidates, cachedChapterIds]);
  const visibleById = useMemo(() => new Map(visibleChapters.map((chapter) => [Number(chapter.id), chapter])), [visibleChapters]);
  const visibleIds = useMemo(() => [...visibleById.keys()], [visibleById]);
  const { selected, visible: visibleSelection, allVisible, toggle, toggleVisible, remove, clear, replaceVisible } = useRangeSelection(visibleIds,
    scope + index);
  const hiddenSelectionCount = selected.size - visibleSelection.length;
  const unsavedSelection = browserDeviceCopies ? visibleSelection.filter((id) => !cachedChapterIds.has(id)) : [];

  const localCopy = (chapter: Chapter) => {
    const copy = copies.get(Number(chapter.id));
    return copy && copy.mangaId === mangaId && copy.mangaTitle === mangaTitle && copy.name === chapter.name &&
      copy.chapterNumber === chapter.chapterNumber && copy.sourceOrder === chapter.sourceOrder &&
      (copy.scanlator ?? "") === (chapter.scanlator ?? "") ? copy : undefined;
  };
  const removable = (chapter: Chapter) => localCopy(chapter) ||
    (!offline && !mockMode && backend?.libraryId && sourceId && sourceId !== "0" && chapter.isDownloaded);
  const startReview = (ids: number[]) => {
    if (!backend || mangaId == null || !mangaTitle) return;
    const targets: CopyTarget[] = [];
    for (const id of ids) {
      const chapter = visibleById.get(id);
      if (!chapter || !removable(chapter)) continue;
      targets.push({...chapter, id, mangaTitle, mangaId, sourceId, device: localCopy(chapter),
        server: !offline && !mockMode && !!backend.libraryId && !!sourceId && sourceId !== "0" && chapter.isDownloaded});
    }
    if (targets.length) setReview({backend, targets, profile: activeProfileId});
  };
  const selectRange = (id: number, mode: "previous" | "next" | "below") => {
    const order = mode !== "below" && policy.descending ? [...visibleIds].reverse() : visibleIds;
    const i = order.indexOf(id);
    const range = mode === "previous" ? order.slice(0,i).filter(key => !visibleById.get(key)?.isRead)
      : mode === "next" ? order.slice(i+1,i+11) : order.slice(i);
    if (!range.length) return notify("No matching chapters in this visible range.", "info");
    setSelecting(true);
    replaceVisible(range);
    notify("Review the selected chapters in this range before applying an action.", "info");
  };
  const clearApplied = (ids: number[]) => {
    remove(ids);
    if (selected.size === ids.filter((id) => selected.has(id)).length) setSelecting(false);
  };

  const updateSelected = async (patch: { isRead?: boolean; isBookmarked?: boolean; lastPageRead?: number }, ids = visibleSelection) => {
    if (bulkBusy || !ids.length) return;
    setBulkBusy(true);
    try {
      const target = progressBackend(serverBaseUrl, mockMode);
      const results = await Promise.allSettled(ids.map(async (id) => {
        const chapter = visibleById.get(id);
        if (!chapter) throw new Error("This chapter is no longer visible.");
        return writeChapterProgress(target, id, patch, { fallback: mangaId !== undefined && mangaTitle ? { chapterId: id, chapterName: chapter.name, chapterNumber: chapter.chapterNumber, mangaId, mangaTitle, pageCount: chapter.pageCount ?? 0, sourceOrder: chapter.sourceOrder } : undefined });
      }));
      const applied = ids.filter((_, index) => results[index].status === "fulfilled");
      const pending = results.filter((result) => result.status === "fulfilled" && !result.value.acknowledged).length;
      clearApplied(applied);
      await invalidateChapterState(queryClient);
      const failed = results.find((result) => result.status === "rejected");
      if (failed) {
        const message = failed.reason instanceof Error ? failed.reason.message : "Chapter update failed.";
        notify(applied.length ? `${applied.length} of ${ids.length} changes saved. ${message}` : message, "error");
      } else {
        notify(pending ? `${ids.length} chapter${ids.length === 1 ? "" : "s"} saved on this device. ${pending} waiting to synchronize.` : `${ids.length} chapter${ids.length === 1 ? "" : "s"} updated.`, pending ? "info" : "success");
      }
    } catch (error) {
      await invalidateChapterState(queryClient);
      notify(error instanceof Error ? error.message : "Chapter update failed.", "error");
    } finally {
      setBulkBusy(false);
    }
  };

  const queueChapters = async (ids: readonly number[], onDevice: boolean, bulk = false) => {
    if (bulkBusy || !ids.length) return;
    if (offline && !mockMode) { notify("Reconnect before downloading new chapters. Your saved chapters are ready to read.", "info"); return; }
    if (bulk) setBulkBusy(true);
    const queued: number[] = [];
    try {
      const target = progressBackend(serverBaseUrl, mockMode);
      const enqueue = onDevice && browserDeviceCopies ? saveChapterToDevice : downloadChapter;
      for (const id of ids) {
        if (useSettingsStore.getState().activeProfileId !== activeProfileId) break;
        await enqueue(id, mangaTitle, target);
        queued.push(id);
        if (onAdd && useSettingsStore.getState().activeProfileId === activeProfileId) setPrompt(p => p === "new" ? "offer" : p);
      }
      if (queued.length && (bulk || !onDevice) && (!onAdd || prompt !== "new")) notify(`${queued.length} ${queued.length === 1 ? "chapter" : "chapters"} added to the ${onDevice ? "device queue" : "Suwayomi download queue"}.`, "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Chapter download could not be started.", "error");
    } finally {
      if (!onDevice && queued.length) void queryClient.invalidateQueries({ queryKey: ["downloads"] });
      if (bulk) { clearApplied(queued); setBulkBusy(false); }
    }
  };

  return (
    <div className="yomi-chapter-panel">
      {presets && backend && mangaId!=null && mangaTitle && <Suspense fallback={<p>Loading chapters…</p>}>
        <Presets key={JSON.stringify([backend,activeProfileId,mangaId,scope])} backend={backend} profile={activeProfileId}
          title={mangaTitle} mangaId={mangaId} sourceId={sourceId} chapters={chapters} matches={matches} policy={policy}
          close={()=>showPresets(false)} offered={()=>{if(onAdd)setPrompt(p=>p==="new"?"offer":p);}}/>
      </Suspense>}
      {review && <Suspense fallback={<p role="status">Opening download choices…</p>}>
        <RemoveCopies review={review} close={ids => { setReview(undefined); if (ids && selecting) clearApplied(ids); }} />
      </Suspense>}
      {prompt === "offer" && onAdd && <div className="fixed inset-x-3 bottom-24 z-40 mx-auto flex max-w-sm items-center gap-3 rounded-2xl border border-white/20 bg-ink-900 p-3 shadow-panel" role="status">
        <span className="mr-auto text-sm"><span>Add to library?</span><small className="block text-slate-400">Download requested</small></span>
        <button className="yomi-text-link" onClick={() => { setPrompt("closed"); onAdd(); }}>Add</button>
        <button aria-label="Dismiss library suggestion" className="yomi-icon-button" onClick={() => setPrompt("closed")}><X /></button>
      </div>}
      <div className="yomi-chapter-controls space-y-3 border-b border-white/10 px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="yomi-chapter-toolbar-heading">
            <h3 id={headingId} className="font-semibold text-slate-100">{t(chapters.length === 1 ? "chapter_list_one" : "chapter_list_many", { count: chapters.length })}</h3>

            {missingCount > 0 && <p className="text-xs text-amber-300">{t(missingCount === 1 ? "chapter_missing_one" : "chapter_missing_many", { count: missingCount })}</p>}
          </div>
          {selecting ? <div className="flex items-center gap-2" role="group" aria-label={t("chapter_selection")}>
            <button type="button" disabled={bulkBusy || !visibleIds.length} className="yomi-button yomi-button-secondary" onClick={toggleVisible}>{t(allVisible ? "chapter_deselect_visible" : "chapter_select_visible")}</button>
            <button type="button" disabled={bulkBusy} className="yomi-button yomi-button-primary" onClick={() => { setSelecting(false); clear(); }}>{t("chapter_selection_done")}</button>
          </div> : <div className="yomi-chapter-toolbar-actions">
            {backend && mangaId!=null && mangaTitle && !offline && !!matches.length && (mockMode || !!backend.libraryId) &&
              <button type="button" aria-label="Download chapters" data-tooltip="" className="yomi-icon-button" onClick={()=>showPresets(true)}><Download aria-hidden="true"/></button>}
            <div className="yomi-chapter-view-switch" role="group" aria-label="Chapter layout">
              <button type="button" aria-label="Chapter list view" aria-pressed={layout === "list"} data-tooltip="" onClick={() => setLayout("list")}><List aria-hidden="true" /></button>
              <button type="button" aria-label="Chapter grid view" aria-pressed={layout === "grid"} data-tooltip="" onClick={() => setLayout("grid")}><Grid2X2 aria-hidden="true" /></button>
            </div>
            {visibleChapters.length > 0 && <button type="button" disabled={bulkBusy} className="yomi-button yomi-button-secondary" onClick={() => setSelecting(true)}>{t("select_chapters")}</button>}
          </div>}
        </div>
        {pager}
        {selecting && <p className="text-xs text-slate-400">{t("chapter_range_hint")}</p>}
        <div className="folio-tabs">
          {(["all", "unread", "bookmarked", "downloaded"] as const).map((key, i) =>
            <button type="button" key={key} disabled={bulkBusy} aria-pressed={filter === key}
              onClick={() => changePolicy({ filter: key })}>
              {t((["all_chapters","unread","chapter_bookmarked","downloaded"] as const)[i])} <small>{counts[key]}</small>
            </button>)}
          <button type="button" aria-label="Chapter search and filters" data-tooltip="" aria-expanded={advanced}
            aria-pressed={advanced || compound || !!query || scanlator !== "all" || !!preferred.length} onClick={() => setAdvanced(!advanced)}>
            <Search aria-hidden="true"/>
          </button>
        </div>
        {!advanced && (query || scanlator !== "all") && <button type="button" className="yomi-text-link text-xs" onClick={() => setAdvanced(true)}>{[query, scanlator !== "all" && scanlator].filter(Boolean).join(" · ")}</button>}
        {advanced && <><div className="yomi-chapter-filter-row">
          <label className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><span className="sr-only">{t("search_chapters")}</span><input className="yomi-field w-full !pl-10" disabled={bulkBusy} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("search_chapters") + "…"} /></label>
          <ThemedSelect disabled={bulkBusy} className="yomi-field" aria-label={t("chapter_filter_status")} value={filter} onValueChange={(value) => changePolicy({ filter: value as ChapterFilter })}><option value="all">{t("all_chapters")}</option><option value="unread">{t("unread")}</option><option value="bookmarked">{t("chapter_bookmarked")}</option><option value="downloaded">{t("downloaded")}</option></ThemedSelect>
          <button type="button" disabled={bulkBusy} className="yomi-button yomi-button-secondary" aria-pressed={policy.descending} onClick={() => changePolicy({ descending: !policy.descending })}>{t(policy.descending ? "chapter_descending" : "chapter_ascending")}</button>
        </div>
        <div className="yomi-chapter-advanced"><ThemedSelect disabled={bulkBusy} className="yomi-field !w-auto" aria-label={t("chapter_reading_order")} value={policy.sort} onValueChange={(value) => changePolicy({ sort: value as typeof policy.sort })}><option value="number">{t("chapter_number")}</option><option value="source">{t("chapter_source_order")}</option><option value="date">{t("publication_date")}</option></ThemedSelect>
          <ThemedSelect disabled={bulkBusy || unknown} className="!w-auto" aria-label={t("chapter_filter_scanlator")} value={scanlator} onValueChange={(value) => changePolicy({ scanlator: value })}><option value="all">{t("all_scanlators")}</option>{scanlators.map((name) => <option key={name} value={name}>{name}</option>)}</ThemedSelect>
        </div>
        <div className="yomi-chapter-advanced pb-2">
          {["Read","Bookmarked","Downloaded"].map((label,i) => <label key={label} className="text-xs text-slate-400">
            {label}<ThemedSelect className="yomi-field" aria-label={label + " condition"} disabled={bulkBusy} value={traits[i]}
              onValueChange={value => setTraits(traits.map((v,n) => n === i ? value : v))}>
              <option value="any">Any</option><option value="yes">Yes</option><option value="no">No</option>
            </ThemedSelect></label>)}
          {chapters.some(c => !c.scanlator?.trim()) && <label className="text-xs"><input type="checkbox" disabled={bulkBusy}
            checked={unknown} onChange={e => setUnknown(e.target.checked)} /> Unknown scanlator only</label>}
        </div>
        {(backend?.isDemo || backend?.libraryId) && (scanlators.length > 1 || preferred.length > 0) && <details className="release-order">
          <summary>Preferred scanlators{preferred.length ? " · " + preferred.join(" → ") : ""}</summary>
          <p>Choose groups in priority order for this book. Reading uses one release per chapter where possible. Other groups fill gaps. The scanlator filter still limits eligible releases.</p>
          <div>
            {[...new Set([...preferred, ...scanlators])].map(name => {
              const index = preferred.indexOf(name);
              return <button key={name} type="button" disabled={bulkBusy || !backend} aria-pressed={index >= 0}
                onClick={() => changePolicy({preferred: index < 0 ? [...preferred, name] : preferred.filter(v => v !== name)})}>
                {index >= 0 && (index + 1) + " · "}{name}
              </button>;
            })}
            {!!preferred.length && <button type="button" disabled={bulkBusy} onClick={() => changePolicy({preferred: []})}>Clear preferences</button>}
          </div>
        </details>}
        </>}
        {compound && <button type="button" disabled={bulkBusy} className="yomi-text-link text-xs" onClick={() => {
          setUnknown(false); setTraits(["any","any","any"]);
        }}>Clear extra filters · {matches.length} matches</button>}
        {selected.size > 0 && <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-ink-950/50 p-3">
          <span role="status" className="mr-2 text-xs font-semibold text-slate-300">{t(hiddenSelectionCount ? "chapter_selected_hidden" : "chapter_selected", { count: visibleSelection.length, hidden: hiddenSelectionCount })}</span>
          <button type="button" disabled={bulkBusy || !visibleSelection.length} className="yomi-button yomi-button-secondary" onClick={() => void updateSelected({ isRead: true })}>{t("mark_read")}</button>
          <button type="button" disabled={bulkBusy || !visibleSelection.length} className="yomi-button yomi-button-secondary" onClick={() => void updateSelected({ isRead: false, lastPageRead: 0 })}>{t("mark_unread")}</button>
          <button type="button" disabled={bulkBusy || !visibleSelection.length} className="yomi-button yomi-button-secondary" onClick={() => void updateSelected({ isBookmarked: true })}><Bookmark aria-hidden="true" />{t("bookmark_chapter")}</button>
          <button type="button" disabled={bulkBusy || !visibleSelection.length} className="yomi-button yomi-button-primary" onClick={() => void queueChapters(visibleSelection, keepsLocalCopy, true)}><Download aria-hidden="true" />{t("chapter_download_action")}</button>
          {visibleSelection.some(id => removable(visibleById.get(id)!)) && <button className="yomi-button yomi-button-secondary" disabled={bulkBusy} onClick={() => startReview(visibleSelection)}>Remove downloads…</button>}
          {visibleSelection.length >= 2 && <button className="yomi-button yomi-button-secondary" disabled={bulkBusy}
            onClick={() => replaceVisible(visibleIds.slice(visibleIds.indexOf(visibleSelection[0]), visibleIds.indexOf(visibleSelection[visibleSelection.length-1])+1))}>Select between</button>}
          {browserDeviceCopies && <LibraryToolbarPanel label={t("more")} open={bulkMoreOpen} onOpenChange={setBulkMoreOpen}
            panelClass="yomi-chapter-selection-more" trigger={<MoreHorizontal aria-hidden="true" />}>
            <div className="yomi-toolbar-actions">
              <button type="button" disabled={bulkBusy || !unsavedSelection.length} onClick={() => {
                setBulkMoreOpen(false);
                void queueChapters(unsavedSelection, true, true);
              }}>{t("save_on_device")}</button>
            </div>
          </LibraryToolbarPanel>}
        </div>}
      </div>

      <div ref={chapterRows} className={layout === "list" ? "yomi-chapter-rows yomi-book-scroll divide-y divide-white/5" : "yomi-chapter-rows yomi-book-scroll"} data-layout={layout} role="region" aria-labelledby={headingId} tabIndex={0}>
        {visibleChapters.map((chapter) => {
          const chapterId = Number(chapter.id);
          const isCached = cachedChapterIds.has(chapterId);
          const download = activeDownloads[chapterId];
          const downloadActive = download?.status === "downloading" || download?.status === "queued";
          const canSaveBrowserCopy = (browserDeviceCopies || keepsLocalCopy && chapter.isDownloaded) && !isCached && !downloadActive;
          const progress = !chapter.isRead && chapterProgressLabel(chapter, t);
          const pageCount = chapter.pageCount ?? 0;
          const page = (chapter.lastPageRead ?? -1) + 1;
          const content = <><span className={`block truncate font-medium ${chapter.isRead ? "text-slate-400" : "text-slate-200"}`}>{chapter.name}</span><span className="yomi-chapter-meta">{chapter.isRead && <span className="yomi-chapter-read"><Check aria-hidden="true" />{t("read_status")}</span>}{progress && <span>{progress}</span>}<span>{formatChapterDate(chapter.uploadDate)}</span>{chapter.scanlator && <><span aria-hidden="true">·</span><span className="truncate">{chapter.scanlator}</span></>}</span>
            {progress && pageCount >= page && page > 0 && <span className="yomi-chapter-progress" aria-hidden="true"><span style={{ width: unfinishedBarWidth(page, pageCount) + "%" }} /></span>}
          </>;
          return (
            <ChapterRowFrame key={chapter.id} name={chapter.name} selected={selected.has(chapterId)} selecting={selecting} read={chapter.isRead} bookmarked={chapter.isBookmarked} busy={bulkBusy}
              onClear={!chapter.isRead && (chapter.hasPosition || (chapter.lastPageRead ?? 0) > 0) ? () => void updateSelected({ isRead: false, lastPageRead: 0 }, [chapterId]) : undefined}
              onRange={mode => selectRange(chapterId, mode)} onRemove={removable(chapter) ? () => startReview([chapterId]) : undefined}
              onSaveToDevice={canSaveBrowserCopy ? () => void queueChapters([chapterId], true) : undefined}
              onRead={() => void updateSelected(chapter.isRead ? { isRead: false, lastPageRead: 0 } : { isRead: true }, [chapterId])} onBookmark={() => void updateSelected({ isBookmarked: !chapter.isBookmarked }, [chapterId])} onSelect={() => { if (!bulkBusy) { setSelecting(true); toggle(chapterId); } }}>
              {selecting && <label className="yomi-chapter-check"><input type="checkbox" disabled={bulkBusy} checked={selected.has(chapterId)} onChange={(event) => toggle(chapterId, (event.nativeEvent as MouseEvent).shiftKey)} onKeyDown={(event) => { if (rangeKey(event)) toggle(chapterId, true); }} aria-label={t("chapter_select_named", { chapter: chapter.name })} /><span aria-hidden="true"><Check /></span></label>}
              {selecting ? <button type="button" disabled={bulkBusy} aria-pressed={selected.has(chapterId)} onClick={(event) => toggle(chapterId, event.shiftKey)} onKeyDown={(event) => { if (rangeKey(event)) toggle(chapterId, true); }} className="yomi-chapter-content" aria-label={t("chapter_toggle_selection", { chapter: chapter.name })}>{content}</button> : <Link to={`/reader/${chapter.id}`} className="yomi-chapter-content">{content}</Link>}
              {!selecting && <div className="flex shrink-0 items-center gap-2">
                {chapter.isBookmarked && <Bookmark className="h-4 w-4 fill-current text-amber-300" aria-label={t("chapter_bookmarked")} />}
                {localCopy(chapter) ? <button type="button" className="yomi-icon-button yomi-chapter-download" data-saved="" data-tooltip={t("chapter_remove_action")}
                  aria-label={t("chapter_remove_download", { chapter: chapter.name })} onClick={() => startReview([chapterId])}><Check aria-hidden="true" /></button>
                : download?.userPaused || download?.pausing ? <Link to="/downloads" className="yomi-text-link">Paused</Link>
                : downloadActive ? <button type="button" className="yomi-icon-button yomi-chapter-download"
                  aria-label={t("chapter_cancel_download", { chapter: chapter.name })} data-tooltip=""
                  onClick={() => cancelDownload(chapterId, backend ?? undefined)}>
                  {download.status === "downloading" ? <Loader2 aria-hidden="true" className="animate-spin" /> : <X aria-hidden="true" />}
                </button>
                : download?.status === "error" ? <button type="button" className="yomi-icon-button yomi-chapter-download danger"
                  aria-label={t("chapter_retry_download", { chapter: chapter.name })} data-tooltip=""
                  onClick={() => offline && !mockMode ? notify(t("chapter_reconnect_download"), "info") : void retryDownload(chapterId, mangaTitle, backend ?? undefined).catch((error) => notify(error.message, "error"))}>
                  <Download aria-hidden="true" />
                </button>
                : removable(chapter) ? <button type="button" className="yomi-icon-button yomi-chapter-download" data-saved=""
                  aria-label={"Remove server download of " + chapter.name} data-tooltip="" onClick={() => startReview([chapterId])}><Check aria-hidden="true" /></button>
                : chapter.isDownloaded && !keepsLocalCopy ? <span className="yomi-icon-button yomi-chapter-download" data-saved=""
                  role="img" aria-label={t("chapter_downloaded_on_server")} data-tooltip=""><Check aria-hidden="true" /></span>
                : <button type="button" disabled={bulkBusy} className="yomi-icon-button yomi-chapter-download"
                  aria-label={t(keepsLocalCopy ? "chapter_save_offline" : "chapter_download_engine", { chapter: chapter.name })}
                  data-tooltip={t("chapter_download_action")} onClick={() => void queueChapters([chapterId], keepsLocalCopy)}>
                  <Download aria-hidden="true" />
                </button>}
              </div>}
            </ChapterRowFrame>
          );
        })}
        {visibleChapters.length === 0 && <div className="yomi-chapter-empty py-12 text-center text-sm text-slate-400">{t(chapters.length ? "chapter_no_filter_matches" : "chapter_list_empty")}</div>}
      </div>
    </div>
  );
}
