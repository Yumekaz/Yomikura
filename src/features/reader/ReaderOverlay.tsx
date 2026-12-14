import { ThemedSelect } from "../../components/ui/ThemedSelect";
import { lazy, Suspense, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, Sliders, Play, Pause, BookOpen, Maximize, Minimize, Keyboard, LayoutPanelTop, X } from "lucide-react";
import { FitMode, PageSpread, ReaderMode, type ImageFilters, useSettingsStore } from "../../stores/useSettingsStore";
import { useReaderImageSource } from "./useReaderImageSource";
import { ProgressSyncStatus } from "../../components/ProgressSyncStatus";
import { StripPageGap } from "../../components/settings/StripPageGap";
import { FIT_MODES, READER_MODES, type ReaderExperience } from "../../stores/readerExperience";
import { useTranslation } from "../../hooks/useTranslation";
import type { ChapterPickerProps } from "./ReaderChapterPicker";
import "./readerChrome.css";

const ReaderImageFilters = lazy(() => import("./ReaderImageFilters"));
const ReaderChapterPicker = lazy(() => import("./ReaderChapterPicker"));
const readerTools = [["chapters", BookOpen], ["layout", LayoutPanelTop], ["filters", Sliders], ["scroll", Play]] as const;
const panelLabels = { chapters: "reader_chapter_picker", layout: "layout", filters: "filters", scroll: "scroll", pages: "reader_page_previews" } as const;
type ReaderPanel = keyof typeof panelLabels;

const modeLabels = { LTR: "mode_ltr", RTL: "mode_rtl", VERTICAL: "mode_vertical", WEBTOON: "mode_strip" } as const;
const fitLabels = { FIT_SCREEN: "scaling_screen", FIT_WIDTH: "scaling_width", FIT_HEIGHT: "scaling_height", ORIGINAL_SIZE: "scaling_original", SMART_FIT: "scaling_smart" } as const;

function ReaderThumbnail({ url, number }: { url: string; number: number }) {
  const { t } = useTranslation();
  const { url: resolvedUrl, failed, ref } = useReaderImageSource(url, true);
  const [failedUrl, setFailedUrl] = useState<string>();
  if (failed || (failedUrl && failedUrl === resolvedUrl)) return <span role="img" aria-label={t("reader_preview_unavailable", { page: number })} className="grid h-full w-full place-items-center bg-ink-900 text-xs text-slate-400">{number}</span>;
  return <img ref={ref} src={resolvedUrl || undefined} alt={t("page_number", { page: number })} className="h-full w-full object-cover" loading="lazy" draggable={false} onError={() => setFailedUrl(resolvedUrl)} />;
}

function LayoutChoices<T extends string>({ label, value, onChange, options }: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly [T, string][];
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2" role="group" aria-label={label}>
      <span className="text-xs font-semibold text-slate-300">{label}</span>
      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-ink-950 p-1">
        {options.map(([option, name]) => (
          <button key={option} type="button" aria-pressed={option === value} onClick={() => onChange(option)}
            className={`rounded px-2.5 py-1 text-xs font-semibold transition ${
              option === value ? "bg-yomi-jade text-ink-950 shadow-sm" : "text-slate-400 hover:bg-white/5 hover:text-slate-200"
            }`}>{name}</button>
        ))}
      </div>
    </div>
  );
}

function ChapterLink({ id, previous, onContinue }: { id?: number; previous?: boolean; onContinue?: () => void }) {
  const { t } = useTranslation();
  const contents = previous ? <ChevronLeft aria-hidden="true" /> : <ChevronRight aria-hidden="true" />;
  const title = t(previous ? "reader_previous_chapter" : "reader_end_next");
  if (id && onContinue) return <button type="button" data-tooltip={title} aria-label={t("reader_next_short")} className="yomi-reader-control" onClick={onContinue}>{contents}</button>;
  return id
    ? <Link to={`/reader/${id}`} data-tooltip={title} aria-label={t(previous ? "reader_previous_short" : "reader_next_short")} className="yomi-reader-control">{contents}</Link>
    : <span className="yomi-reader-control" aria-hidden="true">{contents}</span>;
}

