import { normalizeLibraryText, type SearchableBook } from "./libraryMetadataSearch";

export const groupLabels = {
  collections: "Collections", source: "Source", genre: "Genre", status: "Publication status", tracking: "Tracking status",
};
export type Grouping = keyof typeof groupLabels;
type Book = SearchableBook & {
  id: number | string;
  title: string;
  status?: string;
  categories?: { nodes: { id: number }[] };
};
export const isGroup = (id: unknown) => String(id).startsWith("smart:group:");
export function trackingStatus(book: SearchableBook) {
  const count = book.trackRecords?.totalCount;
  return count == null || !Number.isSafeInteger(count) || count < 0 ? "" : count ? "Tracked" : "Untracked";
}

function fields(book: Book, group: Grouping): [string, string][] {
  switch (group) {
    case "source": {
      const id = String(book.sourceId ?? "");
      return [[id, book.source?.name?.trim() || (id ? "Source " + id : "Unknown source")]];
    }
    case "genre": {
      const tags = (book.genre ?? []).map(g => g.trim()).filter(Boolean);
      return tags.length ? tags.map(tag => [normalizeLibraryText(tag), tag]) : [["", "No genre"]];
    }
    case "tracking": {
      const status = trackingStatus(book);
      return [[status, status || "Tracking unknown"]];
    }
    case "status": {
      const state = (book.status || "UNKNOWN").toLowerCase().replace(/_/g, " ");
      return [[state, state[0].toUpperCase() + state.slice(1)]];
    }
    default: return [];
  }
}

/** Synthetic shelves never become server category IDs. Membership can overlap. */
export function groupLibrary(books: Book[], group: Grouping) {
  const buckets = new Map<string, { id: string; name: string; members: Set<Book["id"]> }>();
  if (group !== "collections") for (const book of books) {
    for (const [key, name] of fields(book, group)) {
      const id = "smart:group:" + group + ":" + key;
      let entry = buckets.get(id);
      if (!entry) {
        entry = { id, name, members: new Set() };
        buckets.set(id, entry);
      }
      if (group === "source" && book.source?.name) entry.name = name;
      entry.members.add(book.id);
    }
  }
  const names = new Set<string>(), duplicates = new Set<string>();
  for (const { name } of buckets.values()) {
    if (names.has(name)) duplicates.add(name);
    names.add(name);
  }
  const counts: Record<string, number> = {};
  const views = Array.from(buckets.values(), ({ id, name, members }) => {
    counts[id] = members.size;
    const key = id.slice(("smart:group:" + group + ":").length);
    return { id, name: duplicates.has(name) ? name + " · " + (key || "Unknown") : name, group: groupLabels[group] };
  }).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return { views, counts, buckets };
}

const fold = (s: string) => /^[\x00-\x7f]*$/.test(s) ? s.trim().toLowerCase() : normalizeLibraryText(s).normalize("NFD").replace(/([a-z])\p{M}+/gu, "$1");
const fieldPrefix = /^(title|creator|author|artist|genre|tag|source|status|tracking|collection):/i;

// Preserve literal titles like Re:Zero. Parse once per query, never build a regexp from user input.
export function librarySearch(input: string, categories: { id: number | string; name: string }[] = []) {
  const tokens: string[] = [];
  let quoted = false, token = "";
  const query = input.trim();
  for (let i = 0; i < query.length; i++) {
    const char = query[i];
    if (char === "\\" && ['"', "\\"].includes(query[i + 1])) token += query[++i];
    else if (char === '"') quoted = !quoted;
    else if (!quoted && /\s/.test(char)) {
      if (token) tokens.push(token);
      token = "";
    } else token += char;
  }
  if (token) tokens.push(token);
  const names = new Map(categories.map(c => [String(c.id), c.name]));
  const predicates = tokens.map(raw => {
    const negative = raw.startsWith("-") && raw.length > 1;
    const term = negative ? raw.slice(1) : raw;
    const prefix = fieldPrefix.exec(term)?.[0] ?? "";
    const field = prefix.toLowerCase();
    const choices = term.slice(prefix.length).split("|").map(fold);
    if (choices.includes("")) return () => false;
    return (book: Book) => {
      let values: (string | null | undefined)[];
      let exact = false;
      switch (field) {
        case "title:": values = [book.title]; break;
        case "creator:": values = [book.author, book.artist]; break;
        case "artist:": values = [book.artist]; break;
        case "author:": values = [book.author]; break;
        case "genre:": case "tag:":
          if (!book.genre?.length) return negative && Array.isArray(book.genre);
          values = book.genre; exact = true; break;
        case "source:": values = [book.source?.name, book.sourceId == null ? "" : String(book.sourceId)]; exact = true; break;
        case "status:": values = [book.status === "UNKNOWN" ? undefined : book.status?.replace(/_/g, " ")]; exact = true; break;
        case "tracking:": values = [trackingStatus(book)]; exact = true; break;
        case "collection:": {
          const ids = book.categories?.nodes;
          values = ids?.length ? ids.map(c => names.get(String(c.id))) : ids ? [names.get("0")] : [];
          if (negative && values.some(value => !value)) return false;
          exact = true;
          break;
        }
        default: values = [book.title, book.author, book.artist];
      }
      // Unknown metadata cannot establish an exclusion.
      if (!values.some(Boolean)) return false;
      const match = values.some(value => {
        if (!value) return false;
        const normalized = fold(value);
        return choices.some(part => exact ? normalized === part : normalized.includes(part));
      });
      return negative ? !match : match;
    };
  });
  return (book: Book) => !quoted && !!predicates.length && predicates.every(matches => matches(book));
}
