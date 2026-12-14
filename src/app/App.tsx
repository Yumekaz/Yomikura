import { Link, Navigate, Route, Routes, UNSAFE_LocationContext, useLocation, useNavigationType, useParams, type Location } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, Suspense, useLayoutEffect, useRef, type ReactNode } from "react";
import { FeedbackProvider } from "../components/ui/FeedbackProvider";
import { NavigationScroll } from "./NavigationScroll";
import { BookNavigation } from "./BookNavigation";
import { PrivacyGuard } from "../components/PrivacyGuard";
import { useBlockedStorageUpgrades } from "../api/suwayomi/deviceDatabase";
import { useTranslation } from "../hooks/useTranslation";
import { startRoutes } from "../stores/navigationPreferences";
import { destinationTitle } from "./destinationTitle";
import { isTauri, useSettingsStore } from "../stores/useSettingsStore";
import type { TranslationKey } from "../locales/translations";

const AppShell = lazy(() => import("../components/layout/AppShell"));
const SettingsPage = lazy(() => import("../pages/SettingsPage"));
const LibraryPage = lazy(() => import("../features/library/LibraryPage"));
const MangaDetailPage = lazy(() => import("../features/manga/MangaDetailPage"));
const ReaderPage = lazy(() => import("../features/reader/ReaderPage"));
const SourcesPage = lazy(() => import("../features/browse/SourcesPage"));
const SourceBrowsePage = lazy(() => import("../features/browse/SourceBrowsePage"));
const SourcePrefsPage = lazy(() => import("../features/browse/SourcePrefsPage"));
const GlobalSearchPage = lazy(() => import("../features/browse/GlobalSearchPage"));
const ExtensionsPage = lazy(() => import("../features/extensions/ExtensionsPage"));
const ReposPage = lazy(() => import("../features/extensions/ReposPage"));
const UpdatesPage = lazy(() => import("../features/updates/UpdatesPage"));
const HistoryPage = lazy(() => import("../features/history/HistoryPage"));
const DownloadsPage = lazy(() => import("../features/downloads/DownloadsPage"));
const InsightsPage = lazy(() => import("../features/insights/InsightsPage"));
const BrowserSetupPage = lazy(() => import("../features/setup/BrowserSetupPage"));
const DesktopLaunch = lazy(() => import("./DesktopLaunch"));
const BrowserExternalOpen = lazy(() => import("./BrowserExternalOpen"));
const SharedTitlePage = lazy(() => import("./SharedTitlePage"));
const AmbientUnreadUpdates = lazy(() => import("../features/updates/AmbientUnreadUpdates"));
const BookShortcutPage = lazy(() => import("../features/manga/BookShortcutPage"));

const screens = {
  library: LibraryPage, updates: UpdatesPage, history: HistoryPage, downloads: DownloadsPage,
  browse: SourcesPage, "browse/sources": SourcesPage, "browse/search": GlobalSearchPage,
  extensions: ExtensionsPage, "browse/extensions": ExtensionsPage,
  "extensions/repos": ReposPage, "browse/extension-repos": ReposPage,
  settings: SettingsPage, "settings/:section": SettingsPage, setup: BrowserSetupPage,
  statistics: InsightsPage, upcoming: InsightsPage, "open-book": BookShortcutPage,
};

// Device caches and a loopback/LAN engine can remain usable when the browser
// reports offline. Let the actual request and each feature's fallback decide.
const queryClient = new QueryClient({ defaultOptions: { queries: { networkMode: "always" }, mutations: { networkMode: "always" } } });

function MissingPage({ title = "page_not_found" }: { title?: TranslationKey }) {
  const { t } = useTranslation();
  return <section className="yomi-route-empty"><h1>{t(title)}</h1><p>{t("check_reading_link")}</p>
    <Link to="/library" className="yomi-button yomi-button-primary">{t("open_library")}</Link>
  </section>;
}

function ReadingRoute({ parameter, children }: { parameter: "mangaId" | "chapterId"; children: ReactNode }) {
  const id = useParams()[parameter];
  if (id && /^\d+$/.test(id) && Number(id) <= 2147483647) return children;
  return <MissingPage title={parameter === "mangaId" ? "invalid_book_link" : "invalid_chapter_link"} />;
}

