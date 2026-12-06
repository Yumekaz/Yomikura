import { HardDrive, Sliders, Wrench } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ExtensionHealthPanel } from "../ExtensionHealthPanel";
import { DuplicateScanner } from "../library/DuplicateScanner";
import { useFeedback } from "../ui/FeedbackProvider";
import { useTranslation } from "../../hooks/useTranslation";
import { isTauri, pauseSettingsWrites, useSettingsStore } from "../../stores/useSettingsStore";
import { useDownloadStore } from "../../stores/useDownloadStore";
import { pendingLibraryRestore, tryBeginDesktopMaintenance } from "../../api/suwayomi/restoreIdentity";
import { validateServerBaseUrl } from "../../config/server";
import { OpdsPanel } from "./OpdsPanel";
import { TrackerSettingsPanel } from "./TrackerSettingsPanel";
import { ImageMaintenancePanel } from "./ImageMaintenancePanel";
const PortableStoragePanel = lazy(() => import("./PortableStoragePanel"));
const StartupAttempts = lazy(() => import("./StartupAttempts"));
const LocalImportSection = lazy(() => import("../library/LocalImportSection"));

function Switch({ checked, label, onChange }: { checked: boolean; label: string; onChange: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      onClick={onChange}
      className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 transition-[background-color,border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--yomi-signature))] ${checked ? "border-transparent bg-yomi-jade" : "border-white/15 bg-ink-950"}`}
    >
      <span className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transition-transform duration-150 ${checked ? "translate-x-5 bg-ink-950" : "translate-x-0"}`} />
    </button>
  );
}

