import {useUpdateScope} from "./updateScope";
import { quietForChapterNotices } from "../../stores/chapterNoticePreferences";
import { useState, useEffect, useSyncExternalStore } from "react";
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

function subscribeToSettings(handler:()=>void){
  window.addEventListener("storage",handler);
  return ()=>window.removeEventListener("storage",handler);
}
let publishing = Promise.resolve();

function publish(desktop: boolean, count: number, valid=()=>true) {
  const setBadge = async () => {
    if (desktop) {
      const {invoke}=await import("@tauri-apps/api/core");
      await invoke("set_unread_updates", { count:valid()?count:0 });
    } else {
      const browser = navigator as AppBadging;
      if (count && valid()) await browser.setAppBadge?.(count);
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
  const scope=useUpdateScope(backend);
  const [,tick]=useState(0);
  useEffect(()=>{
    if(!chapterNotices.showBadge || !chapterNotices.quietFrom || !chapterNotices.quietUntil)return;
    const timer=setInterval(()=>tick(Date.now()),15000);
    return ()=>clearInterval(timer);
  },[chapterNotices]);
  const [hidden,setHidden]=useState(false);
  const shared=useSyncExternalStore(subscribeToSettings,()=>scope.sharedAllowed(true));
  const canPublish = desktop || installed;
  const allowed = shared && canPublish && !hidden && scope.valid && ready && connected && !!backend?.libraryId && !backend.isDemo &&
    chapterNotices.showBadge && !quietForChapterNotices(chapterNotices,new Date()) && !incognito && !privacyCurtain && !(chapterNotices.respectDataSaver && savingData);
  const query = useQuery({
    queryKey: ["updates", backend?.key, backend?.libraryId, "recent-unread",allowed,scope.profile,scope.auth,scope.raw,scope.scope.respectGroups ? scope.policies : null],
    queryFn: ({ signal }) => readUnreadUpdates(backend!, signal, scope),
    enabled: allowed,
    staleTime: 0, gcTime:0,
    refetchInterval: 60000,
    refetchIntervalInBackground: desktop,
    retry: false,
  });

  useEffect(() => {
    if (!canPublish) return;
    const clear = () => { setHidden(true); publish(desktop, 0); };
    const show=()=>setHidden(false);
    window.addEventListener("pageshow",show);
    window.addEventListener("pagehide", clear);
    return () => { window.removeEventListener("pageshow",show); window.removeEventListener("pagehide", clear); publish(desktop,0); };
  }, [canPublish, desktop]);

  useEffect(() => {
    let active=true;
    if (canPublish) publish(desktop, allowed && query.isSuccess && query.isFetchedAfterMount ? query.data : 0,()=>{
      const state=useSettingsStore.getState();
      const prefs=state.experience.chapterNotices;
      return active && scope.sharedAllowed(true) && scope.current() && state.connectionStatus==="connected" && prefs.showBadge &&
        !state.experience.incognito && !state.experience.privacyCurtain && !quietForChapterNotices(prefs,new Date()) &&
        !(prefs.respectDataSaver && reportsDataSaver());
    });
    return ()=>{active=false;};
  }, [desktop, canPublish, allowed, query.isSuccess, query.data, query.isFetchedAfterMount,scope, backend?.key, backend?.libraryId]);
  return null;
}
