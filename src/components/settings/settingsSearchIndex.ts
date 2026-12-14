import { validateServerBaseUrl } from "../../config/server";
import { managedProfileId, type useSettingsStore } from "../../stores/useSettingsStore";
import type { ReaderExperience } from "../../stores/readerExperience";
import { translations, type TranslationKey } from "../../locales/translations";

export const SETTINGS_TAB_TRANSLATIONS = {
  appearance: "appearance", reader: "reader", library: "library", browse: "browse", statistics: "statistics", privacy: "privacy",
  offline: "storage", backup: "backups", connection: "connection", advanced: "advanced", about: "about",
} as const;
export type SettingsSection = keyof typeof SETTINGS_TAB_TRANSLATIONS;
export const SETTINGS_TABS = Object.keys(SETTINGS_TAB_TRANSLATIONS) as SettingsSection[];

type Eligibility = { remote: boolean; login: boolean; live: boolean; reader: ReaderExperience };
export function settingEligibility(state: ReturnType<typeof useSettingsStore.getState>, desktop: boolean): Eligibility {
  const url = validateServerBaseUrl(state.serverBaseUrl);
  const remote = !state.mockMode && !!state.activeProfileId && state.activeProfileId !== managedProfileId(state);
  return {remote, login:remote && url.valid && (!desktop || url.normalizedUrl.startsWith("https://")),
    live: !state.mockMode && state.connectionStatus === "connected", reader:state.experience.reader};
}

type Requirement = "remote" | "login" | "live" | "verticalNavigator" | "eInkFlash" | "widePages" | "wideWebtoon";
type SearchEntry = { requires?: Requirement; section: SettingsSection; id: string; label: string; keywords?: string; translation?: TranslationKey; desktop?: boolean };
// The search index and the actual controls share one label for each reader preference.
export const readerLabels = {
  background: "Reader background",
  rotation: "Page rotation",
  showPageNumber: "Show page number",
  keepAwake: "Keep the screen awake",
  autoFullscreen: "Start the reader in fullscreen",
  startHidden: "Start with reader controls hidden",
  showReadingMode: "Briefly show the reading direction",
  showTapZones: "Briefly show navigation zones",
  skipRead: "Skip chapters already read",
  skipFiltered: "Follow this book’s chapter filters",
  skipDuplicates: "Skip duplicate chapter editions",
  pauseBetweenChapters: "Pause between chapters",
  tapLayout: "Navigation zone layout",
  invertTapZones: "Invert navigation zones",
  hideControlsOnScroll: "Hide controls while scrolling",
  zoomAnimationMs: "Zoom animation",
  swipePages: "Swipe to turn horizontal pages",
  swipeAcrossChapters: "Allow page gestures to cross chapters",
  webtoonTapNavigation: "Use navigation zones in vertical reading",
  doubleTapZoom: "Double tap or double click to zoom",
  disableZoomOut: "Keep zoom at least as large as the fitted page",
  verticalNavigator: "Vertical page navigator",
  navigatorLeft: "Place the navigator on the left",
  widePages: "Wide pages in paged reading",
  wideWebtoon: "Wide pages in vertical reading",
  zoomStart: "Wide-page zoom starting point",
  reversePagedHalves: "Reverse split halves in paged reading",
  reverseStripHalves: "Reverse split halves in long strip",
  autoZoomWide: "Zoom wide pages to fill the screen",
  panWidePages: "Allow dragging across wide pages",
  pageActions: "Page actions",
  autoWebtoon: "Detect long strips",
  reverseWideRotation: "Rotate wide pages counterclockwise",
  eInkFlash: "Refresh flash for e-ink displays",
  flashEvery: "Flash interval",
  flashDuration: "Flash duration",
  darkFlash: "Use a black flash",
  swipeLeft: "Swipe left",
  swipeRight: "Swipe right",
} satisfies Partial<Record<keyof ReaderExperience,string>>;
const depends: Partial<Record<keyof typeof readerLabels,Requirement>> = {
  navigatorLeft:"verticalNavigator", reversePagedHalves:"widePages", reverseStripHalves:"wideWebtoon",
  flashEvery:"eInkFlash", flashDuration:"eInkFlash", darkFlash:"eInkFlash",
};

