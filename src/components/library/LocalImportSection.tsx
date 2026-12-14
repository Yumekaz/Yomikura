import { useState, useLayoutEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { FolderOpen, Upload, Loader2 } from "lucide-react";
import { createGraphqlClient } from "../../api/graphql/client";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { validateImportSelection } from "./importValidation";
import { ChapterFolderImport } from "./ChapterFolderImport";

export default function LocalImportSection() {
  const backend = useProgressBackend();
  const profile = useSettingsStore(state => state.activeProfileId);
  return backend ? <LocalImport key={JSON.stringify([profile, backend.key, backend.libraryId])} backend={backend} /> : <section className="yomi-surface p-6">
    <h2 className="text-lg font-semibold text-white">Local archive import</h2>
    <p className="mt-2 text-sm text-slate-400">Connect your library to import archives.</p>
  </section>;
}

function LocalImport({ backend }: { backend: ProgressBackend }) {
  const mockMode = backend.isDemo;
  const mounted = useRef(false);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [mangaTitle, setMangaTitle] = useState(""); const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [status, setStatus] = useState<"idle" | "importing" | "success" | "error">("idle"); const [message, setMessage] = useState("");
  const settings = useQuery({ queryKey: ["import-server-settings", backend.key, backend.libraryId], enabled: !mockMode,
    queryFn: ({ signal }) => createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { signal, libraryId: backend.libraryId ?? null }, "live").GetServerSettings() });
  const localSourcePath = settings.data?.settings?.localSourcePath ?? "";
  const destination = useQuery({ queryKey: ["managed-import-target", backend.key, backend.libraryId, localSourcePath], enabled: isTauri() && !mockMode && !!backend.libraryId && settings.isSuccess,
    queryFn: async () => { const { invoke } = await import("@tauri-apps/api/core"); return invoke<{ path: string; supportsEpub: boolean } | null>("get_local_import_target", { serverBaseUrl: backend.serverBaseUrl, reportedPath: localSourcePath }); }, retry: false });
  const verified = settings.isSuccess && destination.isSuccess && backend.libraryId ? destination.data : null;
  const target = useRef(verified);
  useLayoutEffect(() => { target.current = verified; }, [verified]);
  const supportsEpub = verified?.supportsEpub ?? false;
  const serverDirectory = verified?.path || localSourcePath || (settings.isSuccess ? "The local folder in Suwayomi’s data directory" : "Check the Local source directory in Suwayomi.");
  const applyFiles = (files: File[]) => {
    try { validateImportSelection(files, supportsEpub); setSelectedFiles(files); setMessage(""); setStatus("idle");
      if (!mangaTitle) setMangaTitle(files[0].name.replace(/\.[^.]+$/, "").replace(/[-_]ch(?:apter)?\s*\d+/i, "").trim());
    } catch (error) { setSelectedFiles([]); setStatus("error"); setMessage(error instanceof Error ? error.message : "Archive selection is invalid."); }
  };
  const importFiles = async (event: React.FormEvent) => {
    event.preventDefault(); if (!verified || !mangaTitle.trim() || status === "importing") return;
    const profile = useSettingsStore.getState().activeProfileId;
    const captured = backend; const title = mangaTitle.trim(); const files = selectedFiles; const reportedPath = localSourcePath;
    setStatus("importing"); setMessage("");
    try {
      validateImportSelection(files, supportsEpub);
      const archives = [];
      for (const file of files) {
        const bytes = Array.from(new Uint8Array(await file.arrayBuffer()));
        if (!mounted.current) return;
        archives.push({ name: file.name, bytes });
      }
      const { invoke } = await import("@tauri-apps/api/core");
      await assertLibrarySession(captured.serverBaseUrl, captured.libraryId);
      if (!mounted.current) return;
      if (target.current !== verified || !captured.libraryId || !isSelectedLibrary(captured) || useSettingsStore.getState().activeProfileId !== profile) {
        throw new Error("The library changed. Choose the archives again.");
      }
      const result = await invoke<{ imported: string[]; error: string | null }>("import_local_archives", { serverBaseUrl: captured.serverBaseUrl, reportedPath, title, archives });
      if (!mounted.current) return;
      setSelectedFiles(files.filter((file) => !result.imported.includes(file.name)));
      setStatus(result.error ? "error" : "success");
      setMessage(result.error ? `${result.imported.length} archives copied and verified. ${result.error} Retry to copy the remaining archives.` : `${result.imported.length} archives copied and verified. Open the Local source to refresh the title.`);
      if (!result.error) setMangaTitle("");
    } catch (error) { if (mounted.current) { setStatus("error"); setMessage(String(error instanceof Error ? error.message : error)); } }
  };
  if (mockMode) return <section className="yomi-surface p-6"><h2 className="text-lg font-semibold text-white">Local archive import</h2><p className="mt-2 text-sm text-slate-400">Connect a server to import your archives. The demo sandbox contains sample titles.</p></section>;
  return <section className="rounded-md border border-white/10 bg-ink-900 p-6 shadow-panel" aria-labelledby="local-import-heading">
    <h2 id="local-import-heading" className="flex items-center gap-2 text-lg font-semibold text-white"><FolderOpen className="h-5 w-5 text-yomi-jade" />Local archive import</h2>
    <p className="mt-2 text-sm text-slate-400">Read image folders or CBZ/ZIP. For CBR/RAR, 7z or tar, extract the images first. Image-based EPUB support depends on the server.</p>
    {settings.isLoading ? <p role="status" className="mt-4 text-sm text-slate-400">Checking the server's Local source directory…</p> : <div className="mt-4 rounded-lg border border-white/5 bg-ink-950/40 p-3 text-sm text-slate-300"><strong>Directory on the server</strong><p className="mt-1 break-all font-mono text-xs">{serverDirectory}</p></div>}
    {verified ? <form onSubmit={importFiles} className="mt-5 max-w-xl space-y-4">
      <p className="text-sm text-slate-400">A submitted copy can finish after you close this view. Up to 128 MiB per archive and 256 MiB per batch. {supportsEpub ? "Image-based EPUBs can be copied here." : "For EPUBs, extract the images into a chapter folder or make a CBZ."}</p>
      <label className="block text-sm text-slate-300">Manga title<input className="yomi-field mt-2 w-full" required value={mangaTitle} onChange={(event) => setMangaTitle(event.target.value)} disabled={status === "importing"} /></label>
      <label className="block text-sm text-slate-300">Archive files<input className="yomi-field mt-2 w-full" type="file" multiple accept={supportsEpub ? ".cbz,.zip,.epub" : ".cbz,.zip"} disabled={status === "importing"} onChange={(event) => { applyFiles(Array.from(event.target.files ?? [])); event.currentTarget.value = ""; }} /></label>
      {selectedFiles.length > 0 && <p className="text-xs text-slate-400">{selectedFiles.map((file) => file.name).join(", ")}</p>}
      <button type="submit" className="yomi-button yomi-button-primary" disabled={status === "importing" || !selectedFiles.length || !mangaTitle.trim()}>{status === "importing" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}{status === "importing" ? "Copying archives…" : "Import to Local source"}</button>
    </form> : <p className="mt-5 text-sm text-slate-300">Copy files on the computer running Suwayomi using the steps below.</p>}
    {verified && <ChapterFolderImport key={JSON.stringify([backend.key, backend.libraryId, localSourcePath])} backend={backend} reportedPath={localSourcePath} />}
    <section className="mt-5 space-y-2 text-sm text-slate-300" aria-label="Server folder instructions">
      <h3 className="font-semibold">Copy chapter files on the server</h3>
      <ol className="list-decimal space-y-2 pl-5">
        <li>Open the Local source directory on the computer running Suwayomi.</li>
        <li>Use numbered chapter names for sorting. Put archives in the manga title folder, such as <code>Manga Title/Chapter 02.5.cbz</code>. Put numbered images in their own chapter folder, such as <code>Manga Title/Chapter 02/001.jpg</code>.</li>
        <li>Open Browse → Sources → Local source in Yomikura. Refresh the title to see added chapters.</li>
      </ol>
    </section>
    {(settings.isError || destination.isError) && <p role="alert" className="mt-4 text-sm text-amber-200">The import destination could not be verified. Direct import is disabled; check the server and its directory permissions.</p>}
    {message && <p role={status === "error" ? "alert" : "status"} className={`mt-4 text-sm ${status === "error" ? "text-amber-200" : "text-slate-200"}`}>{message}</p>}
    <button type="button" className="yomi-button yomi-button-secondary mt-4" disabled={status === "importing"} onClick={() => { void settings.refetch(); if (isTauri() && settings.isSuccess) void destination.refetch(); }}>Refresh import destination</button>
  </section>;
}
