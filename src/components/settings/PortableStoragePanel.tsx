import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { isManagedLoopbackAddress, sameLibraryFolder } from "../../api/suwayomi/managedLibraryLocations";
import { pendingLibraryRestore, tryBeginDesktopMaintenance } from "../../api/suwayomi/restoreIdentity";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { useTranslation } from "../../hooks/useTranslation";
import { useFeedback } from "../ui/FeedbackProvider";

export default function PortableStoragePanel() {
  const { t } = useTranslation();
  const { confirm, notify } = useFeedback();
  const [busy, setBusy] = useState(false);
  const { activeProfileId, managedLibraryProfileId, profiles, serverDataPath, portableMode, portableReturnPath, mockMode } = useSettingsStore();
  const localProfile = profiles.find(({ id }) => id === managedLibraryProfileId);
  const canSwitch = !mockMode && !!serverDataPath && localProfile?.id === activeProfileId
    && isManagedLoopbackAddress(localProfile.url.replace(/\/+$/, ""));
  const portableFolder = useQuery({
    queryKey: ["portable-library-folder"],
    enabled: canSwitch,
    staleTime: Infinity,
    retry: false,
    queryFn: async () => {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<string>("get_portable_data_path");
    },
  });
  // Older versions could turn the switch off while still using this folder.
  const inPortableFolder = portableMode || !!portableFolder.data && sameLibraryFolder(serverDataPath, portableFolder.data);

  const switchFolder = async () => {
    if (!canSwitch || busy) return;
    setBusy(true);
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const portablePath = portableFolder.data ?? await invoke<string>("get_portable_data_path");
      const returning = portableMode || sameLibraryFolder(serverDataPath, portablePath);
      const destination = returning
        ? portableReturnPath ?? await invoke<string | null>("select_directory")
        : portablePath;
      if (!destination) return;
      if (sameLibraryFolder(serverDataPath, destination)) throw new Error("Choose a different library folder.");
      await invoke("validate_library_folder", { dataPath: destination });
      const label = returning ? "Return to library folder" : "Use portable folder";
      if (!await confirm({
        title: returning ? "Return to this library folder?" : "Use this portable library folder?",
        detail: "Open " + destination + ". Yomikura will switch the local server to this folder. A folder without a library starts with an empty library. Books, downloads, and server settings stay in their existing folders.",
        confirmLabel: label,
      })) return;

      const release = tryBeginDesktopMaintenance("storage");
      if (!release) throw new Error("Wait for the current desktop operation to finish.");
      try {
        const port = await invoke<number | null>("owned_backend_port");
        const selected = useSettingsStore.getState();
        if (selected.activeProfileId !== activeProfileId || selected.managedLibraryProfileId !== managedLibraryProfileId
          || selected.serverDataPath !== serverDataPath || selected.portableMode !== portableMode || selected.mockMode) {
          throw new Error("The active library changed. Open the local library and try again.");
        }
        if (pendingLibraryRestore(selected.serverBaseUrl) || port !== null && ["127.0.0.1", "localhost"].some((host) => pendingLibraryRestore("http://" + host + ":" + port))) {
          throw new Error("Finish or review the library restore before switching folders.");
        }
        await invoke("stop_backend");
        // A profile switch while the native process was stopping must not reassign it.
        const current = useSettingsStore.getState();
        if (current.activeProfileId !== activeProfileId || current.serverDataPath !== serverDataPath) {
          throw new Error("The active library changed. Open the local library to try again.");
        }
        current.setServerDataPath(destination, { portableMode: !returning, portableReturnPath: returning ? null : serverDataPath });
      } finally {
        release();
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="border-t border-white/10 pt-6" aria-labelledby="portable-storage-title">
      <h3 id="portable-storage-title" className="text-sm font-semibold text-slate-200">{t("portable_mode")}</h3>
      <p className="mt-1 text-xs leading-5 text-slate-400">Use a separate library folder beside the Yomikura executable.</p>
      {serverDataPath && <p className="mt-2 break-all text-xs text-slate-300">Local library folder <span className="font-mono">{serverDataPath}</span></p>}
      {portableReturnPath && inPortableFolder && <p className="mt-1 break-all text-xs text-slate-300">Previous library folder <span className="font-mono">{portableReturnPath}</span></p>}
      {!canSwitch ? (
        <p className="mt-3 text-xs text-slate-400">Open your local library to change its storage folder.</p>
      ) : (
        <button type="button" disabled={busy || portableFolder.isLoading} className="yomi-button yomi-button-secondary mt-3" onClick={() => void switchFolder()}>
          {inPortableFolder ? portableReturnPath ? "Return to previous folder" : "Choose a library folder" : "Use portable folder"}
        </button>
      )}
    </section>
  );
}
