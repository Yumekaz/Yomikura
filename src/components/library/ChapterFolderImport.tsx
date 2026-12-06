import { useEffect, useRef, useState } from "react";
import { Upload } from "lucide-react";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";
import { validatePageBlob } from "../../api/suwayomi/validatePageBlob";

const pageExtension = /\.(?:jpe?g|png|webp|gif|avif|bmp)$/i;
const naturalOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

function imageChapter(files: File[]) {
  const pages = files.filter((file) => pageExtension.test(file.name));
  const folder = pages[0]?.webkitRelativePath.split("/")[0];
  if (!folder || pages.some((file) => file.webkitRelativePath !== `${folder}/${file.name}`)) {
    throw new Error("Choose a single chapter folder with images directly inside it.");
  }
  const names = new Set(pages.map((page) => page.name.toLowerCase()));
  if (names.size !== pages.length) throw new Error("Give each page a unique filename, including letter case.");
  if (pages.length > 2000 || pages.reduce((bytes, page) => bytes + page.size, 0) > 128 * 1024 * 1024) {
    throw new Error("Choose a chapter with at most 2,000 images and 128 MiB.");
  }
  return { folder, pages: pages.sort((a, b) => naturalOrder.compare(a.name, b.name)) };
}

export function ChapterFolderImport({ backend, reportedPath }: { backend: ProgressBackend; reportedPath: string }) {
  const [selection, setSelection] = useState<ReturnType<typeof imageChapter>>();
  const [title, setTitle] = useState("");
  const [chapter, setChapter] = useState("");
  const [phase, setPhase] = useState<"ready" | "packing" | "copying">("ready");
  const [status, setStatus] = useState<{ message: string; error?: boolean }>();
  const transfer = useRef<AbortController>();
  useEffect(() => () => transfer.current?.abort(), []);

  const pickFolder = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.currentTarget.files ?? [])];
    event.currentTarget.value = "";
    if (!files.length) return;
    try {
      const next = imageChapter(files);
      setSelection(next);
      setChapter(next.folder);
      setStatus(undefined);
    } catch (error) {
      setSelection(undefined);
      setStatus({ message: (error as Error).message, error: true });
    }
  };

  const importFolder = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selection || !title.trim() || !chapter.trim() || transfer.current) return;
    const controller = new AbortController();
    transfer.current = controller;
    const { signal } = controller;
    setPhase("packing");
    setStatus(undefined);
    try {
      for (const page of selection.pages) await validatePageBlob(page, signal);
      const { createPageArchive } = await import("../../features/reader/pageArchive");
      const archive = await createPageArchive(selection.pages.map((blob) => ({ name: blob.name, blob })), signal);
      const { invoke } = await import("@tauri-apps/api/core");
      const bytes = new Uint8Array(await archive.arrayBuffer());
      await assertLibrarySession(backend.serverBaseUrl, backend.libraryId);
      signal.throwIfAborted();
      if (!isSelectedLibrary(backend)) throw new Error("The connected library changed. Choose the folder again.");
      const metadata = JSON.stringify({ serverBaseUrl: backend.serverBaseUrl, reportedPath, title: title.trim(), chapter: chapter.trim() })
        .replace(/[\u007f-\uffff]/g, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`);
      setPhase("copying");
      const result = await invoke<{ imported: string[]; error: string | null }>("import_local_image_chapter", bytes,
        { headers: { "x-yomikura-import-chapter": metadata } });
      if (result.error || result.imported.length !== 1) throw new Error(result.error || "The copied chapter could not be confirmed.");
      setSelection(undefined);
      setChapter("");
      setStatus({ message: "Chapter copied and verified. Open the Local source to read it." });
    } catch (error) {
      setStatus(signal.aborted ? { message: "Chapter import cancelled." } : { message: String(error instanceof Error ? error.message : error), error: true });
    } finally {
      transfer.current = undefined;
      setPhase("ready");
    }
  };

  return <details className="mt-5 border-t border-white/10 pt-4">
    <summary className="cursor-pointer text-sm font-semibold">Import an image folder</summary>
    <form className="mt-4 max-w-xl space-y-4 text-sm text-slate-300" aria-label="Import an image folder" onSubmit={importFolder}>
      <p>Choose one chapter folder. Yomikura copies its images into a CBZ in the Local source.</p>
      <label className="block">Image chapter folder<input {...{ webkitdirectory: "" }} className="yomi-field mt-2 w-full" type="file" disabled={phase !== "ready"} onChange={pickFolder} /></label>
      {selection && <p role="status">{selection.folder} · {selection.pages.length} {selection.pages.length === 1 ? "image" : "images"}</p>}
      <label className="block">Manga title for this folder<input className="yomi-field mt-2 w-full" required value={title} onChange={(event) => setTitle(event.target.value)} disabled={phase !== "ready"} /></label>
      <label className="block">Chapter name<input className="yomi-field mt-2 w-full" required value={chapter} onChange={(event) => setChapter(event.target.value)} disabled={phase !== "ready"} /></label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="yomi-button yomi-button-primary" disabled={!selection || !title.trim() || !chapter.trim() || phase !== "ready"}><Upload aria-hidden="true" />{phase === "packing" ? "Checking and packing images…" : phase === "copying" ? "Copying chapter…" : "Import image chapter"}</button>
        {phase === "packing" && <button type="button" className="yomi-button yomi-button-secondary" onClick={() => transfer.current?.abort()}>Cancel import</button>}
      </div>
      {status && <p role={status.error ? "alert" : "status"}>{status.message}</p>}
    </form>
  </details>;
}
