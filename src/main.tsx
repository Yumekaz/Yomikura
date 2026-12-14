import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./app/App";
import type { TooltipTrigger } from "./components/ui/Tooltip";
import "./fonts.css";
import "./styles.css";
import { applyPalette, legacyPalette, paletteFor } from "./theme/palettes";
import { prepareReadingCopy, supportedLanguage } from "./locales/translations";

// Apply saved appearance before the first React paint. Native recovery can
// refine it later; local storage remains the authoritative immediate mirror.
let initialLanguage = "en";
try {
  const saved = JSON.parse(localStorage.getItem("yomikura-settings") || "null")?.state;
  const dark = saved?.themeMode !== "light" && (saved?.themeMode !== "system" || matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("light-theme", !dark);
  document.documentElement.classList.toggle("reduce-motion", saved?.reducedMotion === true);
  document.documentElement.classList.toggle("high-contrast", saved?.highContrastMode === true);
  applyPalette(document.documentElement, paletteFor(saved?.colorPalette ?? legacyPalette(saved?.accentColor)).id, dark, saved?.experience?.pureBlack === true);
  initialLanguage = supportedLanguage(saved?.language);
} catch { applyPalette(document.documentElement, "ember", true); }

const runningInTauri = "__TAURI_INTERNALS__" in window;

if (runningInTauri) {
  void import("./app/desktopQuit").then(({registerQuitCheckpoint}) => registerQuitCheckpoint())
    .catch(() => console.warn("Desktop close coordination is unavailable."));
}

// Only the website uses a service worker. Windows already retires any worker
// controlling this navigation before starting the app. Clean up leftover
// registrations and obsolete shell caches while keeping saved chapter pages.
if ("serviceWorker" in navigator && runningInTauri) {
  void navigator.serviceWorker.getRegistrations().then((registrations) => {
    registrations.forEach((registration) => void registration.unregister());
  });
  if ("caches" in window) {
    void caches.keys().then((keys) => {
      keys.filter((key) => /^yomikura-v\d+$/.test(key) || key.startsWith("yomikura-shell-")).forEach((key) => void caches.delete(key));
    });
  }
} else if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("sw.js", { updateViaCache: "none" })
      .then((reg) => {
        console.log("ServiceWorker registered successfully: ", reg.scope);
        window.dispatchEvent(new Event("yomikura:sw-ready"));
      })
      .catch((err) => {
        console.error("ServiceWorker registration failed: ", err);
      });
  });
}

const Tooltip = React.lazy(() => import("./components/ui/Tooltip").catch((error) => {
  console.warn("Could not load tooltips", error);
  return { default: () => null };
}));

function AppTooltips() {
  const [trigger, setTrigger] = React.useState<TooltipTrigger | null>(null);
  React.useEffect(() => {
    const activate = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Element) || !target.closest("[data-tooltip]")) return;
      if (event instanceof PointerEvent && event.pointerType === "touch") return;
      const keyboard = event.type === "focusin";
      if (keyboard && !target.matches(":focus-visible")) return;
      removeListeners();
      setTrigger(keyboard ? "focus" : "pointer");
    };
    const removeListeners = () => {
      document.removeEventListener("pointerover", activate, true);
      document.removeEventListener("focusin", activate, true);
    };
    document.addEventListener("pointerover", activate, true);
    document.addEventListener("focusin", activate, true);
    return removeListeners;
  }, []);
  return trigger && <React.Suspense fallback={null}><Tooltip initialTrigger={trigger} /></React.Suspense>;
}

const mountApp = () => ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter basename={new URL(document.baseURI).pathname}>
      <App />
      <AppTooltips />
    </BrowserRouter>
  </React.StrictMode>,
);
const initialReadingCopy = prepareReadingCopy(initialLanguage);
if (initialReadingCopy) void initialReadingCopy.then(mountApp);
else mountApp();
