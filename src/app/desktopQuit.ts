import { Channel, invoke } from "@tauri-apps/api/core";
import { pendingLibraryRestore, tryBeginDesktopMaintenance } from "../api/suwayomi/restoreIdentity";
import { validateServerBaseUrl } from "../config/server";
import { managedProfileId, useSettingsStore } from "../stores/useSettingsStore";
import { useDownloadStore } from "../stores/useDownloadStore";

type Outcome = "busy" | "ready" | "failed";
type OwnedPort = () => Promise<number | null>;

async function restoreStatus(ownedPort: OwnedPort): Promise<Outcome> {
  const state = useSettingsStore.getState();
  const managed = state.profiles.find(p => p.id === managedProfileId(state));
  try {
    if (!managed || !state.serverDataPath || !validateServerBaseUrl(managed.url).valid ||
        !pendingLibraryRestore(managed.url)) return "ready";
    // A recovery journal survives crashes. Its presence does not prove there
    // is a running managed process to interrupt. Never clear it on quit.
    const port = await ownedPort();
    if (port === null) return "ready";
    return port === Number(new URL(managed.url).port) ? "busy" : "failed";
  } catch { return "failed"; }
}

export function createQuitHandler(
  report: (ticket: string, saved: Outcome) => Promise<void>,
  ownedPort: OwnedPort = () => invoke("owned_backend_port"),
) {
  const busy = async (ticket:string) => {
    await report(ticket, "busy");
    window.dispatchEvent(new Event("yomikura:quit-blocked"));
  };
  let pending: {ticket:string; release:()=>void; checkpoint:Promise<void>;cancelled:boolean;request:{paused:boolean}} | undefined;

  return async (message: string) => {
    if (message.startsWith("cancel:")) {
      const prior = pending;
      if (!prior || prior.ticket !== message.slice(7)) return;
      prior.cancelled = true;
      // A timed-out write can still be settling. Restore only after it settles.
      await prior.checkpoint.catch(() => undefined);
      if (pending !== prior) return;
      pending = undefined;
      prior.release();
      if (prior.request.paused) await useDownloadStore.getState().restoreDownloadJobs();
      return;
    }
    if (pending) return pending.cancelled ? report(message, "failed") : busy(message);
    const release = tryBeginDesktopMaintenance("quit");
    if (!release) return busy(message);
    const request = {paused:false};
    const result: {outcome: Outcome} = {outcome:"failed"};
    const checkpoint = (async () => {
      const initial = await restoreStatus(ownedPort);
      if (initial === "busy") {
        result.outcome = "busy";
        return;
      }
      request.paused = true;
      await useDownloadStore.getState().pauseForShutdown({ requireCheckpoint:true });
      result.outcome = await restoreStatus(ownedPort);
    })();
    const current = pending = {ticket:message,release,checkpoint,cancelled:false as boolean,request};
    try { await checkpoint; }
    catch { result.outcome = "failed"; }
    if (pending !== current || pending.cancelled) return;
    if (result.outcome === "busy") await busy(message);
    else await report(message, result.outcome);
  };
}

// Lives outside the routed shell, including while the privacy lock is covering it.
export async function registerQuitCheckpoint() {
  const client = new Channel<string>();
  const handle = createQuitHandler((ticket,saved) => invoke("report_quit_checkpoint",{ticket,saved}));
  client.onmessage = message => { void handle(message).catch(() => console.warn("Library close could not be confirmed.")); };
  await invoke("register_quit_checkpoint",{client});
}
