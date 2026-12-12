import { ThemedSelect } from "../ui/ThemedSelect";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { BookOpen, Server, ShieldCheck, Check, ChevronDown, ArrowLeft, ArrowRight, Loader2, Sparkles, FolderOpen, HardDrive, RefreshCw, AlertTriangle, CloudOff, MoreHorizontal, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { Link, NavLink, Outlet, useHref, useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { desktopNav, primaryNav, settingsNav, utilityNav, type NavItem } from "../../app/navigation";
import { useSettingsStore, isTauri } from "../../stores/useSettingsStore";
import { useDownloadStore } from "../../stores/useDownloadStore";
import { PwaUpdateNotice } from "./PwaUpdateNotice";
import { ErrorBoundary } from "../ErrorBoundary";
import { useTranslation } from "../../hooks/useTranslation";
import { useModalFocus } from "../../hooks/useModalFocus";
import { UpdateNotificationBanner } from "../UpdateNotificationBanner";
import { useDeviceProfileBootstrap } from "../../hooks/useDeviceProfile";
import { useScheduledBackup } from "../../hooks/useScheduledBackup";
import { getCachedChapters, normalizeCacheServerUrl } from "../../api/suwayomi/offlineCache";
import { useProgressSynchronization } from "../../hooks/useProgressSynchronization";
import { useDownloadCleanup } from "../../hooks/useDownloadCleanup";
import { ProgressSyncStatus } from "../ProgressSyncStatus";
import { ReaderShortcutHelp } from "../../features/reader/ReaderShortcutHelp";
import { readerShortcutAllowed } from "../../features/reader/readerKeyboard";
import { LibraryUpdateNotice } from "../library/LibraryUpdateNotice";
import { IncognitoBanner, IncognitoSwitch } from "../IncognitoReading";
import { ReadingModeNotice } from "../ReadingModeNotice";
import { BrandLogo, SidebarCompanion, SanctuaryArt } from "../Brand";
import { applyPalette, PALETTES, paletteFor } from "../../theme/palettes";
import { DesktopDownloadLink } from "../onboarding/DesktopDownloadLink";
import { DEFAULT_SERVER_BASE_URL, validateServerBaseUrl } from "../../config/server";
import { LIBRARY_SESSION_EVENT } from "../../api/suwayomi/librarySession";
import { pendingLibraryRestore, LIBRARY_RESTORE_EVENT } from "../../api/suwayomi/restoreIdentity";
import { RestoreRecoveryPanel } from "../settings/RestoreRecoveryPanel";
import { hasLibraryMetadata } from "../../api/suwayomi/libraryMetadata";
import { rememberedLibrary } from "../../api/suwayomi/librarySession";
import { probeServerConnection } from "../../api/suwayomi/connection";
import { readLibraryIdentity } from "../../api/suwayomi/libraryIdentity";
import { REMOTE_LIBRARY_MOVES_KEY } from "../../api/suwayomi/remoteLibraryLocations";
import { allowManagedEngineSession, managedLibraryPortHints } from "../../api/suwayomi/managedLibraryLocations";
import { ExtensionUpdateNotice, ExtensionUpdatesBadge } from "../../features/extensions/ExtensionUpdateNotice";

const StartupAttempts = lazy(() => import("../settings/StartupAttempts"));

function ProfileSwitcher({ onSwitch }: { onSwitch?: () => void }) {
  const { profiles, activeProfileId, setActiveProfileId } = useSettingsStore();
  const queryClient = useQueryClient();

  if (profiles.length <= 1) return null;

  return (
    <div className="flex items-center gap-2 rounded-lg bg-ink-950/60 border border-white/5 hover:border-yomi-jade/30 px-2.5 py-1.5 text-xs text-slate-400 transition-[border-color,background-color] duration-150 shadow-sm">
      <Server className="h-3.5 w-3.5 text-yomi-jade shrink-0" aria-hidden="true" />
      <ThemedSelect
        aria-label="Server profile"
        value={activeProfileId}
        onValueChange={(value) => {
          setActiveProfileId(value);
          queryClient.clear();
          onSwitch?.();
        }}
        className="flex-1 bg-transparent text-slate-300 outline-none font-medium cursor-pointer"
      >
        {profiles.map((p) => (
          <option key={p.id} value={p.id} className="bg-ink-900 text-slate-200">
            {p.name}
          </option>
        ))}
      </ThemedSelect>
    </div>
  );
}

function BackendHealthBadge() {
  const { connectionStatus, mockMode } = useSettingsStore();

  let dotColor = "bg-slate-500";
  let textColor = "text-slate-400";
  let statusText = "Not connected";

  if (mockMode || connectionStatus === "connected") return null;
  if (connectionStatus === "testing") {
    dotColor = "bg-blue-400 animate-pulse";
    textColor = "text-blue-400";
    statusText = "Connecting...";
  } else if (connectionStatus === "error") {
    dotColor = "bg-amber-400";
    textColor = "text-red-400";
    statusText = "Reading offline";
  }

  return (
    <div className="yomi-engine-status" role="status" aria-live="polite">
      <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
      <span className={textColor}>{statusText}</span>
    </div>
  );
}

function AppShell({ libraryRevision = 0 }: { libraryRevision?: number; restoreRevision?: number }) {
  useEffect(() => () => {
    useDownloadStore.getState().pauseForShutdown();
  }, []);

  const { t } = useTranslation();
  const { 
    connectionStatus, 
    testConnection, 
    colorPalette,
    themeMode, 
    mockMode, 
    setMockMode, 
    serverBaseUrl, 
    setServerBaseUrl, 
    errorMessage,
    highContrastMode,
    reducedMotion,
    hasHydrated,
    serverDataPath,
    managedLibraryProfileId,
    activeProfileId,
  } = useSettingsStore();
  const ownsLocalProfile = isTauri() && !!serverDataPath && (managedLibraryProfileId === activeProfileId || !managedLibraryProfileId && activeProfileId === "default" && /^https?:\/\/(?:127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(serverBaseUrl));
  const location = useLocation();
  const mainContentHref = useHref({ pathname: location.pathname, search: location.search, hash: "#main-content" });
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [showShortcuts, setShowShortcuts] = useState(false);
  const [railCollapsed, setRailCollapsed] = useState(() => {
    try { return localStorage.getItem("yomikura-compact-rail") === "true"; } catch { return false; }
  });
  const toggleRail = () => {
    setRailCollapsed(!railCollapsed);
    try { localStorage.setItem("yomikura-compact-rail", String(!railCollapsed)); } catch { /* The rail can still be changed for this session. */ }
  };
  const pureBlack = useSettingsStore((state) => state.experience.pureBlack);
  const [setupActive, setSetupActive] = useState(false);
  const [wasOffline, setWasOffline] = useState(connectionStatus === "error");
  useEffect(() => {
    if (connectionStatus === "error") setWasOffline(true);
    if (connectionStatus === "connected" || mockMode) setWasOffline(false);
    if (mockMode || connectionStatus === "connected" && location.pathname === "/settings/connection") setSetupActive(false);
  }, [connectionStatus, mockMode, location.pathname]);

  useDeviceProfileBootstrap();
  useScheduledBackup();
  useProgressSynchronization();
  useDownloadCleanup();

  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    (async () => {
      const { listen } = await import("@tauri-apps/api/event");
      unlisten = await listen("menu-check-updates", () => {
        window.dispatchEvent(new Event("yomikura-check-updates"));
      });
    })();
    return () => unlisten?.();
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    void import("@tauri-apps/api/window").then(({ getCurrentWindow }) =>
      getCurrentWindow().setTheme(themeMode === "system" ? null : themeMode),
    ).catch((error) => console.warn("Window appearance could not follow the selected theme:", error));
  }, [themeMode]);

  useEffect(() => {
    if (location.pathname.startsWith("/reader/") || showShortcuts) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "?" && !e.repeat && readerShortcutAllowed(e)) {
        e.preventDefault();
        setShowShortcuts(true);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [location.pathname, showShortcuts]);

  useEffect(() => {
    // Demo mode is an explicit user choice. A healthy local server must not
    // silently switch the application back to live data on the next load.
    if (hasHydrated && !mockMode && !ownsLocalProfile) {
      void testConnection();
    }
  }, [activeProfileId, hasHydrated, mockMode, ownsLocalProfile, serverBaseUrl, testConnection]);

  useEffect(() => {
    if (!hasHydrated || (!mockMode && connectionStatus !== "connected")) return;
    void useDownloadStore.getState().restoreDownloadJobs();
  }, [connectionStatus, hasHydrated, mockMode, serverBaseUrl, libraryRevision]);

  // Effect to apply dynamic theme and accent color variables
  useEffect(() => {
    // 1. Theme application
    const htmlElement = document.documentElement;
    const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
    const applyTheme = () => {
      const dark = themeMode === "dark" || themeMode === "system" && systemTheme.matches;
      htmlElement.classList.toggle("light-theme", !dark);
      applyPalette(htmlElement, colorPalette, dark, pureBlack);
    };
    applyTheme();
    if (themeMode === "system") systemTheme.addEventListener("change", applyTheme);

    htmlElement.classList.toggle("high-contrast", highContrastMode);
    htmlElement.classList.toggle("reduce-motion", reducedMotion);
    return () => systemTheme.removeEventListener("change", applyTheme);
  }, [themeMode, colorPalette, highContrastMode, reducedMotion, pureBlack]);

  const isGuideRoute = /^\/setup\/?$/.test(location.pathname);
  const showOfflineBanner = (connectionStatus === "error" || connectionStatus === "testing" && wasOffline) && !location.pathname.startsWith("/reader/") && !mockMode && !isGuideRoute;

  const isUnconnected = connectionStatus !== "connected";
  const isSettingsRoute = /^\/settings(?:\/|$)/.test(location.pathname);
  const isHistoryRoute = /^\/history\/?$/.test(location.pathname);
  const isOfflineRoute = /^\/(?:library|downloads|history)\/?$/.test(location.pathname)
    || /^\/(?:manga|reader)\/[^/]+\/?$/.test(location.pathname);
  const checkOfflineCache = hasHydrated && isUnconnected && !mockMode && !setupActive
    && !!serverBaseUrl.trim() && isOfflineRoute;
  const offlineChapters = useQuery({
    // Scope availability to the active backend. Never pass an empty URL, which
    // would ask the cache for chapters belonging to every backend.
    queryKey: ["offline-shell-chapters", serverBaseUrl],
    queryFn: async () => ({ chapters: await getCachedChapters(serverBaseUrl), metadata: await hasLibraryMetadata(serverBaseUrl) }),
    enabled: checkOfflineCache,
    retry: false,
  });
  const hasSavedPages = isOfflineRoute && !!offlineChapters.data?.chapters.some((chapter) => chapter.pageCount > 0 && chapter.pages.length > 0);
  let knownLibrary = false;
  try { knownLibrary = !!rememberedLibrary(serverBaseUrl); } catch { /* Let onboarding repair an invalid address. */ }
  const canOpenOffline = hasSavedPages || isHistoryRoute || !!offlineChapters.data?.metadata || knownLibrary;
  const cacheDecisionServer = useRef<string>();
  if (checkOfflineCache && !offlineChapters.isFetching && (offlineChapters.isSuccess || offlineChapters.isError)) cacheDecisionServer.current = serverBaseUrl;
  // A refresh must not tear down an open setup form or its native engine owner.
  const checkingOfflineCache = checkOfflineCache && offlineChapters.isFetching && !canOpenOffline && cacheDecisionServer.current !== serverBaseUrl;
  const restoringLibrary = validateServerBaseUrl(serverBaseUrl).valid && !!pendingLibraryRestore(serverBaseUrl);
  const showOnboarding = !restoringLibrary && !mockMode && !isSettingsRoute && !isGuideRoute && (setupActive || isUnconnected && !canOpenOffline && !ownsLocalProfile);

  if (!hasHydrated || checkingOfflineCache) {
    return <div className="yomi-launch" role="status" aria-label={checkingOfflineCache ? "Loading saved chapters" : "Loading saved settings"}><img src="yomikura-logo.png" alt="" /></div>;
  }

  if (showOnboarding) {
    return (
      <WelcomeOnboarding 
        serverBaseUrl={serverBaseUrl}
        setServerBaseUrl={setServerBaseUrl}
        testConnection={testConnection}
        errorMessage={errorMessage}
        setMockMode={setMockMode}
        onBeginSetup={() => setSetupActive(true)}
        onConnected={() => setSetupActive(false)}
      />
    );
  }

  const backgroundStartup = ownsLocalProfile && !mockMode && !setupActive
    ? <WelcomeOnboarding key={`${activeProfileId}:${serverDataPath}`} background serverBaseUrl={serverBaseUrl} setServerBaseUrl={setServerBaseUrl} testConnection={testConnection} errorMessage={errorMessage} setMockMode={setMockMode} onBeginSetup={() => {}} onConnected={() => { void queryClient.invalidateQueries(); }} />
    : null;

  if (location.pathname.startsWith("/reader/")) {
    return <>{backgroundStartup}<main id="main-content" className="min-h-screen bg-ink-950" tabIndex={-1}><ErrorBoundary key={`${serverBaseUrl}::${mockMode}::${libraryRevision}`} resetKey={location.key}><Outlet /></ErrorBoundary></main></>;
  }

  return (
    <>{backgroundStartup}<div className={"yomi-app-shell text-slate-100" + (railCollapsed ? " yomi-rail-compact" : "")}>
      <a href={mainContentHref} className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:bg-white focus:px-4 focus:py-2 focus:text-ink-950">{t("skip_content")}</a>
      <aside className="yomi-sidebar">
        <div className="yomi-rail-heading">
          <BrandLockup />
          <button type="button" className="yomi-icon-button" aria-controls="yomikura-rail-links" aria-expanded={!railCollapsed}
            aria-label={railCollapsed ? "Expand sidebar" : "Collapse sidebar"} data-tooltip="" onClick={toggleRail}>
            {railCollapsed ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
          </button>
        </div>

        {/* Profile Switcher */}
        <div className="yomi-profile-switcher">
          <ProfileSwitcher />
        </div>

        <nav className="yomi-primary-nav" id="yomikura-rail-links" aria-label="Primary navigation">
          {desktopNav.map((item) => (
            <ShellNavLink key={item.path} item={item} />
          ))}
        </nav>
        <div className="yomi-sidebar-footer">
          <SidebarCompanion />
          <IncognitoSwitch />
          <ShellNavLink item={settingsNav} />
          <BackendHealthBadge />
        </div>
      </aside>
      <main id="main-content" className="yomi-main" tabIndex={-1}>
        <IncognitoBanner />
        <div className="yomi-shell-notices px-4 pt-2 lg:px-0">
          <UpdateNotificationBanner />
          {!isGuideRoute && <ExtensionUpdateNotice />}
        </div>
        <PwaUpdateNotice />
        <LibraryUpdateNotice />
        <ReadingModeNotice />
        <ProgressSyncStatus wide />
        {mockMode && !location.pathname.startsWith("/reader/") && (
          <div className="yomi-demo-notice">
            <span><Sparkles aria-hidden="true" />Demo library <span className="yomi-demo-description">· Explore with original sample books. Your library stays separate.</span></span>
            <button type="button" onClick={() => { setMockMode(false); navigate("/library"); }}>Connect your library <ArrowRight aria-hidden="true" /></button>
          </div>
        )}
        {showOfflineBanner && (
          <div className="yomi-offline-notice">
            <CloudOff aria-hidden="true" />
            <div role="status"><strong>{t("reading_offline")}</strong><p>{t(hasSavedPages ? "offline_saved" : isHistoryRoute ? "offline_history" : "offline_unreachable")}</p></div>
            <button type="button" className="yomi-button yomi-button-secondary" disabled={connectionStatus === "testing"} onClick={() => void testConnection()}>{t(connectionStatus === "testing" ? "reconnecting" : "reconnect")}</button>
          </div>
        )}
        {!isGuideRoute && <RestoreRecoveryPanel />}
        <ErrorBoundary key={isGuideRoute ? "browser-setup-guide" : `${serverBaseUrl}::${mockMode}::${libraryRevision}`} resetKey={location.key}>
          <Outlet />
        </ErrorBoundary>
      </main>
      <MobileNav />
      {showShortcuts && <ReaderShortcutHelp onClose={() => setShowShortcuts(false)} />}
    </div></>
  );
}

export function BrandLockup() {
  return (
    <div className="yomi-brand">
      <div className="yomi-brand-mark">
        <BrandLogo />
      </div>
      <div>
        <p>Yomikura</p>
        <span>Your reading sanctuary</span>
      </div>
    </div>
  );
}

export function WelcomeOnboarding({
  serverBaseUrl,
  setServerBaseUrl,
  testConnection,
  errorMessage,
  setMockMode,
  onBeginSetup,
  onConnected,
  background = false,
}: {
  serverBaseUrl: string;
  setServerBaseUrl: (url: string) => void;
  testConnection: (expectedLibraryId?: string) => Promise<boolean>;
  errorMessage: string;
  setMockMode: (mock: boolean) => void;
  onBeginSetup: () => void;
  onConnected: () => void;
  background?: boolean;
}) {
  const { serverDataPath, setServerDataPath, managedLibraryProfileId, activeProfileId } = useSettingsStore();
  const { themeMode, colorPalette, experience, setThemeMode, setColorPalette, updateExperience, highContrastMode } = useSettingsStore();
  const inTauri = isTauri();
  const [showAppearance, setShowAppearance] = useState(true);
  const [showCompletion, setShowCompletion] = useState(false);
  const [connectExisting, setConnectExisting] = useState(false);
  const [previewPaper, setPreviewPaper] = useState(() =>
    !background && !serverDataPath && colorPalette === "ember" && themeMode === "dark" && !experience.pureBlack && !highContrastMode
  );
  const appearance = previewPaper ? "light" : themeMode === "dark" && experience.pureBlack ? "black" : themeMode;
  const lighting = [["system", "System"], ["light", "Warm Paper"], ["dark", "Evening Ink"], ["black", "OLED Black"]] as const;
  const appearanceName = `${paletteFor(colorPalette).name} · ${lighting.find(([mode]) => mode === appearance)?.[1]}`;
  const [currentStep, setCurrentStep] = useState<"storage" | "backend" | "ready">(inTauri ? "storage" : "ready");
  const [javaStatus, setJavaStatus] = useState<"checking" | "downloading" | "installed" | "missing">("checking");
  const [serverStatus, setServerStatus] = useState<"idle" | "preparing" | "starting" | "confirming" | "running" | "cancelled" | "error">("idle");
  const [stopping, setStopping] = useState(false);
  const [localError, setLocalError] = useState("");
  const [checkingFolder, setCheckingFolder] = useState(false);
  const [inputUrl, setInputUrl] = useState(serverBaseUrl === DEFAULT_SERVER_BASE_URL ? "" : serverBaseUrl);
  const [testStatus, setTestStatus] = useState<"idle" | "testing" | "success" | "error">("idle");
  const [checkedAddress, setCheckedAddress] = useState<string>();
  const [checkingAddress, setCheckingAddress] = useState(false);
  const [retryEpoch, setRetryEpoch] = useState(0);
  const stopAttempt = useRef<() => Promise<void>>(async () => {});

  const showAppearanceStep = showAppearance && (currentStep !== "backend" || showCompletion);
  const step = showAppearanceStep ? "appearance" : showCompletion ? "complete" : currentStep === "backend" ? "opening" : "library";
  const headingRef = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(step);
  useEffect(() => {
    if (step === previousStep.current) return;
    previousStep.current = step;
    if (!background) {
      window.scrollTo({ top: 0, behavior: "instant" });
      headingRef.current?.focus({ preventScroll: true });
    }
  }, [background, step]);

  const previewPalette = useCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    if (previewPaper) applyPalette(element, colorPalette, false);
    else if (element.dataset.palette) {
      element.removeAttribute("style");
      delete element.dataset.palette;
    }
  }, [colorPalette, previewPaper]);

  const finishAppearance = (applyPaper: boolean) => {
    if (applyPaper && previewPaper) {
      setThemeMode("light");
      setPreviewPaper(false);
    }
    setShowAppearance(false);
  };

  const friendlyStartupError = (error: string) => {
    const normalized = error.toLowerCase();
    if (normalized.startsWith("local library continuity: ")) return error.slice("Local library continuity: ".length);
    if (normalized.startsWith("choose a ") || normalized.startsWith("this folder ")) return error;
    if (normalized.includes("access is denied") || normalized.includes("permission denied") || normalized.includes("not writable")) {
      return "Yomikura cannot write to the selected storage folder. Choose a different folder that belongs to your Windows account, then try again.";
    }
    if (normalized.includes("java") || normalized.includes("jre")) {
      return "Yomikura could not start its private Java runtime. Retry once; if that does not help, choose a different storage folder so it can set up a fresh runtime.";
    }
    if (normalized.includes("did not open port") || normalized.includes("did not answer")) {
      return "The local reading engine took too long to start. Retry once. If it happens again, choose a different storage folder so Yomikura can rebuild its local engine safely.";
    }
    if (normalized.includes("download")) {
      return "Yomikura could not download a required local component. Check your connection, then retry. Your library and downloaded chapters are safe.";
    }
    return "The local reading engine could not start. Retry once; if it continues, choose a different storage folder. Your existing library data will not be changed.";
  };

  useEffect(() => {
    if (!inTauri) {
      setCurrentStep("ready");
    } else if (serverDataPath && (managedLibraryProfileId === activeProfileId || !managedLibraryProfileId && activeProfileId === "default" && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(serverBaseUrl))) {
      onBeginSetup();
      if (!managedLibraryProfileId) setServerDataPath(serverDataPath);
      setCurrentStep("backend");
    }
  }, [inTauri, serverDataPath]);

  useEffect(() => {
    if (currentStep !== "backend") return;

    const launch = useSettingsStore.getState();
    let active = true;
    let selectionAddress = launch.serverBaseUrl;
    const isSelectedAttempt = () => {
      const current = useSettingsStore.getState();
      return active && !current.mockMode && current.activeProfileId === launch.activeProfileId
        && current.serverDataPath === serverDataPath && current.serverBaseUrl === selectionAddress;
    };
    let reservation: Promise<string> | undefined;
    let stoppingAttempt: Promise<void> | undefined;
    let transitioningToReady = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let finishTimer: ReturnType<typeof setTimeout> | undefined;
    let revokeEngineSession: (() => void) | undefined;
    const stopOwnedAttempt = async (healthCheckFailed = false) => {
      if (transitioningToReady) return;
      active = false;
      clearTimeout(retryTimer);
      clearTimeout(finishTimer);
      revokeEngineSession?.();
      if (!reservation) return;
      const reserved = reservation;
      stoppingAttempt ??= (async () => {
        const attempt = await reserved.catch(() => undefined);
        if (!attempt) return;
        const { invoke } = await import("@tauri-apps/api/core");
        await invoke("stop_backend", { attempt, healthCheckFailed });
      })().catch((error) => { stoppingAttempt = undefined; throw error; });
      await stoppingAttempt;
    };
    stopAttempt.current = stopOwnedAttempt;

    const runBackendLifecycle = async () => {
      try {
        const { invoke } = await import("@tauri-apps/api/core");

        setJavaStatus("checking");
        const hasJava = await invoke<boolean>("check_java_installed", { dataPath: serverDataPath });
        if (!active) return;

        if (!hasJava) {
          setJavaStatus("downloading");
          try {
            await invoke("download_and_install_jre", { dataPath: serverDataPath });
          } catch (err: any) {
            console.error("Local JRE auto-install failed:", err);
            if (active) {
              setJavaStatus("missing");
              setLocalError(err.message || String(err));
            }
            return;
          }
          if (!active) return;

          const hasJavaPost = await invoke<boolean>("check_java_installed", { dataPath: serverDataPath });
          if (!active) return;
          if (!hasJavaPost && active) {
            setJavaStatus("missing");
            return;
          }
        }

        setJavaStatus("installed");
        setServerStatus("preparing");

        await invoke<string>("download_suwayomi_jar", { dataPath: serverDataPath });
        if (!active) return;

        reservation = invoke<string>("begin_backend_start", { dataPath: serverDataPath });
        setServerStatus("starting");
        const attempt = await reservation;
        if (!isSelectedAttempt()) { await stopOwnedAttempt(); return; }
        const ports = managedLibraryPortHints(serverDataPath, launch.profiles.filter(({ id }) => id !== launch.activeProfileId).map(({ url }) => url));
        const port = await invoke<number>("start_backend", { dataPath: serverDataPath, attempt, ...ports });
        if (!isSelectedAttempt()) { await stopOwnedAttempt(); return; }
        const [root, soleRegisteredRoot] = await invoke<[string, boolean]>("managed_backend_location", { port });
        if (!isSelectedAttempt()) return;
        const server = `http://127.0.0.1:${port}`;
        const { prepareManagedLibraryAddress, confirmManagedLibraryLocation } = await import("../../api/suwayomi/managedLibraryContinuity");

        let attempts = 0;
        let addressPrepared = false;
        let expectedLibraryId: string | undefined;
        const checkConnection = async () => {
          attempts++;
          if (!addressPrepared) {
            // The TCP port can open before GraphQL is ready. Retry only this probe,
            // never a failed identity check or storage move disguised as a timeout.
            let identity: Awaited<ReturnType<typeof readLibraryIdentity>>;
            try { identity = await readLibraryIdentity(server); }
            catch (error) {
              if (attempts <= 12 && isSelectedAttempt()) return false;
              throw error;
            }
            if (!isSelectedAttempt()) return true;
            try {
              await prepareManagedLibraryAddress({ root, soleRegisteredRoot, returning: background, previousServer: launch.serverBaseUrl, server }, identity);
            } catch (error) {
              throw new Error(`Local library continuity: ${error instanceof Error ? error.message : String(error)}`);
            }
            if (!isSelectedAttempt()) return true;
            expectedLibraryId = identity?.marker;
            revokeEngineSession = allowManagedEngineSession({ profileId: launch.activeProfileId, dataPath: serverDataPath, server });
            selectionAddress = server;
            setServerBaseUrl(server);
            addressPrepared = true;
          }
          const pausedRestore = !!pendingLibraryRestore(server);
          let ok = pausedRestore;
          if (!pausedRestore) {
            try { ok = await testConnection(expectedLibraryId); } catch { /* Retry while startup is in progress. */ }
          }
          if (ok && isSelectedAttempt()) {
            setServerStatus("confirming");
            await invoke("complete_backend_start", { attempt });
            if (!isSelectedAttempt()) return true;
            if (pausedRestore) {
              useSettingsStore.setState({ connectionStatus: "error", errorMessage: "A restore still needs confirmation. Open Backups to review its status." });
            } else {
              const identity = rememberedLibrary(server);
              if (identity) confirmManagedLibraryLocation(root, server, identity);
            }
            setServerStatus("running");
            finishTimer = setTimeout(() => {
              if (isSelectedAttempt()) {
                transitioningToReady = true;
                if (background || pausedRestore) onConnected();
                else setShowCompletion(true);
              }
            }, 1000);
            return true;
          }

          if (attempts > 12 && isSelectedAttempt()) {
            throw new Error(useSettingsStore.getState().errorMessage || "Suwayomi opened its local port but did not answer the application health check. Retry once, then open the logs from Settings if it continues.");
          }
          return false;
        };

        const pollConnection = async () => {
          try {
            if (!isSelectedAttempt()) { await stopOwnedAttempt(); return; }
            const done = await checkConnection();
            if (!isSelectedAttempt()) { await stopOwnedAttempt(); return; }
            if (!done && isSelectedAttempt()) retryTimer = setTimeout(pollConnection, 1000);
          } catch (error) {
            if (isSelectedAttempt()) {
              const message = error instanceof Error ? error.message : String(error);
              setServerStatus("error");
              setLocalError(message);
              useSettingsStore.setState({ connectionStatus: "error", errorMessage: message });
            }
            await stopOwnedAttempt(true).catch(() => undefined);
          }
        };
        await pollConnection();
      } catch (err: any) {
        if (isSelectedAttempt()) {
          setServerStatus("error");
          setLocalError(err.message || String(err));
        }
        await stopOwnedAttempt().catch(() => undefined);
      }
    };

    runBackendLifecycle();

    return () => {
      active = false;
      if (retryTimer) clearTimeout(retryTimer);
      if (finishTimer) clearTimeout(finishTimer);
      void stopOwnedAttempt().catch((err) => console.warn("Failed to stop abandoned local backend:", err));
    };
  }, [currentStep, serverDataPath, retryEpoch]);

  const chooseLocalProfile = () => {
    const settings = useSettingsStore.getState();
    const local = settings.profiles.find((profile) => profile.id === settings.managedLibraryProfileId);
    if (local) settings.setActiveProfileId(local.id);
    else if (settings.profiles.length === 1 && settings.activeProfileId === "default" && settings.serverBaseUrl === DEFAULT_SERVER_BASE_URL) settings.updateProfile("default", "On this device", DEFAULT_SERVER_BASE_URL);
    else {
      settings.addProfile("On this device", DEFAULT_SERVER_BASE_URL);
      const profiles = useSettingsStore.getState().profiles;
      const added = profiles[profiles.length - 1];
      if (added) settings.setActiveProfileId(added.id);
    }
  };

  const prepareLibraryFolder = async (resolveFolder: () => Promise<string | null>, portableMode = false) => {
    setCheckingFolder(true);
    setLocalError("");
    try {
      const path = await resolveFolder();
      if (!path) return;
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("validate_library_folder", { dataPath: path, forStartup: true });
      onBeginSetup();
      chooseLocalProfile();
      setServerDataPath(path, { portableMode, portableReturnPath: null });
      setCurrentStep("backend");
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      setLocalError(detail || "We couldn’t open this library location. Choose another folder and try again.");
    } finally {
      setCheckingFolder(false);
    }
  };

  const handleSelectCustomFolder = () => prepareLibraryFolder(async () => {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<string | null>("select_directory");
  });

  const handleSelectDefaultFolder = () => prepareLibraryFolder(async () => {
    const { appLocalDataDir } = await import("@tauri-apps/api/path");
    const localData = await appLocalDataDir();
    return `${localData.replace(/[\\/]+$/, "")}/server-data`.replace(/\\/g, "/");
  });

  const handleSelectPortableFolder = () => prepareLibraryFolder(async () => {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<string>("get_portable_data_path");
  }, true);

  const resetConnectionFeedback = () => {
    setCheckedAddress(undefined);
    setTestStatus("idle");
    setLocalError("");
  };

  const handleCheckAddress = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (checkingAddress || testStatus === "testing") return;
    resetConnectionFeedback();
    setCheckingAddress(true);
    try {
      setCheckedAddress(await probeServerConnection(inputUrl));
    } catch {
      setTestStatus("error");
    } finally {
      setCheckingAddress(false);
    }
  };

  const handleTestAndSave = async () => {
    if (!checkedAddress || checkingAddress || testStatus === "testing") return;

    setTestStatus("testing");
    onBeginSetup();
    setLocalError("");
    if (inTauri && managedLibraryProfileId === activeProfileId) {
      const settings = useSettingsStore.getState();
      settings.addProfile("Connected library", checkedAddress);
      const profiles = useSettingsStore.getState().profiles;
      const added = profiles[profiles.length - 1];
      if (added) settings.setActiveProfileId(added.id);
    }
    setServerBaseUrl(checkedAddress);

    try {
      const ok = await testConnection();
      if (ok) {
        setTestStatus("success");
        setShowCompletion(true);
      } else {
        setTestStatus("error");
        setLocalError(errorMessage || "Failed to reach Suwayomi server.");
      }
    } catch (err) {
      setTestStatus("error");
      setLocalError(err instanceof Error ? err.message : "Connection failed.");
    }
  };

  const triggerRetry = async () => {
    try {
      await stopAttempt.current();
      setLocalError(""); setJavaStatus("checking"); setServerStatus("idle");
      setRetryEpoch((value) => value + 1);
    } catch (error) { setLocalError(String(error)); }
  };

  const cancelStartup = async () => {
    if (stopping) return;
    setStopping(true);
    try {
      await stopAttempt.current();
      setServerStatus("cancelled");
    } catch (error) {
      setLocalError(String(error));
      setServerStatus("error");
    } finally { setStopping(false); }
  };

  const chooseAnotherStorage = async () => {
    try {
      await stopAttempt.current();
      setLocalError(""); setJavaStatus("checking"); setServerStatus("idle"); setCurrentStep("storage");
    } catch (error) { setLocalError(String(error)); }
  };

  const openDiagnosticLogs = async () => {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("open_logs_folder", { dataPath: serverDataPath });
    } catch (error) {
      console.warn("Could not open local diagnostics:", error);
    }
  };

  if (background) {
    if (serverStatus === "running") return null;
    const failed = javaStatus === "missing" || serverStatus === "error";
    const cancelled = serverStatus === "cancelled";
    return <div className="fixed bottom-24 right-4 z-40 max-w-sm rounded-xl border border-white/10 bg-ink-900 p-4 text-sm text-slate-300 shadow-lg lg:bottom-5" role="status">
      <p className="font-medium text-slate-100">{cancelled ? "Local startup paused." : failed ? "Your saved library is still available." : "Opening your library in the background…"}</p>
      {(failed || cancelled) && <><div className="mt-3 flex gap-2"><button type="button" className="yomi-button yomi-button-secondary" onClick={() => void triggerRetry()}>Retry connection</button><Link to="/settings/connection" className="yomi-button yomi-button-quiet">Connection settings</Link></div><Suspense fallback={null}><StartupAttempts dataPath={serverDataPath} stage={javaStatus === "missing" ? "java" : "startup"} /></Suspense></>}
      {serverStatus === "starting" && <button type="button" disabled={stopping} className="yomi-button yomi-button-quiet" onClick={() => void cancelStartup()}>Cancel startup</button>}
    </div>;
  }

  return (
    <div className="yomi-onboarding" ref={previewPalette}>
      <div className="yomi-welcome-art" aria-hidden="true">
        <SanctuaryArt appearance={appearance} pureBlack={experience.pureBlack} />
        <span className="yomi-onboarding-atmosphere">{appearanceName}</span>
        <div className="yomi-welcome-caption"><p>Stories feel brighter here.</p></div>
      </div>
      <main className="yomi-setup-panel" data-setup-step={step} id="main-content" aria-labelledby="welcome-title">
        <header className="yomi-setup-header">
          <div className="yomi-setup-brand">
            <div className="yomi-welcome-logo"><BrandLogo /></div>
            <span className="yomi-welcome-brand">Yomikura</span>
          </div>
          {step !== "complete" && step !== "opening" && testStatus !== "testing" && !checkingAddress && <button type="button" aria-label="Try demo · Explore Demo Library" className="yomi-onboarding-link" onClick={() => setMockMode(true)}>Try demo</button>}
        </header>

        {step === "appearance" && (
          <section className="yomi-welcome-ready">
            <div className="yomi-setup-intro">
              <h1 id="welcome-title" ref={headingRef} tabIndex={-1}>Make yourself at home.</h1>
              <p>Choose the lighting and colors for your reading room. You can change both anytime.</p>
            </div>
            <fieldset className="yomi-onboarding-choices"><legend>Room light</legend>
              <div className="yomi-onboarding-light">
                {lighting.map(([mode, label]) => (
                  <button type="button" key={mode} aria-pressed={appearance === mode} onClick={() => {
                    setPreviewPaper(false);
                    setThemeMode(mode === "black" ? "dark" : mode);
                    updateExperience({ pureBlack: mode === "black" });
                  }}>{label}</button>
                ))}
              </div>
            </fieldset>
            <fieldset className="yomi-onboarding-choices"><legend>Color palette</legend>
              <div className="yomi-onboarding-palettes">
                {PALETTES.map((palette) => (
                  <button type="button" key={palette.id} aria-pressed={colorPalette === palette.id} className="yomi-onboarding-palette" onClick={() => setColorPalette(palette.id)}>
                    <span><strong>{palette.name}</strong><small>{palette.description}</small></span>
                    <span className="yomi-onboarding-swatches" aria-hidden="true">{palette.swatches.map((swatch) => <i key={swatch} style={{ backgroundColor: swatch }} />)}</span>
                  </button>
                ))}
              </div>
            </fieldset>
            <div className="yomi-setup-cta">
              <button type="button" className="yomi-onboarding-link" onClick={() => finishAppearance(false)}>{showCompletion ? "Back to summary" : "Skip to library setup"}</button>
              <button type="button" className="yomi-button yomi-button-primary" onClick={() => finishAppearance(true)}>Continue <ArrowRight aria-hidden="true" /></button>
            </div>
          </section>
        )}

        {step === "library" && (
          <section className="yomi-welcome-ready">
            <div className="yomi-setup-intro">
              <h1 id="welcome-title" ref={headingRef} tabIndex={-1}>Your next story starts<br className="yomi-library-title-break" /> here.</h1>
              <p>{inTauri ? "We’ll prepare your private library automatically. No technical setup needed." : "Let the desktop app prepare your private library, or connect a Suwayomi library you already have."}</p>
            </div>
            {connectExisting ? (
              <>
                <button type="button" disabled={checkingAddress || testStatus === "testing"} className="yomi-onboarding-link justify-self-start" onClick={() => { resetConnectionFeedback(); setConnectExisting(false); }}><ArrowLeft aria-hidden="true" /> Use {inTauri ? "a private library" : "the desktop app"} instead</button>
                <form id="welcome-connect-form" className="yomi-onboarding-card yomi-connect-form" onSubmit={handleCheckAddress}>
                  <label htmlFor="welcome-library-address">Library address</label>
                  <div className="yomi-address-row">
                    <input id="welcome-library-address" type="url" required autoComplete="off" spellCheck={false} placeholder="http://127.0.0.1:4567" aria-invalid={testStatus === "error" || undefined} aria-describedby="welcome-address-status" value={inputUrl} disabled={checkingAddress || testStatus === "testing"} onChange={(event) => { setInputUrl(event.target.value); resetConnectionFeedback(); }} className="yomi-field" />
                    <button type="submit" className="yomi-button yomi-button-secondary" data-found={!!checkedAddress && testStatus !== "error" && !checkingAddress} disabled={checkingAddress || testStatus === "testing"}>
                      {checkingAddress ? "Checking…" : checkedAddress && testStatus !== "error" ? <><Check aria-hidden="true" />Found</> : "Check"}
                    </button>
                  </div>
                  <p id="welcome-address-status" role={testStatus === "error" ? "alert" : "status"} className={testStatus === "error" ? "yomi-setup-error" : checkedAddress ? "yomi-found-address" : undefined}>
                    {testStatus === "error" ? "We couldn’t reach your library. Check the address and try again." : checkedAddress ? "Library found. You can use this address." : "Suwayomi usually runs on port 4567."}
                  </p>
                  <details className="yomi-address-help">
                    <summary>Need help connecting?</summary>
                    <Link to={inTauri ? "/settings/connection" : "/setup"} className="yomi-onboarding-link">{inTauri ? "Open sign-in settings" : "Read the browser setup guide"} <ArrowRight aria-hidden="true" /></Link>
                  </details>
                  {testStatus === "error" && localError && <details className="yomi-error-details"><summary>Technical details</summary><pre>{localError}</pre></details>}
                </form>
              </>
            ) : (
              <>
                <div className="yomi-onboarding-card yomi-private-library">
                  <span className="yomi-setup-emblem"><BookOpen aria-hidden="true" /></span>
                  <div><strong>Set up my private library</strong><p>Read your own comic files or pick reading sources inside Yomikura.</p></div>
                </div>
                <div className="yomi-library-options">
                  <button type="button" disabled={checkingFolder} className="yomi-library-choice" onClick={() => { if (!inputUrl.trim()) setInputUrl(DEFAULT_SERVER_BASE_URL); setConnectExisting(true); }}>Connect an existing library <ChevronDown aria-hidden="true" /></button>
                  {inTauri && (
                  <details className="yomi-setup-options">
                    <summary>Choose where to keep my library</summary>
                    <p>Choose an empty folder or an existing Yomikura library. You can use another drive or keep your library beside the app.</p>
                    <div>
                      <button type="button" disabled={checkingFolder} className="yomi-button yomi-button-secondary" onClick={() => void handleSelectCustomFolder()}><FolderOpen aria-hidden="true" />Choose a folder</button>
                      <button type="button" disabled={checkingFolder} className="yomi-button yomi-button-secondary" onClick={() => void handleSelectPortableFolder()}><HardDrive aria-hidden="true" />Portable mode</button>
                    </div>
                  </details>
                  )}
                </div>
                {localError && <p className="yomi-setup-error" role="alert">{localError}</p>}
              </>
            )}
            <div className="yomi-setup-cta">
              <button type="button" disabled={checkingFolder || checkingAddress || testStatus === "testing"} className="yomi-button yomi-button-secondary" onClick={() => setShowAppearance(true)}><ArrowLeft aria-hidden="true" /> Back</button>
              {connectExisting ? (
                <button type="button" onClick={() => void handleTestAndSave()} disabled={!checkedAddress || checkingAddress || testStatus === "testing"} className="yomi-button yomi-button-primary">
                  {testStatus === "testing" ? <><Loader2 className="animate-spin" aria-hidden="true" />Connecting…</> : <>Use this library <ArrowRight aria-hidden="true" /></>}
                </button>
              ) : !inTauri ? <DesktopDownloadLink /> : (
                <button type="button" disabled={checkingFolder} onClick={() => void handleSelectDefaultFolder()} className="yomi-button yomi-button-primary">Set up my library <ArrowRight aria-hidden="true" /></button>
              )}
            </div>
          </section>
        )}

        {step === "complete" && (
          <section className="yomi-local-setup yomi-setup-centered">
            <span className="yomi-setup-emblem"><ShieldCheck aria-hidden="true" /></span>
            <div className="yomi-setup-intro">
              <h1 id="welcome-title" ref={headingRef} tabIndex={-1}>You’re all set.</h1>
              <p>{testStatus === "success" ? "Your existing library is connected." : "Your private library is ready for your first comic."}</p>
            </div>
            <dl className="yomi-onboarding-card yomi-setup-summary">
              <div><dt>Atmosphere</dt><dd>{appearanceName}</dd></div>
              <div><dt>Library</dt><dd>{testStatus === "success" ? "Existing Suwayomi library" : "Private library on this computer"}</dd></div>
            </dl>
            <div className="yomi-setup-cta">
              <button type="button" className="yomi-button yomi-button-secondary" onClick={() => setShowAppearance(true)}>Change appearance</button>
              <button type="button" className="yomi-button yomi-button-primary" onClick={onConnected}>Open my reading room <ArrowRight aria-hidden="true" /></button>
            </div>
            {testStatus !== "success" && <Link to="/browse/sources" className="yomi-onboarding-link" onClick={onConnected}>Add books</Link>}
          </section>
        )}

        {step === "opening" && (
          <section className="yomi-local-setup yomi-setup-centered" aria-live="polite">
            {javaStatus !== "missing" && serverStatus !== "error" && serverStatus !== "cancelled" ? <>
              <span className="yomi-setup-emblem"><BrandLogo /></span>
              <div className="yomi-setup-intro">
                <h1 id="welcome-title" ref={headingRef} tabIndex={-1}>{serverStatus === "running" ? "Your library is ready." : "Preparing your reading room…"}</h1>
                <p>{javaStatus === "downloading" ? "Downloading the private Java runtime…" : serverStatus === "preparing" ? "Checking or downloading the Suwayomi server…" : serverStatus === "running" ? "Your library passed its readiness check." : "Starting your local library…"}</p>
              </div>
              <div className="yomi-onboarding-progress" role="progressbar" aria-label="Preparing your library" />
              {serverStatus === "starting" && <button type="button" disabled={stopping} className="yomi-button yomi-button-secondary" onClick={() => void cancelStartup()}>Cancel startup</button>}
            </> : <>
              <span className="yomi-setup-emblem"><AlertTriangle aria-hidden="true" /></span>
              <div className="yomi-setup-intro">
                <h1 id="welcome-title" ref={headingRef} tabIndex={-1}>{serverStatus === "cancelled" ? "Library startup paused." : "Your library couldn’t start."}</h1>
                <p>{serverStatus === "cancelled" ? "Try again when you’re ready to open your local library." : friendlyStartupError(localError)}</p>
              </div>
              <div className="yomi-setup-cta"><button type="button" className="yomi-button yomi-button-secondary" onClick={() => void chooseAnotherStorage()}>Choose another folder</button><button type="button" className="yomi-button yomi-button-primary" onClick={() => void triggerRetry()}><RefreshCw aria-hidden="true" />Try again</button></div>
              <Suspense fallback={null}><StartupAttempts dataPath={serverDataPath} stage={javaStatus === "missing" ? "java" : "startup"} /></Suspense>
              <details className="yomi-error-details"><summary>Help with setup</summary><p>Retry when your connection is available. For a managed or work computer, a different folder may help.</p><button type="button" className="yomi-button yomi-button-secondary" onClick={() => void openDiagnosticLogs()}>Open setup logs</button><pre>{localError}</pre><a href="https://adoptium.net/temurin/releases/?version=21&package=jre" target="_blank" rel="noreferrer">Manual runtime download</a></details>
              <button type="button" className="yomi-onboarding-link" onClick={() => setMockMode(true)}>Explore the demo while you wait</button>
            </>}
          </section>
        )}

        <footer className="yomi-welcome-footer">
          <span>Your books. Your reading room.</span>
          <span className="yomi-onboarding-step">
            {step === "appearance" ? "Page I of III" : step === "complete" ? "Page III of III" : step === "opening" ? "Opening…" : "Page II of III"}
          </span>
        </footer>
      </main>
    </div>
  );
}

