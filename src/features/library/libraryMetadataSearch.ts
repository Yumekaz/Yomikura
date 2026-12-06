export type LibraryMetadataFilters = { creator: string; genre: string; source: string; tracking: "" | "tracked" | "untracked" };

export type SearchableBook = {
  author?: string | null;
  artist?: string | null;
  genre?: string[];
  sourceId?: unknown;
  source?: { name: string } | null;
  trackRecords?: { totalCount: number };
};

export const normalizeLibraryText = (value: string) => value.trim().normalize("NFKC").toLowerCase();

export function metadataFilters(params: URLSearchParams): LibraryMetadataFilters {
  const tracking = params.get("tracking");
  return { creator: params.get("creator") ?? "", genre: params.get("genre") ?? "", source: params.get("source") ?? "",
    tracking: tracking === "tracked" || tracking === "untracked" ? tracking : "" };
}

export function metadataSearchLink(field: keyof LibraryMetadataFilters, value: string) {
  return { pathname: "/library", search: "?" + new URLSearchParams({ [field]: value }).toString() };
}

export const hasMetadataFilters = ({ creator, genre, source, tracking }: LibraryMetadataFilters) =>
  Boolean(creator.trim() || genre || source || tracking);

function matchesBook(book: SearchableBook, filters: LibraryMetadataFilters) {
  if (filters.creator && ![book.author, book.artist].some((name) => name && normalizeLibraryText(name).includes(filters.creator))) return false;
  if (filters.genre && !book.genre?.some((genre) => normalizeLibraryText(genre) === filters.genre)) return false;
  if (filters.source && (book.sourceId == null || String(book.sourceId) !== filters.source)) return false;
  const tracks = book.trackRecords?.totalCount;
  if (filters.tracking && (tracks === undefined || !Number.isSafeInteger(tracks) || tracks < 0 ||
    (tracks > 0) !== (filters.tracking === "tracked"))) return false;
  return true;
}

/** Keep the text search and metadata controls independent of collection and sort. */
export function filterLibraryMetadata<T extends SearchableBook>(books: T[], filters: LibraryMetadataFilters) {
  if (!hasMetadataFilters(filters)) return books;
  const search = { ...filters, creator: normalizeLibraryText(filters.creator), genre: normalizeLibraryText(filters.genre) };
  return books.filter((book) => matchesBook(book, search));
}

export function libraryMetadataChoices(books: SearchableBook[]) {
  const genres = new Map<string, string>(), sources = new Map<string, string>();
  for (const book of books) {
    for (const genre of book.genre ?? []) {
      const key = normalizeLibraryText(genre);
      if (key && !genres.has(key)) genres.set(key, genre.trim());
    }
    if (book.sourceId != null) {
      const id = String(book.sourceId);
      if (book.source?.name || !sources.has(id)) sources.set(id, book.source?.name || `Source ${id}`);
    }
  }
  return {
    genres: [...genres.values()].sort((a, b) => a.localeCompare(b)),
    sources: [...sources].sort((a, b) => a[1].localeCompare(b[1]) || a[0].localeCompare(b[0])),
  };
}
