import { HardDrive, Sliders, Wrench } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ExtensionHealthPanel } from "../ExtensionHealthPanel";
import { DuplicateScanner } from "../library/DuplicateScanner";
import { useFeedback } from "../ui/FeedbackProvider";
import { useTranslation } from "../../hooks/useTranslation";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { commitReset, runSettingsReset } from "./settingsReset";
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

const ExternalSyncPanel=lazy(()=>import("./ExternalSyncPanel"));
const MigrationRecovery=lazy(()=>import("../source/MigrationRecovery"));
export function AdvancedSettingsPanel() {
  const [syncOpen,setSyncOpen]=useState(false);
  const { t } = useTranslation();
  const { confirm, notify } = useFeedback();
  const { mockMode, setMockMode, serverDataPath } = useSettingsStore();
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

  const runReset = async (original: ReturnType<typeof useSettingsStore.getState>, reset: () => Promise<void>) => {
    setResetting(true);
    try {
      await runSettingsReset(original, async () => {
        if (isTauri()) {
          const { invoke } = await import("@tauri-apps/api/core");
          await invoke("stop_backend");
        }
      }, reset);
      navigate(isTauri() ? "/library" : "/setup", { replace: true });
    } catch (error) {
      notify(error instanceof Error ? error.message : "Reset stopped. Check the library connection and retry.", "error");
    } finally {
      setResetting(false);
    }
  };

  const resetOnboarding = async () => {
    const original = useSettingsStore.getState();
    if (!(await confirm({ title: "Run setup again?", detail: "Disconnect the active library and open setup. Your library, profiles and saved chapters are kept.", confirmLabel: "Reset setup", danger: true }))) return;
    await runReset(original, () => commitReset(false));
  };

  const resetConfiguration = async () => {
    const original = useSettingsStore.getState();
    if (!(await confirm({ title: "Reset all settings?", detail: "Server profiles, appearance, reader preferences, and browse options will return to defaults.", confirmLabel: "Continue", danger: true }))) return;
    if (!(await confirm({ title: "Final confirmation", detail: "Your library and offline chapters will still be available when you reconnect to the same library.", confirmLabel: "Reset settings", danger: true }))) return;
    await runReset(original, () => commitReset(true));
  };

  return (
    <div className="space-y-6">
      <Suspense fallback={<p role="status">Opening Local import…</p>}><LocalImportSection /></Suspense>
      <ImageMaintenancePanel />

      <section className="rounded-2xl border border-white/10 bg-ink-900 p-6 shadow-panel" aria-labelledby="integrations-title">
        <h2 id="integrations-title" className="flex items-center gap-2 text-lg font-semibold text-white"><Sliders className="h-5 w-5 text-yomi-jade" />Integrations</h2>
        <p className="mt-2 text-sm text-slate-400">Feeds, accounts, and source diagnostics.</p>
        <div className="mt-6 space-y-6">
          <details onToggle={e=>setSyncOpen(e.currentTarget.open)}>
            <summary id="advanced-sync" className="cursor-pointer font-semibold">SyncYomi and KOReader</summary>
            {syncOpen && <Suspense fallback={<p>Loading sync settings…</p>}><ExternalSyncPanel/></Suspense>}
          </details>
          <div><h3 className="mb-3 text-sm font-semibold text-slate-200" id="advanced-opds" tabIndex={-1}>{t("opds_feed")}</h3><OpdsPanel /></div>
          <div className="border-t border-white/10 pt-6"><h3 className="mb-3 text-sm font-semibold text-slate-200" id="advanced-trackers" tabIndex={-1}>{t("tracker_settings")}</h3><TrackerSettingsPanel /></div>
          <div className="border-t border-white/10 pt-6"><h3 className="mb-3 text-sm font-semibold text-slate-200" id="advanced-health" tabIndex={-1}>{t("extension_health")}</h3><ExtensionHealthPanel /></div>
        </div>
      </section>

      <section className="rounded-2xl border border-white/10 bg-ink-900 p-6 shadow-panel" aria-labelledby="maintenance-title">
        <h2 id="maintenance-title" tabIndex={-1} className="flex items-center gap-2 text-lg font-semibold text-white"><HardDrive className="h-5 w-5 text-yomi-jade" />Storage and library maintenance</h2>
        <div className="mt-6 space-y-6">
          {isTauri() && <div className="flex items-start justify-between gap-5"><div><h3 className="text-sm font-semibold text-slate-200">Application storage</h3><p className="mt-1 max-w-lg text-xs leading-5 text-slate-400">Open the folder containing databases, extensions, configuration, and logs.</p></div><button type="button" onClick={() => void openStorage()} className="yomi-button yomi-button-secondary shrink-0">Open folder</button></div>}
          {isTauri() && serverDataPath && <Suspense fallback={null}><StartupAttempts dataPath={serverDataPath} /></Suspense>}
          {isTauri() && <Suspense fallback={null}><PortableStoragePanel /></Suspense>}
          <div className="border-t border-white/10 pt-6"><Suspense fallback={null}><MigrationRecovery/></Suspense><DuplicateScanner /></div>
        </div>
      </section>

      <section className="rounded-2xl border border-white/10 bg-ink-900 p-6 shadow-panel" aria-labelledby="developer-title">
        <h2 id="developer-title" tabIndex={-1} className="flex items-center gap-2 text-lg font-semibold text-white"><Wrench className="h-5 w-5 text-yomi-jade" />Developer and recovery tools</h2>
        <p className="mt-2 text-sm text-slate-400">Simulation and destructive recovery controls. Most readers never need these.</p>
        <div className="mt-6 space-y-6">
          <div className="flex items-start justify-between gap-5"><div><h3 className="text-sm font-semibold text-slate-200">Demo Sandbox Mode</h3><p className="mt-1 max-w-lg text-xs leading-5 text-slate-400">Preview Yomikura using isolated sample data when no server is available.</p></div><Switch checked={mockMode} label="Demo Sandbox Mode" onChange={() => setMockMode(!mockMode)} /></div>
          <div className="flex flex-wrap gap-3 border-t border-white/10 pt-6"><button type="button" disabled={resetting} onClick={() => void resetOnboarding()} className="yomi-button yomi-button-secondary">Reset onboarding</button><button type="button" disabled={resetting} onClick={() => void resetConfiguration()} className="yomi-button yomi-button-secondary text-red-200">Reset settings</button>{resetting && <p role="status" className="w-full text-sm">Resetting Yomikura…</p>}</div>
        </div>
      </section>
    </div>
  );
}
