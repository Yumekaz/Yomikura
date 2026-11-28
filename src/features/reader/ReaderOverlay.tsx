import { ThemedSelect } from "../../components/ui/ThemedSelect";
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ChevronLeft, ChevronRight, Sliders, Settings, Play, Pause, Eye, BookOpen, RefreshCw, Maximize, Minimize, Keyboard } from "lucide-react";
import { FitMode, PageSpread, ReaderMode, type ImageFilters, useSettingsStore } from "../../stores/useSettingsStore";
import { useReaderImageSource } from "./useReaderImageSource";
import { ProgressSyncStatus } from "../../components/ProgressSyncStatus";

function ReaderThumbnail({ url, number }: { url: string; number: number }) {
  const { url: resolvedUrl, failed, ref } = useReaderImageSource(url, true);
  const [failedUrl, setFailedUrl] = useState<string>();
  if (failed || (failedUrl && failedUrl === resolvedUrl)) return <span role="img" aria-label={`Page ${number} preview unavailable`} className="grid h-full w-full place-items-center bg-ink-900 text-xs text-slate-400">{number}</span>;
  return <img ref={ref} src={resolvedUrl || undefined} alt={`Page ${number}`} className="h-full w-full object-cover" loading="lazy" draggable={false} onError={() => setFailedUrl(resolvedUrl)} />;
}

interface ReaderOverlayProps {
  fullscreen?: boolean;
  onToggleFullscreen?: () => void;
  onOpenShortcuts: () => void;
  pageTools?: ReactNode;
  zoomControls?: ReactNode;
  show: boolean;
  mangaId: number | undefined;
  chapterName: string;
  mangaTitle: string;
  currentPage: number;
  totalPages: number;
  readerMode: ReaderMode;
  onModeChange: (mode: ReaderMode) => void;
  fitMode: FitMode;
  onFitModeChange: (mode: FitMode) => void;
  pageSpread: PageSpread;
  onPageSpreadChange: (spread: PageSpread) => void;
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
  pageTools,
  zoomControls,
  show,
  mangaId,
  chapterName,
  mangaTitle,
  currentPage,
  totalPages,
  readerMode,
  onModeChange,
  fitMode,
  onFitModeChange,
  pageSpread,
  onPageSpreadChange,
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
  const [activeSubTab, setActiveSubTab] = useState<"layout" | "filters" | "scroll" | "none">("none");

  const {
    autoScrollSpeed,
    setAutoScrollSpeed,
  } = useSettingsStore();

  if (!show) return null;