export const settingsControls: SearchEntry[] = [
  { section: "appearance", id: "appearance-spirit", translation:"appearance_spirit", label: "Reading spirit", keywords: "companion mascot" },
  { section: "appearance", id: "appearance-palette", translation:"appearance_palette", label: "Color palette", keywords: "theme ink ember forest sakura moonstone dark light system" },
  { section: "appearance", id: "appearance-cover-atmosphere", label: "Atmosphere from book cover" },
  { section: "appearance", id: "appearance-language", label: "Language", translation: "language", keywords: "locale translation" },
  { section: "appearance", id: "appearance-high-contrast", label: "High contrast mode", translation: "high_contrast" },
  { section: "appearance", id: "appearance-reduce-motion", label: "Reduce motion", keywords: "animation", translation: "reduce_motion" },
  { section: "appearance", id: "appearance-chapter-dates", label: "Chapter date format" },
  { section: "reader", id: "reader-reading-mode", label: "Reading mode", keywords: "webtoon long strip vertical rtl ltr direction" },
  { section: "reader", id: "reader-page-scaling", label: "Page scaling", keywords: "fit size width height original smart" },
  { section: "reader", id: "reader-navigation-zones", label: "Navigation zones", keywords: "tap click" },
  { section: "reader", id: "reader-shortcut-scope", label: "Shortcut scope", keywords: "keyboard reader focus" },
  { section: "reader", id: "reader-page-transitions", label: "Page transitions" },
  { section: "reader", id: "reader-download-ahead", label: "Download ahead" },
  { section: "reader", id: "reader-long-strip-gap", label: "Gap between long-strip pages", keywords: "spacing" },
  { section: "reader", id: "reader-infinite-reading", label: "Infinite chapter reading (webtoon)", translation: "infinite_reading" },
  { section: "reader", id: "reader-auto-delete", label: "Auto-delete read chapters", translation: "auto_delete_read" },
  { section: "library", id: "library-automatic-checks", label: "Library automatic checks", keywords: "library automatic update schedule" },
  { section: "privacy", id: "privacy-incognito", label: "Incognito reading", keywords: "recording history" },
  { section: "privacy", id: "privacy-downloads-only", label: "Downloaded books only" },
  { section: "privacy", id: "privacy-curtain", label: "Hide books when you switch away", keywords: "privacy curtain" },
  { section: "browse", id: "browse-manage-stores", label: "Manage stores", keywords: "extensions repository publisher" },
  { section: "offline", id: "storage-preload-pages", label: "Pages to load ahead", keywords: "prefetch preload" },
  { section: "offline", id: "storage-unmetered-device", label: "Save device copies on unmetered connections only", desktop: true },
  { section: "offline", id: "storage-tall-images", label: "Optimize tall images in device downloads", desktop: true },
  { section: "backup", id: "server-backup-schedule", label: "Automatic backups on Suwayomi", keywords: "server schedule retention", requires: "live" },
  { section: "backup", id: "backup-sections", label: "Choose backup sections", keywords: "custom manual export", requires: "live" },
  { section: "backup", id: "device-recovery-title", label: "Device recovery", keywords: "portable preferences chapters notes" },
  { section: "backup", id: "backup-schedule", label: "Device backup schedule", keywords: "automatic backups" },
  { section: "connection", id: "connection-test", label: "Test Connection", translation: "test_connection", keywords: "verify reachability server address" },
  { section: "appearance", id: "nav-start", label: "Start screen", keywords: "startup launch home history", translation: "nav_start" },
  { section: "appearance", id: "nav-slot-0", label: "Compact navigation", keywords: "tabs bottom destinations reorder mobile history", translation: "nav_compact" },
  { section: "appearance", id: "nav-labels", label: "Always show labels", keywords: "navigation selected icons", translation: "nav_labels" },
  { section: "appearance", id: "nav-right", label: "Sidebar on the right", keywords: "navigation side left rail", translation: "nav_right" },
  { section: "appearance", id: "nav-quick", label: "Show Quick Open in the sidebar", keywords: "search navigation Alt K", translation: "nav_quick" },
  { section: "appearance", id: "appearance-black", label: "Pure black in dark mode", keywords: "oled amoled", translation: "appearance_black" },
  { section: "appearance", id: "appearance-density", label: "Library cover density", keywords: "compact spacious", translation: "appearance_density" },
  { section: "reader", id: "reader-crop-borders", label: "Crop blank borders by default", keywords: "trim margins" },
  { section: "browse", id: "browse-concurrency", label: "Simultaneous source searches", keywords: "parallel search concurrency" },
  { section: "browse", id: "browse-installed-filter", label: "Apply this content filter to installed sources", keywords: "installed mature nsfw" },
  { section: "browse", id: "browse-hide-library", label: "Hide books already in my library", keywords: "discover" },
  { section: "library", id: "library-duplicates", label: "Mark existing duplicate editions read", keywords: "scanlator" },
  { section: "advanced", id: "developer-title", label: "Developer and recovery tools", keywords: "reset setup onboarding settings demo" },
  { section: "reader", id: "reader-concurrent-downloads", label: "Concurrent chapter downloads", keywords: "parallel queue" },
  { section: "advanced", id: "advanced-sync", label: "SyncYomi and KOReader", keywords: "external sync server" },
  { section: "advanced", id: "advanced-opds", label: "OPDS feed", keywords: "catalog", translation: "opds_feed" },
  { section: "advanced", id: "advanced-trackers", label: "Tracker accounts", keywords: "sign in", translation: "tracker_settings" },
  { section: "advanced", id: "advanced-health", label: "Extension health", keywords: "source diagnostics", translation: "extension_health" },
  { section: "advanced", id: "maintenance-title", label: "Maintenance", keywords: "migration duplicates" },
  { section: "about", id: "support-preview", label: "Preview support report", keywords: "troubleshooting diagnostic versions" },
  { section: "connection", id: "library-login-summary", label: "Sign in to a protected library", keywords: "UI login authentication password Basic Simple", requires: "login" },
  { section: "connection", id: "connection-timeout", label: "Connection check timeout", keywords: "seconds network address", requires: "remote" },
  { section: "connection", id: "connection-retry", label: "Retry a failed connection check once", keywords: "network", requires: "remote" },
  { section: "privacy", id: "tracking-auto", label: "Update linked trackers after reading", keywords: "automatic tracking" },
  { section: "privacy", id: "tracking-manual", label: "Update linked trackers when I mark chapters read", keywords: "manual tracking", requires: "live" },
  { section: "privacy", id: "desktop-window-title", label: "Your desktop window", keywords: "hello screen captures lock tray quit", desktop: true },
  ...Object.entries(readerLabels).map(([key,label]):SearchEntry => ({
    section:"reader",id:"read-"+key,label,desktop:key==="autoFullscreen",
    requires:depends[key as keyof typeof readerLabels],
  })),
];