interface ReaderOverlayProps {
  fullscreen?: boolean;
  onToggleFullscreen?: () => void;
  onOpenShortcuts: () => void;
  chapterActions?: ReactNode;
  pageTools?: ReactNode;
  zoomControls?: ReactNode;
  show: boolean;
  mangaId: number | undefined;
  chapterName: string;
  mangaTitle: string;
  chapterPicker: ChapterPickerProps;
  railOnLeft: boolean;
  currentPage: number;
  totalPages: number;
  previewRadius: number;
  readerMode: ReaderMode;
  onModeChange: (mode: ReaderMode) => void;
  fitMode: FitMode;
  onFitModeChange: (mode: FitMode) => void;
  pageSpread: PageSpread;
  onPageSpreadChange: (spread: PageSpread) => void;
  pageLayout: import("../../stores/readerExperience").PageLayout;
  changeLayout: (patch: Partial<import("../../stores/readerExperience").PageLayout>) => void;
  tapLayout: ReaderExperience["tapLayout"];
  onTapLayoutChange: (value: ReaderExperience["tapLayout"]) => void;
  stripPageGap: number;
  onStripPageGapChange: (gap: number) => void;
  imageFilters: ImageFilters;
  onImageFiltersChange: (filters: Partial<ImageFilters>) => void;
  cropBorders: boolean;
  onCropBordersChange: (crop: boolean) => void;
  pageTransition: "fade" | "slide" | "none";
  onPageTransitionChange: (transition: "fade" | "slide" | "none") => void;
  offlineWindow?: number;
  onOfflineWindow?: (count:number)=>void;
  autoDownloadCount: number;
  onAutoDownloadCountChange: (count: number) => void;
  nextChapterId?: number;
  onNext?: () => void;
  prevChapterId?: number;
  hasOverride: boolean;
  onToggleOverride: () => void;
  buildPageUrl: (pageIndex: number) => string;
  onJumpToPage: (pageIndex: number) => void;
  onHeaderRef?: (element: HTMLDivElement | null) => void;
  onFooterRef?: (element: HTMLDivElement | null) => void;
  isAutoScrolling: boolean;
  onToggleAutoScroll: () => void;
}

