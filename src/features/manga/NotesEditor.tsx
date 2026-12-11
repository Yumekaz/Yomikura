import { useEffect, useMemo, useRef, useState } from "react";
import { Bold, Italic, List, ListOrdered } from "lucide-react";
import { createGraphqlClient } from "../../api/graphql/client";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { acknowledgeBookNote, bookNoteScope, getBookNoteDraft, noteHasConflict, saveBookNoteDraft, type BookNoteDraft } from "./bookNoteStorage";
import { maxBookNoteLength, publishBookNote, readBookNote, sameNoteHeads, type BookNote } from "./bookNoteSync";

export default function NotesEditor({ backend, mangaId, title }: { backend: ProgressBackend; mangaId: number; title: string }) {
  const key = bookNoteScope(backend, mangaId, title);
  const sdk = useMemo(() => createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live"), [backend]);
  const [value, setValue] = useState("");
  const [base, setBase] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Loading your note…");
  const [conflict, setConflict] = useState<BookNote>();
  const editor = useRef<HTMLTextAreaElement>(null);
  const latest = useRef<BookNoteDraft>();
  const writes = useRef<Promise<void>>(Promise.resolve());
  const alive = useRef(true);

  const persist = (draft: BookNoteDraft) => {
    const pending = writes.current.catch(() => undefined).then(() => saveBookNoteDraft(draft));
    writes.current = pending;
    return pending;
  };

  useEffect(() => {
    alive.current = true;
    let cancelled = false;
    void (async () => {
      const [local, remote] = await Promise.allSettled([getBookNoteDraft(key), readBookNote(sdk, mangaId)]);
      if (cancelled) return;
      const saved = local.status === "fulfilled" ? local.value : undefined;
      const server = remote.status === "fulfilled" ? remote.value : undefined;
      const current = server ? server.versions[0] ?? "" : null;
      if (saved?.pending) {
        latest.current = saved;
        setValue(saved.value);
        setBase(saved.base);
        setMessage("Saved on this device. Sync when you’re ready.");
      } else {
        setValue(server && server.versions.length < 2 ? current ?? "" : saved?.value ?? current ?? "");
        setBase(current);
        setMessage(server ? "Notes are saved to your connected library." : "Your library is unavailable. You can save a note on this device.");
      }
      if (server && (server.versions.length > 1 || saved?.pending && noteHasConflict(saved, current ?? ""))) {
        setConflict(server);
        setMessage("Review the note versions before syncing.");
      }
      if (local.status === "rejected") setMessage("Note storage is unavailable. Keep a copy of anything you type until storage is restored.");
      setReady(true);
    })();
    return () => { cancelled = true; alive.current = false; };
  }, [key, mangaId, sdk]);

  const edit = (text: string) => {
    setValue(text);
    setMessage("Saving on this device…");
    const draft = { key, value: text, base, pending: true, revision: crypto.randomUUID() };
    latest.current = draft;
    void persist(draft).then(() => {
      if (alive.current && latest.current?.revision === draft.revision) setMessage("Saved on this device. Sync to keep it with your library.");
    }).catch(() => { if (alive.current) setMessage("Your note could not be saved. Keep a copy and try again."); });
  };

  const format = (action: "bold" | "italic" | "list" | "numbered") => {
    const field = editor.current;
    if (!field || !ready || busy) return;
    let { selectionStart: start, selectionEnd: end } = field;
    let nextStart: number, nextEnd: number, inserted: string;
    if (action === "list" || action === "numbered") {
      start = start > 0 ? value.lastIndexOf("\n", start - 1) + 1 : 0;
      const nextLine = value.indexOf("\n", end);
      end = nextLine < 0 ? value.length : nextLine;
      inserted = value.slice(start, end).split("\n").map((line, index) => {
        const content = line.replace(/^(?:- |\d+\. )/, "");
        return (action === "list" ? "- " : (index + 1) + ". ") + content;
      }).join("\n");
      nextStart = nextEnd = start + inserted.length;
    } else {
      const marker = action === "bold" ? "**" : "*";
      inserted = marker + value.slice(start, end) + marker;
      nextStart = start + marker.length;
      nextEnd = end + marker.length;
    }
    const next = value.slice(0, start) + inserted + value.slice(end);
    if (next.length > maxBookNoteLength) return;
    edit(next);
    field.focus({ preventScroll: true });
    requestAnimationFrame(() => field.setSelectionRange(nextStart, nextEnd));
  };

  const sync = async (reviewed?: { note: BookNote; text: string }) => {
    setBusy(true);
    setMessage("Saving your note…");
    // Keep what the reader typed as the device draft until their selected
    // resolution is confirmed. A lost connection must not replace that draft.
    const draft = { key, value, base, pending: true, revision: crypto.randomUUID() };
    latest.current = draft;
    try {
      await persist(draft);
      try {
        const server = await readBookNote(sdk, mangaId);
        const current = server.versions[0] ?? "";
        if (reviewed ? !sameNoteHeads(reviewed.note, server) : server.versions.length > 1 || noteHasConflict(draft, current)) {
          if (alive.current) { setConflict(server); setMessage("Review the note versions before syncing."); }
          return;
        }
        const chosen = reviewed?.text ?? value;
        const result = server.versions.length < 2 && current === chosen
          ? server : await publishBookNote(sdk, mangaId, chosen, server.heads);
        const acknowledged = await acknowledgeBookNote({ ...draft, value: chosen });
        if (acknowledged) latest.current = { ...draft, value: chosen, base: chosen, pending: false };
        if (alive.current) {
          if (acknowledged) { setBase(chosen); setValue(chosen); }
          const competing = result && (result.versions.length > 1 || result.versions[0] !== undefined && result.versions[0] !== chosen);
          setConflict(competing ? result : undefined);
          setMessage(competing ? "Another edit arrived. Both versions are available for review."
            : acknowledged ? "Saved to your library and this device." : "A newer device edit is still waiting to sync.");
        }
      } catch {
        if (alive.current) setMessage("Saved on this device. Your library couldn’t be reached. Try Sync note again when connected.");
      }
    } catch {
      if (alive.current) setMessage("Your note could not be saved. Keep a copy and try again.");
    } finally { if (alive.current) setBusy(false); }
  };

  return <div className="yomi-note-editor">
    <label className="sr-only" htmlFor={`note-${mangaId}`}>A note for {title}</label>
    <div className="yomi-note-pad">
      <div className="yomi-note-formatting" role="group" aria-label="Note formatting">
        <button type="button" className="yomi-icon-button" aria-label="Bold" data-tooltip="Bold (Markdown)" disabled={!ready || busy} onClick={() => format("bold")}><Bold aria-hidden="true" /></button>
        <button type="button" className="yomi-icon-button" aria-label="Italic" data-tooltip="Italic (Markdown)" disabled={!ready || busy} onClick={() => format("italic")}><Italic aria-hidden="true" /></button>
        <button type="button" className="yomi-icon-button" aria-label="Bullet list" data-tooltip="Bullet list (Markdown)" disabled={!ready || busy} onClick={() => format("list")}><List aria-hidden="true" /></button>
        <button type="button" className="yomi-icon-button" aria-label="Numbered list" data-tooltip="Numbered list (Markdown)" disabled={!ready || busy} onClick={() => format("numbered")}><ListOrdered aria-hidden="true" /></button>
      </div>
      <textarea ref={editor} id={`note-${mangaId}`} rows={5} maxLength={maxBookNoteLength} disabled={!ready || busy} value={value}
        onChange={(event) => edit(event.target.value)} placeholder="Leave a thought for your next visit…" className="yomi-field" />
    </div>
    <div className="yomi-note-status">
      <p role="status">{message}</p>
      <button className="yomi-button yomi-button-primary" disabled={!ready || busy} onClick={() => void sync()}>Sync note</button>
    </div>
    {conflict && <div className="yomi-note-conflict">
      <h3>{conflict.versions.length > 1 ? "Note versions in your library" : "Note in your library"}</h3>
      {(conflict.versions.length ? conflict.versions : [""]).map((text, index) => <div key={text} className="space-y-2 pb-3">
        <p className="whitespace-pre-wrap">{text || "(Empty note)"}</p>
        <button className="yomi-button yomi-button-secondary" disabled={busy} onClick={() => void sync({ note: conflict, text })}>
          {conflict.versions.length > 1 ? `Keep library version ${index + 1}` : "Use library note"}
        </button>
      </div>)}
      <button className="yomi-button yomi-button-secondary" disabled={busy} onClick={() => void sync({ note: conflict, text: value })}>
        {conflict.versions.length > 1 ? "Keep the text in my editor" : "Replace library note with mine"}
      </button>
    </div>}
  </div>;
}
