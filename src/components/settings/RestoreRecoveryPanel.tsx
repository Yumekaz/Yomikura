import { backupOwner, checkBackupOwner } from "../../api/suwayomi/backupOwner";
import { useDesktopAuthRevision } from "../../api/suwayomi/desktopAuth";
import { readLibraryIdentity } from "../../api/suwayomi/libraryIdentity";
import { RestoreReviewNeeded, RestoreBusy, withRestoreLock, RESTORE_STORAGE_KEY } from "../../api/suwayomi/restoreIdentity";
import { useEffect, useState } from "react";
import { useIsMutating } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { createGraphqlClient } from "../../api/graphql/client";
import { pendingLibraryRestore, finishLibraryRestore, LIBRARY_RESTORE_EVENT } from "../../api/suwayomi/restoreIdentity";
import { validateServerBaseUrl } from "../../config/server";
import { useFeedback } from "../ui/FeedbackProvider";
import { RESTORE_BACKUP_MUTATION_KEY } from "./backupRestore";

const messages = {
  changed: "The library identity changed. Check the server and your safety copy before keeping the current library.",
  checking: "Checking restore status…",
  busy: "Another tab is reviewing a restore. Device updates remain paused.",
  running: "Suwayomi is restoring your library. Device updates are paused until completion is confirmed.",
  unconfirmed: "The restore upload was not confirmed. Check the current library and Suwayomi before resuming. Your safety copy is retained.",
  expired: "Suwayomi no longer has a result for this restore. Device updates remain paused while you review the current library. Your safety copy is retained.",
  failed: "Suwayomi reported that the restore failed. Review the current library before resuming updates. Your safety copy is retained.",
  unreachable: "Restore status could not be checked. Device updates remain paused. Reconnect and check again. Your safety copy is retained.",
};
type RecoveryState = keyof typeof messages;

async function fetchRestoreStatus(server: string, id: string, signal = AbortSignal.timeout(10000)) {
  const client = createGraphqlClient(`${server.replace(/\/+$/, "")}/api/graphql`, undefined, "live");
  const result = await client.GetRestoreStatus({ id }, undefined, signal);
  if (result.restoreStatus === undefined) throw new Error("Suwayomi did not return a restore status.");
  return result.restoreStatus;
}

function isCurrentRestore(server: string, token: string) {
  const current = useSettingsStore.getState();
  return !current.mockMode && current.serverBaseUrl === server && pendingLibraryRestore(server)?.token === token;
}

async function resumeLibrary(server: string, token: string, owner:string, reviewedMarker?:string|null) {
  checkBackupOwner(owner);
  if (!isCurrentRestore(server, token)) return false;
  await withRestoreLock(()=>finishLibraryRestore(server, token,()=>checkBackupOwner(owner),reviewedMarker));
  checkBackupOwner(owner);
  const current = useSettingsStore.getState();
  if (current.serverBaseUrl === server && !current.mockMode) {
    useSettingsStore.setState({ connectionStatus: "connected", errorMessage: "" });
    return true;
  }
  return false;
}

