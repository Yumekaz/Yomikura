import { managedProfileId, useSettingsStore } from "../../stores/useSettingsStore";
import { useDownloadStore } from "../../stores/useDownloadStore";
import { pendingLibraryRestore, tryBeginDesktopMaintenance } from "../../api/suwayomi/restoreIdentity";
import { validateServerBaseUrl } from "../../config/server";

export const restartManagedAfterReset = "yomikura:restart-after-reset";

// Probe write access without replacing the current settings or stopping the server.
function checkStorage() {
  const key = "yomikura-reset-probe-" + crypto.randomUUID();
  try {
    localStorage.setItem(key, "ready");
    if (localStorage.getItem(key) !== "ready") throw Error();
    localStorage.removeItem(key);
  } catch { throw Error("Device storage is unavailable. Reset stopped before disconnecting your library."); }
}

type Settings = ReturnType<typeof useSettingsStore.getState>;
export async function runSettingsReset(original: Settings, stop: () => Promise<void>, reset: () => void | Promise<void>) {
  const check = () => {
    const current = useSettingsStore.getState();
    if (current.activeProfileId !== original.activeProfileId || current.serverBaseUrl !== original.serverBaseUrl ||
        current.profiles !== original.profiles || current.mockMode !== original.mockMode ||
        current.serverDataPath !== original.serverDataPath || managedProfileId(current) !== managedProfileId(original)) {
      throw Error("The selected library changed. Review the reset again.");
    }
    const managed = current.profiles.find(p => p.id === managedProfileId(current));
    if ([current.serverBaseUrl, managed?.url ?? ""].some(url => validateServerBaseUrl(url).valid && pendingLibraryRestore(url))) {
      throw Error("Finish reviewing the restore in Backups before running a reset.");
    }
  };
  const release = tryBeginDesktopMaintenance("reset");
  if (!release) throw Error("Let the current maintenance action finish before resetting Yomikura.");
  let paused = false;
  try {
    check();
    checkStorage();
    paused = true;
    await useDownloadStore.getState().pauseForShutdown({requireCheckpoint:true}).catch(() => {
      throw Error("Reset stopped because download progress could not be saved. Check device storage and retry.");
    });
    check();
    checkStorage();
    await stop();
    try {
      check();
      await reset();
    } catch (error) {
      const current = useSettingsStore.getState();
      if (current.activeProfileId === original.activeProfileId && managedProfileId(current) === original.activeProfileId &&
          current.serverDataPath === original.serverDataPath && current.serverBaseUrl === original.serverBaseUrl) {
        window.dispatchEvent(new Event(restartManagedAfterReset));
      }
      throw error;
    }
    paused = false;
  } finally {
    release();
    if (paused) await useDownloadStore.getState().restoreDownloadJobs().catch(() => {
      throw Error("Reset stopped. Reopen Downloads to review pending copies.");
    });
  }
}

// Verify the authoritative local snapshot before publishing the change. A
// denied write must not disconnect the profile or navigate away from Settings.
export async function commitReset(all: boolean) {
  const base = all ? useSettingsStore.getInitialState() : useSettingsStore.getState();
  const next = {
    ...base, hasHydrated:true, connectionStatus:"disconnected" as const, errorMessage:"",
    mockMode:false, serverBaseUrl:"", activeProfileId:"", serverDataPath:"",
    managedLibraryProfileId:null, portableMode:false, portableReturnPath:null,
  };
  const {name,version,partialize} = useSettingsStore.persist.getOptions();
  try {
    if (!name || !partialize) throw Error();
    const snapshot = JSON.stringify({state:partialize(next),version:version ?? 0});
    localStorage.setItem(name, snapshot);
    if (localStorage.getItem(name) !== snapshot) throw Error();
    // The normal store update also queues the ordered native recovery mirror.
    await useSettingsStore.setState(next);
  } catch {
    throw Error("Yomikura couldn’t confirm the reset in device storage. Check storage access before retrying.");
  }
  if (all) {
    void import("../../api/suwayomi/cleanupStorage").then(({cancelCleanupJobs})=>cancelCleanupJobs()).catch(()=>undefined);
    try { localStorage.removeItem("yomikura-compact-rail"); } catch { /* Optional layout hint. */ }
  }
}
