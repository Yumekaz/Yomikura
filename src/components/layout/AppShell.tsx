import { quickOwner } from "../../app/quickDraft";
import { flushSync } from "react-dom";
import { ThemedSelect } from "../ui/ThemedSelect";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Search, BookOpen, Server, Globe, Check, CircleCheck, ArrowUpRight, ArrowLeft, ArrowRight, Loader2, Sparkles, RefreshCw, AlertTriangle, CloudOff, MoreHorizontal, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { Link, NavLink, Outlet, useHref, useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { desktopNav, tabItems, settingsNav, type NavItem } from "../../app/navigation";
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
import { readerShortcutAllowed } from "../../features/reader/readerKeyboard";
import { LibraryUpdateNotice } from "../library/LibraryUpdateNotice";
import { IncognitoBanner, IncognitoSwitch } from "../IncognitoReading";
import { ReadingModeNotice } from "../ReadingModeNotice";
import { BrandLogo, SidebarCompanion, SanctuaryArt } from "../Brand";
import { applyPalette } from "../../theme/palettes";
import type { FolderChoice } from "../onboarding/ReadingRoom";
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

// The setup screens share one lazy import. The native lifecycle owner stays mounted.
const loadRoom = () => import("../onboarding/ReadingRoom");
const PageMark = lazy(() => loadRoom().then(room => ({ default: room.PageMark })));
const RoomChoices = lazy(() => loadRoom().then(room => ({ default: room.RoomChoices })));
const DesktopChoices = lazy(() => loadRoom().then(room => ({ default: room.DesktopChoices })));
const SetupSteps = lazy(() => loadRoom().then(room => ({ default: room.SetupSteps })));
const RoomSummary = lazy(() => loadRoom().then(room => ({ default: room.RoomSummary })));
const ReaderShortcutHelp = lazy(async () => ({ default: (await import("../../features/reader/ReaderShortcutHelp")).ReaderShortcutHelp }));
const QuickOpen = lazy(() => import("../../app/QuickOpen"));
const LibrarySignIn = lazy(() => import("../settings/DesktopSignIn"));
const StartupAttempts = lazy(() => import("../settings/StartupAttempts"));

function ProfileSwitcher({ onSwitch }: { onSwitch?: () => void }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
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
          if (value !== activeProfileId && pathname.startsWith("/browse/")) navigate("/browse/sources", { replace: true });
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

function AppShell({ libraryRevision = 0, restoreRevision = 0 }: { libraryRevision?: number; restoreRevision?: number }) {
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

  const [quick, setQuick] = useState<{ key: string; owner: string }>();
  const openQuick = useCallback(() => setQuick({ key: location.key, owner: quickOwner() }), [location.key]);
  useEffect(() => { setQuick(undefined); }, [location.key, activeProfileId, serverBaseUrl, mockMode, libraryRevision]);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const navigation = useSettingsStore(state => state.experience.navigation);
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
      if (e.repeat || e.isComposing || e.keyCode === 229 || e.defaultPrevented ||
        !document.querySelector(".yomi-app-shell") || document.querySelector(
          '.yomi-privacy-curtain, [aria-modal="true"], dialog[open], .yomi-app-shell [role="combobox"][aria-expanded="true"], .yomi-toolbar-button[aria-expanded="true"], .source-picker, .yomi-selection-bar, .yomi-settings-backdrop'
        )) return;
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.getModifierState("AltGraph")) {
        if (e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable],[role="textbox"],[role="combobox"],[role="menu"],[role="listbox"],[role="slider"]')) return;
        const destination = desktopNav[Number(e.key) - 1];
        if (!destination && e.key.toLowerCase() !== "k") return;
        e.preventDefault();
        if (destination) navigate(destination.path);
        else openQuick();
      } else if (e.key === "?" && readerShortcutAllowed(e)) {
        e.preventDefault();
        setShowShortcuts(true);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [openQuick, location.pathname, showShortcuts, navigate]);

  const setupWasActive = useRef(false);
  useEffect(() => {
    const leavingSetup = setupWasActive.current && !setupActive;
    setupWasActive.current = setupActive;
    // Demo mode is an explicit user choice. A healthy local server must not
    // silently switch the application back to live data on the next load.
    // Explicit first-run setup owns its connection and library marker.
    if (hasHydrated && !mockMode && !ownsLocalProfile && !setupActive && !leavingSetup) {
      void testConnection();
    }
  }, [activeProfileId, hasHydrated, mockMode, ownsLocalProfile, serverBaseUrl, setupActive, testConnection]);

  useEffect(() => {
    if (!hasHydrated || (!mockMode && connectionStatus !== "connected")) return;
    void useDownloadStore.getState().restoreDownloadJobs();
  }, [connectionStatus, hasHydrated, mockMode, serverBaseUrl, libraryRevision, restoreRevision]);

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
    <>{backgroundStartup}<div data-rail={navigation.right ? "right" : "left"} className={"yomi-app-shell text-slate-100" + (railCollapsed ? " yomi-rail-compact" : "")}>
      <a href={mainContentHref} className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:bg-white focus:px-4 focus:py-2 focus:text-ink-950">{t("skip_content")}</a>
      <aside className="yomi-sidebar">
        <div className="yomi-rail-heading">
          <BrandLockup />
          <button type="button" className="yomi-icon-button" aria-controls="yomikura-rail-links" aria-expanded={!railCollapsed}
            aria-label={t(railCollapsed ? "nav_expand" : "nav_collapse")} data-tooltip="" onClick={toggleRail}>
            {railCollapsed ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
          </button>
        </div>

        {/* Profile Switcher */}
        <div className="yomi-profile-switcher">
          <ProfileSwitcher />
        </div>

        <nav className="yomi-primary-nav" id="yomikura-rail-links" aria-label={t("nav_primary")}>
          {desktopNav.map((item) => (
            <ShellNavLink key={item.path} item={item} />
          ))}
        </nav>
        {navigation.quick && <QuickButton open={openQuick} />}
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
            {!ownsLocalProfile && !isSettingsRoute && /sign in|sign-in/i.test(errorMessage ?? "") &&
              <Link className="yomi-text-link" to="/settings/connection#library-login">Sign in</Link>}
            <button type="button" className="yomi-button yomi-button-secondary" disabled={connectionStatus === "testing"} onClick={() => void testConnection()}>{t(connectionStatus === "testing" ? "reconnecting" : "reconnect")}</button>
          </div>
        )}
        {!isGuideRoute && <RestoreRecoveryPanel />}
        <ErrorBoundary key={isGuideRoute ? "browser-setup-guide" : `${serverBaseUrl}::${mockMode}::${libraryRevision}`} resetKey={location.key}>
          <Outlet />
        </ErrorBoundary>
      </main>
      <MobileNav openQuick={openQuick} />
      {quick?.key === location.key && <Suspense fallback={null}>
        <QuickOpen owner={quick.owner} close={() => setQuick(undefined)} />
      </Suspense>}
      {showShortcuts && <Suspense fallback={null}><ReaderShortcutHelp onClose={() => setShowShortcuts(false)} /></Suspense>}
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
  const { serverDataPath, setServerDataPath, managedLibraryProfileId, activeProfileId, portableMode } = useSettingsStore();
  const { themeMode, colorPalette, experience, setThemeMode, setColorPalette, updateExperience, highContrastMode } = useSettingsStore();
  const inTauri = isTauri();
  const [showAppearance, setShowAppearance] = useState(true);
  const [showCompletion, setShowCompletion] = useState(false);
  const [connectExisting, setConnectExisting] = useState(!inTauri);
  const [folder, setFolder] = useState<FolderChoice>({ kind: "default" });
  const [previewPaper, setPreviewPaper] = useState(() =>
    !background && !serverDataPath && colorPalette === "ember" && themeMode === "dark" && !experience.pureBlack && !highContrastMode
  );
  const appearance = previewPaper ? "light" : themeMode === "dark" && experience.pureBlack ? "black" : themeMode;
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
  useEffect(() => {
    if (!background || !inTauri) return;
    const restart = () => setRetryEpoch(value => value + 1);
    window.addEventListener("yomikura:restart-after-reset", restart);
    return () => window.removeEventListener("yomikura:restart-after-reset", restart);
  }, [background, inTauri]);
  const stopAttempt = useRef<() => Promise<void>>(async () => {});

  const showAppearanceStep = showAppearance && (currentStep !== "backend" || showCompletion);
  const step = showAppearanceStep ? "appearance" : showCompletion ? "complete" : currentStep === "backend" ? "opening" : "library";
  const [detected, setDetected] = useState(false);
  const addressEdited = useRef(false);
  const busy = checkingFolder || checkingAddress || testStatus === "testing";

  useEffect(() => {
    if (inTauri || background || step !== "library" || inputUrl || addressEdited.current || busy) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 4000);
    void loadRoom().then(room => room.detectHostedLibrary(controller.signal)).then((origin) => {
      if (!origin || controller.signal.aborted || addressEdited.current) return;
      setInputUrl(origin);
      setDetected(true);
    });
    return () => { controller.abort(); window.clearTimeout(timeout); };
  }, [inTauri, background, step, inputUrl, busy]);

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

  // Recheck the initiating profile after a native picker, validation or hosted probe.
  const stillChoosingLibrary = () => {
    const current = useSettingsStore.getState();
    return headingRef.current?.isConnected && current.activeProfileId === activeProfileId &&
      current.serverBaseUrl === serverBaseUrl && !current.mockMode;
  };

  const prepareLibraryFolder = async (resolveFolder: () => Promise<string | null>, portableMode = false) => {
    setCheckingFolder(true);
    setLocalError("");
    try {
      const path = await resolveFolder();
      if (!path) return;
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("validate_library_folder", { dataPath: path, forStartup: true });
      if (!stillChoosingLibrary()) return;
      flushSync(onBeginSetup);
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

  const selectLocation = async (kind: FolderChoice["kind"]) => {
    setLocalError("");
    if (kind !== "custom") {
      setFolder({ kind });
      return true;
    }
    setCheckingFolder(true);
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const selected = await invoke<import("../../hooks/useStorageLocations").DiskLocation | null>("choose_library_location");
      if (!selected || !stillChoosingLibrary()) return false;
      setFolder({ kind, path: selected.path, availableBytes: selected.availableBytes });
      return true;
    } catch (error) {
      setLocalError(String(error));
      return false;
    } finally {
      setCheckingFolder(false);
    }
  };

  const startLibrary = () => prepareLibraryFolder(async () => {
    if (folder.kind === "custom") return folder.path;
    if (folder.kind === "portable") {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<string>("get_portable_data_path");
    }
    const { appLocalDataDir } = await import("@tauri-apps/api/path");
    const localData = await appLocalDataDir();
    return `${localData.replace(/[\\/]+$/, "")}/server-data`.replace(/\\/g, "/");
  }, folder.kind === "portable");

  const needsSignIn = testStatus === "error" && /sign in to the selected library|sign in again/i.test(localError);
  const draft = validateServerBaseUrl(inputUrl);
  const selectedAddress = validateServerBaseUrl(serverBaseUrl);
  const resetConnectionFeedback = () => {
    setDetected(false);
    setCheckedAddress(undefined);
    setTestStatus("idle");
    setLocalError("");
  };

  const handleCheckAddress = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (detected) return;
    if (checkingAddress || testStatus === "testing") return;
    resetConnectionFeedback();
    setCheckingAddress(true);
    try {
      const address = await probeServerConnection(inputUrl);
      if (stillChoosingLibrary()) setCheckedAddress(address);
    } catch {
      setTestStatus("error");
      if (inTauri && /^https:\/\//i.test(inputUrl) && validateServerBaseUrl(inputUrl).valid)
        setLocalError("For a protected HTTPS server, select this address and sign in.");
    } finally {
      setCheckingAddress(false);
    }
  };

  const handleTestAndSave = async (protectedAddress?:string) => {
    if ((!checkedAddress && !detected && !protectedAddress) || busy) return;

    setTestStatus("testing");
    setLocalError("");
    try {
      const address = protectedAddress ?? checkedAddress ?? await probeServerConnection(inputUrl);
      if (!stillChoosingLibrary()) {
        setTestStatus("idle");
        return;
      }
      // After an asynchronous probe, Zustand can re-render the shell before
      // React commits setupActive. Claim setup before switching the endpoint.
      flushSync(onBeginSetup);
      const settings = useSettingsStore.getState();
      const existing = settings.profiles.find(profile => {
        const url = validateServerBaseUrl(profile.url);
        return url.valid && url.normalizedUrl === address && profile.id !== managedLibraryProfileId;
      });
      if (existing) settings.setActiveProfileId(existing.id);
      else if (inTauri && managedLibraryProfileId === activeProfileId || activeProfileId !== "default" || serverBaseUrl !== DEFAULT_SERVER_BASE_URL && !!serverBaseUrl)
        settings.addProfile("Connected library", address);
      else setServerBaseUrl(address);
      if (protectedAddress) {
        setLocalError("Sign in to the selected library.");
        setTestStatus("error");
        return;
      }
      const ok = await testConnection();
      if (ok) {
        setTestStatus("success");
        setShowCompletion(true);
      } else {
        setTestStatus("error");
        setLocalError(useSettingsStore.getState().errorMessage || errorMessage || "Failed to reach Suwayomi server.");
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
    <Suspense fallback={<div className="yomi-launch" role="status">Opening setup…</div>}>
    <div className="yomi-onboarding" ref={previewPalette}>
      <div className="yomi-welcome-art" aria-hidden="true">
        <SanctuaryArt appearance={appearance} pureBlack={experience.pureBlack} />
        <div className="room-caption">
          <div><svg viewBox="0 0 40 41" fill="currentColor"><path d="M19 39l1-12-11 3 1-4L1 19l4-1-1-7 7 4 2-3 3 7-1-14 3 2L21 0l3 8 4-2-4 14 6-8 1 4 8-3-3 7 3 1-11 6 1 4-8-4v12Z" /></svg></div>
          Stories feel brighter here.
        </div>
      </div>
      <main className="yomi-setup-panel" data-setup-step={step} id="main-content" aria-labelledby="welcome-title">
        <header>
          <div className="room-brand"><BrandLogo />Yomikura</div>
          {step !== "complete" && step !== "opening" && !showCompletion &&
            <button type="button" aria-label="Try demo · Explore Demo Library" disabled={busy} onClick={() => setMockMode(true)}>
              <BookOpen aria-hidden="true" />Try demo
            </button>}
        </header>

        {step === "appearance" && (
          <section>
            <PageMark page={1} />
            <h1 id="welcome-title" ref={headingRef} tabIndex={-1}>Make yourself <em>at home.</em></h1>
            <p className="room-intro">Choose the light and colors for your reading room.</p>
            <RoomChoices appearance={appearance} palette={colorPalette} onPalette={setColorPalette} onLight={(mode) => {
              setPreviewPaper(false);
              setThemeMode(mode === "black" ? "dark" : mode);
              updateExperience({ pureBlack: mode === "black" });
            }} />
            <div className="yomi-setup-cta">
              {!showCompletion && <button type="button" onClick={() => finishAppearance(false)}>Skip to library setup</button>}
              <button type="button" className="yomi-button yomi-button-primary" onClick={() => finishAppearance(true)}>
                {showCompletion ? "Back to summary" : "Continue"} <ArrowRight aria-hidden="true" />
              </button>
            </div>
          </section>
        )}

        {step === "library" && (
          <section>
            <PageMark page={2} />
            <h1 id="welcome-title" ref={headingRef} tabIndex={-1}>{inTauri ? "Set up" : "Connect"} your <em>library.</em></h1>
            <p className="room-intro">{inTauri ? "Start a new library here or bring one you already use." :
              "Connect to your Suwayomi server to access your books, reading progress and downloads."}</p>
            {inTauri && <DesktopChoices remote={connectExisting} busy={busy} folder={folder} onFolder={selectLocation}
              onRemote={(remote) => {
                resetConnectionFeedback();
                if (remote && !inputUrl.trim()) setInputUrl(DEFAULT_SERVER_BASE_URL);
                setConnectExisting(remote);
              }} />}
            {connectExisting ? (
              <form id="welcome-connect-form" onSubmit={handleCheckAddress}>
                <label htmlFor="welcome-library-address">{inTauri ? "Library address" : "Server address"}</label>
                <div className="room-address">
                  <Globe aria-hidden="true" />
                  <input id="welcome-library-address" type="url" required autoComplete="off" spellCheck={false}
                    placeholder="http://127.0.0.1:4567" aria-invalid={testStatus === "error" || undefined}
                    aria-describedby="welcome-address-status" value={inputUrl} disabled={busy}
                    onChange={(event) => { addressEdited.current = true; setInputUrl(event.target.value); resetConnectionFeedback(); }} />
                  {!detected && <button type="submit" disabled={busy || !inputUrl.trim() || (!!checkedAddress && testStatus !== "error")}>
                    {checkingAddress ? "Checking…" : checkedAddress && testStatus !== "error" ? <><Check aria-hidden="true" />Found</> : "Check"}
                  </button>}
                </div>
                <p id="welcome-address-status" role={testStatus === "error" ? "alert" : "status"}
                  className={testStatus === "error" ? "yomi-setup-error" : checkedAddress || detected ? "room-found" : undefined}>
                  {needsSignIn ? "Sign in to open this library." : testStatus === "error" ? "We couldn’t reach your library. Check the address and try again." :
                    detected ? <><CircleCheck aria-hidden="true" />Suwayomi detected at this address</> : checkedAddress ? "Library found. You can use this address." : "Check your address before connecting."}
                </p>
                {testStatus === "error" && !needsSignIn && localError && <details className="yomi-error-details"><summary>Technical details</summary><pre>{localError}</pre></details>}
              </form>
            ) : localError && <p className="yomi-setup-error" role="alert">{localError}</p>}
            {connectExisting && testStatus === "error" && draft.valid && (
              selectedAddress.valid && draft.normalizedUrl === selectedAddress.normalizedUrl && activeProfileId !== managedLibraryProfileId
                ? <Suspense fallback={null}><LibrarySignIn key={activeProfileId + serverBaseUrl} profileId={activeProfileId} address={serverBaseUrl}
                    connected={() => {setTestStatus("success");setLocalError("");setShowCompletion(true);}} /></Suspense>
                : !inTauri ? <a className="yomi-text-link" href={draft.normalizedUrl + "/"} target="_blank" rel="noreferrer">Open Suwayomi to sign in, then retry</a> : draft.normalizedUrl.startsWith("https://") && <button type="button" className="yomi-text-link"
                    onClick={() => void handleTestAndSave(draft.normalizedUrl)}>Use this HTTPS address and sign in</button>
            )}
            <div className="yomi-setup-cta">
              <button type="button" disabled={busy} onClick={() => setShowAppearance(true)}><ArrowLeft aria-hidden="true" />Back</button>
              {connectExisting ? (
                <button type="button" onClick={() => void handleTestAndSave()} disabled={(!checkedAddress && !detected) || busy} className="yomi-button yomi-button-primary">
                  {testStatus === "testing" ? <><Loader2 className="animate-spin" aria-hidden="true" />Connecting…</> :
                    <>{needsSignIn ? "Retry connection" : inTauri ? "Use this library" : "Connect to library"} <ArrowRight aria-hidden="true" /></>}
                </button>
              ) : (
                <button type="button" disabled={busy} onClick={() => void startLibrary()} className="yomi-button yomi-button-primary">
                  Set up my library <ArrowRight aria-hidden="true" />
                </button>
              )}
            </div>
            {connectExisting && !busy && <div className="room-guide">Need help getting started?
              <Link to={inTauri ? "/settings/connection" : "/setup"}>{inTauri ? "Open sign-in settings" : "View setup guide"} <ArrowUpRight aria-hidden="true" /></Link>
            </div>}
          </section>
        )}

        {step === "complete" && (
          <section>
            <PageMark page={3} />
            <h1 id="welcome-title" ref={headingRef} tabIndex={-1}>You’re <em>all set.</em></h1>
            <p className="room-intro">{testStatus === "success" ? "Your existing library is connected." : "Your private library is ready."}</p>
            <RoomSummary palette={colorPalette} appearance={appearance} remote={testStatus === "success"} portable={portableMode} />
            <div className="yomi-setup-cta">
              <button type="button" onClick={() => setShowAppearance(true)}><ArrowLeft aria-hidden="true" />Change appearance</button>
              <button type="button" className="yomi-button yomi-button-primary" onClick={onConnected}>Open my reading room <ArrowRight aria-hidden="true" /></button>
            </div>
            {testStatus !== "success" && <div className="room-guide">Have comics ready? <Link to="/browse/sources" onClick={onConnected}>Add books <ArrowRight aria-hidden="true" /></Link></div>}
          </section>
        )}

        {step === "opening" && (
          <section className="yomi-local-setup" aria-live="polite">
            <PageMark page={2} />
            {javaStatus !== "missing" && serverStatus !== "error" && serverStatus !== "cancelled" ? <>
              <h1 id="welcome-title" ref={headingRef} tabIndex={-1}>{serverStatus === "running" ? "Your library is ready." : <>Preparing your <em>reading room.</em></>}</h1>
              <p className="room-intro">{serverStatus === "running" ? "Your library passed its readiness check." :
                javaStatus === "downloading" ? "Downloading and installing Java for Yomikura…" :
                "First setup can take a few minutes. Keep Yomikura open while we get everything ready."}</p>
              <SetupSteps java={javaStatus} server={serverStatus} />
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
          <span className="room-pages" aria-hidden="true">
            {[1, 2, 3].map((n) => <i key={n} data-active={n === (step === "appearance" ? 1 : step === "complete" ? 3 : 2)} />)}
          </span>
        </footer>
      </main>
    </div>
    </Suspense>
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
  const settingsBackdrop = item.path === "/settings" && !pathname.startsWith("/settings") ? location : undefined;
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
      data-prefs={settingsBackdrop ? "" : undefined}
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

function QuickButton({ open }: { open: () => void }) {
  return <button type="button" className="yomi-nav-link w-full" aria-label="Quick Open" aria-haspopup="dialog"
    aria-keyshortcuts="Alt+K" data-tooltip="Quick Open · Alt+K" data-tooltip-side="right" onClick={open}>
    <Search aria-hidden="true" /><span>Quick Open</span><span className="ml-auto text-xs">Alt K</span>
  </button>;
}

function MobileNav({ openQuick }: { openQuick: () => void }) {
  const { t } = useTranslation();
  const { pathname, key } = useLocation();
  const [menuRoute, setMenuRoute] = useState<string>();
  const open = menuRoute === key;
  const close = () => setMenuRoute(undefined);
  const modal = useModalFocus(open, close);
  const navigation = useSettingsStore(state => state.experience.navigation);
  const primaryNav = navigation.compact.map(key => tabItems[key]);
  const utilityNav = [...desktopNav.filter(item => !primaryNav.includes(item)), settingsNav];
  const moreActive = utilityNav.some(({ path }) => pathname === path || pathname.startsWith(path + "/") || path === "/browse/sources" && /^\/(browse|extensions)(\/|$)/.test(pathname));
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
      className="yomi-compact-navigation fixed inset-x-0 bottom-0 z-30 border-t px-2 pt-2 lg:hidden"
      aria-label={t("nav_mobile")}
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
              {(navigation.labels || active) && <span className="max-w-full break-words">{label}</span>}
            </Link>
          );
        })}
        <button type="button" aria-haspopup="dialog" aria-expanded={open} aria-label={t("more")} aria-controls={open ? "compact-destinations" : undefined}
          className={`${destinationClass} ${activeClass(open || moreActive)}`} onClick={() => setMenuRoute(key)}>
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
          {(navigation.labels || open || moreActive) && <span>{t("more")}</span>}
        </button>
      </div>
    </nav>
    {open && <div className="yomi-more-shade fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-3 lg:hidden"
      onClick={(event) => { if (event.currentTarget === event.target) close(); }}>
      <div {...modal} id="compact-destinations" role="dialog" aria-modal="true" aria-labelledby="compact-destinations-title"
        className="yomi-surface max-h-[calc(100dvh-1.5rem)] w-full max-w-sm space-y-3 overflow-auto overscroll-contain p-4 shadow-panel">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="compact-destinations-title" className="font-semibold">{t("more_destinations")}</h2>
          <button type="button" className="yomi-button yomi-button-secondary" onClick={close}>{t("close")}</button>
        </div>
        <ProfileSwitcher onSwitch={close} />
        <IncognitoSwitch />
        <QuickButton open={() => { close(); openQuick(); }} />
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
