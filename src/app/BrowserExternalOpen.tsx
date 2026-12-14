import { destinationTitle } from "./destinationTitle";
import { useTranslation } from "../hooks/useTranslation";
import { useSettingsStore } from "../stores/useSettingsStore";
import { useEffect, useLayoutEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { openStoreInvitation, useExternalOpen } from "./externalOpen";

type FileLaunchQueue = { setConsumer(consume: (params: { files?: FileSystemFileHandle[] }) => void): void };

export default function BrowserExternalOpen() {
  const navigate = useNavigate();
  const location = useLocation();
  const { pathname } = location;
  const { t } = useTranslation();
  const privateTitle = useSettingsStore(s => !s.hasHydrated || s.experience.incognito || s.experience.privacyCurtain);
  const key = privateTitle ? undefined : destinationTitle(pathname);
  const title = key ? t(key) + " · Yomikura" : "Yomikura";
  useLayoutEffect(() => { document.title = title; }, [title]);
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  useEffect(() => {
    const queue = (window as Window & { launchQueue?: FileLaunchQueue }).launchQueue;
    if (!queue) return;
    let active = true;
    queue.setConsumer(({ files }) => {
      if (!active || !files?.length) return;
      const [file] = files;
      useExternalOpen.setState({
        kind: "backup", name: file.name,
        read: () => file.getFile(),
      }, true);
      navigateRef.current("/settings/backup");
    });
    return () => { active = false; };
  }, []);

  useLayoutEffect(() => {
    if (location.pathname !== "/open-store") return;
    let invitation = "";
    try { invitation = decodeURIComponent(location.hash.slice(1)); } catch { /* Show the invalid invitation on the review screen. */ }
    useExternalOpen.setState(openStoreInvitation(invitation), true);
    navigate("/extensions/repos", { replace: true });
  }, [location.pathname, location.hash, navigate]);
  return null;
}
