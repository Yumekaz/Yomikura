import { lazy, Suspense, useState } from "react";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { bookNoteScope } from "./bookNoteStorage";

const NotesEditor = lazy(() => import("./NotesEditor"));

export function BookNotes({ backend, mangaId, title }: { backend: ProgressBackend; mangaId: number; title: string }) {
  const [open, setOpen] = useState(false);
  return <details className="yomi-book-notes yomi-content-surface" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>My notes<span>Thoughts, reminders and little details</span></summary>
    {open && <Suspense fallback={<p role="status">Loading your note…</p>}>
      <NotesEditor key={bookNoteScope(backend, mangaId, title)} backend={backend} mangaId={mangaId} title={title} />
    </Suspense>}
  </details>;
}