  return (
    <div className="fixed inset-0 z-50 pointer-events-none flex flex-col justify-between select-none">
      {/* Top Nav */}
      <div ref={onHeaderRef} className="yomi-reader-top pointer-events-auto flex items-center justify-between px-4 py-3">
        <div className="flex items-center gap-4">
          <Link
            to={mangaId ? `/manga/${mangaId}` : "/library"}
            aria-label="Back to manga details"
            className="rounded-full p-2 text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div className="flex flex-col">
            <span className="text-xs sm:text-xs text-slate-400 line-clamp-1">{mangaTitle}</span>
            <span className="text-xs sm:text-sm font-semibold text-slate-200 line-clamp-1">{chapterName}</span>
          </div>
        </div>
        <div className="flex items-center gap-2"><ProgressSyncStatus />{pageTools}<button type="button" className="yomi-icon-button" aria-label="Reader shortcuts" title="Reader shortcuts" onClick={onOpenShortcuts}><Keyboard aria-hidden="true" /></button>{onToggleFullscreen && <button type="button" className="yomi-icon-button" aria-label={fullscreen ? "Leave fullscreen" : "Enter fullscreen"} onClick={onToggleFullscreen}>{fullscreen ? <Minimize /> : <Maximize />}</button>}</div>
      </div>

      {/* Bottom Nav */}
      <div ref={onFooterRef} className="yomi-reader-bottom pointer-events-auto flex flex-col gap-3 p-4 pb-safe">
        {zoomControls}
        
        {/* Sub-tab panels */}
        {activeSubTab !== "none" && (
          <div className="yomi-reader-panel mb-2 flex max-h-[52vh] flex-col gap-4 overflow-y-auto overscroll-contain p-4 animate-fade-in">
            
            {/* 1. LAYOUT CONTROLS */}
            {activeSubTab === "layout" && (
              <div className="flex flex-col gap-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-300">Reading Direction</span>
                  <div className="flex items-center gap-1 rounded-lg bg-ink-950 p-1">
                    {(["WEBTOON", "LTR", "RTL"] as ReaderMode[]).map((mode) => (
                      <button
                        key={mode}
                        aria-pressed={readerMode === mode}
                        onClick={() => onModeChange(mode)}
                        className={`rounded px-3 py-1.5 text-xs font-semibold transition ${
                          readerMode === mode
                            ? "bg-yomi-jade text-ink-950 shadow-sm"
                            : "text-slate-400 hover:bg-white/5 hover:text-slate-200"
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>

                {readerMode !== "WEBTOON" && (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-300">Page Scaling</span>
                      <div className="flex items-center gap-1 rounded-lg bg-ink-950 p-1">
                        {(["FIT_SCREEN", "FIT_WIDTH", "FIT_HEIGHT"] as FitMode[]).map((mode) => (
                          <button
                            key={mode}
                            aria-pressed={fitMode === mode}
                            onClick={() => onFitModeChange(mode)}
                            className={`rounded px-2.5 py-1 text-xs font-semibold transition ${
                              fitMode === mode
                                ? "bg-yomi-jade text-ink-950 shadow-sm"
                                : "text-slate-400 hover:bg-white/5 hover:text-slate-200"
                            }`}
                          >
                            {mode === "FIT_SCREEN" ? "Screen" : mode === "FIT_WIDTH" ? "Width" : "Height"}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-300">Page Spread</span>
                      <div className="flex items-center gap-1 rounded-lg bg-ink-950 p-1">
                        {(["SINGLE", "DOUBLE", "DOUBLE_COVER"] as PageSpread[]).map((spread) => (
                          <button
                            key={spread}
                            aria-pressed={pageSpread === spread}
                            onClick={() => onPageSpreadChange(spread)}
                            className={`rounded px-2.5 py-1 text-xs font-semibold transition ${
                              pageSpread === spread
                                ? "bg-yomi-jade text-ink-950 shadow-sm"
                                : "text-slate-400 hover:bg-white/5 hover:text-slate-200"
                            }`}
                          >
                            {spread === "SINGLE" ? "Single" : spread === "DOUBLE" ? "Double" : "Spread"}
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                )}

                <div className="yomi-reader-setting-row border-t border-white/5 pt-3">
                  <span className="text-xs font-semibold text-slate-300">Page transition</span>
                  <ThemedSelect
                    aria-label="Page transition"
                    value={pageTransition}
                    onValueChange={(value) => setPageTransition(value as "fade" | "slide" | "none")}
                    className="yomi-select min-w-24"
                  >
                    <option value="none">None</option>
                    <option value="fade">Fade</option>
                    <option value="slide">Slide</option>
                  </ThemedSelect>
                </div>

                <div className="yomi-reader-setting-row">
                  <span className="text-xs font-semibold text-slate-300">Auto-download ahead</span>
                  <ThemedSelect
                    aria-label="Auto-download ahead"
                    value={autoDownloadCount}
                    onValueChange={(value) => setAutoDownloadCount(parseInt(value, 10))}
                    className="yomi-select min-w-24"
                  >
                    <option value={0}>Off</option>
                    <option value={1}>1</option>
                    <option value={3}>3</option>
                    <option value={5}>5</option>
                  </ThemedSelect>
                </div>

                {/* Overrides Toggle */}
                {mangaId !== undefined && (
                  <div className="flex items-center justify-between border-t border-white/5 pt-3">
                    <div className="flex flex-col">
                      <span className="text-xs font-semibold text-slate-300">Remember for this manga</span>
                      <span className="text-xs text-slate-500">Save custom reader configuration overrides</span>
                    </div>
                    <button
                      type="button"
                      onClick={onToggleOverride}
                      aria-label="Remember reader settings for this manga"
                      aria-pressed={hasOverride}
                      className="yomi-reader-remember-switch"
                    >
                      <span aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* 2. IMAGE FILTERS & CROP */}
            {activeSubTab === "filters" && (
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-300">Crop blank borders</span>
                  <button
                    type="button"
                    onClick={() => setCropBorders(!cropBorders)}
                    aria-label="Crop blank borders"
                    aria-describedby="border-crop-description"
                    aria-pressed={cropBorders}
                    className={`relative inline-flex h-5.5 w-10 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                      cropBorders ? "bg-yomi-jade" : "bg-ink-950 border-white/10"
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                        cropBorders ? "translate-x-4.5 bg-ink-950" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>

                <p id="border-crop-description" className="text-xs text-slate-400">Removes detected blank edges. Pages that cannot be checked stay intact.</p>
                {/* Grayscale Slider */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>Grayscale Effect</span>
                    <span>{imageFilters.grayscale}%</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Grayscale effect"
                    min="0"
                    max="100"
                    value={imageFilters.grayscale}
                    onChange={(e) => setImageFilters({ grayscale: parseInt(e.target.value) })}
                    className="w-full h-1 bg-ink-950 rounded-lg appearance-none cursor-pointer accent-yomi-jade"
                  />
                </div>

                {/* Inversion Slider */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>Invert Colors</span>
                    <span>{imageFilters.invert}%</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Invert colors"
                    min="0"
                    max="100"
                    value={imageFilters.invert}
                    onChange={(e) => setImageFilters({ invert: parseInt(e.target.value) })}
                    className="w-full h-1 bg-ink-950 rounded-lg appearance-none cursor-pointer accent-yomi-jade"
                  />
                </div>

                {/* Brightness Slider */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>Brightness Adjust</span>
                    <span>{imageFilters.brightness}%</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Brightness"
                    min="50"
                    max="150"
                    value={imageFilters.brightness}
                    onChange={(e) => setImageFilters({ brightness: parseInt(e.target.value) })}
                    className="w-full h-1 bg-ink-950 rounded-lg appearance-none cursor-pointer accent-yomi-jade"
                  />
                </div>

                {/* Contrast Slider */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>Contrast Adjust</span>
                    <span>{imageFilters.contrast}%</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Contrast"
                    min="50"
                    max="150"
                    value={imageFilters.contrast}
                    onChange={(e) => setImageFilters({ contrast: parseInt(e.target.value) })}
                    className="w-full h-1 bg-ink-950 rounded-lg appearance-none cursor-pointer accent-yomi-jade"
                  />
                </div>
              </div>
            )}

            {/* 3. AUTO-SCROLL CONTROLS */}
            {activeSubTab === "scroll" && (
              <div className="flex flex-col gap-4">
                <div className="flex items-center justify-between">
                  <div className="flex flex-col">
                    <span className="text-xs font-semibold text-slate-300">Auto-Scroll Mode</span>
                    <span className="text-xs text-slate-500">Only active in vertical webtoon mode</span>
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
                        Pause Scroll
                      </>
                    ) : (
                      <>
                        <Play className="h-4 w-4 fill-current" />
                        Start Scroll
                      </>
                    )}
                  </button>
                </div>

                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>Scrolling Speed</span>
                    <span>{autoScrollSpeed}x</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Scrolling speed"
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
          <div className="flex flex-col gap-1 border-b border-white/5 pb-2">
            <div className="flex gap-1.5 overflow-x-auto py-1 scrollbar-none">
              {Array.from({ length: totalPages }).map((_, idx) => {
                const isCurrent = idx === currentPage;
                return (
                  <button
                    key={idx}
                    onClick={() => onJumpToPage(idx)}
                    aria-label={`Go to page ${idx + 1}`}
                    aria-current={isCurrent ? "page" : undefined}
                    className={`relative h-14 w-10 flex-shrink-0 overflow-hidden rounded border transition-[border-color,opacity,transform] duration-150 ${
                      isCurrent
                        ? "border-yomi-jade opacity-100"
                        : "border-white/5 opacity-60 hover:opacity-100"
                    }`}
                  >
                    <ReaderThumbnail url={buildPageUrl(idx)} number={idx + 1} />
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
        <div className="flex items-center justify-between">
          
          {/* Sibling Chapters navigation */}
          {prevChapterId ? <Link to={`/reader/${prevChapterId}`} className="flex items-center gap-1 p-2 text-xs font-semibold text-slate-300 hover:text-white"><ChevronLeft className="h-4 w-4" /> Prev</Link> : <span className="flex items-center gap-1 p-2 text-xs font-semibold text-slate-400" aria-disabled="true"><ChevronLeft className="h-4 w-4" /> Prev</span>}

          {/* Sub-tab Switchers Group */}
          <div className="flex items-center gap-1 rounded-lg bg-ink-900 p-0.5 border border-white/5">
            <button
              onClick={() => setActiveSubTab(activeSubTab === "layout" ? "none" : "layout")}
              className={`rounded-md px-2.5 py-1 text-xs font-bold transition uppercase flex items-center gap-1 ${
                activeSubTab === "layout" ? "bg-yomi-jade text-ink-950 shadow" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <BookOpen className="h-3 w-3" />
              Layout
            </button>
            <button
              onClick={() => setActiveSubTab(activeSubTab === "filters" ? "none" : "filters")}
              className={`rounded-md px-2.5 py-1 text-xs font-bold transition uppercase flex items-center gap-1 ${
                activeSubTab === "filters" ? "bg-yomi-jade text-ink-950 shadow" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Sliders className="h-3 w-3" />
              Filters
            </button>
            <button
              onClick={() => setActiveSubTab(activeSubTab === "scroll" ? "none" : "scroll")}
              className={`rounded-md px-2.5 py-1 text-xs font-bold transition uppercase flex items-center gap-1 ${
                activeSubTab === "scroll" ? "bg-yomi-jade text-ink-950 shadow" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Play className="h-3 w-3" />
              Scroll
            </button>
          </div>

          {nextChapterId ? <Link to={`/reader/${nextChapterId}`} className="flex items-center gap-1 p-2 text-xs font-semibold text-slate-300 hover:text-white">Next <ChevronRight className="h-4 w-4" /></Link> : <span className="flex items-center gap-1 p-2 text-xs font-semibold text-slate-400" aria-disabled="true">Next <ChevronRight className="h-4 w-4" /></span>}
        </div>

        {/* Bottom Status bar */}
        <div className="mt-1 flex items-center justify-between border-t border-white/10 px-1 pt-2 text-xs font-semibold text-slate-400">
          <span>{currentPage + 1} of {totalPages} pages</span>
          <span>{readerMode} Mode</span>
        </div>
      </div>
    </div>
  );
}