const descriptions: Record<SettingsSection, string> = {
  appearance: "theme accent cover color dark light",
  reader: "reader layout zoom shortcuts keyboard filters rotate crop presets",
  library: "library updates metadata collections category unread",
  statistics: "stats reading time activity progress counts chapters genres",
  privacy: "incognito history hide library tracks privacy",
  browse: "browse discover sources nsfw mature extensions",
  offline: "disk storage cache downloads cleanup saved",
  backup: "backup restore data recovery",
  connection: "suwayomi server profiles URL CORS connection",
  advanced: "local comic import CBZ CBR OPDS tracker maintenance portable diagnostics",
  about: "version license help GitHub support",
};
const sectionResults: Partial<Record<SettingsSection, string>> = {
  privacy: "Reading and privacy", offline: "Offline storage", backup: "Backup and restore",
  connection: "Server profiles", advanced: "Advanced tools", about: "About Yomikura",
};

export const settingsSearchCopy: Record<string, readonly [label: string, results: string, empty: string]> = {
  en: ["Search settings", "Settings search results", "No matching setting."],
  es: ["Buscar ajustes", "Resultados de búsqueda de ajustes", "No hay ajustes que coincidan."],
  fr: ["Rechercher dans les paramètres", "Résultats de recherche", "Aucun paramètre correspondant."],
  de: ["Einstellungen durchsuchen", "Suchergebnisse", "Keine passende Einstellung."],
  ja: ["設定を検索", "設定の検索結果", "一致する設定がありません。"],
  pt: ["Pesquisar configurações", "Resultados da pesquisa", "Nenhuma configuração encontrada."],
  zh: ["搜索设置", "设置搜索结果", "没有匹配的设置。"],
  ru: ["Поиск настроек", "Результаты поиска", "Подходящие настройки не найдены."],
  it: ["Cerca impostazioni", "Risultati della ricerca", "Nessuna impostazione corrispondente."],
  ko: ["설정 검색", "설정 검색 결과", "일치하는 설정이 없습니다."],
};

const normalize = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export type SettingResult = { section: SettingsSection; label: string; id?: string };

export function findSettings(query: string, translate: (key: TranslationKey) => string, desktop: boolean, scope?: Eligibility): SettingResult[] {
  const words = normalize(query).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const matches = (text: string) => {
    const value = normalize(text);
    return words.every((word) => value.includes(word));
  };
  const controls = settingsControls.filter(({desktop:native,requires}) => {
    if (native && !desktop) return false;
    if (!requires) return true;
    if (!scope) return false;
    if (requires === "widePages" || requires === "wideWebtoon") return scope.reader[requires] === "split";
    if (requires === "verticalNavigator" || requires === "eInkFlash") return scope.reader[requires];
    return scope[requires];
  }).flatMap((entry) => {
    const label = entry.translation ? translate(entry.translation) : entry.label;
    return matches(label + " " + entry.label + " " + (entry.keywords ?? "")) ? [{ id: entry.id, label, section: entry.section }] : [];
  });
  const sections = SETTINGS_TABS.flatMap((section) => {
    const key = SETTINGS_TAB_TRANSLATIONS[section];
    const localized = translate(key), english = translations.en[key];
    const label = localized === english ? sectionResults[section] ?? english : localized;
    return matches(label + " " + english + " " + (sectionResults[section] ?? "")) || !controls.length && matches(descriptions[section]) ? [{ section, label }] : [];
  });
  return [...sections, ...controls];
}
