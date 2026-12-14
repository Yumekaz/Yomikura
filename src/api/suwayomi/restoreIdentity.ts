import { RestoreReviewNeeded, readLibraryIdentity, replaceLibraryIdentity, verifyLibraryIdentity, validLibraryMarker } from "./libraryIdentity";
import { rememberLibrary, rememberedLibrary } from "./librarySession";
import { assertManagedEngineSession, movingManagedLibrary } from "./managedLibraryLocations";
import { assertRemoteDeviceDataAddress } from "./remoteLibraryLocations";
export const RESTORE_STORAGE_KEY = "yomikura-library-restores-v1";
const KEY = RESTORE_STORAGE_KEY;
export class RestoreBusy extends Error {}
// Retain exclusive admission through the upload and initial status check.
// A receipt still prevents replay if the browser closes and releases the lock.
export async function withRestoreLock<T>(action:()=>Promise<T>):Promise<T> {
  if (!globalThis.navigator?.locks) return action();
  // All endpoints share the same read-modify-write record. Serialize by storage origin.
  return navigator.locks.request(RESTORE_STORAGE_KEY, {ifAvailable:true}, async lock => {
    if (!lock) throw new RestoreBusy("Another tab is reviewing a restore. Wait for it to finish.");
    return action();
  });
}
type Restore = { profile?:string; originalMarker?:string; token: string; id?: string; completedMarker?: string; retainedMarker?: string };
export const LIBRARY_RESTORE_EVENT = "yomikura-library-restore-changed";
const changed = () => { if (typeof window !== "undefined") window.dispatchEvent(new Event(LIBRARY_RESTORE_EVENT)); };
function records(): Record<string, Restore> {
  const value = JSON.parse(localStorage.getItem(KEY) ?? "{}");
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.values(value).some((entry) => {
    const record = entry as Restore;
    return !record || !validLibraryMarker(record.token) || record.id !== undefined && (typeof record.id !== "string" || !record.id || record.id.length > 2048)
      || record.originalMarker !== undefined && !validLibraryMarker(record.originalMarker)
      || record.profile !== undefined && typeof record.profile !== "string"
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
export function beginLibraryRestore(server: string, retainedMarker?: string, scope?:{profile:string;originalMarker:string}) {
  checkRestoreCanStart();
  const values = records(), key = address(server);
  if (movingManagedLibrary(key)) throw new Error("Let the local library finish moving to its new address before starting a restore.");
  assertRemoteDeviceDataAddress(key, retainedMarker);
  if (values[key] && !values[key].completedMarker) throw new Error("A previous restore still needs confirmation. Open Backups to check its status.");
  const checkpoint = { token: crypto.randomUUID(), retainedMarker, originalMarker: rememberedLibrary(server)?.marker, ...scope }; values[key] = checkpoint;
  localStorage.setItem(KEY, JSON.stringify(values));
  if (records()[key]?.token !== checkpoint.token) throw Error("Restore checkpoint was not retained.");
  changed(); return checkpoint.token;
}
export function recordLibraryRestore(server: string, token: string, id: string) {
  const values = records(), key = address(server);
  if (values[key]?.token !== token) throw new Error("Restore recovery information changed. Writes remain paused.");
  values[key].id = id; localStorage.setItem(KEY, JSON.stringify(values)); changed();
}
export { RestoreReviewNeeded };
const finishing = new Map<string, Promise<void>>();
/** Renew after restoring books or client metadata. A narrower restore can retain its verified identity. */
export function finishLibraryRestore(server: string, token: string, check:()=>void=()=>{}, reviewedMarker?:string|null) {
  const key = address(server), running = finishing.get(key); if (running) return running.then(()=>{check();if(records()[key]?.token!==token)throw Error("The restore review changed.");});
  const job = (async () => {
    await assertManagedEngineSession(key);
    check();
    const checkpoint = records()[key];
    if (checkpoint?.token !== token) throw new Error("Restore recovery information changed. Writes remain paused.");
    if (checkpoint.completedMarker) { await verifyLibraryIdentity(server, { marker: checkpoint.completedMarker }); return; }
    const current = await readLibraryIdentity(server);

    const active = () => {
      check();
      if (records()[key]?.token !== token) throw Error("The restore review changed.");
    };
    active();
    const expected = reviewedMarker === undefined ? checkpoint.originalMarker ?? checkpoint.retainedMarker : reviewedMarker;
    if (expected === undefined || expected !== (current?.marker ?? null))
      throw new RestoreReviewNeeded("The library identity changed. Review the current library before resuming.");
    // Only a user who explicitly reviewed a missing marker may enroll that library.
    const fresh = current && checkpoint.retainedMarker === current.marker
      ? current : await replaceLibraryIdentity(server, current ?? null, active);
    active();
    const values = records();
    if (values[key]?.token !== token) throw new Error("Restore recovery information changed. Writes remain paused.");
    rememberLibrary(server, fresh);
    values[key].completedMarker = fresh.marker;
    localStorage.setItem(KEY, JSON.stringify(values));
    if (records()[key]?.completedMarker !== fresh.marker) throw Error("The restore result could not be saved.");
    changed();
  })();
  finishing.set(key, job); void job.finally(() => { if (finishing.get(key) === job) finishing.delete(key); }).catch(() => undefined); return job;
}