export function RestoreRecoveryPanel() {
  const { serverBaseUrl, mockMode, activeProfileId, profiles } = useSettingsStore();
  useDesktopAuthRevision();
  const owner=backupOwner();
  const { confirm, notify } = useFeedback();
  const uploading = useIsMutating({ mutationKey: RESTORE_BACKUP_MUTATION_KEY }) > 0;
  const [revision, setRevision] = useState(0);
  const [recovery, setRecovery] = useState<{ token: string; state: RecoveryState }>();
  const [recovering, setRecovering] = useState(false);
  const pending = !mockMode && validateServerBaseUrl(serverBaseUrl).valid ? pendingLibraryRestore(serverBaseUrl) : undefined;
  const wrongProfile=!!pending?.profile && pending.profile!==activeProfileId;
  const detached = wrongProfile && !profiles.some(p => {
    const url = validateServerBaseUrl(p.url);
    const selected = validateServerBaseUrl(serverBaseUrl);
    return p.id===pending?.profile && url.valid && selected.valid && url.normalizedUrl===selected.normalizedUrl;
  });
  const token = pending?.token;
  const jobId = pending?.id;

  useEffect(() => {
    const changed = () => setRevision((value) => value + 1);
    window.addEventListener(LIBRARY_RESTORE_EVENT, changed);
    const storage = (event: StorageEvent) => {
      if (event.key===RESTORE_STORAGE_KEY) {
        window.dispatchEvent(new Event(LIBRARY_RESTORE_EVENT));
      }
    };
    window.addEventListener("storage", storage);
    return () => {
      window.removeEventListener("storage", storage);
      window.removeEventListener(LIBRARY_RESTORE_EVENT, changed);
    };
  }, []);

  useEffect(() => {
    if (!token || wrongProfile && !detached || uploading || recovering) return;
    const active = new AbortController();
    let checking = false;
    const update = (state: RecoveryState) => {
      if (!active.signal.aborted) setRecovery(prior => {
        // Losing the upload reply is less specific than an identity change
        // observed during review. Polling must not erase that warning.
        if (prior?.token === token && prior.state === "changed" &&
            (state === "unconfirmed" || state === "expired" || state === "failed")) return prior;
        return {token,state};
      });
    };
    const check = async () => {
      if (checking) return;
      checking = true;
      try {
        if (!jobId) {
          await withRestoreLock(async()=>update("unconfirmed"));
          return;
        }
        const status = await fetchRestoreStatus(serverBaseUrl, jobId, AbortSignal.any([active.signal, AbortSignal.timeout(10000)]));
        if (active.signal.aborted) return;
        if (status?.state === "SUCCESS") {
          if (detached) {update("changed"); return;}
          if (await resumeLibrary(serverBaseUrl, token,owner)) notify("Suwayomi finished processing. Verify your books and progress. Your safety copy is retained.", "success");
        } else {
          update(status === null ? "expired" : status.state === "FAILURE" ? "failed" : "running");
        }
      } catch (error) {
        update(error instanceof RestoreBusy ? "busy" : error instanceof RestoreReviewNeeded ? "changed" : "unreachable");
      } finally {
        checking = false;
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), 5000);
    return () => {
      active.abort();
      window.clearInterval(timer);
    };
  }, [token, jobId, uploading, recovering, revision, serverBaseUrl, notify, owner, wrongProfile, detached]);

  if (!token) return null;
  if (wrongProfile && !detached) return <p role="status">Switch to the profile that started this restore to review it. Device updates remain paused.</p>;
  const state = !uploading && recovery?.token === token ? recovery.state : detached ? "changed" : "checking";
  const reviewAvailable = state === "changed" || state === "unconfirmed" || state === "expired" || state === "failed";

  const keepCurrentLibrary = async () => {
    if (!reviewAvailable || recovering || !isCurrentRestore(serverBaseUrl, token)) return;
    setRecovering(true);
    try {
      const marker=(await readLibraryIdentity(serverBaseUrl))?.marker;
      checkBackupOwner(owner);

      const accepted = await confirm({
        title: "Keep the current library?",
        detail: (detached ? "The original profile is no longer available. Review this address before changing ownership. " : "") +
          (!marker ? "The current library has no marker. Keeping it will create a new identity. " : "") +
          serverBaseUrl + " — Check in Suwayomi that no restore is running and that this is the library you intend to keep. Your safety copy will remain available when device updates resume.",
        confirmLabel: "Keep current library",
      });
      if (!accepted || !isCurrentRestore(serverBaseUrl, token)) return;
      checkBackupOwner(owner);
      if (detached && useSettingsStore.getState().profiles !== profiles) return;
      const latestId = pendingLibraryRestore(serverBaseUrl)?.id;
      if (latestId !== jobId) return;
      const status = latestId ? await fetchRestoreStatus(serverBaseUrl, latestId) : null;
      if (status && status.state !== "FAILURE" && status.state !== "SUCCESS") {
        setRecovery({ token, state: "running" });
        return;
      }
      if (await resumeLibrary(serverBaseUrl, token,owner,marker??null)) notify("Current library retained. Earlier device data and the safety copy are available for review.", "success");
    } catch (error) {
      setRecovery({ token, state: error instanceof RestoreBusy ? "busy" : error instanceof RestoreReviewNeeded ? "changed" : "unreachable" });
    } finally {
      setRecovering(false);
    }
  };

  return <section className="yomi-content-surface mb-5 p-5" aria-label="Restore recovery">
    <h3 className="font-semibold">Restore needs confirmation</h3>
    <p role="status" className="my-3 text-sm text-slate-400">{messages[state]}</p>
    <div className="flex flex-wrap items-center gap-3">
      <button className="yomi-button yomi-button-secondary" disabled={uploading || recovering} onClick={() => setRevision((value) => value + 1)}>Check restore status</button>
      {reviewAvailable && <button className="yomi-button yomi-button-secondary" disabled={recovering} onClick={() => void keepCurrentLibrary()}>Keep current library and resume</button>}
      <Link className="yomi-text-link" to="/settings/backup">Open backups</Link>
    </div>
  </section>;
}
