import { isTauri } from "../../stores/useSettingsStore";
import { hasDesktopAuth } from "../../api/suwayomi/desktopAuth";
import { backupOwner } from "../../api/suwayomi/backupOwner";
import { libraryFlags, backupFlags } from "../../api/suwayomi/backupFlags";
import { SettingsLink } from "../SettingsLink";
import { ThemedSelect } from "../ui/ThemedSelect";
import { lazy, Suspense, useState, type ChangeEvent } from "react";
import { Download, Layout, Loader2, Upload } from "lucide-react";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { SavedBackupsPanel } from "./SavedBackupsPanel";
import { NotePortabilityPanel } from "./NotePortabilityPanel";
import type { ManualBackupScope } from "../../api/suwayomi/backupStorage";
import { discardExternalOpen, useExternalOpen } from "../../app/externalOpen";
import { useTranslation } from "../../hooks/useTranslation";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";

const ServerSchedule = lazy(()=>import("./BackupSchedulePanel").then(m=>({default:m.ServerSchedule})));
const SectionChoices = lazy(()=>import("./BackupSchedulePanel").then(m=>({default:m.SectionChoices})));
const DeviceRecoveryPanel = lazy(async () => ({ default: (await import("./DeviceRecoveryPanel")).DeviceRecoveryPanel }));

export type BackupMessage = {
  kind: "success" | "error" | "info";
  text: string;
};

type BackupSettingsPanelProps = {
  backupMessage: BackupMessage | null;
  creatingBackup: boolean;
  restoringBackup: boolean;
  createBackup: (scope: ManualBackupScope) => void;
  handleFileChange: (event: ChangeEvent<HTMLInputElement>) => void;
  exportLibraryCsv: () => void;
  restoreSavedBackup: (file: File) => Promise<void>;
};