function SidebarNavIcon({ icon: Icon, selected }: { icon: NavItem["icon"]; selected: boolean }) {
  const glyph = useRef<SVGSVGElement>(null);
  const previous = useRef(selected);
  useLayoutEffect(() => {
    if (previous.current === selected) return;
    previous.current = selected;
    if (glyph.current) glyph.current.dataset.navMotion = selected ? "enter" : "leave";
  }, [selected]);
  return <Icon ref={glyph} aria-hidden="true" />;
}

function ShellNavLink({ item, onNavigate }: { item: NavItem; onNavigate?: () => void }) {
  const location = useLocation();
  const { pathname } = location;
  const settingsBackdrop = item.path === "/settings" && !onNavigate && !pathname.startsWith("/settings") ? location : undefined;
  const isDiscovery = item.path === "/browse/sources" && (/^\/browse(?:\/|$)/.test(pathname) || /^\/extensions(?:\/|$)/.test(pathname));
  const Icon = item.icon;
  const { t } = useTranslation();
  const label = t(item.label);
  return (
    <NavLink
      className={({ isActive }) =>
        `yomi-nav-link group ${isActive || isDiscovery ? "is-active" : ""}`
      }
      to={item.path}
      state={settingsBackdrop ? { settingsBackdrop } : undefined}
      data-settings-launch={settingsBackdrop ? "" : undefined}
      aria-label={label}
      data-tooltip=""
      data-tooltip-side="right"
      data-nav-destination={item.label}
      onClick={onNavigate}
    >
      {({ isActive }) => (
        <>
          {onNavigate || item === settingsNav
            ? <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
            : <SidebarNavIcon icon={Icon} selected={isActive || isDiscovery} />}
          <span>{label}</span>
          {item.path === "/browse/sources" && <ExtensionUpdatesBadge />}
        </>
      )}
    </NavLink>
  );
}

