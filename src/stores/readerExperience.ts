export const READER_MODE_LABELS = {
  LTR: "Left to right",
  RTL: "Right to left",
  VERTICAL: "Vertical pages",
  WEBTOON: "Long strip",
} as const;
export type ReaderMode = keyof typeof READER_MODE_LABELS;
export const READER_MODES = Object.keys(READER_MODE_LABELS) as ReaderMode[];
export const FIT_MODE_LABELS = {
  FIT_SCREEN: "Screen",
  FIT_WIDTH: "Width",
  FIT_HEIGHT: "Height",
  ORIGINAL_SIZE: "Original Size",
  SMART_FIT: "Smart Fit",
} as const;
export type FitMode = keyof typeof FIT_MODE_LABELS;
export const FIT_MODES = Object.keys(FIT_MODE_LABELS) as FitMode[];
export const scrollsPagedImage = (mode: FitMode) => mode === "FIT_WIDTH" || mode === "ORIGINAL_SIZE" || mode === "SMART_FIT";
export const MAX_STRIP_PAGE_GAP = 48;

export type ChapterSwipe = "read" | "bookmark" | "select" | "off";
export const layoutDefaults = {
  continuous: false, isolateWide: false, swapPages: false, gutter: 8, stripWidth: 896,
};
export type PageLayout = typeof layoutDefaults;

export interface ReaderExperience extends PageLayout {
  autoWebtoon: boolean;
  disableStripZoomOut: boolean | null;
  reverseWideRotation: boolean;
  swipeLeft: ChapterSwipe; swipeRight: ChapterSwipe;
  swipePages: boolean; swipeAcrossChapters: boolean;
  startHidden: boolean; turnSeconds: number; flashEvery: number; flashDuration: number; darkFlash: boolean;
  background: "black" | "paper" | "gray" | "theme";
  showPageNumber: boolean; keepAwake: boolean; autoFullscreen: boolean;
  showReadingMode: boolean; showTapZones: boolean;
  skipRead: boolean; skipFiltered: boolean; skipDuplicates: boolean; pauseBetweenChapters: boolean;
  tapLayout: "horizontal" | "vertical" | "corner" | "oneHand"; invertTapZones: "none" | "horizontal" | "vertical" | "both"; webtoonTapNavigation: boolean;
  sidePadding: number; stripPageGap: number; hideControlsOnScroll: "off" | "low" | "medium" | "high";
  doubleTapZoom: boolean; disableZoomOut: boolean; autoZoomWide: boolean; zoomAnimationMs: number; zoomStart: "automatic" | "left" | "center" | "right";
  widePages: "fit" | "split" | "rotate"; wideWebtoon: "fit" | "split" | "rotate"; panWidePages: boolean; rotation: 0 | 90 | 180 | 270;
  reversePagedHalves: boolean; reverseStripHalves: boolean;
  keyboardScope: "reader" | "focused";
  verticalNavigator: boolean; navigatorLeft: boolean; navigatorHeight: number;
  pageActions: boolean; eInkFlash: boolean;
  exportTitleFolders: boolean;
}
export const DEFAULT_READER_EXPERIENCE: ReaderExperience = {
  ...layoutDefaults, autoWebtoon: false, disableStripZoomOut: null, reverseWideRotation: false,
  swipePages: false, swipeAcrossChapters: true, swipeLeft: "bookmark", swipeRight: "read", startHidden: false, turnSeconds: 10, flashEvery: 1, flashDuration: 90, darkFlash: false,
  background: "black", showPageNumber: false, keepAwake: false, autoFullscreen: false, showReadingMode: true, showTapZones: false,
  skipRead: false, skipFiltered: true, skipDuplicates: false, pauseBetweenChapters: false,
  tapLayout: "horizontal", invertTapZones: "none", webtoonTapNavigation: false, sidePadding: 0, stripPageGap: 0, hideControlsOnScroll: "off", doubleTapZoom: true, disableZoomOut: false, autoZoomWide: false, zoomAnimationMs: 180, zoomStart: "automatic",
  widePages: "fit", wideWebtoon: "fit", panWidePages: true, rotation: 0, verticalNavigator: false, navigatorLeft: false, navigatorHeight: 65, pageActions: true, eInkFlash: false,
  reversePagedHalves: false, reverseStripHalves: false,
  keyboardScope: "reader",
  exportTitleFolders: true,
};
const oneOf = <T>(value: unknown, options: readonly T[], fallback: T): T => options.includes(value as T) ? value as T : fallback;
export function normalizeReaderExperience(value: unknown): ReaderExperience {
  const input = value && typeof value === "object" ? value as Partial<ReaderExperience> : {};
  const booleans = Object.fromEntries(Object.entries(DEFAULT_READER_EXPERIENCE).filter(([, item]) => typeof item === "boolean").map(([key, fallback]) => [key, typeof input[key as keyof ReaderExperience] === "boolean" ? input[key as keyof ReaderExperience] : fallback]));
  const bounded = (value: unknown, fallback: number, min: number, max: number) => typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
  return { ...DEFAULT_READER_EXPERIENCE, ...booleans,
    stripWidth: bounded(input.stripWidth, 896, 0, 2400),
    gutter: bounded(input.gutter, 8, 0, 48),
    disableStripZoomOut: typeof input.disableStripZoomOut === "boolean" ? input.disableStripZoomOut : null,
    swipeLeft: oneOf(input.swipeLeft, ["read", "bookmark", "select", "off"], "bookmark"),
    swipeRight: oneOf(input.swipeRight, ["read", "bookmark", "select", "off"], "read"),
    turnSeconds: bounded(input.turnSeconds, 10, 2, 60),
    flashEvery: bounded(input.flashEvery, 1, 1, 20),
    flashDuration: bounded(input.flashDuration, 90, 50, 200),
    background: oneOf(input.background, ["black", "paper", "gray", "theme"], "black"), tapLayout: oneOf(input.tapLayout, ["horizontal", "vertical", "corner", "oneHand"], "horizontal"),
    invertTapZones: oneOf(input.invertTapZones, ["none", "horizontal", "vertical", "both"], "none"), hideControlsOnScroll: oneOf(input.hideControlsOnScroll, ["off", "low", "medium", "high"], "off"),
    zoomStart: oneOf(input.zoomStart, ["automatic", "left", "center", "right"], "automatic"), widePages: oneOf(input.widePages, ["fit", "split", "rotate"], "fit"), rotation: oneOf(input.rotation, [0, 90, 180, 270], 0),
    wideWebtoon: oneOf(input.wideWebtoon, ["fit", "split", "rotate"], "fit"),
    keyboardScope: oneOf(input.keyboardScope, ["reader", "focused"], "reader"),
    stripPageGap: bounded(input.stripPageGap, 0, 0, MAX_STRIP_PAGE_GAP),
    sidePadding: bounded(input.sidePadding, 0, 0, 25), navigatorHeight: bounded(input.navigatorHeight, 65, 25, 90), zoomAnimationMs: bounded(input.zoomAnimationMs, 180, 0, 500),
  };
}
