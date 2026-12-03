import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { testServerConnection } from "../api/suwayomi/connection";
import { DEFAULT_SERVER_BASE_URL } from "../config/server";
import { progressBackend, type ProgressBackend } from "../api/suwayomi/backendIdentity";
import { legacyMangaSettings, mangaReaderSettingsKey, mergeMangaSettings } from "./mangaReaderSettings";
import { normalizeChapterPolicy, type ChapterPolicy } from "../features/manga/chapterPolicy";
import { createSettingsStorage } from "./settingsStorage";
import { legacyPalette, paletteFor, type PaletteId } from "../theme/palettes";
import { DEFAULT_EXPERIENCE, normalizeExperience, type ExperiencePreferences } from "./experiencePreferences";
import type { LibrarySort } from "../features/library/libraryPreferences";
import { DEFAULT_READER_KEYBINDS } from "../features/reader/readerKeyboard";
import type { FitMode, ReaderMode } from "./readerExperience";

export type { FitMode, ReaderMode } from "./readerExperience";

/** Tauri v2 sets `window.isTauri`; v1 used `__TAURI__` when withGlobalTauri is enabled. */
export const isTauri = () => {
  if (typeof window === "undefined") return false;
  const w = window as typeof window & {
    isTauri?: boolean;
    __TAURI__?: unknown;
    __TAURI_INTERNALS__?: unknown;
  };
  return !!(w.isTauri || w.__TAURI__ || w.__TAURI_INTERNALS__);
};

const customTauriStorage = createSettingsStorage(isTauri);

export type ConnectionStatus = "disconnected" | "connected" | "error" | "testing";
export type PageSpread = "SINGLE" | "DOUBLE" | "DOUBLE_COVER";
export type ReaderNavigationMode = "edge" | "wide" | "disabled";
export type LibraryViewMode = "grid" | "list";
export type LibrarySortMode = LibrarySort;

export interface ServerProfile {
  id: string;
  name: string;
  url: string;
}

export interface MangaOverride {
  readerMode?: ReaderMode;
  fitMode?: FitMode;
  pageSpread?: PageSpread;
  stripPageGap?: number;
  imageFilters?: Partial<ImageFilters>;
  cropBorders?: boolean;
  pageTransition?: "fade" | "slide" | "none";
  autoDownloadCount?: number;
}

export interface ImageFilters {
  grayscale: number;
  invert: number;
  brightness: number;
  contrast: number;
}

export interface SavedSearch {
  id: string;
  name: string;
  sourceId: string;
  query: string;
  filters: string;
  libraryKey?: string;
}

export interface SettingsProfile {
  id: string;
  name: string;
  readerMode: ReaderMode;
  fitMode: FitMode;
  pageSpread: PageSpread;
}

interface SettingsState {
  experience: ExperiencePreferences;
  updateExperience: (patch: Partial<ExperiencePreferences> | ((current: ExperiencePreferences) => Partial<ExperiencePreferences>)) => void;
  toggleSourcePin: (backendKey: string, sourceId: string) => void;
  recordSourceVisit: (backendKey: string, sourceId: string) => void;
  hasHydrated: boolean;
  serverBaseUrl: string;
  connectionStatus: ConnectionStatus;
  errorMessage: string;
  readerMode: ReaderMode;
  fitMode: FitMode;
  pageSpread: PageSpread;
  profiles: ServerProfile[];
  activeProfileId: string;
  showNsfw: boolean;
  accentColor: "jade" | "mint" | "gold" | "plum" | "coral";
  colorPalette: PaletteId;
  showReadingSpirit: boolean;
  coverDensity: "compact" | "normal" | "spacious";
  themeMode: "dark" | "light" | "system";
  mockMode: boolean;
  serverDataPath: string;
  managedLibraryProfileId: string | null;
  
