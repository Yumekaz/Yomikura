import { useSettingsStore, isTauri } from "../../stores/useSettingsStore";
import { moveManagedBookNotes } from "../../features/manga/bookNoteStorage";
import { progressBackend } from "./backendIdentity";
import { LIBRARY_SESSION_EVENT, rememberedLibrary, rememberedLibraryAddresses } from "./librarySession";
import { readLibraryIdentity, verifyLibraryIdentity } from "./libraryIdentity";
import { moveManagedLibraryMetadata } from "./libraryMetadata";
import { managedLibraryLocations } from "./managedLibraryLocations";
import { moveManagedOfflineRecords, normalizeCacheServerUrl } from "./offlineCache";
import { moveManagedProgress, progressChanged } from "./progressStorage";
import { pendingRemoteLibraryMove, recordRemoteLibraryMove, retiredRemoteLibrary } from "./remoteLibraryLocations";
import { pendingLibraryRestore } from "./restoreIdentity";

export function remoteRelinkChoices(server: string) {
  if (managedAddress(server)) return [];
  const marker = rememberedLibrary(server)?.marker;
  if (!marker) return [];
  return rememberedLibraryAddresses(marker).filter((address) =>
    address !== server && !retiredRemoteLibrary(address, marker) && !managedAddress(address));
}

function managedAddress(address: string) {
  if (managedLibraryLocations().some(({ server, movingTo, retired }) => server === address || movingTo === address || retired?.includes(address))) return true;
  if (!isTauri()) return false;
  const settings = useSettingsStore.getState();
  const local = settings.profiles.find(({ id }) => id === (settings.managedLibraryProfileId || "default"));
  return !!settings.serverDataPath && !!local && normalizeCacheServerUrl(local.url) === address;
}

async function checkOldAddress(from: string, marker: string) {
  const old = await readLibraryIdentity(from).catch((error: unknown) => {
    // A stopped server cannot answer. A responding server with unverified
    // identity still needs attention before treating it as an old address.
    if (error instanceof TypeError || error instanceof DOMException && error.name === "TimeoutError") return undefined;
    throw new Error("The old address still responds but its library could not be verified. Stop serving it at that address and retry.");
  });
  if (old?.marker === marker) {
    throw new Error("The same library marker is still served at the old address. Stop the old server or redirect before moving saved data.");
  }
}

/** Re-key only data from the explicitly selected, previously verified remote library. */
export async function relinkRemoteLibrary(from: string, to: string) {
  const origin = progressBackend(from), destination = progressBackend(to);
  from = origin.serverBaseUrl;
  to = destination.serverBaseUrl;
  const marker = origin.libraryId;
  const locks = globalThis.navigator?.locks;
  if (!locks) throw new Error("Open Yomikura over HTTPS or on localhost in a browser that supports safe address changes.");
  const [first, second] = [origin.key, destination.key].sort();

  await locks.request("yomikura-remote-library-move", async () => {
    const assertDestination = () => {
      const current = useSettingsStore.getState();
      if (current.mockMode || normalizeCacheServerUrl(current.serverBaseUrl) !== to ||
        current.connectionStatus !== "connected" || rememberedLibrary(to)?.marker !== marker) {
        throw new Error("Connect to the same library at its new address before moving saved data.");
      }
    };
    if (!marker || from === to || rememberedLibrary(from)?.marker !== marker || retiredRemoteLibrary(from, marker) ||
      managedAddress(from) || managedAddress(to)) {
      throw new Error("Choose a previously verified remote address for this same library.");
    }
    assertDestination();
    if (pendingLibraryRestore(from) || pendingLibraryRestore(to)) throw new Error("Review the paused restore before moving saved reading data.");
    const pending = pendingRemoteLibraryMove(from) ?? pendingRemoteLibraryMove(to);
    if (pending && (pending.from !== from || pending.to !== to || pending.marker !== marker)) {
      throw new Error("Finish the earlier address change before starting another one for this library.");
    }
    // Wait for a progress request that might already have passed its session
    // check. New writes are fenced at both addresses by the durable checkpoint.
    await locks.request(`yomikura-progress:${first}`, () => locks.request(`yomikura-progress:${second}`, async () => {
      await checkOldAddress(from, marker);
      await verifyLibraryIdentity(to, { marker });
      assertDestination();
      if (pendingLibraryRestore(from) || pendingLibraryRestore(to)) throw new Error("Review the paused restore before moving saved reading data.");
      recordRemoteLibraryMove({ from, to, marker, status: "moving" });
      await moveManagedOfflineRecords(from, to, marker);
      await moveManagedProgress(from, to, marker);
      await moveManagedBookNotes(from, to, marker);
      await moveManagedLibraryMetadata(from, to, marker);
      await verifyLibraryIdentity(to, { marker });
      assertDestination();
      recordRemoteLibraryMove({ from, to, marker, status: "moved" });
    }));
  });

  window.dispatchEvent(new CustomEvent(LIBRARY_SESSION_EVENT, { detail: to }));
  progressChanged(destination, "queued");
}
