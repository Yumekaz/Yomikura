import { establishLibraryIdentity, replaceLibraryIdentity, verifyLibraryIdentity, validLibraryMarker } from "./libraryIdentity";
import { rememberLibrary } from "./librarySession";
import { assertManagedEngineSession, movingManagedLibrary } from "./managedLibraryLocations";
import { assertRemoteDeviceDataAddress } from "./remoteLibraryLocations";
const KEY = "yomikura-library-restores-v1";
type Restore = { token: string; id?: string; completedMarker?: string; retainedMarker?: string };
export const LIBRARY_RESTORE_EVENT = "yomikura-library-restore-changed";
const changed = () => { if (typeof window !== "undefined") window.dispatchEvent(new Event(LIBRARY_RESTORE_EVENT)); };
function records(): Record<string, Restore> {
  const value = JSON.parse(localStorage.getItem(KEY) ?? "{}");
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.values(value).some((entry) => {
    const record = entry as Restore;
    return !record || !validLibraryMarker(record.token) || record.id !== undefined && (typeof record.id !== "string" || !record.id || record.id.length > 2048)
      || record.completedMarker !== undefined && !validLibraryMarker(record.completedMarker)
      || record.retainedMarker !== undefined && !validLibraryMarker(record.retainedMarker);
  })) throw new Error("Restore recovery information could not be read. Writes remain paused.");
  return value;
}
const address = (server: string) => new URL(server).toString().replace(/\/+$/, "");
let desktopMaintenance: "update" | "storage" | "reset" | "quit" | undefined;

export function closingOrResetting() { return desktopMaintenance === "reset" || desktopMaintenance === "quit"; }

export function desktopUpdateInProgress(): boolean {
  return desktopMaintenance === "update";
}

export function tryBeginDesktopMaintenance(action: "update" | "storage" | "reset" | "quit"): (() => void) | null {
  if (desktopMaintenance) return null;
  desktopMaintenance = action;
  return () => { desktopMaintenance = undefined; };
}

export function checkRestoreCanStart() {
  if (desktopMaintenance === "update") throw new Error("Let the Yomikura update finish before starting a library restore.");
  if (desktopMaintenance === "storage") throw new Error("Let the storage switch finish before starting a library restore.");
  if (desktopMaintenance === "quit") throw new Error("The window is closing. Wait before starting a restore.");
  if (desktopMaintenance === "reset") throw new Error("Let the reset finish before starting a library restore.");
}

export function pendingLibraryRestore(server: string) {
  if (typeof localStorage === "undefined") return undefined;
  const saved = records()[address(server)];
  return saved?.completedMarker ? undefined : saved;
}
export function beginLibraryRestore(server: string, retainedMarker?: string) {
  checkRestoreCanStart();
  const values = records(), key = address(server);
  if (movingManagedLibrary(key)) throw new Error("Let the local library finish moving to its new address before starting a restore.");
  assertRemoteDeviceDataAddress(key, retainedMarker);
  if (values[key] && !values[key].completedMarker) throw new Error("A previous restore still needs confirmation. Open Backups to check its status.");
  const checkpoint = { token: crypto.randomUUID(), retainedMarker }; values[key] = checkpoint;
  localStorage.setItem(KEY, JSON.stringify(values)); changed(); return checkpoint.token;
}
export function recordLibraryRestore(server: string, token: string, id: string) {
  const values = records(), key = address(server);
  if (values[key]?.token !== token) throw new Error("Restore recovery information changed. Writes remain paused.");
  values[key].id = id; localStorage.setItem(KEY, JSON.stringify(values)); changed();
}
const finishing = new Map<string, Promise<void>>();
/** Renew after restoring books or client metadata. A narrower restore can retain its verified identity. */
export function finishLibraryRestore(server: string, token: string) {
  const key = address(server), running = finishing.get(key); if (running) return running;
  const job = (async () => {
    await assertManagedEngineSession(key);
    const checkpoint = records()[key];
    if (checkpoint?.token !== token) throw new Error("Restore recovery information changed. Writes remain paused.");
    if (checkpoint.completedMarker) { await verifyLibraryIdentity(server, { marker: checkpoint.completedMarker }); return; }
    const current = await establishLibraryIdentity(server);
    const fresh = checkpoint.retainedMarker === current.marker ? current : await replaceLibraryIdentity(server, current);
    const values = records();
    if (values[key]?.token !== token) throw new Error("Restore recovery information changed. Writes remain paused.");
    rememberLibrary(server, fresh);
    values[key].completedMarker = fresh.marker; localStorage.setItem(KEY, JSON.stringify(values)); changed();
  })();
  finishing.set(key, job); void job.finally(() => { if (finishing.get(key) === job) finishing.delete(key); }).catch(() => undefined); return job;
}
