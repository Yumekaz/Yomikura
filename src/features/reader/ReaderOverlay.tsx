import { ThemedSelect } from "../../components/ui/ThemedSelect";
import { lazy, Suspense, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ChevronLeft, ChevronRight, Sliders, Play, Pause, BookOpen, Maximize, Minimize, Keyboard } from "lucide-react";
import { FitMode, PageSpread, ReaderMode, type ImageFilters, useSettingsStore } from "../../stores/useSettingsStore";
import { useReaderImageSource } from "./useReaderImageSource";
import { ProgressSyncStatus } from "../../components/ProgressSyncStatus";
import { StripPageGap } from "../../components/settings/StripPageGap";
import { FIT_MODES, READER_MODES } from "../../stores/readerExperience";
import { useTranslation } from "../../hooks/useTranslation";

const ReaderImageFilters = lazy(() => import("./ReaderImageFilters"));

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

function ChapterLink({ id, previous }: { id?: number; previous?: boolean }) {
  const { t } = useTranslation();
  const contents = previous
    ? <><ChevronLeft aria-hidden="true" className="h-4 w-4" /> {t("reader_previous_short")}</>
    : <>{t("reader_next_short")} <ChevronRight aria-hidden="true" className="h-4 w-4" /></>;
  const base = "flex items-center gap-1 p-2 text-xs font-semibold";
  return id
    ? <Link to={`/reader/${id}`} title={t(previous ? "reader_previous_chapter" : "reader_end_next")} className={`${base} text-slate-300 hover:text-white`}>{contents}</Link>
    : <span className={`${base} text-slate-400`} aria-disabled="true">{contents}</span>;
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
  currentPage: number;
  totalPages: number;
  previewRadius: number;
  readerMode: ReaderMode;
  onModeChange: (mode: ReaderMode) => void;
  fitMode: FitMode;
  onFitModeChange: (mode: FitMode) => void;
  pageSpread: PageSpread;
  onPageSpreadChange: (spread: PageSpread) => void;
  stripPageGap: number;
  onStripPageGapChange: (gap: number) => void;
  imageFilters: ImageFilters;
  onImageFiltersChange: (filters: Partial<ImageFilters>) => void;
  cropBorders: boolean;
  onCropBordersChange: (crop: boolean) => void;
  pageTransition: "fade" | "slide" | "none";
  onPageTransitionChange: (transition: "fade" | "slide" | "none") => void;
  autoDownloadCount: number;
  onAutoDownloadCountChange: (count: number) => void;
  nextChapterId?: number;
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
  currentPage,
  totalPages,
  previewRadius,
  readerMode,
  onModeChange,
  fitMode,
  onFitModeChange,
  pageSpread,
  onPageSpreadChange,
  stripPageGap,
  onStripPageGapChange,
  imageFilters,
  onImageFiltersChange: setImageFilters,
  cropBorders,
  onCropBordersChange: setCropBorders,
  pageTransition,
  onPageTransitionChange: setPageTransition,
  autoDownloadCount,
  onAutoDownloadCountChange: setAutoDownloadCount,
  nextChapterId,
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
  const [activeSubTab, setActiveSubTab] = useState<"layout" | "filters" | "scroll" | "none">("none");
  const [seekPreview, setSeekPreview] = useState<number | null>(null);
  const seeking = useRef(false);
  const panelId = useId();
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (activeSubTab !== "none") panel.current?.focus({ preventScroll: true });
  }, [activeSubTab]);
  const panelTrigger = useRef<HTMLButtonElement | null>(null);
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
    setAutoScrollSpeed,
  } = useSettingsStore();

  if (!show) return null;

  return (
    <div className="fixed inset-0 z-50 pointer-events-none flex flex-col justify-between select-none">
      {/* Top Nav */}
      <div ref={onHeaderRef} className="yomi-reader-top pointer-events-auto px-4 py-3">
        <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 sm:gap-4">
          <Link
            to={mangaId ? `/manga/${mangaId}` : "/library"}
            aria-label={t("back_to_book")}
            className="shrink-0 rounded-full p-2 text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div className="flex min-w-0 flex-col">
            <span className="text-xs sm:text-xs text-slate-400 line-clamp-1">{mangaTitle}</span>
            <span className="text-xs sm:text-sm font-semibold text-slate-200 line-clamp-1">{chapterName}</span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">{chapterActions}{pageTools}<button type="button" className="yomi-icon-button" aria-label={t("reader_shortcuts")} title={t("reader_shortcuts")} onClick={onOpenShortcuts}><Keyboard aria-hidden="true" /></button>{onToggleFullscreen && <button type="button" className="yomi-icon-button" aria-label={t(fullscreen ? "reader_leave_fullscreen" : "reader_enter_fullscreen")} onClick={onToggleFullscreen}>{fullscreen ? <Minimize aria-hidden="true" /> : <Maximize aria-hidden="true" />}</button>}</div>
        </div>
        <ProgressSyncStatus />
      </div>

      {/* Bottom Nav */}
      <div ref={onFooterRef} className="yomi-reader-bottom yomi-reader-dock pointer-events-auto" onKeyDown={(event) => {
        if (event.key === "Escape" && activeSubTab !== "none") {
          event.stopPropagation();
          setActiveSubTab("none");
          panelTrigger.current?.focus();
        } else if (event.target === panel.current) {
          event.stopPropagation();
        }
      }}>
        
        {/* Sub-tab panels */}
        {activeSubTab !== "none" && (
          <div ref={panel} id={panelId} role="region" tabIndex={-1} aria-label={t(activeSubTab)} className="yomi-reader-panel yomi-reader-popover flex flex-col gap-3 overflow-y-auto overscroll-contain p-3 animate-fade-in">
            
            {/* 1. LAYOUT CONTROLS */}
            {activeSubTab === "layout" && (
              <div className="flex flex-col gap-4">
                <div className="yomi-reader-setting-row">
                  <span className="text-xs font-semibold text-slate-300">{t("reader_mode")}</span>
                  <ThemedSelect aria-label={t("reader_mode")} value={readerMode} onValueChange={(value) => onModeChange(value as ReaderMode)} className="yomi-select">
                    {READER_MODES.map((mode) => <option key={mode} value={mode}>{t(modeLabels[mode])}</option>)}
                  </ThemedSelect>
                </div>

                {readerMode === "WEBTOON" && <StripPageGap value={stripPageGap} onChange={onStripPageGapChange} />}

                {readerMode !== "WEBTOON" && <>
                  <LayoutChoices label={t("reader_scaling")} value={fitMode} onChange={onFitModeChange}
                    options={FIT_MODES.map((mode) => [mode, t(fitLabels[mode])])} />
                  <LayoutChoices label={t("reader_spread")} value={pageSpread} onChange={onPageSpreadChange}
                    options={[["SINGLE", t("spread_single")], ["DOUBLE", t("spread_double")], ["DOUBLE_COVER", t("spread_cover")]]} />
                </>}

                <div className="yomi-reader-setting-row border-t border-white/5 pt-3">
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
                </div>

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
                    <span className="text-xs font-semibold text-slate-300">{t("reader_auto_scroll")}</span>
                    <span className="text-xs text-slate-500">{t("reader_auto_scroll_hint")}</span>
                  </div>
                  <button
                    onClick={() => {
                      if (readerMode !== "WEBTOON") onModeChange("WEBTOON");
                      onToggleAutoScroll();
                    }}
                    className={`flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition ${
                      isAutoScrolling
                        ? "bg-red-500/20 text-red-400 border border-red-500/30"
                        : "bg-yomi-jade text-ink-950"
                    }`}
                  >
                    {isAutoScrolling ? (
                      <>
                        <Pause className="h-4 w-4 fill-current" />
                        {t("reader_pause_scroll")}
                      </>
                    ) : (
                      <>
                        <Play className="h-4 w-4 fill-current" />
                        {t("reader_start_scroll")}
                      </>
                    )}
                  </button>
                </div>

                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>{t("reader_scroll_speed")}</span>
                    <span>{autoScrollSpeed}x</span>
                  </div>
                  <input
                    type="range"
                    aria-label={t("reader_scroll_speed")}
                    min="1"
                    max="10"
                    step="1"
                    value={autoScrollSpeed}
                    onChange={(e) => setAutoScrollSpeed(parseInt(e.target.value))}
                    className="w-full h-1 bg-ink-950 rounded-lg appearance-none cursor-pointer accent-yomi-jade"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* Thumbnail Page Navigator Dock */}
        {totalPages > 0 && (
          <div className="yomi-reader-page-controls">
            <div className="yomi-reader-seek">
              {totalPages > 1 && <input type="range" aria-label={t("reader_position")}
                aria-valuetext={t("page_position", { page: (seekPreview ?? currentPage) + 1, total: totalPages })}
                min={0} max={totalPages - 1} value={seekPreview ?? currentPage}
                dir={readerMode === "RTL" ? "rtl" : "ltr"}
                onPointerDown={() => { seeking.current = true; }}
                onPointerUp={(event) => settleSeek(event.currentTarget.valueAsNumber)}
                onPointerCancel={() => settleSeek()}
                onBlur={() => settleSeek()}
                onChange={(event) => {
                  const page = event.currentTarget.valueAsNumber;
                  if (seeking.current) setSeekPreview(page);
                  else onJumpToPage(page);
                }} />}
              <span>{t("reader_pages_total", { page: (seekPreview ?? currentPage) + 1, total: totalPages })}</span>
            </div>
            <div className="yomi-reader-thumbnails" role="group" aria-label={t("reader_position")}>
              {pageButtons.map((idx) => {
                const isCurrent = idx === currentPage;
                return (
                  <button
                    key={idx}
                    onClick={() => onJumpToPage(idx)}
                    aria-label={t("reader_go_to_page", { page: idx + 1 })}
                    aria-current={isCurrent ? "page" : undefined}
                    className={`relative h-8 w-7 flex-shrink-0 overflow-hidden rounded border transition-[border-color,opacity,transform] duration-150 ${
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
            </div>
          </div>
        )}

        {/* Progress Text & Settings Tabs Row */}
        <div className="yomi-reader-actions">
          <ChapterLink id={prevChapterId} previous />
          <div className="flex items-center gap-1 rounded-lg bg-ink-900 p-0.5 border border-white/5">
            {([
              ["layout", BookOpen],
              ["filters", Sliders],
              ["scroll", Play],
            ] as const).map(([tab, Icon]) => (
              <button type="button" key={tab} aria-expanded={activeSubTab === tab} aria-controls={activeSubTab === tab ? panelId : undefined}
                onClick={(event) => {
                  panelTrigger.current = event.currentTarget;
                  setActiveSubTab(activeSubTab === tab ? "none" : tab);
                }}
                className={`rounded-md px-2.5 py-1 text-xs font-bold transition uppercase flex items-center gap-1 ${
                  activeSubTab === tab ? "bg-yomi-jade text-ink-950 shadow" : "text-slate-400 hover:bg-white/5 hover:text-slate-200"
                }`}>
                <Icon className="h-3 w-3" />
                {t(tab)}
              </button>
            ))}
          </div>
          <ChapterLink id={nextChapterId} />
          {zoomControls}
        </div>
      </div>
    </div>
  );
}