function MobileNav() {
  const { t } = useTranslation();
  const { pathname, key } = useLocation();
  const [menuRoute, setMenuRoute] = useState<string>();
  const open = menuRoute === key;
  const close = () => setMenuRoute(undefined);
  const modal = useModalFocus(open, close);
  const moreActive = utilityNav.some(({ path }) => pathname === path || pathname.startsWith(path + "/"));
  const destinationClass = "flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-md px-0.5 text-center text-[11px] font-medium leading-tight focus-visible:outline focus-visible:outline-2 focus-visible:outline-yomi-jade";
  const activeClass = (active: boolean) => active ? "bg-yomi-jade/15 text-[var(--text-strong)]" : "text-[var(--text-muted)] hover:text-[var(--text-strong)]";

  useEffect(() => {
    const wide = window.matchMedia("(min-width: 1024px)");
    const changed = () => { if (wide.matches) setMenuRoute(undefined); };
    wide.addEventListener("change", changed);
    return () => wide.removeEventListener("change", changed);
  }, []);

  return <>
    <nav
      className="yomi-compact-navigation fixed inset-x-0 bottom-0 z-20 border-t px-2 pt-2 lg:hidden"
      aria-label="Mobile navigation"
    >
      <div className="grid grid-cols-5 gap-1">
        {primaryNav.map((item) => {
          const Icon = item.icon;
          const label = t(item.label);
          const discovery = item.path === "/browse/sources" && /^\/(browse|extensions)(\/|$)/.test(pathname);
          const active = discovery || pathname === item.path || pathname.startsWith(item.path + "/");
          return (
            <Link
              key={item.path}
              className={`${destinationClass} ${activeClass(active)}`}
              to={item.path}
              aria-label={label}
              aria-current={active ? "page" : undefined}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span className="max-w-full break-words">{label}</span>
            </Link>
          );
        })}
        <button type="button" aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? "compact-destinations" : undefined}
          className={`${destinationClass} ${activeClass(open || moreActive)}`} onClick={() => setMenuRoute(key)}>
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
          <span>{t("more")}</span>
        </button>
      </div>
    </nav>
    {open && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-3 lg:hidden"
      onClick={(event) => { if (event.currentTarget === event.target) close(); }}>
      <div {...modal} id="compact-destinations" role="dialog" aria-modal="true" aria-labelledby="compact-destinations-title"
        className="yomi-surface max-h-[calc(100dvh-1.5rem)] w-full max-w-sm space-y-3 overflow-auto overscroll-contain p-4 shadow-panel">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="compact-destinations-title" className="font-semibold">{t("more_destinations")}</h2>
          <button type="button" className="yomi-button yomi-button-secondary" onClick={close}>{t("close")}</button>
        </div>
        <ProfileSwitcher onSwitch={close} />
        <IncognitoSwitch />
        <div>{utilityNav.map((item) => <ShellNavLink key={item.path} item={item} onNavigate={close} />)}</div>
      </div>
    </div>}
  </>;
}

