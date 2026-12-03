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
  const key = chapterNoticeKey(backend);
  const snapshot = useSyncExternalStore(subscribeToNotices, () => {
    try { return localStorage.getItem(key); } catch { return null; }
  });
  const { checked, pending } = chapterNotice(snapshot);
  const savingData = useSyncExternalStore(subscribeToDataSaver, dataSaver);
  const [now, setNow] = useState(() => new Date());
  const [dismissed, setDismissed] = useState<number>();

  useEffect(() => {
    if (!pending) return;
    const refresh = () => setNow(new Date());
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

  useQuery({
    queryKey: ["chapter-notice", backend.key, backend.libraryId, completed],
    queryFn: ({ signal }) => checkChapterNotice(backend, completed!, signal),
    enabled: !!completed && completed > checked && !(preferences.respectDataSaver && savingData),
    refetchInterval: (query) => query.state.status === "error" ? 30_000 : false,
    staleTime: Infinity,
    retry: false,
  });

  if (!pending || pending === dismissed || quietForChapterNotices(preferences, now)) return null;
  const dismiss = () => {
    setDismissed(pending);
    void changeChapterNotice(key, (previous) => previous.pending === pending ? { checked: previous.checked } : previous).catch(() => undefined);
  };
  return <aside aria-label="New chapters" className="yomi-surface mx-5 mt-4 flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
    <Bell aria-hidden="true" className="h-4 w-4" /><p role="status" className="min-w-32 flex-1">Your library has new unread chapters.</p>
    <Link to="/updates" className="yomi-text-link" onClick={dismiss}>View updates</Link>
    <button type="button" aria-label="Dismiss new chapters notice" className="yomi-icon-button" onClick={dismiss}><X aria-hidden="true" /></button>
  </aside>;
}
