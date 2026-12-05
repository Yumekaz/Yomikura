import { useEffect, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { readUnreadUpdates } from "./unreadUpdates";

type AppBadging = { setAppBadge?: (count: number) => Promise<void>; clearAppBadge?: () => Promise<void> };

function subscribeToInstalledMode(listener: () => void) {
  const installed = window.matchMedia("(display-mode: standalone)");
  installed.addEventListener("change", listener);
  return () => installed.removeEventListener("change", listener);
}

function installedWithBadge() {
  const browser = navigator as AppBadging;
  return window.matchMedia("(display-mode: standalone)").matches && !!browser.setAppBadge && !!browser.clearAppBadge;
}

function subscribeToDataSaver(listener: () => void) {
  const connection = (navigator as Navigator & { connection?: EventTarget }).connection;
  connection?.addEventListener?.("change", listener);
  return () => connection?.removeEventListener?.("change", listener);
}

const reportsDataSaver = () => (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;

let publishing = Promise.resolve();

function publish(desktop: boolean, count: number) {
  const setBadge = async () => {
    if (desktop) {
      await (await import("@tauri-apps/api/core")).invoke("set_unread_updates", { count });
    } else {
      const browser = navigator as AppBadging;
      if (count) await browser.setAppBadge?.(count);
      else await browser.clearAppBadge?.();
    }
  };
  publishing = publishing.then(setBadge, setBadge).catch(() => undefined);
}

export default function AmbientUnreadUpdates() {
  const desktop = isTauri();
  const installed = useSyncExternalStore(subscribeToInstalledMode, installedWithBadge);
  const savingData = useSyncExternalStore(subscribeToDataSaver, reportsDataSaver);
  const ready = useSettingsStore((state) => state.hasHydrated);
  const connected = useSettingsStore((state) => state.connectionStatus === "connected");
  const { incognito, privacyCurtain, chapterNotices } = useSettingsStore((state) => state.experience);
  const backend = useProgressBackend();
  const canPublish = desktop || installed;
  const allowed = canPublish && ready && connected && !!backend?.libraryId && !backend.isDemo &&
    chapterNotices.showBadge && !incognito && !privacyCurtain && !(chapterNotices.respectDataSaver && savingData);
  const query = useQuery({
    queryKey: ["updates", backend?.key, backend?.libraryId, "recent-unread"],
    queryFn: ({ signal }) => readUnreadUpdates(backend!, signal),
    enabled: allowed,
    staleTime: 40000,
    refetchInterval: 60000,
    refetchIntervalInBackground: desktop,
    retry: false,
  });

  useEffect(() => {
    if (!canPublish) return;
    const clear = () => { publish(desktop, 0); };
    window.addEventListener("pagehide", clear);
    return () => { window.removeEventListener("pagehide", clear); clear(); };
  }, [canPublish, desktop]);

  useEffect(() => {
    if (canPublish) publish(desktop, allowed && query.isSuccess ? query.data : 0);
  }, [desktop, canPublish, allowed, query.isSuccess, query.data, backend?.key, backend?.libraryId]);
  return null;
}
