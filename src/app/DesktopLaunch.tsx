import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useSettingsStore } from "../stores/useSettingsStore";
import { validBookShortcutToken } from "../features/manga/bookShortcuts";
import { openStoreInvitation, useExternalOpen } from "./externalOpen";
import { stageSharedSearchDraft } from "./sharedSearchDraft";

type DesktopDestination = string | { book: string } | { store: string } | { search: string | null } | { backup: { name: string; id: number } };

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
          const destination = await invoke<DesktopDestination | null>("take_desktop_destination");
          if (!mounted || !destination) return;
          let path;
          if (typeof destination === "string") path = destinations.get(destination);
          else if ("search" in destination) {
            stageSharedSearchDraft(destination.search);
            route.current.navigate("/browse/search");
            return;
          } else if ("backup" in destination) {
            const { name, id } = destination.backup;
            useExternalOpen.setState({
              kind: "backup", name, read: async () => new File([await invoke<ArrayBuffer>("read_opened_backup", { id })], name),
              discard: () => { void invoke("discard_opened_backup", { id }).catch(() => undefined); },
            }, true);
            path = "/settings/backup";
          } else if ("store" in destination) {
            useExternalOpen.setState(openStoreInvitation(destination.store), true);
            path = "/extensions/repos";
          } else if (validBookShortcutToken(destination.book)) path = `/open-book#${destination.book}`;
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
