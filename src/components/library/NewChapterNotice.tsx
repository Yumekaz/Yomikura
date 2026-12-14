import {useUpdateScope} from "../../features/updates/updateScope";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bell, X } from "lucide-react";
import { Link } from "react-router-dom";
import { CHAPTER_NOTICE_CHANGED, changeChapterNotice, chapterNotice, chapterNoticeKey, checkChapterNotice } from "../../api/suwayomi/chapterNotices";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { quietForChapterNotices } from "../../stores/chapterNoticePreferences";
import { useSettingsStore } from "../../stores/useSettingsStore";

const dataConnection = () => (navigator as Navigator & { connection?: EventTarget & { saveData?: boolean } }).connection;
const dataSaver = () => dataConnection()?.saveData === true;
function subscribeToDataSaver(listener: () => void) {
  const connection = dataConnection();
  connection?.addEventListener?.("change", listener);
  return () => connection?.removeEventListener?.("change", listener);
}
function subscribeToNotices(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener(CHAPTER_NOTICE_CHANGED, listener);
  return () => { window.removeEventListener("storage", listener); window.removeEventListener(CHAPTER_NOTICE_CHANGED, listener); };
}

export default function NewChapterNotice({ backend, completed }: { backend: ProgressBackend; completed?: number }) {
  const preferences = useSettingsStore((state) => state.experience.chapterNotices);
  const scope=useUpdateScope(backend);
  const ready=useSettingsStore(state=>state.connectionStatus==="connected" && !state.experience.incognito && !state.experience.privacyCurtain);
  const key = chapterNoticeKey(backend,scope.profile);
  const snapshot = useSyncExternalStore(subscribeToNotices, () => {
    try { return localStorage.getItem(key); } catch { return null; }
  });
  const { checked, pending } = chapterNotice(snapshot);
  const savingData = useSyncExternalStore(subscribeToDataSaver, dataSaver);
  const [, setClock] = useState(0);
  const [dismissed, setDismissed] = useState<number>();
  useEffect(()=>setDismissed(undefined),[key]);

  useEffect(() => {
    if (!pending) return;
    const refresh = () => setClock(Date.now());
    refresh();
    const timer = window.setInterval(refresh, 15_000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [pending]);

  const quiet=quietForChapterNotices(preferences,new Date());
  const shared=useSyncExternalStore(subscribeToNotices,()=>scope.sharedAllowed(false));
  const allowed=shared && ready && scope.valid && preferences.enabled && !(preferences.respectDataSaver && savingData);
  const result=useQuery({
    queryKey: ["updates", backend.key, backend.libraryId, "chapter-notice",completed,scope.profile,scope.auth,scope.raw,
      scope.scope.respectGroups ? scope.policies : null, quiet, allowed],
    queryFn: ({ signal }) => checkChapterNotice(backend, completed!, signal,scope),
    enabled: allowed && !!completed && (completed > checked || !!pending && completed===checked),
    refetchInterval: (query) => query.state.status === "error" ? 30_000 : false,
    staleTime:0,gcTime:0,
    retry: false,
  });

  if (!allowed || quiet || !pending || completed!==checked || pending === dismissed || !result.isFetchedAfterMount || result.isFetching || result.isError || !result.data?.found) return null;
  const dismiss = () => {
    if (!scope.current()) return;
    setDismissed(pending);
    void changeChapterNotice(key, (previous) => previous.pending === pending ? { checked: previous.checked } : previous).catch(() => undefined);
  };
  return <aside aria-label="New chapters" className="yomi-surface mx-5 mt-4 flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
    <Bell aria-hidden="true" className="h-4 w-4" /><p role="status" className="min-w-32 flex-1">Your library has new unread chapters.</p>
    <Link to="/updates" className="yomi-text-link" onClick={dismiss}>View updates</Link>
    <button type="button" aria-label="Dismiss new chapters notice" className="yomi-icon-button" onClick={dismiss}><X aria-hidden="true" /></button>
  </aside>;
}
