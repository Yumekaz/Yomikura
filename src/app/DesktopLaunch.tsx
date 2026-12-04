import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useSettingsStore } from "../stores/useSettingsStore";
import { validBookShortcutToken } from "../features/manga/bookShortcuts";

const destinations = new Map([
  ["library", "/library"], ["updates", "/updates"], ["history", "/history"],
  ["discover", "/browse/sources"], ["extensions", "/extensions"], ["downloads", "/downloads"],
]);

export default function DesktopLaunch() {
  const navigate = useNavigate();
  const { pathname, hash } = useLocation();
  const ready = useSettingsStore((state) => state.hasHydrated);
  const route = useRef({ navigate, pathname, hash });
  route.current = { navigate, pathname, hash };

  useEffect(() => {
    if (!ready) return;
    let mounted = true;
    let unsubscribe: (() => void) | undefined;
    void (async () => {
      const [{ invoke }, { listen }] = await Promise.all([import("@tauri-apps/api/core"), import("@tauri-apps/api/event")]);
      if (!mounted) return;
      let requests = Promise.resolve();
      const openPending = () => {
        requests = requests.then(async () => {
          if (!mounted) return;
          const destination = await invoke<string | { book: string } | null>("take_desktop_destination");
          if (!mounted || !destination) return;
          const path = typeof destination === "string" ? destinations.get(destination)
            : validBookShortcutToken(destination.book) ? `/open-book#${destination.book}` : undefined;
          if (path && route.current.pathname + route.current.hash !== path) route.current.navigate(path);
        }).catch(console.error);
      };
      unsubscribe = await listen("yomikura-destination-ready", openPending);
      if (mounted) openPending();
      else unsubscribe();
    })().catch(console.error);
    return () => { mounted = false; unsubscribe?.(); };
  }, [ready]);

  return null;
}