export function ReaderOverlay({
  fullscreen,
  onToggleFullscreen,
  onOpenShortcuts,
  chapterActions,
  pageTools,
  zoomControls,
  show,
  mangaId,
  chapterName,
  mangaTitle,
  chapterPicker,
  railOnLeft,
  currentPage,
  totalPages,
  previewRadius,
  readerMode,
  onModeChange,
  fitMode,
  onFitModeChange,
  pageSpread,
  onPageSpreadChange,
  pageLayout, changeLayout, tapLayout, onTapLayoutChange, stripPageGap,
  onStripPageGapChange,
  imageFilters,
  onImageFiltersChange: setImageFilters,
  cropBorders,
  onCropBordersChange: setCropBorders,
  pageTransition,
  onPageTransitionChange: setPageTransition,
  offlineWindow, onOfflineWindow, autoDownloadCount,
  onAutoDownloadCountChange: setAutoDownloadCount,
  nextChapterId,
  onNext,
  prevChapterId,
  hasOverride,
  onToggleOverride,
  buildPageUrl,
  onJumpToPage,
  onHeaderRef,
  onFooterRef,
  isAutoScrolling,
  onToggleAutoScroll,
}: ReaderOverlayProps) {
  const { t } = useTranslation();
  const [activeSubTab, setActiveSubTab] = useState<ReaderPanel>();
  const [seekPreview, setSeekPreview] = useState<number | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [hover, setHover] = useState<number>();
  const [thumbnail, setThumbnail] = useState<number>();
  const seeking = useRef(false);
  const peek = show && !activeSubTab ? seekPreview ?? hover : undefined;
  useLayoutEffect(() => {
    setThumbnail(undefined);
    if (peek === undefined) return;
    const timer = window.setTimeout(() => setThumbnail(peek), 140);
    return () => window.clearTimeout(timer);
  }, [peek, chapterName, totalPages]);
  useLayoutEffect(() => { setHover(undefined); }, [show, activeSubTab, chapterName, totalPages]);
  const panelId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const controls = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (controls.current) controls.current.inert = !show;
    if (show && activeSubTab) panel.current?.focus({ preventScroll: true });
    if (!show) { setToolsOpen(false); setActiveSubTab(undefined); seeking.current = false; setSeekPreview(null); }
  }, [show, activeSubTab]);
  const panelTrigger = useRef<HTMLButtonElement | null>(null);
  const togglePanel = (tab: ReaderPanel, trigger: HTMLButtonElement) => {
    if (activeSubTab === tab && panelTrigger.current === trigger) setActiveSubTab(undefined);
    else { panelTrigger.current = trigger; setActiveSubTab(tab); }
  };
  const closePanel = () => {
    setActiveSubTab(undefined);
    panelTrigger.current?.focus({ preventScroll: true });
  };
  const settleSeek = (page?: number) => {
    const wasSeeking = seeking.current;
    seeking.current = false;
    setSeekPreview(null);
    if (wasSeeking && page !== undefined && page !== currentPage) onJumpToPage(page);
  };
  // The seekbar reaches every page. Limit mounted thumbnail buttons for long chapters.
  const firstPreview = totalPages > 80 ? Math.max(1, currentPage - 4) : 0;
  const lastPreview = totalPages > 80 ? Math.min(totalPages - 2, currentPage + 4) : totalPages - 1;
  const pageButtons = Array.from({ length: Math.max(0, lastPreview - firstPreview + 1) }, (_, index) => firstPreview + index);
  if (totalPages > 80) {
    pageButtons.unshift(0);
    pageButtons.push(totalPages - 1);
  }

  const {
    autoScrollSpeed,
    setAutoScrollSpeed, experience: {reader:{turnSeconds}}, updateExperience,
  } = useSettingsStore();

  const strip = readerMode === "WEBTOON";
  const side = readerMode==="LTR" || readerMode==="RTL";
  const flow = side && pageLayout.continuous;
  const layoutToggle = (key:"continuous"|"isolateWide"|"swapPages", label:string) =>
    <label className="yomi-reader-setting-row"><span>{label}</span>
      <input type="checkbox" checked={pageLayout[key]} onChange={e=>changeLayout({[key]:e.target.checked})}/></label>;
  const shownPage = seekPreview ?? currentPage;
  const panelLabel = activeSubTab ? t(panelLabels[activeSubTab]) : "";

  return (
    <div ref={controls} className="yomi-reader-chrome" data-rail-left={railOnLeft || undefined} aria-hidden={show ? undefined : true}
      onKeyDown={(event) => {
        if (!activeSubTab || event.defaultPrevented) return;
        if (event.key === "Escape") { event.stopPropagation(); closePanel(); }
        else if (event.target === panel.current) event.stopPropagation();
      }}>
      <div ref={onHeaderRef} className="yomi-reader-top">
        <div className="yomi-reader-header-row">
        <div className="flex min-w-0 items-center gap-2">
          <Link
            to={mangaId ? `/manga/${mangaId}` : "/library"}
            aria-label={t("back_to_book")}
            className="yomi-reader-control yomi-reader-back"
          >
            <ArrowLeft aria-hidden="true" />
          </Link>
          <button type="button" className="yomi-reader-title" data-tooltip={t("view_chapters")} aria-expanded={activeSubTab === "chapters"}
            aria-controls={activeSubTab === "chapters" ? panelId : undefined} onClick={(event) => togglePanel("chapters", event.currentTarget)}>
            <span><span>{mangaTitle}</span><strong>{chapterName}</strong></span><ChevronDown aria-hidden="true" />
          </button>
        </div>
        <div className="yomi-reader-header-tools">
          <button className="yomi-icon-button folio-tools" type="button" aria-label={t("reader_controls")} aria-expanded={toolsOpen} onClick={() => { setToolsOpen(!toolsOpen); setActiveSubTab(undefined); }}><Sliders aria-hidden="true"/></button>
          {chapterActions}{pageTools}<button type="button" className="yomi-icon-button" aria-label={t("reader_shortcuts")} data-tooltip="" onClick={onOpenShortcuts}><Keyboard aria-hidden="true" /></button>{onToggleFullscreen && <button type="button" className="yomi-icon-button" aria-label={t(fullscreen ? "reader_leave_fullscreen" : "reader_enter_fullscreen")} data-tooltip="" onClick={onToggleFullscreen}>{fullscreen ? <Minimize aria-hidden="true" /> : <Maximize aria-hidden="true" />}</button>}</div>
        </div>
        <ProgressSyncStatus />
      </div>

      <div ref={onFooterRef} className="yomi-reader-bottom yomi-reader-dock">
        <div className="yomi-reader-seek">
          <ChapterLink id={prevChapterId} previous />
          {totalPages > 1 && <div className="folio-slider">
            {peek !== undefined && peek < totalPages && <div aria-hidden="true" className="folio-peek" style={{ left: (readerMode === "RTL" ? 1 - peek / (totalPages - 1) : peek / (totalPages - 1)) * 100 + "%" }}>
              {thumbnail === peek && Math.abs(peek - currentPage) <= previewRadius && <ReaderThumbnail key={peek} url={buildPageUrl(peek)} number={peek + 1} />}
              <span>{t("page_number", { page: peek + 1 })}</span>
            </div>}
          <input type="range"
            onPointerMove={event => {
              if (event.pointerType !== "mouse" || seeking.current) return;
              const rect = event.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left - 7.5) / Math.max(1, rect.width - 15)));
              setHover(Math.round((readerMode === "RTL" ? 1 - ratio : ratio) * (totalPages - 1)));
            }}
            onPointerLeave={() => setHover(undefined)} aria-label={t("reader_position")}
            aria-valuetext={t("page_position", { page: shownPage + 1, total: totalPages })}
            min={0} max={totalPages - 1} value={shownPage} dir={readerMode === "RTL" ? "rtl" : "ltr"}
            style={{ "--reader-progress": `${100 * shownPage / (totalPages - 1)}%`, "--reader-progress-side": readerMode === "RTL" ? "left" : "right" } as CSSProperties}
            onPointerDown={() => { setHover(undefined); seeking.current = true; }}
            onPointerUp={(event) => settleSeek(event.currentTarget.valueAsNumber)}
            onPointerCancel={() => settleSeek()}
            onBlur={() => settleSeek()}
            onChange={(event) => {
              const page = event.currentTarget.valueAsNumber;
              if (seeking.current) setSeekPreview(page);
              else onJumpToPage(page);
            }} /></div>}
          <button type="button" className="yomi-reader-control yomi-reader-page-count" data-reader-page-previews={currentPage + 1} aria-expanded={activeSubTab === "pages"}
            aria-controls={activeSubTab === "pages" ? panelId : undefined} data-tooltip={t("reader_page_previews")}
            onClick={(event) => togglePanel("pages", event.currentTarget)}>
            <span className="sr-only">{t("reader_page_previews")}</span>
            <span className="sr-only">{t("reader_pages_total", { page: shownPage + 1, total: totalPages })}</span>
            <span aria-hidden="true">{shownPage + 1} <span>/ {totalPages}</span></span>
          </button>
          <ChapterLink id={nextChapterId} onContinue={onNext} />
        </div>
        <div className="yomi-reader-rail" data-open={toolsOpen || undefined} role="group" aria-label={t("reader_controls")}>
          {readerTools.map(([tab, Icon]) => <button key={tab} type="button" className="yomi-reader-control" aria-expanded={activeSubTab === tab}
            aria-label={t(panelLabels[tab])} data-tooltip="" aria-controls={activeSubTab === tab ? panelId : undefined}
            onClick={(event) => togglePanel(tab, event.currentTarget)}><Icon aria-hidden="true" /></button>)}
          {zoomControls}
        </div>
        {activeSubTab && (
          <div ref={panel} id={panelId} role="region" tabIndex={-1} aria-label={panelLabel} data-panel={activeSubTab} className="yomi-reader-panel yomi-reader-popover">
            <div className="yomi-reader-panel-heading"><strong>{panelLabel}</strong></div>
            {activeSubTab === "chapters" && <Suspense fallback={<p role="status">{t("loading_chapters")}</p>}><ReaderChapterPicker {...chapterPicker} onClose={closePanel} /></Suspense>}

            {activeSubTab === "layout" && (
              <div className="flex flex-col gap-4">
                <div className="yomi-reader-setting-row">
                  <span className="text-xs font-semibold text-slate-300">{t("reader_mode")}</span>
                  <ThemedSelect aria-label={t("reader_mode")} value={readerMode} onValueChange={(value) => onModeChange(value as ReaderMode)} className="yomi-select">
                    {READER_MODES.map((mode) => <option key={mode} value={mode}>{t(modeLabels[mode])}</option>)}
                  </ThemedSelect>
                </div>

                {readerMode !== "VERTICAL" && <div className="yomi-reader-setting-row">
                  <span>Tap zones</span>
                  <ThemedSelect aria-label="Tap zones" className="yomi-select" value={tapLayout}
                    onValueChange={v=>onTapLayoutChange(v as ReaderExperience["tapLayout"])}>
                    <option value="horizontal">Horizontal</option><option value="vertical">Vertical</option>
                    <option value="corner">L-shaped</option><option value="oneHand">One-handed</option>
                  </ThemedSelect>
                </div>}
                {readerMode === "WEBTOON" && <StripPageGap value={stripPageGap} onChange={onStripPageGapChange} />}

                {strip && <label className="yomi-reader-setting-row"><span>Strip width</span>
                  <ThemedSelect aria-label="Strip width" className="yomi-select" value={pageLayout.stripWidth}
                    onValueChange={width=>changeLayout({stripWidth:Number(width)})}>
                    {[480,640,768,896,1080,1280,1600,0].map(width=><option key={width} value={width}>{width ? width+" px" : "Full width"}</option>)}
                  </ThemedSelect></label>}
                {side && layoutToggle("continuous","Continuous horizontal scrolling")}
                {!strip && !flow && <>
                  <LayoutChoices label={t("reader_scaling")} value={fitMode} onChange={onFitModeChange}
                    options={FIT_MODES.map((mode) => [mode, t(fitLabels[mode])])} />
                  <LayoutChoices label={t("reader_spread")} value={pageSpread} onChange={onPageSpreadChange}
                    options={[["SINGLE", t("spread_single")], ["DOUBLE", t("spread_double")], ["DOUBLE_COVER", t("spread_cover")]]} />
                </>}

                {!strip && !flow && pageSpread !== "SINGLE" && <>
                  {layoutToggle("isolateWide","Show wide pages alone")}
                  {layoutToggle("swapPages","Swap left and right pages")}
                </>}
                {!strip && (flow || pageSpread!=="SINGLE") && <label className="yomi-reader-setting-row">
                  <span>Page gutter · {pageLayout.gutter} px</span>
                  <input type="range" min={0} max={48} aria-label="Page gutter" value={pageLayout.gutter}
                    onChange={e=>changeLayout({gutter:e.target.valueAsNumber})}/>
                </label>}
                {!flow && <div className="yomi-reader-setting-row border-t border-white/5 pt-3">
                  <span className="text-xs font-semibold text-slate-300">{t("reader_transition")}</span>
                  <ThemedSelect
                    aria-label={t("reader_transition")}
                    value={pageTransition}
                    onValueChange={(value) => setPageTransition(value as "fade" | "slide" | "none")}
                    className="yomi-select min-w-24"
                  >
                    <option value="none">{t("transition_none")}</option>
                    <option value="fade">{t("transition_fade")}</option>
                    <option value="slide">{t("transition_slide")}</option>
                  </ThemedSelect>
                </div>}

                <div className="yomi-reader-setting-row">
                  <span className="text-xs font-semibold text-slate-300">{t("reader_auto_download")}</span>
                  <ThemedSelect
                    aria-label={t("reader_auto_download")}
                    value={autoDownloadCount}
                    onValueChange={(value) => setAutoDownloadCount(parseInt(value, 10))}
                    className="yomi-select min-w-24"
                  >
                    <option value={0}>{t("reader_off")}</option>
                    <option value={1}>1</option>
                    <option value={3}>3</option>
                    <option value={5}>5</option>
                  </ThemedSelect>
                </div>

                {onOfflineWindow && <div className="space-y-1">
                  <div className="yomi-reader-setting-row">
                    <span>Keep ahead on this device</span>
                    <ThemedSelect aria-label="Keep ahead on this device" value={offlineWindow ?? 0}
                      onValueChange={v=>onOfflineWindow(Number(v))} className="yomi-select">
                      <option value={0}>Off</option>{[1,3,5].map(n=><option key={n} value={n}>Next {n} unread</option>)}
                    </ThemedSelect>
                  </div>
                  <p className="text-xs text-slate-400">Saves eligible chapters while reading this book. Existing copies stay until you remove them or cleanup applies.</p>
                </div>}
                {/* Overrides Toggle */}
                {mangaId !== undefined && (
                  <div className="flex items-center justify-between border-t border-white/5 pt-3">
                    <div className="flex flex-col">
                      <span className="text-xs font-semibold text-slate-300">{t("reader_remember_visible")}</span>
                      <span className="text-xs text-slate-500">{t("reader_remember_hint")}</span>
                    </div>
                    <button
                      type="button"
                      onClick={onToggleOverride}
                      aria-label={t("reader_remember")}
                      aria-pressed={hasOverride}
                      className="yomi-reader-switch"
                    >
                      <span aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {activeSubTab === "filters" && <Suspense fallback={null}>
              <ReaderImageFilters imageFilters={imageFilters} setImageFilters={setImageFilters}
                cropBorders={cropBorders} setCropBorders={setCropBorders} />
            </Suspense>}

            {/* 3. AUTO-SCROLL CONTROLS */}
            {activeSubTab === "scroll" && (
              <div className="flex flex-col gap-4">
                <div className="flex items-center justify-between">
                  <div className="flex flex-col">
                    <span className="text-xs font-semibold text-slate-300">{strip ? t("reader_auto_scroll") : "Timed page turns"}</span>
                    <span className="text-xs text-slate-500">{strip ? t("reader_auto_scroll_hint") : "Stops at the end of this chapter"}</span>
                  </div>
                  <button
                    onClick={onToggleAutoScroll}
                    className={`flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition ${
                      isAutoScrolling
                        ? "bg-red-500/20 text-red-400 border border-red-500/30"
                        : "bg-yomi-jade text-ink-950"
                    }`}
                  >
                    {isAutoScrolling ? (
                      <>
                        <Pause className="h-4 w-4 fill-current" />
                        {strip ? t("reader_pause_scroll") : "Pause turns"}
                      </>
                    ) : (
                      <>
                        <Play className="h-4 w-4 fill-current" />
                        {strip ? t("reader_start_scroll") : "Start turns"}
                      </>
                    )}
                  </button>
                </div>

                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>{strip ? t("reader_scroll_speed") : "Page interval"}</span>
                    <span>{strip ? autoScrollSpeed + "×" : turnSeconds + " s"}</span>
                  </div>
                  <input
                    type="range"
                    aria-label={strip ? t("reader_scroll_speed") : "Page interval in seconds"} data-pace=""
                    min={strip ? 1 : 2}
                    max={strip ? 10 : 60}
                    step="1"
                    value={strip ? autoScrollSpeed : turnSeconds}
                    onChange={e => {
                      const value = Number(e.currentTarget.value);
                      if (strip) setAutoScrollSpeed(value);
                      else updateExperience(current => ({reader:{...current.reader,turnSeconds:value}}));
                    }}
                    className="w-full h-1 bg-ink-950 rounded-lg appearance-none cursor-pointer accent-yomi-jade"
                  />
                </div>
              </div>
            )}
            {activeSubTab === "pages" && <div className="yomi-reader-thumbnails" role="group" aria-label={t("reader_position")}>
              {pageButtons.map((idx) => {
                const isCurrent = idx === currentPage;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => onJumpToPage(idx)}
                    aria-label={t("reader_go_to_page", { page: idx + 1 })}
                    aria-current={isCurrent ? "page" : undefined}
                    className={`relative h-14 w-10 flex-shrink-0 overflow-hidden rounded border transition-[border-color,opacity] duration-150 ${
                      isCurrent
                        ? "border-yomi-jade opacity-100"
                        : "border-white/5 opacity-60 hover:opacity-100"
                    }`}
                  >
                    {Math.abs(idx - currentPage) <= previewRadius &&
                      <ReaderThumbnail url={buildPageUrl(idx)} number={idx + 1} />}
                    <div className="yomi-reader-thumbnail-index absolute inset-x-0 bottom-0 py-0.2 text-xs font-semibold text-center">
                      {idx + 1}
                    </div>
                  </button>
                );
              })}
            </div>}
            <button type="button" className="yomi-reader-control yomi-reader-panel-close" aria-label={t("close")} onClick={closePanel}><X aria-hidden="true" /></button>
          </div>
        )}
      </div>
    </div>
  );
}