function LibrarySessionBoundary() {
  const client = useQueryClient();
  const [revision, setRevision] = useState(0);
  const [restoreRevision, setRestoreRevision] = useState(0);
  useEffect(() => {
    const changed = (event?: Event) => {
      const server = (event as CustomEvent<string> | undefined)?.detail;
      if (typeof server === "string" && (useSettingsStore.getState().mockMode || normalizeCacheServerUrl(useSettingsStore.getState().serverBaseUrl) !== server)) return;
      useDownloadStore.getState().pauseForShutdown(); client.clear(); setRevision((value) => value + 1);
    };
    window.addEventListener(LIBRARY_SESSION_EVENT, changed);
    const restoreChanged = () => { useDownloadStore.getState().pauseForShutdown(); setRestoreRevision((value) => value + 1); };
    window.addEventListener(LIBRARY_RESTORE_EVENT, restoreChanged);
    const storageChanged = (event: StorageEvent) => {
      if (event.key === "yomikura-library-sessions-v1" || event.key === REMOTE_LIBRARY_MOVES_KEY) changed();
      if (event.key === "yomikura-library-restores-v1") restoreChanged();
    };
    window.addEventListener("storage", storageChanged);
    return () => { window.removeEventListener(LIBRARY_SESSION_EVENT, changed); window.removeEventListener(LIBRARY_RESTORE_EVENT, restoreChanged); window.removeEventListener("storage", storageChanged); };
  }, [client]);
  // Keep onboarding/engine ownership mounted; only route content must restart.
  return <AppShell libraryRevision={revision} restoreRevision={restoreRevision} />;
}
export default LibrarySessionBoundary;