  // Phase 2 features
  mangaSettingsOverrides: Record<string, MangaOverride>;
  chapterPolicies: Record<string, ChapterPolicy>;
  legacyMangaOverridesBackend: string | null;
  autoScrollSpeed: number;
  imageFilters: ImageFilters;
  cropBorders: boolean;
  pageTransition: "fade" | "slide" | "none";
  autoDownloadCount: number;
  downloadConcurrency: number;
  backupIntervalHours: number;
  lastScheduledBackupAt: number;
  scheduledBackupStatus: "idle" | "running" | "success" | "error";
  scheduledBackupError: string;
  libraryUpdateIntervalHours: number;
  lastLibraryUpdateAt: number;
  scheduledLibraryUpdateStatus: "idle" | "running" | "success" | "error";
  scheduledLibraryUpdateError: string;
  readerNavigationMode: ReaderNavigationMode;
  libraryViewMode: LibraryViewMode;
  librarySortMode: LibrarySortMode;
  librarySortDescending: boolean;
  customKeybinds: Record<string, string[]>;
  savedSearches: SavedSearch[];

  // Phase 3 features
  language: string;
  autoDeleteReadChapters: boolean;
  settingsProfiles: SettingsProfile[];
  highContrastMode: boolean;
  reducedMotion: boolean;
  infiniteChapterReading: boolean;
  coverDynamicTheme: boolean;
  portableMode: boolean;
  portableReturnPath: string | null;
  
  // Actions
  setHasHydrated: (hydrated: boolean) => void;
  setServerBaseUrl: (url: string) => void;
  testConnection: (expectedLibraryId?: string) => Promise<boolean>;
  setReaderMode: (mode: ReaderMode) => void;
  setFitMode: (mode: FitMode) => void;
  setPageSpread: (spread: PageSpread) => void;
  addProfile: (name: string, url: string) => void;
  updateProfile: (id: string, name: string, url: string) => void;
  deleteProfile: (id: string) => void;
  setActiveProfileId: (id: string) => void;
  setShowNsfw: (show: boolean) => void;
  setAccentColor: (color: "jade" | "mint" | "gold" | "plum" | "coral") => void;
  setColorPalette: (palette: PaletteId) => void;
  setShowReadingSpirit: (visible: boolean) => void;
  setCoverDensity: (density: "compact" | "normal" | "spacious") => void;
  setThemeMode: (mode: "dark" | "light" | "system") => void;
  setMockMode: (mock: boolean) => void;
  setServerDataPath: (path: string, storage?: { portableMode: boolean; portableReturnPath: string | null }) => void;
  resetAllSettings: () => void;
  
  // Phase 2 actions
  setMangaOverride: (mangaId: string | number, override: Partial<MangaOverride>, backend?: ProgressBackend) => void;
  setChapterPolicy: (mangaId: string | number, policy: ChapterPolicy, backend: ProgressBackend) => void;
  clearMangaOverride: (mangaId: string | number, backend?: ProgressBackend) => void;
  assignLegacyMangaOverrides: (backend: ProgressBackend) => boolean;
  setAutoScrollSpeed: (speed: number) => void;
  setImageFilters: (filters: Partial<ImageFilters>) => void;
  setCropBorders: (crop: boolean) => void;
  setPageTransition: (transition: "fade" | "slide" | "none") => void;
  setAutoDownloadCount: (count: number) => void;
  setDownloadConcurrency: (count: number) => void;
  setBackupIntervalHours: (hours: number) => void;
  setScheduledBackupResult: (status: "idle" | "running" | "success" | "error", error?: string, savedAt?: number) => void;
  setLibraryUpdateIntervalHours: (hours: number) => void;
  setScheduledLibraryUpdateResult: (status: "idle" | "running" | "success" | "error", error?: string) => void;
  setReaderNavigationMode: (mode: ReaderNavigationMode) => void;
  setLibraryViewMode: (mode: LibraryViewMode) => void;
  setLibrarySortMode: (mode: LibrarySortMode) => void;
  setLibrarySortDescending: (descending: boolean) => void;
  setCustomKeybinds: (keybinds: Record<string, string[]>) => void;
  addSavedSearch: (search: Omit<SavedSearch, "id"> & { libraryKey: string }) => void;
  assignSavedSearch: (id: string, libraryKey: string) => void;
  deleteSavedSearch: (id: string) => void;

