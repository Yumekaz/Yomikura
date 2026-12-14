import { lazy, Suspense } from "react";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { bookNoteScope } from "./bookNoteStorage";

const NotesEditor = lazy(() => import("./NotesEditor"));

export function BookNotes({ backend, mangaId, title }: { backend: ProgressBackend; mangaId: number; title: string }) {
  return <Suspense fallback={<p role="status">Loading your note…</p>}>
    <NotesEditor key={bookNoteScope(backend, mangaId, title)} backend={backend} mangaId={mangaId} title={title} />
  </Suspense>;
}
