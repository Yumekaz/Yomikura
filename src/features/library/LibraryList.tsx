import { resolveBackendUrl } from "../../api/suwayomi/pageUrls";
import { Check } from "lucide-react";
import { BookLink } from "../../app/BookNavigation";
import type { LibraryManga } from "./LibraryGrid";
import { LibraryEmptyState } from "./LibraryEmptyState";
import { LibraryCover } from "../../components/library/LibraryCover";
import { rangeKey } from "../../hooks/useRangeSelection";

export function LibraryList({ mangas, serverBaseUrl, isSelectMode, selectedMangaIds, onToggleSelectManga, filtered, onClearFilters }: { mangas: LibraryManga[]; serverBaseUrl: string; isSelectMode: boolean; selectedMangaIds: Set<string | number>; onToggleSelectManga: (id: string | number, extend?: boolean) => void; filtered?: boolean; onClearFilters?: () => void }) {
  if (!mangas.length) return <LibraryEmptyState filtered={filtered} onClearFilters={onClearFilters} />;
  return (
    <div className="yomi-surface overflow-hidden">
      {mangas.map((manga) => {
        const selected = selectedMangaIds.has(manga.id);
        const cover = manga.thumbnailUrl ? resolveBackendUrl(serverBaseUrl, manga.thumbnailUrl) : "identity/missing-cover.webp";
        return <div key={manga.id} className={`flex items-center gap-4 border-b border-white/5 p-3 last:border-0 ${selected ? "bg-yomi-jade/10" : ""}`}>
          {isSelectMode && <button type="button" className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border ${selected ? "border-yomi-jade bg-yomi-jade text-ink-950" : "border-white/20"}`} aria-label={manga.title} aria-pressed={selected} onClick={(event) => onToggleSelectManga(manga.id, event.shiftKey)} onKeyDown={(event) => { if (rangeKey(event)) onToggleSelectManga(manga.id, true); }}>{selected && <Check className="h-4 w-4" />}</button>}
          <BookLink bookId={manga.id} onContextMenu={(event) => { event.preventDefault(); onToggleSelectManga(manga.id); }} className="flex min-w-0 flex-1 items-center gap-4 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--yomi-signature))]">
            <LibraryCover bookId={Number(manga.id)} src={cover} alt="" loading="lazy" decoding="async" className="h-16 w-11 rounded-md object-cover" />
            <span className="min-w-0"><span className="block truncate text-sm font-semibold text-slate-100">{manga.title}</span>{(manga.unreadCount > 0 || manga.hasStartedReading) && <span className="mt-1 block text-xs text-slate-400">{manga.unreadCount ? `${manga.unreadCount} unread` : "Caught up"}</span>}</span>
          </BookLink>
        </div>;
      })}
    </div>
  );
}