function StartScreen() {
  const ready = useSettingsStore(state => state.hasHydrated);
  const start = useSettingsStore(state => state.experience.navigation.start);
  return ready ? <Navigate to={startRoutes[start]} replace /> : null;
}

function WebTitle() {
  const { pathname } = useLocation();
  const { t } = useTranslation();
  const privateTitle = useSettingsStore(s => !s.hasHydrated || s.experience.incognito || s.experience.privacyCurtain);
  const key = privateTitle ? undefined : destinationTitle(pathname);
  const title = key ? t(key) + " · Yomikura" : "Yomikura";
  useLayoutEffect(() => { document.title = title; }, [title]);
  return null;
}

function App() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const backdrop = location.pathname.startsWith("/settings") ? location.state?.settingsBackdrop as Location | undefined : undefined;
  const windowed = !!backdrop;
  const workspace = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = workspace.current;
    if (!windowed || !element) return;
    const trigger = element.querySelector<HTMLElement>(":focus");
    element.inert = true;
    return () => {
      element.inert = false;
      requestAnimationFrame(() => (trigger?.isConnected ? trigger : element.querySelector<HTMLElement>("[data-prefs]"))?.focus({ preventScroll: true }));
    };
  }, [windowed]);
  const storageWaiting = useBlockedStorageUpgrades((count) => count > 0);
  const { language, t } = useTranslation();
  useLayoutEffect(() => { document.documentElement.lang = language; }, [language]);
  return (
    <QueryClientProvider client={queryClient}>
      {!isTauri() && <WebTitle />}
      <NavigationScroll />
      <PrivacyGuard><FeedbackProvider><BookNavigation>
      <Suspense fallback={null}><AmbientUnreadUpdates /></Suspense>
      <Suspense fallback={null}>{isTauri() ? <DesktopLaunch /> : <BrowserExternalOpen />}</Suspense>
      {storageWaiting && <aside className="yomi-content-surface fixed inset-x-4 bottom-24 z-50 mx-auto max-w-lg p-4 text-sm" role="status" aria-label="Saved data update">
        <strong>Saved data update is waiting</strong>
        <p>Close your other Yomikura tabs or windows. The update will continue here.</p>
      </aside>}
      <Suspense fallback={<div className="yomi-launch" role="status" aria-label="Loading Yomikura"><img src="yomikura-logo.png" alt="" /></div>}>
      <div ref={workspace} className="contents">
      <UNSAFE_LocationContext.Provider value={{ location: backdrop ?? location, navigationType }}>
      <Routes>
        <Route path="/" element={<StartScreen />} />
        <Route path="/open-store" element={<p role="status" className="yomi-workspace">{t("opening_store_invitation")}</p>} />
        <Route path="/open-title" element={<SharedTitlePage />} />
        <Route element={<AppShell />}>
          {Object.entries(screens).map(([path, Screen]) => <Route key={path} path={path} element={<Screen />} />)}
          <Route path="/manga/:mangaId" element={<ReadingRoute parameter="mangaId"><MangaDetailPage /></ReadingRoute>} />
          <Route path="/browse/:sourceId" element={<SourceBrowsePage />} />
          <Route path="/browse/source/:sourceId/settings" element={<SourcePrefsPage />} />
          <Route path="/reader/:chapterId" element={<ReadingRoute parameter="chapterId"><ReaderPage /></ReadingRoute>} />
        </Route>
        <Route path="*" element={<main><MissingPage /></main>} />
      </Routes>
      </UNSAFE_LocationContext.Provider>
      </div>
      {windowed && <Suspense fallback={<div className="yomi-settings-backdrop yomi-launch" role="status" aria-label="Loading Settings"><img src="yomikura-logo.png" alt="" /></div>}>
        <Routes>
          <Route path="/settings/:section?" element={<SettingsPage windowed />} />
        </Routes>
      </Suspense>}
      </Suspense>
      </BookNavigation></FeedbackProvider></PrivacyGuard>
    </QueryClientProvider>
  );
}

export default App;
