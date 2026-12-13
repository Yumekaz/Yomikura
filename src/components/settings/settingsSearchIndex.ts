import { translations, type TranslationKey } from "../../locales/translations";

export const SETTINGS_TAB_TRANSLATIONS = {
  appearance: "appearance", reader: "reader", library: "library", browse: "browse", statistics: "statistics", privacy: "privacy",
  offline: "storage", backup: "backups", connection: "connection", advanced: "advanced", about: "about",
} as const;
export type SettingsSection = keyof typeof SETTINGS_TAB_TRANSLATIONS;
export const SETTINGS_TABS = Object.keys(SETTINGS_TAB_TRANSLATIONS) as SettingsSection[];

type SearchEntry = { section: SettingsSection; id: string; label: string; keywords?: string; translation?: TranslationKey; desktop?: boolean };
export const settingsControls: SearchEntry[] = [
  { section: "appearance", id: "appearance-spirit", label: "Reading spirit", keywords: "companion mascot" },
  { section: "appearance", id: "appearance-palette", label: "Color palette", keywords: "theme ink ember forest sakura moonstone dark light system" },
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
  { section: "backup", id: "backup-schedule", label: "Device backup schedule", keywords: "automatic backups" },
  { section: "connection", id: "connection-test", label: "Test Connection", translation: "test_connection", keywords: "verify reachability server address" },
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

export function findSettings(query: string, translate: (key: TranslationKey) => string, desktop: boolean): SettingResult[] {
  const words = normalize(query).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const matches = (text: string) => {
    const value = normalize(text);
    return words.every((word) => value.includes(word));
  };
  const controls = settingsControls.filter((entry) => desktop || !entry.desktop).flatMap((entry) => {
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