  // Phase 3 actions
  setLanguage: (lang: string) => void;
  setAutoDeleteReadChapters: (deleteChapters: boolean) => void;
  setHighContrastMode: (enabled: boolean) => void;
  setReducedMotion: (enabled: boolean) => void;
  setInfiniteChapterReading: (enabled: boolean) => void;
  setCoverDynamicTheme: (enabled: boolean) => void;
  addSettingsProfile: (name: string, profile: Omit<SettingsProfile, "id" | "name">) => void;
  deleteSettingsProfile: (id: string) => void;
  applySettingsProfile: (id: string) => void;
  
  // Derived
  getGraphqlEndpoint: () => string;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set, get) => ({
      experience: { ...DEFAULT_EXPERIENCE },
      updateExperience: (patch) => set((state) => ({ experience: normalizeExperience({ ...state.experience, ...(typeof patch === "function" ? patch(state.experience) : patch) }) })),
      toggleSourcePin: (backendKey, sourceId) => {
        if (!backendKey || !sourceId) return;
        get().updateExperience((current) => {
          const ids = current.sourcePins[backendKey] ?? [];
          return { sourcePins: { ...current.sourcePins, [backendKey]: ids.includes(sourceId) ? ids.filter((id) => id !== sourceId) : [...ids, sourceId] } };
        });
      },
      recordSourceVisit: (backendKey, sourceId) => {
        if (!backendKey || !sourceId) return;
        get().updateExperience((current) => ({ recentSources: { ...current.recentSources, [backendKey]: [sourceId, ...(current.recentSources[backendKey] ?? []).filter((id) => id !== sourceId)].slice(0, 20) } }));
      },
      hasHydrated: false,
      serverBaseUrl: DEFAULT_SERVER_BASE_URL,
      connectionStatus: "disconnected",
      errorMessage: "",
      readerMode: "WEBTOON",
      fitMode: "FIT_SCREEN",
      pageSpread: "SINGLE",
      profiles: [
        { id: "default", name: "Default Server", url: DEFAULT_SERVER_BASE_URL }
      ],
      activeProfileId: "default",
      showNsfw: false,
      accentColor: "jade",
      colorPalette: "ember",
      showReadingSpirit: true,
      coverDensity: "normal",
      themeMode: "dark",
      mockMode: false,
      serverDataPath: "",
      managedLibraryProfileId: null,
      
      // Phase 2 default state
      mangaSettingsOverrides: {},
      chapterPolicies: {},
      legacyMangaOverridesBackend: null,
      autoScrollSpeed: 1,
      imageFilters: { grayscale: 0, invert: 0, brightness: 100, contrast: 100 },
      cropBorders: false,
      pageTransition: "none",
      autoDownloadCount: 0,
      downloadConcurrency: 2,
      backupIntervalHours: 0,
      lastScheduledBackupAt: 0,
      scheduledBackupStatus: "idle",
      scheduledBackupError: "",
      libraryUpdateIntervalHours: 0,
      lastLibraryUpdateAt: 0,
      scheduledLibraryUpdateStatus: "idle",
      scheduledLibraryUpdateError: "",
      readerNavigationMode: "edge",
      libraryViewMode: "grid",
      librarySortMode: "title",
      librarySortDescending: false,
      customKeybinds: DEFAULT_READER_KEYBINDS,
      savedSearches: [],

      // Phase 3 default state
      language: "en",
      autoDeleteReadChapters: false,
      settingsProfiles: [],
      highContrastMode: false,
      reducedMotion: false,
      infiniteChapterReading: true,
      coverDynamicTheme: false,
      portableMode: false,
      portableReturnPath: null,

      setHasHydrated: (hydrated: boolean) => set({ hasHydrated: hydrated }),

      setServerBaseUrl: (url: string) => {
        set((state) => {
          // Keep active profile synced if it changes from settings URL input
          const updatedProfiles = state.profiles.map(p => 
            p.id === state.activeProfileId ? { ...p, url: url.trim() } : p
          );
          return {
            serverBaseUrl: url.trim(),
            profiles: updatedProfiles,
            connectionStatus: "disconnected",
            errorMessage: "",
          };
        });
      },

      testConnection: async (expectedLibraryId) => {
        const { activeProfileId, serverBaseUrl, mockMode: requestedMockMode } = get();
        const stillCurrent = () => get().activeProfileId === activeProfileId && get().serverBaseUrl === serverBaseUrl && get().mockMode === requestedMockMode;
        if (!serverBaseUrl) {
          set({ connectionStatus: "error", errorMessage: "Server URL cannot be empty." });
          return false;
        }

        set({ connectionStatus: "testing", errorMessage: "" });

        try {
          const success = expectedLibraryId
            ? await testServerConnection(serverBaseUrl, expectedLibraryId)
            : await testServerConnection(serverBaseUrl);
          if (!stillCurrent()) return false;
          if (success) {
            set({ connectionStatus: "connected", errorMessage: "", mockMode: false });
            return true;
          }
          set({
            connectionStatus: "error",
            errorMessage: "The server did not respond. Check that Suwayomi is running, then retry.",
          });
          return false;
        } catch (error: any) {
          if (!stillCurrent()) return false;
          set({ connectionStatus: "error", errorMessage: error.message || "Connection failed" });
          return false;
        }
      },

      setReaderMode: (mode: ReaderMode) => set({ readerMode: mode }),
      setFitMode: (mode: FitMode) => set({ fitMode: mode }),
      setPageSpread: (spread: PageSpread) => set({ pageSpread: spread }),

      addProfile: (name: string, url: string) => {
        const newId = Math.random().toString(36).substring(2, 9);
        const newProfile: ServerProfile = { id: newId, name: name.trim(), url: url.trim() };
        set((state) => ({
          profiles: [...state.profiles, newProfile],
          activeProfileId: newId,
          serverBaseUrl: url.trim(),
          connectionStatus: "disconnected",
          errorMessage: "",
        }));
      },

      updateProfile: (id: string, name: string, url: string) => {
        set((state) => {
          const updatedProfiles = state.profiles.map(p => 
            p.id === id ? { ...p, name: name.trim(), url: url.trim() } : p
          );
          const isCurrentActive = state.activeProfileId === id;
          return {
            profiles: updatedProfiles,
            ...(isCurrentActive ? { serverBaseUrl: url.trim() } : {}),
          };
        });
      },

      deleteProfile: (id: string) => {
        const { profiles } = get();
        if (profiles.length <= 1) return;

        set((state) => {
          const updatedProfiles = state.profiles.filter(p => p.id !== id);
          let nextActiveId = state.activeProfileId;
          let nextUrl = state.serverBaseUrl;

          if (state.activeProfileId === id) {
            nextActiveId = updatedProfiles[0].id;
            nextUrl = updatedProfiles[0].url;
          }

          return {
            profiles: updatedProfiles,
            activeProfileId: nextActiveId,
            serverBaseUrl: nextUrl,
            connectionStatus: "disconnected",
            errorMessage: "",
          };
        });
      },

      setActiveProfileId: (id: string) => {
        const { profiles } = get();
        const profile = profiles.find(p => p.id === id);
        if (profile) {
          set({
            activeProfileId: id,
            serverBaseUrl: profile.url,
            connectionStatus: "disconnected",
            errorMessage: "",
          });
        }
      },

      setShowNsfw: (show: boolean) => set({ showNsfw: show }),
      setAccentColor: (color) => set({ accentColor: color, colorPalette: legacyPalette(color) }),
      setColorPalette: (palette) => set({ colorPalette: paletteFor(palette).id }),
      setShowReadingSpirit: (visible) => set({ showReadingSpirit: visible }),
      setCoverDensity: (density) => set({ coverDensity: density }),
      setThemeMode: (mode) => set({ themeMode: mode }),
      setMockMode: (mock: boolean) => set({ mockMode: mock, ...(mock ? { connectionStatus: "disconnected", errorMessage: "" } : {}) }),
      setServerDataPath: (path, storage) => set((state) => ({
        serverDataPath: path.trim(), managedLibraryProfileId: path.trim() ? state.activeProfileId : null,
        ...(storage && { ...storage, connectionStatus: "disconnected", errorMessage: "" }),
      })),
      
      // Phase 2 actions implementation
      setChapterPolicy: (mangaId, policy, backend) => set((state) => ({ chapterPolicies: { ...state.chapterPolicies, [mangaReaderSettingsKey(backend, mangaId)]: normalizeChapterPolicy(policy) } })),
      setMangaOverride: (mangaId, override, backend) => set((state) => {
        const key = mangaReaderSettingsKey(backend ?? progressBackend(state.serverBaseUrl, state.mockMode), mangaId);
        return { mangaSettingsOverrides: { ...state.mangaSettingsOverrides, [key]: mergeMangaSettings(state.mangaSettingsOverrides[key], override) } };
      }),
      clearMangaOverride: (mangaId, backend) => set((state) => {
        const copy = { ...state.mangaSettingsOverrides };
        delete copy[mangaReaderSettingsKey(backend ?? progressBackend(state.serverBaseUrl, state.mockMode), mangaId)];
        return { mangaSettingsOverrides: copy };
      }),
      assignLegacyMangaOverrides: (backend) => {
        let assigned = false;
        set((state) => {
          if (state.legacyMangaOverridesBackend || progressBackend(state.serverBaseUrl, state.mockMode).key !== backend.key) return state;
          const legacy = legacyMangaSettings(state.mangaSettingsOverrides);
          if (!legacy.length) return state;
          const copy = { ...state.mangaSettingsOverrides };
          for (const [id, previous] of legacy) {
            const key = mangaReaderSettingsKey(backend, id);
            copy[key] = mergeMangaSettings(previous, copy[key] ?? {});
          }
          assigned = true;
          return { mangaSettingsOverrides: copy, legacyMangaOverridesBackend: backend.key };
        });
        return assigned;
      },
      setAutoScrollSpeed: (speed) => set({ autoScrollSpeed: speed }),
      setImageFilters: (filters) => set((state) => ({
        imageFilters: { ...state.imageFilters, ...filters }
      })),
      setCropBorders: (crop) => set({ cropBorders: crop }),
      setPageTransition: (transition) => set({ pageTransition: transition }),
      setAutoDownloadCount: (count) => set({ autoDownloadCount: count }),
      setDownloadConcurrency: (count) => set({ downloadConcurrency: Math.min(4, Math.max(1, Math.round(count))) }),
      setBackupIntervalHours: (hours) => set({ backupIntervalHours: Math.max(0, Math.round(hours)) }),
      setScheduledBackupResult: (status, error = "", savedAt) => set({
        scheduledBackupStatus: status,
        scheduledBackupError: error,
        ...(savedAt !== undefined ? { lastScheduledBackupAt: savedAt } : status === "success" ? { lastScheduledBackupAt: Date.now() } : {}),
      }),
      setLibraryUpdateIntervalHours: (hours) => set({ libraryUpdateIntervalHours: Math.max(0, Math.round(hours)) }),
      setScheduledLibraryUpdateResult: (status, error = "") => set({
        scheduledLibraryUpdateStatus: status,
        scheduledLibraryUpdateError: error,
        ...(status === "success" ? { lastLibraryUpdateAt: Date.now() } : {}),
      }),
      setReaderNavigationMode: (mode) => set({ readerNavigationMode: mode }),
      setLibraryViewMode: (mode) => set({ libraryViewMode: mode }),
      setLibrarySortMode: (mode) => set({ librarySortMode: mode }),
      setLibrarySortDescending: (descending) => set({ librarySortDescending: descending }),
      setCustomKeybinds: (keybinds) => set({ customKeybinds: keybinds }),
      addSavedSearch: (search) => {
        const newSearch: SavedSearch = {
          ...search,
          id: Math.random().toString(36).substring(2, 9),
          name: search.name.trim(),
        };
        set((state) => state.savedSearches.some((saved) => saved.libraryKey === search.libraryKey &&
          saved.sourceId === search.sourceId && saved.query === search.query && saved.filters === search.filters)
          ? state : { savedSearches: [...state.savedSearches, newSearch] });
      },
      assignSavedSearch: (id, libraryKey) => set((state) => ({
        savedSearches: state.savedSearches.map((search) => search.id === id && !search.libraryKey ? { ...search, libraryKey } : search),
      })),
      deleteSavedSearch: (id) => set((state) => ({
        savedSearches: state.savedSearches.filter(s => s.id !== id)
      })),

      // Phase 3 actions implementation
      setLanguage: (lang) => set({ language: lang }),
      setAutoDeleteReadChapters: (deleteChapters) => {
        set({ autoDeleteReadChapters: deleteChapters });
        if (!deleteChapters) void import("../api/suwayomi/cleanupStorage").then(({ cancelCleanupJobs }) => cancelCleanupJobs("automatic")).catch(() => undefined);
      },
      setHighContrastMode: (enabled) => set({ highContrastMode: enabled }),
      setReducedMotion: (enabled) => set({ reducedMotion: enabled }),
      setInfiniteChapterReading: (enabled) => set({ infiniteChapterReading: enabled }),
      setCoverDynamicTheme: (enabled) => set({ coverDynamicTheme: enabled }),
      addSettingsProfile: (name, profile) => {
        const newProfile: SettingsProfile = {
          id: Math.random().toString(36).substring(2, 9),
          name: name.trim(),
          ...profile
        };
        set((state) => ({
          settingsProfiles: [...state.settingsProfiles, newProfile]
        }));
      },
      deleteSettingsProfile: (id) => set((state) => ({
        settingsProfiles: state.settingsProfiles.filter(p => p.id !== id)
      })),
      applySettingsProfile: (id) => {
        const profile = get().settingsProfiles.find(p => p.id === id);
        if (profile) {
          set({
            readerMode: profile.readerMode,
            fitMode: profile.fitMode,
            pageSpread: profile.pageSpread
          });
        }
      },
      
      resetAllSettings: () => {
        void import("../api/suwayomi/cleanupStorage").then(({ cancelCleanupJobs }) => cancelCleanupJobs()).catch(() => undefined);
        set({
          experience: { ...DEFAULT_EXPERIENCE },
          serverBaseUrl: DEFAULT_SERVER_BASE_URL,
          connectionStatus: "disconnected",
          errorMessage: "",
          readerMode: "WEBTOON",
          fitMode: "FIT_SCREEN",
          pageSpread: "SINGLE",
          profiles: [
            { id: "default", name: "Default Server", url: DEFAULT_SERVER_BASE_URL }
          ],
          activeProfileId: "default",
          showNsfw: false,
          accentColor: "jade",
          colorPalette: "ember",
          showReadingSpirit: true,
          coverDensity: "normal",
          themeMode: "dark",
          mockMode: false,
          serverDataPath: "",
          managedLibraryProfileId: null,
          mangaSettingsOverrides: {},
          chapterPolicies: {},
          legacyMangaOverridesBackend: null,
          autoScrollSpeed: 1,
          imageFilters: { grayscale: 0, invert: 0, brightness: 100, contrast: 100 },
          cropBorders: false,
          pageTransition: "none",
          autoDownloadCount: 0,
          downloadConcurrency: 2,
          backupIntervalHours: 0,
          lastScheduledBackupAt: 0,
          scheduledBackupStatus: "idle",
          scheduledBackupError: "",
          libraryUpdateIntervalHours: 0,
          lastLibraryUpdateAt: 0,
          scheduledLibraryUpdateStatus: "idle",
          scheduledLibraryUpdateError: "",
          readerNavigationMode: "edge",
          libraryViewMode: "grid",
          librarySortMode: "title",
          librarySortDescending: false,
          customKeybinds: DEFAULT_READER_KEYBINDS,
          savedSearches: [],
          language: "en",
          autoDeleteReadChapters: false,
          settingsProfiles: [],
          highContrastMode: false,
          reducedMotion: false,
          infiniteChapterReading: true,
          coverDynamicTheme: false,
          portableMode: false,
          portableReturnPath: null,
        });

      },

      getGraphqlEndpoint: () => {
        const url = get().serverBaseUrl.replace(/\/$/, "");
        return url ? `${url}/api/graphql` : "";
      },
    }),
    {
      name: "yomikura-settings",
      storage: createJSONStorage(() => customTauriStorage),
      partialize: (state) => ({ 
        experience: state.experience,
        serverBaseUrl: state.serverBaseUrl,
        connectionStatus: state.connectionStatus === "testing" ? "disconnected" : state.connectionStatus,
        errorMessage: state.errorMessage,
        readerMode: state.readerMode,
        fitMode: state.fitMode,
        pageSpread: state.pageSpread,
        profiles: state.profiles,
        activeProfileId: state.activeProfileId,
        showNsfw: state.showNsfw,
        accentColor: state.accentColor,
        colorPalette: state.colorPalette,
        showReadingSpirit: state.showReadingSpirit,
        coverDensity: state.coverDensity,
        themeMode: state.themeMode,
        mockMode: state.mockMode,
        serverDataPath: state.serverDataPath,
        managedLibraryProfileId: state.managedLibraryProfileId,
        mangaSettingsOverrides: state.mangaSettingsOverrides,
        chapterPolicies: state.chapterPolicies,
        legacyMangaOverridesBackend: state.legacyMangaOverridesBackend,
        autoScrollSpeed: state.autoScrollSpeed,
        imageFilters: state.imageFilters,
        cropBorders: state.cropBorders,
        pageTransition: state.pageTransition,
        autoDownloadCount: state.autoDownloadCount,
        downloadConcurrency: state.downloadConcurrency,
        backupIntervalHours: state.backupIntervalHours,
        lastScheduledBackupAt: state.lastScheduledBackupAt,
        scheduledBackupStatus: state.scheduledBackupStatus === "running" ? "idle" : state.scheduledBackupStatus,
        scheduledBackupError: state.scheduledBackupError,
        libraryUpdateIntervalHours: state.libraryUpdateIntervalHours,
        lastLibraryUpdateAt: state.lastLibraryUpdateAt,
        scheduledLibraryUpdateStatus: state.scheduledLibraryUpdateStatus === "running" ? "idle" : state.scheduledLibraryUpdateStatus,
        scheduledLibraryUpdateError: state.scheduledLibraryUpdateError,
        readerNavigationMode: state.readerNavigationMode,
        libraryViewMode: state.libraryViewMode,
        librarySortMode: state.librarySortMode,
        librarySortDescending: state.librarySortDescending,
        customKeybinds: state.customKeybinds,
        savedSearches: state.savedSearches,
        language: state.language,
        autoDeleteReadChapters: state.autoDeleteReadChapters,
        settingsProfiles: state.settingsProfiles,
        highContrastMode: state.highContrastMode,
        reducedMotion: state.reducedMotion,
        infiniteChapterReading: state.infiniteChapterReading,
        coverDynamicTheme: state.coverDynamicTheme,
        portableMode: state.portableMode,
        portableReturnPath: state.portableReturnPath,
      }),
      merge: (persistedState, currentState) => {
        const persisted = persistedState as Partial<SettingsState> | undefined;

        // An unreadable profile has no verified server. The default loopback
        // URL can refer to a previous library and hide connection setup.
        const needsConnectionSetup = !persisted && customTauriStorage.needsConnectionSetup();
        const mergedBaseUrl = persisted?.serverBaseUrl?.trim() ?? (needsConnectionSetup ? "" : currentState.serverBaseUrl);
        const mergedProfiles = persisted?.profiles && persisted.profiles.length > 0
          ? persisted.profiles
          : [{ id: "default", name: "Default Server", url: mergedBaseUrl }];
        const mergedActiveId = persisted?.activeProfileId || mergedProfiles[0].id;

        return {
          ...currentState,
          ...persisted,
          experience: normalizeExperience(persisted?.experience),
          serverBaseUrl: mergedBaseUrl,
          profiles: mergedProfiles,
          activeProfileId: mergedActiveId,
          // The desktop queue must wait for this launch's connection check.
          connectionStatus:
            isTauri() || persisted?.connectionStatus === "testing"
              ? "disconnected"
              : persisted?.connectionStatus || currentState.connectionStatus,
          errorMessage: persisted?.errorMessage || "",
          showNsfw: persisted?.showNsfw ?? currentState.showNsfw,
          accentColor: persisted?.accentColor ?? currentState.accentColor,
          colorPalette: persisted?.colorPalette ? paletteFor(persisted.colorPalette).id : legacyPalette(persisted?.accentColor),
          showReadingSpirit: persisted?.showReadingSpirit ?? currentState.showReadingSpirit,
          coverDensity: persisted?.coverDensity ?? currentState.coverDensity,
          themeMode: persisted?.themeMode ?? currentState.themeMode,
          mockMode: persisted?.mockMode ?? currentState.mockMode,
          serverDataPath: needsConnectionSetup ? "" : persisted?.serverDataPath ?? currentState.serverDataPath,
          mangaSettingsOverrides: persisted?.mangaSettingsOverrides ?? currentState.mangaSettingsOverrides,
          chapterPolicies: persisted?.chapterPolicies ?? currentState.chapterPolicies,
          legacyMangaOverridesBackend: persisted?.legacyMangaOverridesBackend ?? null,
          autoScrollSpeed: persisted?.autoScrollSpeed ?? currentState.autoScrollSpeed,
          imageFilters: persisted?.imageFilters ?? currentState.imageFilters,
          cropBorders: persisted?.cropBorders ?? currentState.cropBorders,
          pageTransition: persisted?.pageTransition ?? currentState.pageTransition,
          autoDownloadCount: persisted?.autoDownloadCount ?? currentState.autoDownloadCount,
          downloadConcurrency: persisted?.downloadConcurrency ?? currentState.downloadConcurrency,
          backupIntervalHours: persisted?.backupIntervalHours ?? currentState.backupIntervalHours,
          lastScheduledBackupAt: persisted?.lastScheduledBackupAt ?? currentState.lastScheduledBackupAt,
          scheduledBackupStatus: persisted?.scheduledBackupStatus === "running" ? "idle" : persisted?.scheduledBackupStatus ?? currentState.scheduledBackupStatus,
          scheduledBackupError: persisted?.scheduledBackupError ?? currentState.scheduledBackupError,
          libraryUpdateIntervalHours: persisted?.libraryUpdateIntervalHours ?? currentState.libraryUpdateIntervalHours,
          lastLibraryUpdateAt: persisted?.lastLibraryUpdateAt ?? currentState.lastLibraryUpdateAt,
          scheduledLibraryUpdateStatus: persisted?.scheduledLibraryUpdateStatus === "running" ? "idle" : persisted?.scheduledLibraryUpdateStatus ?? currentState.scheduledLibraryUpdateStatus,
          scheduledLibraryUpdateError: persisted?.scheduledLibraryUpdateError ?? currentState.scheduledLibraryUpdateError,
          readerNavigationMode: persisted?.readerNavigationMode ?? currentState.readerNavigationMode,
          libraryViewMode: persisted?.libraryViewMode ?? currentState.libraryViewMode,
          librarySortMode: persisted?.librarySortMode ?? currentState.librarySortMode,
          librarySortDescending: persisted?.librarySortDescending ?? currentState.librarySortDescending,
          customKeybinds: persisted?.customKeybinds ?? currentState.customKeybinds,
          savedSearches: persisted?.savedSearches ?? currentState.savedSearches,
          language: persisted?.language ?? currentState.language,
          autoDeleteReadChapters: persisted?.autoDeleteReadChapters ?? currentState.autoDeleteReadChapters,
          settingsProfiles: persisted?.settingsProfiles ?? currentState.settingsProfiles,
          highContrastMode: persisted?.highContrastMode ?? currentState.highContrastMode,
          reducedMotion: persisted?.reducedMotion ?? currentState.reducedMotion,
          infiniteChapterReading: persisted?.infiniteChapterReading ?? currentState.infiniteChapterReading,
          coverDynamicTheme: persisted?.coverDynamicTheme ?? currentState.coverDynamicTheme,
          portableMode: persisted?.portableMode ?? currentState.portableMode,
          portableReturnPath: typeof persisted?.portableReturnPath === "string" ? persisted.portableReturnPath.trim() || null : null,
        };
      },
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
      },
    }
  )
);
