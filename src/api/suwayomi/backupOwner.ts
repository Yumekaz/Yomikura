import { currentAuthRevision } from "./desktopAuth";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { normalizeCacheServerUrl } from "./offlineCache";

let revision = 0;
let observing = false;
export function backupOwner() {
  if (!observing && useSettingsStore.subscribe) {
    observing = true;
    useSettingsStore.subscribe((state, prior) => {
      if (state.activeProfileId !== prior.activeProfileId || state.serverBaseUrl !== prior.serverBaseUrl ||
          state.mockMode !== prior.mockMode) revision++;
    });
  }
  const current = useSettingsStore.getState();
  return JSON.stringify([revision, current.activeProfileId, normalizeCacheServerUrl(current.serverBaseUrl),
    current.mockMode, currentAuthRevision()]);
}

export function checkBackupOwner(owner: string) {
  if (owner !== backupOwner()) throw Error("The profile or sign-in changed. Review the backup again.");
}
