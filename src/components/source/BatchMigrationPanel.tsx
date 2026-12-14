import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createGraphqlClient } from "../../api/graphql/client";
import type { GetLibraryQuery } from "../../api/graphql/generated/graphql";
import { fetchAllSources } from "../../api/library/fetchAllSources";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { invalidateChapterState } from "../../api/suwayomi/chapterState";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";
import { useFeedback } from "../ui/FeedbackProvider";
import { ThemedSelect } from "../ui/ThemedSelect";
import { executeMangaMigration, MigrationError, type ReviewedMigration } from "./mangaMigration";
import { SourceMigrationModal } from "./SourceMigrationModal";

type Book = GetLibraryQuery["mangas"]["nodes"][number];
type Destination = { id: number; title: string; sourceId?: string };
type Item = {
  book: Book;
  plan?: ReviewedMigration;
  destination?: Destination;
  failure?: string;
  done?: "copy" | "replace";
};

export default function BatchMigrationPanel({ backend, inventory }: { backend: ProgressBackend; inventory: Book[] }) {
  const queryClient = useQueryClient();
  const { confirm } = useFeedback();
  const sdk = useMemo(() => createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live"), [backend]);
  const sources = useQuery({ queryKey: ["sources", backend.key, backend.libraryId], queryFn: ({ signal }) => fetchAllSources(sdk, signal) });
  const [from, setFrom] = useState("");
  const [destinationSource, setDestinationSource] = useState("");
  const [search, setSearch] = useState("");
  const [visible, setVisible] = useState(30);
  const [items, setItems] = useState<Item[]>([]);
  const [reviewing, setReviewing] = useState<number>();
  const [running, setRunning] = useState(false);
  const [current, setCurrent] = useState("");
  const stop = useRef<AbortController>();
  useEffect(() => () => stop.current?.abort(), []);
  const sourceNames = new Map(sources.data?.sources.nodes.map((source) => [String(source.id), source.name]));
  const originIds = [...new Set(inventory.map((book) => String(book.sourceId)))];
  const selectedIds = new Set(items.map(({ book }) => book.id));
  const reservedIds = new Set(items.flatMap(({ destination }) => destination ? [destination.id] : []));
  const candidates = inventory.filter((book) => (!from || String(book.sourceId) === from) && book.title.toLowerCase().includes(search.trim().toLowerCase()));
  const reviewItem = items.find(({ book }) => book.id === reviewing);
  const plans = items.flatMap(({ plan }) => plan ? [plan] : []);
  const isCurrent = () => isSelectedLibrary(backend);

  const update = (id: number, patch: Partial<Item>) => {
    setItems((list) => list.map((item) => item.book.id === id ? { ...item, ...patch } : item));
  };
  const review = (plan: ReviewedMigration) => {
    const { source, target } = plan.review;
    if (!isCurrent()) return "The library changed. Reopen batch migration.";
    if (selectedIds.has(target.id)) return "This destination is selected as an original in the batch. Choose a different destination.";
    if (items.some((item) => item.book.id !== source.id && item.destination?.id === target.id)) {
      return "This destination is already used in the batch. Choose a different edition.";
    }
    update(source.id, { plan, destination: { id: target.id, title: target.title,sourceId:String(target.sourceId) }, failure: undefined });
    setReviewing(undefined);
  };

  const run = async () => {
    if (!plans.length || stop.current || !isCurrent()) return;
    const controller = new AbortController();
    stop.current = controller;
    setRunning(true);
    try {
      const replacements = plans.filter(({ mode }) => mode === "replace").length;
      if (!await confirm({
        title: "Run these reviewed migrations?",
        detail: replacements
          ? `Transfer ${plans.length} reviewed titles. ${replacements} will replace the original only after the transfer is verified.`
          : `Copy ${plans.length} reviewed titles while keeping their originals in the library.`,
        confirmLabel: "Run migration batch",
      })) return;
      for (const { review, selected, mode, data } of plans) {
        if (controller.signal.aborted || !isCurrent()) break;
        setCurrent(review.source.title);
        try {
          await executeMangaMigration(review, selected, mode, data);
          update(review.source.id, { done: mode, plan: undefined });
        } catch (error) {
          const failure = error instanceof MigrationError
            ? `${error.message} ${error.original === "unknown" ? "Check both library entries before retrying." : "The original was kept."}`
            : "The transfer could not be verified. Check both library entries before retrying.";
          update(review.source.id, { plan: undefined, failure });
          break;
        }
      }
    } finally {
      setCurrent("");
      stop.current = undefined;
      setRunning(false);
      void invalidateChapterState(queryClient);
      void queryClient.invalidateQueries({ queryKey: ["library-duplicates"] });
      void queryClient.invalidateQueries({ queryKey: ["library-add-inventory"] });
      void queryClient.invalidateQueries({ queryKey: ["library-entry-review"] });
    }
  };

  return <section aria-label="Batch source migration" className="mt-4 space-y-4">
    <p className="text-sm text-slate-400">Choose titles and review each destination before running the batch. The batch stops at the first unconfirmed transfer. Unreviewed titles stay in your library.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm">Original source
        <ThemedSelect className="mt-1 w-full" value={from} aria-label="Original source" disabled={running}
          onValueChange={(value) => { setFrom(value); setVisible(30); }}>
          <option value="">All sources</option>
          {originIds.map((id) => <option key={id} value={id}>{sourceNames.get(id) || `Source ${id}`}</option>)}
        </ThemedSelect>
      </label>
      <label className="text-sm">Default destination source
        <ThemedSelect className="mt-1 w-full" value={destinationSource} aria-label="Default destination source" disabled={running}
          onValueChange={setDestinationSource}>
          <option value="">Choose in each review</option>
          {sources.data?.sources.nodes.filter((source) => source.extension?.isInstalled || String(source.id) === "0")
            .map((source) => <option key={String(source.id)} value={String(source.id)}>{source.name}</option>)}
        </ThemedSelect>
      </label>
    </div>
    <label className="block text-sm">Find originals
      <input type="search" className="yomi-field mt-1 w-full" value={search} onChange={(event) => { setSearch(event.target.value); setVisible(30); }} />
    </label>
    <ul className="max-h-56 space-y-2 overflow-auto rounded-lg border border-white/10 p-3 text-sm" aria-label="Choose original titles">
      {candidates.slice(0, visible).map((book) => <li key={book.id}><label className="flex items-start gap-2">
        <input type="checkbox" aria-label={`Select original ${book.title} (${book.id})`} className="mt-1" checked={selectedIds.has(book.id)}
          disabled={running || reservedIds.has(book.id) || !!items.find((item) => item.book.id === book.id)?.done}
          onChange={(event) => { const checked = event.target.checked; setItems((list) => checked ? [...list, { book }] : list.filter((item) => item.book.id !== book.id)); }} />
        <span>{book.title} <small className="text-slate-400">· {sourceNames.get(String(book.sourceId)) || `Source ${book.sourceId}`}</small></span>
      </label></li>)}
      {!candidates.length && <li>No titles match this filter.</li>}
    </ul>
    {candidates.length > visible && <button type="button" className="yomi-button yomi-button-secondary" onClick={() => setVisible((count) => count + 30)}>Show more titles</button>}
    {items.length > 0 && <div className="space-y-3">
      <ul aria-label="Reviewed migration batch" className="space-y-2">
        {items.map((item) => <li key={item.book.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 p-3 text-sm">
          <div className="min-w-0 flex-1 break-words">
            <strong>{item.book.title}{item.destination && ` → ${item.destination.title}`}</strong>
            {item.failure ? <p className="text-amber-200" role="status">{item.failure}</p> : <p className="text-slate-400">
              {item.done ? item.done === "copy" ? "Copied. Original kept." : "Replaced in the library after verification."
                : item.plan ? item.plan.mode === "copy" ? "Ready to copy. Keep original." : "Ready to copy and replace."
                : "Destination needs review."}
            </p>}
          </div>
          {!item.done && <button type="button" className="yomi-button yomi-button-secondary" disabled={running}
            onClick={() => setReviewing(item.book.id)}
            aria-label={`${item.failure ? "Review retry for" : "Review destination for"} ${item.book.title}`}>
            {item.failure ? "Review retry" : item.destination ? "Review again" : "Review destination"}
          </button>}
        </li>)}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="yomi-button yomi-button-primary" disabled={running || !plans.length} onClick={() => void run()}>
          Run migration batch ({plans.length})
        </button>
        {current && <p role="status" className="text-sm">Transferring {current}…</p>}
        {current && <button type="button" className="yomi-button yomi-button-secondary" onClick={() => stop.current?.abort()}>Stop after this title</button>}
      </div>
    </div>}
    {reviewItem && <SourceMigrationModal isOpen originSource={reviewItem.book.sourceId==null?undefined:String(reviewItem.book.sourceId)} mangaId={reviewItem.book.id} mangaTitle={reviewItem.book.title}
      sourceName={sourceNames.get(String(reviewItem.book.sourceId)) ?? `Source ${reviewItem.book.sourceId}`}
      initialTargetSource={destinationSource} initialTarget={reviewItem.destination} onReview={review}
      onClose={() => setReviewing(undefined)} />}
  </section>;
}