export function BackupSettingsPanel({
  backupMessage,
  creatingBackup,
  restoringBackup,
  createBackup,
  handleFileChange,
  exportLibraryCsv,
  restoreSavedBackup,
}: BackupSettingsPanelProps) {
  const { mockMode, connectionStatus, backupIntervalHours, setBackupIntervalHours, lastScheduledBackupAt, scheduledBackupStatus, scheduledBackupError } = useSettingsStore();
  const { t } = useTranslation();
  const [scheduleOpen,showSchedule] = useState(false);
  const [custom,customize] = useState(false);
  const [flags,select] = useState(libraryFlags);
  const [includeHost, setIncludeHost] = useState(false);
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState("");
  const request = useExternalOpen();
  const backend = useProgressBackend();
  const backupUnavailable = creatingBackup || restoringBackup || mockMode || connectionStatus !== "connected";
  const reviewOpenedBackup = async () => {
    if (!request || request.kind !== "backup" || !backend?.libraryId || backupUnavailable || opening) return;
    const owner=backupOwner();
    setOpening(true);
    setOpenError("");
    try {
      const file = await request.read();
      if (useExternalOpen.getState() === request && owner===backupOwner() && isSelectedLibrary(backend)) await restoreSavedBackup(file);
    } catch {
      if (useExternalOpen.getState() === request) setOpenError(t("opened_backup_error"));
    } finally {
      discardExternalOpen(request);
      setOpening(false);
    }
  };
  return (
    <div className="rounded-md border border-white/10 bg-ink-900 p-6 shadow-panel space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-white flex items-center gap-2">
          <Layout className="h-5 w-5 text-yomi-jade" />
          {t("backup_restore")}
        </h2>
        <p className="mt-2 text-sm text-slate-400">
          {t("backup_restore_hint")}
        </p>
      </div>

      {request?.kind === "backup" && <section className="yomi-content-surface space-y-2 p-4" aria-labelledby="opened-backup-title">
        <h3 id="opened-backup-title" className="font-semibold">{t("opened_backup")}</h3>
        <p className="break-all">{request.name}</p>
        <p className="text-sm text-slate-400">{backupUnavailable || !backend?.libraryId
          ? t("opened_backup_connect") : t("opened_backup_hint")}</p>
        <div className="flex flex-wrap gap-2">
          <button className="yomi-button yomi-button-primary" type="button" disabled={backupUnavailable || !backend?.libraryId || opening} onClick={() => void reviewOpenedBackup()}>{t("review_opened_backup")}</button>
          <button className="yomi-button yomi-button-secondary" type="button" onClick={() => discardExternalOpen(request)}>{t("cancel")}</button>
        </div>
      </section>}
      {backend && isTauri() && hasDesktopAuth(backend.serverBaseUrl) && <p className="text-sm text-slate-400">
        Protected Desktop connections can receive server backups up to 32 MiB. If the safety copy is larger, restore stops before upload. Use the hosted reader on your server for larger archives.
      </p>}
      {openError && <p role="alert" className="text-sm text-red-400">{openError}</p>}

      <p className="text-sm text-slate-400">For automatic chapter checks, open <SettingsLink to="/settings/library">Library update preferences</SettingsLink>.</p>

      {backupMessage && (
        <div role={backupMessage.kind === "error" ? "alert" : "status"} className={`flex items-start gap-3 rounded-md border p-4 text-sm ${
          backupMessage.kind === "error"
            ? "border-red-500/20 bg-red-500/10 text-red-400"
            : "border-yomi-jade/20 bg-yomi-jade/10 text-yomi-jade"
        }`}>
          <div>
            <p className="font-medium">{backupMessage.kind === "success" ? "Success" : backupMessage.kind === "error" ? "Failed" : "In progress"}</p>
            <p className="mt-1">{backupMessage.text}</p>
          </div>
        </div>
      )}

      <div className="rounded-xl border border-white/10 bg-ink-950/35 p-4">
        <label htmlFor="backup-schedule" className="text-sm font-semibold text-slate-200">Device backup schedule</label>
        <p className="mt-1 text-xs leading-5 text-slate-400">
          Yomikura checks for due device backups on startup and while open. Suwayomi has its own schedule and saves backups on the server while it runs.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <ThemedSelect aria-label="Device backup schedule" id="backup-schedule" value={backupIntervalHours} onValueChange={(value) => setBackupIntervalHours(Number(value))} className="yomi-field min-w-52">
            <option value={0}>Off</option>
            <option value={12}>Every 12 hours</option>
            <option value={24}>Daily</option>
            <option value={168}>Weekly</option>
          </ThemedSelect>
          <span className="text-xs text-slate-400" role="status">
            {scheduledBackupStatus === "running" ? "Creating device backup…" : scheduledBackupStatus === "error" ? `Device backup failed. ${scheduledBackupError}` : lastScheduledBackupAt ? `Last device backup: ${new Date(lastScheduledBackupAt).toLocaleString()}` : "No scheduled device backup yet"}
          </span>
        </div>
      </div>

      {!mockMode && <details className="yomi-content-surface p-4" onToggle={e=>showSchedule(e.currentTarget.open)}>
        <summary id="server-backup-schedule" className="cursor-pointer font-semibold">Automatic backups on Suwayomi</summary>
        {scheduleOpen && (backend?.libraryId && connectionStatus==="connected" ?
          <Suspense fallback={<p>Checking schedule…</p>}><ServerSchedule key={backend.libraryId} backend={backend}/></Suspense>
          : <p>Connect a verified library to view server backups.</p>)}
      </details>}

      <div className="space-y-3">
        <p className="text-sm text-slate-400">
          The default library backup includes books, collections, reading history, chapter progress, bookmarks and tracker links.
          Use Device recovery for device settings, notes and downloaded chapters.
        </p>
        <label className="flex items-center gap-2 text-sm"><input id="backup-sections" type="checkbox" checked={custom} disabled={backupUnavailable}
          onChange={e=>{customize(e.target.checked);setIncludeHost(false);select(libraryFlags);}}/>Choose backup sections</label>
        {custom ? <Suspense fallback={<p>Loading sections…</p>}><SectionChoices value={flags} onChange={select} disabled={backupUnavailable}/></Suspense> : <div>
          <label className="flex items-start gap-2 text-sm text-slate-200">
            <input
              type="checkbox"
              className="mt-0.5 shrink-0 accent-yomi-jade"
              checked={includeHost}
              disabled={backupUnavailable}
              onChange={(event) => setIncludeHost(event.target.checked)}
              aria-describedby="host-backup-detail"
            />
            Include server settings and client metadata
          </label>
          <p id="host-backup-detail" className="ml-5 mt-1 text-xs leading-5 text-slate-400">
            Use this option to recover a Suwayomi server. The file can contain private server configuration, so keep it private.
          </p>
        </div>}
      </div>

      <div className="flex flex-col sm:flex-row gap-4">
        <button
          type="button"
          onClick={() => {
            createBackup(custom ? backupFlags(flags) : includeHost ? "host" : "library");
            select(libraryFlags);customize(false);
            setIncludeHost(false);
          }}
          disabled={backupUnavailable || custom && !(flags.includeManga || flags.includeCategories || flags.includeClientData || flags.includeServerSettings)}
          className="flex-1 flex items-center justify-center gap-2 rounded-lg bg-yomi-jade px-4 py-3 font-semibold text-ink-950 hover:bg-yomi-jade/90 disabled:opacity-50 transition"
        >
          {creatingBackup ? <Loader2 className="h-5 w-5 animate-spin" /> : <Download className="h-5 w-5" />}
          {t("create_backup")}
        </button>

        <label className="flex-1 flex items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/5 px-4 py-3 font-semibold text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer transition disabled:opacity-50">
          {restoringBackup ? <Loader2 className="h-5 w-5 animate-spin" /> : <Upload className="h-5 w-5" />}
          {t("upload_restore_backup")}
          <input
            type="file"
            accept=".tachibk"
            onChange={handleFileChange}
            className="hidden"
            disabled={backupUnavailable}
          />
        </label>
      </div>

      {mockMode && <p className="text-sm text-slate-400">Connect to Suwayomi to create or restore a backup.</p>}

      <button type="button" onClick={exportLibraryCsv} className="yomi-button yomi-button-secondary w-full sm:w-auto">Export library list as CSV</button>
      <SavedBackupsPanel busy={creatingBackup || restoringBackup} onRestore={restoreSavedBackup} />
      <Suspense fallback={<p role="status" className="text-sm text-slate-400">{t("loading_device_recovery")}</p>}><DeviceRecoveryPanel /></Suspense>
      <NotePortabilityPanel />
    </div>
  );
}
