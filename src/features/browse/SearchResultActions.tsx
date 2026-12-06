import { lazy, Suspense, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { Heart, Settings } from "lucide-react";
import { useSettingsStore } from "../../stores/useSettingsStore";

const AddToLibraryDialog = lazy(async () => ({ default: (await import("../../components/library/AddToLibraryDialog")).AddToLibraryDialog }));

type Book = { id: string | number; title: string; inLibrary?: boolean | null };
export function updateSearchMembership<T extends Book>(books: T[], added: number, removed?: number) {
  return books.map((book) => {
    const id = Number(book.id);
    return id === added || id === removed ? { ...book, inLibrary: id === added } : book;
  });
}

export function SearchLibraryAction({ book, onSaved }: { book: Book; onSaved: (added: number, removed?: number) => void }) {
  const [open, setOpen] = useState(false);
  const connected = useSettingsStore((state) => state.mockMode || state.connectionStatus === "connected");
  if (book.inLibrary) return <span className="mt-1 inline-flex w-fit items-center rounded border border-yomi-jade/20 bg-yomi-jade/10 px-1 py-0.5 text-xs font-bold text-yomi-jade">In Library</span>;
  return <>
    <button type="button" className="yomi-button yomi-button-quiet mt-1 self-start !px-2 !py-1 text-xs" disabled={!connected}
      aria-label={`Add ${book.title} to library`} onClick={() => setOpen(true)}><Heart aria-hidden="true" />Add</button>
    {open && createPortal(<Suspense fallback={<p className="fixed bottom-4 right-4 z-50 yomi-surface p-3" role="status">Opening library choices…</p>}>
      <AddToLibraryDialog mangaId={Number(book.id)} mangaTitle={book.title} onSaved={onSaved} onClose={() => setOpen(false)} />
    </Suspense>, document.body)}
  </>;
}

export function SearchSourcePreferences({ source }: { source: { id: unknown; name: string } }) {
  return <Link to={`/browse/source/${encodeURIComponent(String(source.id))}/settings`} state={{ fromSourceResults: true }}
    aria-label={`Preferences for ${source.name}`} className="yomi-button yomi-button-quiet"><Settings aria-hidden="true" />Preferences</Link>;
}