export function AdvancedSettingsPanel() {
  const { t } = useTranslation();
  const { confirm, notify } = useFeedback();
  const { mockMode, setMockMode, serverDataPath, resetAllSettings } = useSettingsStore();
  const navigate = useNavigate();
  const [resetting, setResetting] = useState(false);

  const openStorage = async () => {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("open_logs_folder", { dataPath: serverDataPath });
    } catch (error: any) {
      notify(`Failed to open directory: ${error?.message || String(error)}`, "error");
    }
  };

  const returnToSetup = async (reset: () => void) => {
    await useDownloadStore.getState().pauseForShutdown();
    if (isTauri()) {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("stop_backend");
    }
    reset();
    navigate(isTauri() ? "/library" : "/setup", { replace: true });
  };

  const runReset = async (reset: () => Promise<void>) => {
    const release = tryBeginDesktopMaintenance("reset");
    if (!release) {
      notify("Let the current maintenance action finish before resetting Yomikura.", "info");
      return;
    }
    setResetting(true);
    try {
      const { serverBaseUrl, managedLibraryProfileId, profiles } = useSettingsStore.getState();
      const managed = profiles.find(({ id }) => id === managedLibraryProfileId)?.url ?? "";
      if ([serverBaseUrl, managed].some((url) => validateServerBaseUrl(url).valid && pendingLibraryRestore(url))) {
        throw new Error("Finish reviewing the restore in Backups before running a reset.");
      }
      await reset();
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), "error");
    } finally {
      release();
      setResetting(false);
    }
  };

  const resetOnboarding = async () => {
    if (!(await confirm({ title: "Run setup again?", detail: "Disconnect the active library and open setup. Your library, profiles and saved chapters are kept.", confirmLabel: "Reset setup", danger: true }))) return;
    await runReset(() => returnToSetup(() => useSettingsStore.setState({
      connectionStatus: "disconnected", errorMessage: "", mockMode: false, serverBaseUrl: "", activeProfileId: "",
      serverDataPath: "", managedLibraryProfileId: null, portableMode: false, portableReturnPath: null,
    })));
  };

  const resetConfiguration = async () => {
    if (!(await confirm({ title: "Reset all settings?", detail: "Server profiles, appearance, reader preferences, and browse options will return to defaults.", confirmLabel: "Continue", danger: true }))) return;
    if (!(await confirm({ title: "Final confirmation", detail: "Your library and offline chapters will still be available when you reconnect to the same library.", confirmLabel: "Reset settings", danger: true }))) return;
    await runReset(() => returnToSetup(() => {
      resetAllSettings();
      useSettingsStore.setState({ serverBaseUrl: "", activeProfileId: "" });
    }));
  };

  const hardReset = async () => {
    if (!(await confirm({ title: "Wipe Yomikura-managed data?", detail: "Delete the default local library, app settings, saved device chapters and app-stored backups. Custom library folders and exported backups are kept.", confirmLabel: "Continue", danger: true }))) return;
    if (!(await confirm({ title: "Wipe and restart?", detail: "Data deleted by this wipe can only be recovered from a copy you saved elsewhere.", confirmLabel: "Wipe and restart", danger: true }))) return;
    await runReset(async () => {
      await useDownloadStore.getState().pauseForShutdown();
      const { invoke } = await import("@tauri-apps/api/core");
      const resumeWrites = await pauseSettingsWrites();
      try { await invoke("wipe_all_data"); }
      finally { resumeWrites(); }
    });
  };

  return (
    <div className="space-y-6">
      <Suspense fallback={<p role="status">Opening Local import…</p>}><LocalImportSection /></Suspense>
      <ImageMaintenancePanel />

      <section className="rounded-2xl border border-white/10 bg-ink-900 p-6 shadow-panel" aria-labelledby="integrations-title">
        <h2 id="integrations-title" className="flex items-center gap-2 text-lg font-semibold text-white"><Sliders className="h-5 w-5 text-yomi-jade" />Integrations</h2>
        <p className="mt-2 text-sm text-slate-400">Feeds, accounts, and source diagnostics.</p>
        <div className="mt-6 space-y-6">
          <div><h3 className="mb-3 text-sm font-semibold text-slate-200">{t("opds_feed")}</h3><OpdsPanel /></div>
          <div className="border-t border-white/10 pt-6"><h3 className="mb-3 text-sm font-semibold text-slate-200">{t("tracker_settings")}</h3><TrackerSettingsPanel /></div>
          <div className="border-t border-white/10 pt-6"><h3 className="mb-3 text-sm font-semibold text-slate-200">{t("extension_health")}</h3><ExtensionHealthPanel /></div>
        </div>
      </section>

      <section className="rounded-2xl border border-white/10 bg-ink-900 p-6 shadow-panel" aria-labelledby="maintenance-title">
        <h2 id="maintenance-title" className="flex items-center gap-2 text-lg font-semibold text-white"><HardDrive className="h-5 w-5 text-yomi-jade" />Storage and library maintenance</h2>
        <div className="mt-6 space-y-6">
          {isTauri() && <div className="flex items-start justify-between gap-5"><div><h3 className="text-sm font-semibold text-slate-200">Application storage</h3><p className="mt-1 max-w-lg text-xs leading-5 text-slate-400">Open the folder containing databases, extensions, configuration, and logs.</p></div><button type="button" onClick={() => void openStorage()} className="yomi-button yomi-button-secondary shrink-0">Open folder</button></div>}
          {isTauri() && serverDataPath && <Suspense fallback={null}><StartupAttempts dataPath={serverDataPath} /></Suspense>}
          {isTauri() && <Suspense fallback={null}><PortableStoragePanel /></Suspense>}
          <div className="border-t border-white/10 pt-6"><DuplicateScanner /></div>
        </div>
      </section>

      <section className="rounded-2xl border border-white/10 bg-ink-900 p-6 shadow-panel" aria-labelledby="developer-title">
        <h2 id="developer-title" className="flex items-center gap-2 text-lg font-semibold text-white"><Wrench className="h-5 w-5 text-yomi-jade" />Developer and recovery tools</h2>
        <p className="mt-2 text-sm text-slate-400">Simulation and destructive recovery controls. Most readers never need these.</p>
        <div className="mt-6 space-y-6">
          <div className="flex items-start justify-between gap-5"><div><h3 className="text-sm font-semibold text-slate-200">Demo Sandbox Mode</h3><p className="mt-1 max-w-lg text-xs leading-5 text-slate-400">Preview Yomikura using isolated sample data when no server is available.</p></div><Switch checked={mockMode} label="Demo Sandbox Mode" onChange={() => setMockMode(!mockMode)} /></div>
          <div className="flex flex-wrap gap-3 border-t border-white/10 pt-6"><button type="button" disabled={resetting} onClick={() => void resetOnboarding()} className="yomi-button yomi-button-secondary">Reset onboarding</button><button type="button" disabled={resetting} onClick={() => void resetConfiguration()} className="yomi-button yomi-button-secondary text-red-200">Reset settings</button>{isTauri() && <button type="button" disabled={resetting} onClick={() => void hardReset()} className="yomi-button yomi-button-danger">Wipe and restart</button>}{resetting && <p role="status" className="w-full text-sm">Resetting Yomikura…</p>}</div>
        </div>
      </section>
    </div>
  );
}
