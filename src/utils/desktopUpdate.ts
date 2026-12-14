import type { DownloadEvent, Update } from "@tauri-apps/plugin-updater";
import { pendingLibraryRestore, tryBeginDesktopMaintenance } from "../api/suwayomi/restoreIdentity";
import { UpdateDownloadCheckpointError, type UpdatePhase } from "./updateFailure";

const DOWNLOAD_CHECKPOINT_TIMEOUT_MS = 15_000;

async function waitForDownloadCheckpoint(checkpoint: Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Download checkpoint did not settle within 15 seconds.")), DOWNLOAD_CHECKPOINT_TIMEOUT_MS);
  });
  try {
    await Promise.race([checkpoint, deadline]);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    throw new UpdateDownloadCheckpointError(message);
  } finally {
    clearTimeout(timer);
  }
}

export const UPDATE_BLOCK_MESSAGES = {
  restore: "Finish or review the library restore before updating.",
  update: "Another maintenance action is running. Wait for it to finish.",
};
export type UpdateBlock = keyof typeof UPDATE_BLOCK_MESSAGES;

export async function checkStableDesktopUpdate(): Promise<Update | null> {
  const { invoke } = await import("@tauri-apps/api/core");
  const { Update } = await import("@tauri-apps/plugin-updater");
  const offer = await invoke<ConstructorParameters<typeof Update>[0] | null>("check_stable_desktop_update");
  if (!offer) return null;
  const update = new Update(offer);
  const channel = update.rawJson?.channel;
  if (update.version.split("+", 1)[0].includes("-") || update.rawJson?.prerelease === true
    || channel !== undefined && channel !== "stable") {
    await update.close().catch(() => undefined);
    return null;
  }
  return update;
}

export async function installDesktopUpdate(
  update: Pick<Update, "download" | "install">,
  onPhase: (phase: UpdatePhase) => void,
  onProgress?: (event: DownloadEvent) => void,
): Promise<UpdateBlock | null> {
  const release = tryBeginDesktopMaintenance("update");
  if (!release) return "update";
  let recover: (() => Promise<void>) | undefined;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const hasPendingRestore = async () => {
      const port = await invoke<number | null>("owned_backend_port");
      return port !== null && ["127.0.0.1", "localhost"].some((host) => pendingLibraryRestore(`http://${host}:${port}`));
    };
    if (await hasPendingRestore()) return "restore";
    await update.download(onProgress);
    // Windows can exit as soon as install starts. Keep this check on the
    // same side of that boundary as the restore journal and update lock.
    if (await hasPendingRestore()) return "restore";
    const { useDownloadStore } = await import("../stores/useDownloadStore");
    // Cache Storage writes cannot be aborted. If one hangs, leave the current
    // process and its verified checkpoint intact and refuse native handoff.
    await waitForDownloadCheckpoint(useDownloadStore.getState().pauseForShutdown({ requireCheckpoint: true }));
    if (await hasPendingRestore()) return "restore";
    recover = () => useDownloadStore.getState().restoreDownloadJobs();
    await update.install();
    onPhase("restarting");
    const { relaunch } = await import("@tauri-apps/plugin-process");
    await relaunch();
    return null;
  } finally {
    // The queue refuses to start while the updater owns maintenance. A real
    // handoff exits the app. Recover only after a settled, verified checkpoint.
    release();
    if (recover) void recover().catch(() => console.warn("Reopen Downloads to resume the device queue."));
  }
}
