import { useMemo, useRef, useEffect } from "react";
import { ThemedSelect } from "../../components/ui/ThemedSelect";
import { hasMetadataFilters, libraryMetadataChoices, normalizeLibraryText, type LibraryMetadataFilters as Filters, type SearchableBook } from "./libraryMetadataSearch";

export function LibraryMetadataFilters({ value, books, onChange, offline }: {
  value: Filters; books?: SearchableBook[]; onChange: (patch: Partial<Filters>) => void; offline: boolean;
}) {
  const disclosure = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  const startsOpen = useRef(hasMetadataFilters(value));
  useEffect(() => {
    if (startsOpen.current && disclosure.current) disclosure.current.open = true;
    const closeOutside = (event: PointerEvent) => {
      const target = event.target;
      if (disclosure.current?.open && target instanceof Element &&
          !disclosure.current.contains(target) && !target.closest(".yomi-select-popup")) {
        disclosure.current.open = false;
      }
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, []);
  const choices = useMemo(() => libraryMetadataChoices(books ?? []), [books]);
  const genreKey = normalizeLibraryText(value.genre);
  const selectedGenre = choices.genres.find((genre) => normalizeLibraryText(genre) === genreKey);
  return <details ref={disclosure} className="yomi-library-metadata" onKeyDown={(event) => {
    if (event.key === "Escape" && event.currentTarget.open) {
      event.currentTarget.open = false;
      summary.current?.focus();
    }
  }}>
    <summary ref={summary}>Filter by book details{hasMetadataFilters(value) && " · Active"}</summary>
    <div className="yomi-filter-choices space-y-3">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs text-slate-300">Creator<input className="yomi-field mt-1 w-full" type="search" placeholder="Author or artist"
          value={value.creator} onChange={(event) => onChange({ creator: event.target.value })} disabled={!books} /></label>
        <label className="text-xs text-slate-300">Genre<ThemedSelect className="yomi-field mt-1 w-full" aria-label="Genre"
          value={selectedGenre ?? value.genre} onValueChange={(genre) => onChange({ genre })} disabled={!books}>
          <option value="">All genres</option>
          {value.genre && !selectedGenre && <option value={value.genre}>{value.genre}</option>}
          {choices.genres.map((genre) => <option value={genre} key={genre}>{genre}</option>)}
        </ThemedSelect></label>
        <label className="text-xs text-slate-300">Source<ThemedSelect className="yomi-field mt-1 w-full" aria-label="Source"
          value={value.source} onValueChange={(source) => onChange({ source })} disabled={!books}>
          <option value="">All sources</option>
          {value.source && !choices.sources.some(([id]) => id === value.source) && <option value={value.source}>Source {value.source}</option>}
          {choices.sources.map(([id, name]) => <option value={id} key={id}>{name}</option>)}
        </ThemedSelect></label>
        <label className="text-xs text-slate-300">Tracking status<ThemedSelect className="yomi-field mt-1 w-full" aria-label="Tracking status"
          value={value.tracking} onValueChange={(tracking) => onChange({ tracking: tracking as Filters["tracking"] })} disabled={!books}>
          <option value="">Any tracking status</option><option value="tracked">Tracked</option><option value="untracked">Untracked</option>
        </ThemedSelect></label>
      </div>
      {!books ? <p className="text-xs text-slate-400">Reconnect to filter by book details. Title search is available for your saved chapters.</p>
        : offline && <p className="text-xs text-slate-400">Filtering the book details saved on this device. Reconnect for the current metadata and tracking status.</p>}
      {hasMetadataFilters(value) && <button type="button" className="yomi-text-link text-xs"
        onClick={() => onChange({ creator: "", genre: "", source: "", tracking: "" })}>Clear book detail filters</button>}
    </div>
  </details>;
}
