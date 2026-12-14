import { defaultNavigation, normalizeNavigation, type NavigationPreferences } from "./navigationPreferences";
import { DEFAULT_READER_EXPERIENCE, normalizeReaderExperience, type ReaderExperience } from "./readerExperience";
import { DEFAULT_DOWNLOAD_EXPERIENCE, normalizeDownloadExperience, type DownloadExperience } from "./downloadExperience";
import { DEFAULT_CHAPTER_NOTICES, normalizeChapterNotices, type ChapterNoticePreferences } from "./chapterNoticePreferences";
export type FilterChoice = "any" | "include" | "exclude";
export type LibraryFilterName = "downloaded" | "unread" | "started" | "bookmarked" | "completed";
export type LibraryFilterSet = Record<LibraryFilterName, FilterChoice>;
export const EMPTY_LIBRARY_FILTERS: LibraryFilterSet = { downloaded: "any", unread: "any", started: "any", bookmarked: "any", completed: "any" };
export interface ExperiencePreferences {
  navigation: NavigationPreferences;
  reader: ReaderExperience;
  downloads: DownloadExperience;
  chapterNotices: ChapterNoticePreferences;
  incognito: boolean;
  downloadedOnly: boolean;
  privacyCurtain: boolean;
  pureBlack: boolean;
  chapterDateFormat: "locale" | "iso" | "long";
  duplicateReadLibraries: Record<string, boolean>;
  trackingPolicies: Record<string, { automaticProgress: boolean; manualProgress?:boolean }>;
  searchConcurrency: 1 | 3 | 6;
  bookDisplay: Record<string, { stars?: number; grid?: boolean }>;
  sourceVisibility: Record<string, string[]>;
  sourceCollections: Record<string, { id: number; name: string }>;
  sourcePins: Record<string, string[]>;
  recentSources: Record<string, string[]>;
  hideLibraryEntries: boolean;
  applyContentFilterToInstalled: boolean;
  libraryFilters: Record<string, LibraryFilterSet>;
  perCategoryFilters: boolean;
  hideUnreadBadge: boolean;
  perCategorySort: boolean;
  categorySorts: Record<string, { mode: string; descending: boolean }>;
}
export const DEFAULT_EXPERIENCE: ExperiencePreferences = { navigation: defaultNavigation, reader: DEFAULT_READER_EXPERIENCE, downloads: DEFAULT_DOWNLOAD_EXPERIENCE, chapterNotices: DEFAULT_CHAPTER_NOTICES, incognito: false, downloadedOnly: false, privacyCurtain: false, pureBlack: false, chapterDateFormat: "locale", duplicateReadLibraries: {}, trackingPolicies: {}, searchConcurrency: 6, bookDisplay: {}, sourceVisibility: {}, sourceCollections: {}, sourcePins: {}, recentSources: {}, hideLibraryEntries: false, applyContentFilterToInstalled: false, libraryFilters: {}, perCategoryFilters: false, hideUnreadBadge: false, perCategorySort: false, categorySorts: {} };

export function normalizeLibraryFilters(value?: Partial<LibraryFilterSet>): LibraryFilterSet {
  return Object.fromEntries(Object.keys(EMPTY_LIBRARY_FILTERS).map((key) => {
    const choice = value?.[key as LibraryFilterName];
    return [key, choice === "include" || choice === "exclude" ? choice : "any"];
  })) as LibraryFilterSet;
}
export function nextFilterChoice(value: FilterChoice): FilterChoice {
  return value === "any" ? "include" : value === "include" ? "exclude" : "any";
}
export function normalizeExperience(value: unknown): ExperiencePreferences {
  if (!value || typeof value !== "object") return { ...DEFAULT_EXPERIENCE };
  const input = value as Partial<ExperiencePreferences>;
  const ids = (map: unknown): Record<string, string[]> => !map || typeof map !== "object" ? {} : Object.fromEntries(Object.entries(map).filter(([, list]) => Array.isArray(list)).map(([key, list]) => [key, [...new Set((list as unknown[]).filter((item): item is string => typeof item === "string" && item.length > 0 && item.length < 100))]]));
  return { ...DEFAULT_EXPERIENCE, ...input,
    navigation: normalizeNavigation(input.navigation),
    reader: normalizeReaderExperience(input.reader),
    downloads: normalizeDownloadExperience(input.downloads),
    chapterNotices: normalizeChapterNotices(input.chapterNotices),
    incognito: input.incognito === true, downloadedOnly: input.downloadedOnly === true, privacyCurtain: input.privacyCurtain === true, pureBlack: input.pureBlack === true,
    chapterDateFormat: input.chapterDateFormat === "iso" || input.chapterDateFormat === "long" ? input.chapterDateFormat : "locale",
    duplicateReadLibraries: input.duplicateReadLibraries && typeof input.duplicateReadLibraries === "object" ? Object.fromEntries(Object.entries(input.duplicateReadLibraries).filter(([, value]) => typeof value === "boolean")) : {},
    trackingPolicies: input.trackingPolicies && typeof input.trackingPolicies === "object" ? Object.fromEntries(Object.entries(input.trackingPolicies).filter(([, value]) => value && typeof value === "object").map(([key, value]) => [key, { automaticProgress: value.automaticProgress !== false, manualProgress:value.manualProgress===true }])) : {},
    searchConcurrency: input.searchConcurrency === 1 || input.searchConcurrency === 3 ? input.searchConcurrency : 6,
    bookDisplay: Object.fromEntries(Object.entries(input.bookDisplay ?? {}).filter(([, item]) => item && typeof item === "object")
      .map(([k,item]) => [k, {grid:item.grid === true, stars: Number.isInteger(item.stars) && item.stars! > 0 && item.stars! <= 5 ? item.stars : undefined}])),
    sourceVisibility: ids(input.sourceVisibility),
    sourceCollections: Object.fromEntries(Object.entries(input.sourceCollections ?? {}).filter(([, c]) =>
      c && Number.isSafeInteger(c.id) && c.id >= 0 && typeof c.name === "string")),
    sourcePins: ids(input.sourcePins), recentSources: ids(input.recentSources),
    hideLibraryEntries: input.hideLibraryEntries === true, applyContentFilterToInstalled: input.applyContentFilterToInstalled === true,
    perCategoryFilters: input.perCategoryFilters === true,
    hideUnreadBadge: input.hideUnreadBadge === true,
    perCategorySort: input.perCategorySort === true,
    libraryFilters: input.libraryFilters && typeof input.libraryFilters === "object" ? Object.fromEntries(Object.entries(input.libraryFilters).map(([key, filters]) => [key, normalizeLibraryFilters(filters)])) : {},
    categorySorts: input.categorySorts && typeof input.categorySorts === "object" ? Object.fromEntries(Object.entries(input.categorySorts).filter(([, choice]) => choice && typeof choice.mode === "string").map(([key, choice]) => [key, { mode: choice.mode, descending: choice.descending === true }])) : {},
  };
}
