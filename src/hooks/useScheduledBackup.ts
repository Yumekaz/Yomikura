import { useDesktopAuthRevision } from "../api/suwayomi/desktopAuth";
import { backupOwner } from "../api/suwayomi/backupOwner";
import { useEffect, useRef } from "react";
import { createGraphqlClient } from "../api/graphql/client";
import { useSettingsStore } from "../stores/useSettingsStore";
import { backupErrorMessage, listLibraryBackups, readLibraryBackup } from "../api/suwayomi/backupStorage";
import { createLibraryBackup } from "../api/suwayomi/libraryBackups";
import { normalizeCacheServerUrl } from "../api/suwayomi/offlineCache";
import { readLibraryIdentity, verifyLibraryIdentity } from "../api/suwayomi/libraryIdentity";
import { pendingLibraryRestore } from "../api/suwayomi/restoreIdentity";
import { rememberedLibrary } from "../api/suwayomi/librarySession";

const MINUTE = 60_000;

export function useScheduledBackup() {
  const auth = useDesktopAuthRevision();
  const profile = useSettingsStore(s=>s.activeProfileId);
  const running = useRef(new Map<string, Promise<void>>());
  const { backupIntervalHours, connectionStatus, mockMode, serverBaseUrl, setScheduledBackupResult } = useSettingsStore();
  let libraryId: string | undefined;
  try { libraryId = serverBaseUrl.trim() ? rememberedLibrary(serverBaseUrl)?.marker : undefined; } catch { /* Invalid connection input remains editable. */ }

  useEffect(() => {
    const server = normalizeCacheServerUrl(serverBaseUrl);
    let active = true;
    const owner = backupOwner();
    const isCurrent = () => active && backupOwner()===owner && !useSettingsStore.getState().mockMode && normalizeCacheServerUrl(useSettingsStore.getState().serverBaseUrl) === server;
    setScheduledBackupResult("idle", "", 0);
    if (mockMode || !server) return;
    const intervalMs = backupIntervalHours * 60 * MINUTE;

    const perform = async () => {
      if (!isCurrent() || !backupIntervalHours || connectionStatus !== "connected") return;
      if (pendingLibraryRestore(server)) return;
      const identity = await readLibraryIdentity(server);
      if (!isCurrent()) return;
      if (!libraryId || !identity || libraryId!==identity.marker || rememberedLibrary(server)?.marker!==libraryId) throw Error("Reconnect to the original library before backing up.");
      const latest = (await listLibraryBackups(server)).find((backup) => backup.purpose === "scheduled" && backup.libraryId === identity.marker);
      let savedAt = 0;
      if (latest) {
        try {
          const retained = await readLibraryBackup(server, latest.id);
          await verifyLibraryIdentity(server, identity);
          if (retained.backup.libraryId === identity.marker) savedAt = retained.backup.createdAt;
        }
        catch { /* An unreadable file must not postpone a replacement recovery copy. */ }
      }
      if (!isCurrent()) return;
      if (Date.now() - savedAt < intervalMs) {
        setScheduledBackupResult("success", "", savedAt);
        return;
      }
      setScheduledBackupResult("running", "", savedAt);
      const backup = await createLibraryBackup(createGraphqlClient(`${server}/api/graphql`, { libraryId: identity.marker }, "live"), server, "scheduled", {expectedMarker:identity.marker, check:()=>{if(!isCurrent() || rememberedLibrary(server)?.marker!==libraryId || pendingLibraryRestore(server))throw Error("Library changed.");}});
      if (isCurrent()) setScheduledBackupResult("success", "", backup.createdAt);
    };

    const runIfDue = async () => {
      if (!backupIntervalHours || connectionStatus !== "connected") return;
      while (running.current.has(server)) await running.current.get(server);
      if (!isCurrent()) return;
      const pending = navigator.locks?.request(`yomikura-scheduled-backup:${server}`, perform) ?? perform();
      const job = Promise.resolve(pending).catch((error) => {
        if (isCurrent()) setScheduledBackupResult("error", backupErrorMessage(error));
      });
      running.current.set(server, job);
      try { await job; }
      finally { if (running.current.get(server) === job) running.current.delete(server); }
    };

    void runIfDue();
    const timer = backupIntervalHours ? window.setInterval(() => void runIfDue(), Math.min(intervalMs, 15 * MINUTE)) : undefined;
    return () => { active = false; window.clearInterval(timer); };
  }, [backupIntervalHours, connectionStatus, mockMode, serverBaseUrl, setScheduledBackupResult, libraryId,auth,profile]);
}
