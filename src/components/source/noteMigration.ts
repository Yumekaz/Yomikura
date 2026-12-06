import { createGraphqlClient } from "../../api/graphql/client";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { acknowledgeBookNote, bookNoteScope, getBookNoteDraft, noteHasConflict, saveBookNoteIfUnchanged, type BookNoteDraft } from "../../features/manga/bookNoteStorage";
type Book = { id: number; title: string };
type Snapshot = { key: string; remote: string; heads: string[]; local?: BookNoteDraft };
export type MigrationNotes = { source: Snapshot; target: Snapshot; value: string };
function effective(snapshot: Snapshot) {
  if (!snapshot.local?.pending) return snapshot.remote;
  if (!noteHasConflict(snapshot.local, snapshot.remote)) return snapshot.local.value;
  return `${snapshot.remote}\n\n— Unsynced device version —\n${snapshot.local.value || "(Note cleared on this device)"}`.trim();
}
async function load(backend: ProgressBackend, book: Book): Promise<Snapshot> {
  const key = bookNoteScope(backend, book.id, book.title), sdk = createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live");
  const { readBookNote } = await import("../../features/manga/bookNoteSync");
  const [local, remote] = await Promise.all([getBookNoteDraft(key), readBookNote(sdk, book.id)]);
  if (remote.versions.length > 1) throw new Error("Review the competing notes on this book before migrating it.");
  return { key, remote: remote.versions[0] ?? "", heads: remote.heads, local };
}
export async function loadMigrationNotes(backend: ProgressBackend, sourceBook: Book, targetBook: Book): Promise<MigrationNotes> {
  const [source, target] = await Promise.all([load(backend, sourceBook), load(backend, targetBook)]);
  const left = effective(target), right = effective(source), addition = `\n\n— From ${sourceBook.title} —\n${right}`;
  const value = !right || left === right || left.endsWith(addition) ? left : !left ? right : left + addition;
  if (value.length > 20000) throw new Error("The combined notes exceed 20,000 characters. Export and shorten them before migrating; no notes were discarded.");
  return { source, target, value };
}
export async function copyMigrationNotes(backend: ProgressBackend, sourceBook: Book, targetBook: Book, reviewed: MigrationNotes, check: () => void) {
  const current = await loadMigrationNotes(backend, sourceBook, targetBook); check();
  if (JSON.stringify(current) !== JSON.stringify(reviewed)) throw new Error("Book notes changed after the review. Refresh the mapping before migrating.");
  if (!reviewed.value && !reviewed.target.local) return;
  const draft = { key: reviewed.target.key, value: reviewed.value, base: reviewed.target.remote, pending: true, revision: crypto.randomUUID() };
  if (!await saveBookNoteIfUnchanged(draft, reviewed.target.local?.revision)) throw new Error("The destination note was edited. Both notes are kept; refresh the review.");
  check();
  if (draft.value !== current.target.remote) {
    const sdk = createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live");
    const { publishBookNote } = await import("../../features/manga/bookNoteSync");
    const saved = await publishBookNote(sdk, targetBook.id, draft.value, current.target.heads);
    check();
    if (!saved || saved.versions.length !== 1 || saved.versions[0] !== draft.value) {
      throw new Error("Review the destination note before replacing the original book. The note versions were retained.");
    }
  }
  if (!await acknowledgeBookNote(draft)) throw new Error("A newer destination note was kept. Review it before replacing the original book.");
}
export async function verifyMigrationSourceNote(backend: ProgressBackend, sourceBook: Book, reviewed: MigrationNotes) {
  if (JSON.stringify(await load(backend, sourceBook)) !== JSON.stringify(reviewed.source)) throw new Error("The original note changed during copying. Keep the original and refresh the review.");
}
