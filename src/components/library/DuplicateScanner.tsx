import { LibraryCover } from "./LibraryCover";
import { resolveBackendUrl } from "../../api/suwayomi/pageUrls";
import { lazy, Suspense, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Layers, Loader2, RefreshCw } from "lucide-react";
import { createGraphqlClient } from "../../api/graphql/client";
import type { GetLibraryQuery } from "../../api/graphql/generated/graphql";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { SourceMigrationModal } from "../source/SourceMigrationModal";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { fetchAllLibrary } from "../../api/library/fetchAllLibrary";
import { isMetadataSnapshot } from "../../api/suwayomi/libraryMetadata";

type Manga = GetLibraryQuery["mangas"]["nodes"][number];
const BatchMigrationPanel = lazy(() => import("../source/BatchMigrationPanel"));

export function DuplicateScanner() {
  const { serverBaseUrl, connectionStatus } = useSettingsStore();
  const backend = useProgressBackend();
  const sdk = useMemo(() => backend && createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live"), [backend]);
  const [selection, setSelection] = useState<{ source: Manga; target: Manga }>();
  const [batch, setBatch] = useState(false);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["library-duplicates", backend?.key, backend?.libraryId],
    queryFn: ({ signal }) => fetchAllLibrary(sdk!, { inLibrary: { equalTo: true } }, signal),
    enabled: !!sdk,
  });
  const duplicates = useMemo(() => {
    const groups = new Map<string, Manga[]>();
    for (const manga of data ?? []) {
      const title = manga.title.normalize("NFKC").trim().toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
      if (!title) continue;
      const group = groups.get(title);
      if (group) group.push(manga);
      else groups.set(title, [manga]);
    }
    return [...groups.values()].filter((group) => group.length > 1);
  }, [data]);
  if (isLoading) return <div className="flex min-h-[300px] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-yomi-jade" /></div>;
  if (isError) return <div className="flex min-h-[300px] flex-col items-center justify-center gap-3 text-center text-red-300"><AlertTriangle /><p>Failed to fetch library entries.</p><button type="button" onClick={() => void refetch()} className="yomi-button yomi-button-secondary"><RefreshCw />Retry</button></div>;
  const canMigrate = !!data && !isMetadataSnapshot(data) && !!backend && (backend.isDemo || connectionStatus === "connected" && !!backend.libraryId);
  return <div className="rounded-md border border-white/10 bg-ink-900 p-6 shadow-panel">
    <h2 className="flex items-center gap-2 text-lg font-semibold text-white"><Layers className="h-5 w-5 text-yomi-jade" />Duplicate Manga Scanner</h2>
    <p className="mt-2 text-sm text-slate-400">Find titles with matching names and review their chapters before copying or replacing an entry.</p>
    {!canMigrate && !backend?.isDemo && <p className="mt-2 text-xs text-slate-400">Reconnect and load the library to review migrations. <button type="button" disabled={!sdk} onClick={() => void refetch()} className="yomi-text-link">Refresh list</button></p>}
    {canMigrate && !!data.length && <details className="mt-4 rounded-lg border border-white/10 p-3" open={batch} onToggle={(event) => setBatch(event.currentTarget.open)}>
      <summary className="cursor-pointer text-sm font-semibold">Migrate multiple titles</summary>
      {batch && <Suspense fallback={<p role="status">Opening batch migration…</p>}><BatchMigrationPanel backend={backend} inventory={data} /></Suspense>}
    </details>}
    <div className="mt-6 space-y-5">
      {duplicates.map((group, index) => <div key={index} className="space-y-3 rounded-xl border border-white/5 bg-ink-950/20 p-4">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">Title: “{group[0].title}”</h3>
        <div className="grid gap-3 sm:grid-cols-2">{group.map((manga) => <div key={manga.id} className="flex items-center justify-between gap-4 rounded-lg border border-white/5 bg-ink-950/40 p-3">
          <div className="flex min-w-0 items-center gap-2.5"><LibraryCover cache={false} loading="lazy" src={manga.thumbnailUrl ? resolveBackendUrl(serverBaseUrl, manga.thumbnailUrl) : "identity/missing-cover.webp"} alt="" className="h-10 w-7 rounded object-cover" /><span className="truncate text-xs font-semibold text-slate-200">{manga.title}</span></div>
          <div className="flex flex-col gap-2">{group.filter((other) => other.id !== manga.id).map((other) => <button type="button" key={other.id} disabled={!canMigrate} onClick={() => setSelection({ source: manga, target: other })} className="rounded border border-yomi-jade/20 bg-yomi-jade/10 px-2.5 py-1 text-xs font-bold text-yomi-mint disabled:opacity-50">Review merge into {other.id}</button>)}</div>
        </div>)}</div>
      </div>)}
      {!!data && !duplicates.length && <p className="rounded-xl border border-dashed border-white/10 py-10 text-center text-xs text-slate-400">No duplicate manga titles detected {isMetadataSnapshot(data) ? "in the saved library list" : "in your library"}.</p>}
    </div>
    {selection && <SourceMigrationModal isOpen onClose={() => setSelection(undefined)} mangaId={selection.source.id} mangaTitle={selection.source.title} sourceName="Library entry" initialTarget={{ id: selection.target.id, title: selection.target.title }} />}
  </div>;
}
