import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useSettingsStore } from "../stores/useSettingsStore";

const destinations = new Set(["library", "updates", "downloads"]);

export default function DesktopLaunch() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const ready = useSettingsStore((state) => state.hasHydrated);
  const route = useRef({ navigate, pathname });
  route.current = { navigate, pathname };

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
          const destination = await invoke<string | null>("take_desktop_destination");
          if (mounted && destination && destinations.has(destination) && route.current.pathname !== `/${destination}`) {
            route.current.navigate(`/${destination}`);
          }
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
