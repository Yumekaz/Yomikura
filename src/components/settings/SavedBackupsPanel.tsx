import { describeSections } from "../../api/suwayomi/backupFlags";
import { backupOwner, checkBackupOwner } from "../../api/suwayomi/backupOwner";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BACKUPS_CHANGED_EVENT, LibraryBackupError, backupErrorMessage, listLibraryBackups, openLibraryBackupFolder, readLibraryBackup, removeLibraryBackup, type LibraryBackup } from "../../api/suwayomi/backupStorage";
import { exportLibraryBackup } from "../../api/suwayomi/libraryBackups";
import { normalizeCacheServerUrl } from "../../api/suwayomi/offlineCache";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { useFeedback } from "../ui/FeedbackProvider";
import { downloadNoteExport, importNoteExport } from "../../features/manga/notePortability";
import { progressBackend } from "../../api/suwayomi/backendIdentity";
import { readLibraryIdentity } from "../../api/suwayomi/libraryIdentity";

export function SavedBackupsPanel({ busy, onRestore }: { busy: boolean; onRestore: (file: File) => Promise<void> }) {
  const { serverBaseUrl, mockMode, connectionStatus } = useSettingsStore();
  const server = normalizeCacheServerUrl(serverBaseUrl);
  const client = useQueryClient();
  const { confirm, notify } = useFeedback();
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState("");
  const queryKey = ["library-backups", server, "inventory"];
  const backups = useQuery({ queryKey, queryFn: async () => {
    let skipped = 0;
    const records = await listLibraryBackups(server,()=>{skipped++;});
    return { records, skipped };
  }, enabled: !!server && !mockMode });
  const identity = useQuery({ queryKey: ["backup-library-identity", server], queryFn: async () => await readLibraryIdentity(server) ?? null, enabled: !!server && !mockMode && connectionStatus === "connected", retry: false, refetchInterval: 30000 });

  useEffect(() => {
    setMessage("");
    const refresh = () => { void client.invalidateQueries({ queryKey: ["library-backups", server] }); void client.invalidateQueries({ queryKey: ["backup-library-identity", server] }); };
    window.addEventListener(BACKUPS_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(BACKUPS_CHANGED_EVENT, refresh);
  }, [client, server]);

  const run = async (action: () => Promise<void>) => {
    setWorking(true);
    setMessage("");
    try { await action(); }
    catch (error) { setMessage(backupErrorMessage(error)); }
    finally { setWorking(false); }
  };

  const restore = async (backup: LibraryBackup) => {
    const owner=backupOwner();
    const { bytes } = await readLibraryBackup(server, backup.id);
    checkBackupOwner(owner);
    await onRestore(new File([new Uint8Array(bytes)], backup.fileName, { type: "application/gzip" }));
  };

  return <section aria-label="Saved backups" className="space-y-3 border-t border-white/10 pt-5">
    <h3 className="font-semibold text-slate-200">Saved backups</h3>
    <p className="text-xs leading-5 text-slate-400">
      {isTauri() ? "Copies are retained in this app’s backup folder." : "Copies are retained in this browser. Export a copy to keep it if browser data is cleared."}
      {" "}Copies from earlier libraries are kept for recovery. Check the origin shown on each copy before restoring it. Device notes are a separate snapshot; review them before adding them to this library. Downloaded pages and Yomikura settings are not included.
    </p>
    {isTauri() && <button type="button" className="yomi-button yomi-button-secondary" disabled={busy || working} onClick={() => void run(openLibraryBackupFolder)}>Open backup folder</button>}
    {(message || backups.error) && <p role="alert" className="text-sm text-red-400">{message || backupErrorMessage(backups.error)}</p>}
    {!!backups.data?.skipped && <p role="alert">Some saved backup records are unreadable. The original files have been kept.</p>}
    {identity.isError && <p role="status" className="text-sm text-slate-400">Backup origins could not be checked. You can still export your retained copies.</p>}
    {backups.isPending && !mockMode ? <p className="text-sm text-slate-400">Loading saved backups…</p> : !backups.data?.records.length && <p className="text-sm text-slate-400">No saved backups for this server.</p>}
    <ul className="space-y-3">
      {backups.data?.records.map((backup) => <li key={backup.id} className="rounded-lg border border-white/10 p-3">
        <p className="break-all text-sm font-medium text-slate-200">{backup.fileName}</p>
        {backup.sections && <p className="text-xs text-slate-400">Requested sections · {describeSections(backup.sections)}</p>}
        <p className="mt-1 text-xs text-slate-400">{!backup.libraryId ? "Earlier copy · library origin unverified" : connectionStatus !== "connected" || !identity.data ? "Library origin not checked" : identity.data.marker === backup.libraryId ? "Matches connected library" : "From another library · kept for recovery"}</p>
        <p className="mt-1 text-xs text-slate-400">{backup.purpose === "safety" ? "Safety copy" : backup.purpose === "scheduled" ? "Automatic" : "Manual"} · {new Date(backup.createdAt).toLocaleString()} · {Math.ceil(backup.size / 1024)} KB</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="yomi-button yomi-button-secondary" disabled={busy || working} onClick={() => void run(() => exportLibraryBackup(server, backup.id))}>Export</button>
          <button type="button" className="yomi-button yomi-button-secondary" disabled={busy || working || mockMode} onClick={() => void run(() => restore(backup))}>Restore</button>
          {backup.notesSnapshot && <><button type="button" className="yomi-button yomi-button-secondary" disabled={busy || working} onClick={() => void run(async () => downloadNoteExport((await readLibraryBackup(server, backup.id)).backup.notesSnapshot!, backup.fileName.replace(/\.tachibk$/, "-notes.json")))}>Export saved notes</button><button type="button" className="yomi-button yomi-button-secondary" disabled={busy || working || mockMode} onClick={() => void run(async () => {
            const owner=backupOwner(), backend=progressBackend(server);
            if (!backup.libraryId || backup.libraryId!==backend.libraryId) throw new LibraryBackupError("Use the original library to import these notes, or export them for review.");
            if (await confirm({ title: "Add missing notes from backup?", detail: "Book names and IDs must match the selected library. Existing device notes are kept; imported notes remain drafts. You can export saved notes to compare older versions.", confirmLabel: "Add missing notes" })) {
              checkBackupOwner(owner);
              const retained = (await readLibraryBackup(server, backup.id)).backup;
              if (retained.libraryId!==backend.libraryId) throw Error("The saved library changed. Review this copy again.");
              await assertLibrarySession(server,backend.libraryId);
              checkBackupOwner(owner);
              const result = await importNoteExport(retained.notesSnapshot!, backend, ()=>checkBackupOwner(owner));
              notify(`${result.added} notes added; ${result.kept} existing notes kept; ${result.unmatched} unmatched books skipped.`, "success");
            }
          })}>Add missing notes</button></>}
          <button type="button" className="yomi-button yomi-button-secondary" disabled={busy || working} onClick={() => void run(async () => {
            if (await confirm({ title: "Remove saved backup?", detail: `Remove “${backup.fileName}” from this device? Keep an exported recovery copy before removing it.`, confirmLabel: "Remove backup", danger: true })) {
              await removeLibraryBackup(server, backup.id);
            }
          })}>Remove</button>
        </div>
      </li>)}
    </ul>
  </section>;
}
