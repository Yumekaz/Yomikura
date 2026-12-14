import {duplicateGroups} from "../source/migrationSearch";
import {collectLibraryPages} from "../../api/library/collectLibraryPages";
import {useDesktopAuthRevision} from "../../api/suwayomi/desktopAuth";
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
  const backend=useProgressBackend();
  const profile=useSettingsStore(s=>s.activeProfileId);
  const auth=useDesktopAuthRevision();
  return <Scanner key={JSON.stringify([backend?.key,backend?.libraryId,profile,auth])}/>;
}
function Scanner() {
  const { serverBaseUrl, connectionStatus,activeProfileId } = useSettingsStore();
  const backend = useProgressBackend();
  const sdk = useMemo(() => backend && createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live"), [backend]);
  const [selection, setSelection] = useState<{ source: Manga; target: Manga }>();
  const auth=useDesktopAuthRevision();
  const [detailed,scan]=useState(false);
  const [batch, setBatch] = useState(false);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["library-duplicates", backend?.key, backend?.libraryId,activeProfileId,auth],
    queryFn: ({ signal }) => fetchAllLibrary(sdk!, { inLibrary: { equalTo: true } }, signal),
    enabled: !!sdk,
  });
  const evidence=useQuery({
    queryKey:["library-duplicates",backend?.key,backend?.libraryId,activeProfileId,auth,"evidence"],
    enabled:detailed && !!sdk && !backend?.isDemo && !!backend?.libraryId && connectionStatus==="connected",
    queryFn:({signal})=>collectLibraryPages(async after=>(await sdk!.MigrationCandidates({after},undefined,signal)).mangas),
    retry:false,gcTime:0,
  });
  const duplicates=useMemo(()=>{
    const extra=new Map(evidence.data?.map(row=>[row.id,row]));
    return duplicateGroups((data??[]).map(book=>{
      const row=extra.get(book.id);
      return row && row.sourceId===book.sourceId && row.title===book.title ?
        {...book,description:row.description,trackRecords:row.trackRecords} : {...book,trackRecords:undefined};
    }),detailed && !evidence.isError);
  },[data,detailed,evidence.data,evidence.isError]);
  if (isLoading) return <div className="flex min-h-[300px] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-yomi-jade" /></div>;
  if (isError) return <div className="flex min-h-[300px] flex-col items-center justify-center gap-3 text-center text-red-300"><AlertTriangle /><p>Failed to fetch library entries.</p><button type="button" onClick={() => void refetch()} className="yomi-button yomi-button-secondary"><RefreshCw />Retry</button></div>;
  const canMigrate = !!data && !isMetadataSnapshot(data) && !!backend && (backend.isDemo || connectionStatus === "connected" && !!backend.libraryId);
  return <div className="rounded-md border border-white/10 bg-ink-900 p-6 shadow-panel">
    <h2 className="flex items-center gap-2 text-lg font-semibold text-white"><Layers className="h-5 w-5 text-yomi-jade" />Duplicate Manga Scanner</h2>
    <p className="mt-2 text-sm text-slate-400">Review matching editions before copying or replacing a library entry.</p>
    {canMigrate && !backend?.isDemo && <label className="mt-3 block text-sm"><input type="checkbox" checked={detailed} onChange={e=>scan(e.target.checked)}/> Also compare tracker IDs and long descriptions</label>}
    {detailed && evidence.isFetching && <p role="status">Checking editions…</p>}
    {detailed && evidence.isError && <p role="alert">Extra comparisons unavailable. Showing title matches only.</p>}
    {detailed && evidence.data && data && evidence.data.length!==data.length && <p role="status">The library changed during comparison. Refresh before choosing a match.</p>}
    {!canMigrate && !backend?.isDemo && <p className="mt-2 text-xs text-slate-400">Reconnect and load the library to review migrations. <button type="button" disabled={!sdk} onClick={() => void refetch()} className="yomi-text-link">Refresh list</button></p>}
    {canMigrate && !!data.length && <details className="mt-4 rounded-lg border border-white/10 p-3" open={batch} onToggle={(event) => setBatch(event.currentTarget.open)}>
      <summary className="cursor-pointer text-sm font-semibold">Migrate multiple titles</summary>
      {batch && <Suspense fallback={<p role="status">Opening batch migration…</p>}><BatchMigrationPanel backend={backend} inventory={data} /></Suspense>}
    </details>}
    <div className="mt-6 space-y-5">
      {duplicates.map(({books:group,reasons}, index) => <div key={index} className="space-y-3 rounded-xl border border-white/5 bg-ink-950/20 p-4">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">Title: “{group[0].title}”</h3>
        <p className="text-sm text-slate-300">Matched by {Array.from(reasons).join(" and ")}. Review each pair separately.</p>
        <div className="grid gap-3 sm:grid-cols-2">{group.map((manga) => <div key={manga.id} className="flex items-center justify-between gap-4 rounded-lg border border-white/5 bg-ink-950/40 p-3">
          <div className="flex min-w-0 items-center gap-2.5"><LibraryCover cache={false} loading="lazy" src={manga.thumbnailUrl ? resolveBackendUrl(serverBaseUrl, manga.thumbnailUrl) : "identity/missing-cover.webp"} alt="" className="h-10 w-7 rounded object-cover" /><span className="truncate text-xs font-semibold text-slate-200">{manga.title}</span></div>
          <div className="flex flex-col gap-2">{group.filter((other) => other.id !== manga.id).map((other) => <button type="button" key={other.id} disabled={!canMigrate} onClick={() => setSelection({ source:data!.find(b=>b.id===manga.id)!, target:data!.find(b=>b.id===other.id)! })} className="rounded border border-yomi-jade/20 bg-yomi-jade/10 px-2.5 py-1 text-xs font-bold text-yomi-mint disabled:opacity-50">Review merge into {other.id}</button>)}</div>
        </div>)}</div>
      </div>)}
      {!!data && !duplicates.length && <p className="rounded-xl border border-dashed border-white/10 py-10 text-center text-xs text-slate-400">No duplicate manga titles detected {isMetadataSnapshot(data) ? "in the saved library list" : "in your library"}.</p>}
    </div>
    {selection && <SourceMigrationModal isOpen onClose={() => setSelection(undefined)} mangaId={selection.source.id} mangaTitle={selection.source.title} sourceName="Library entry" originSource={selection.source.sourceId==null?undefined:String(selection.source.sourceId)} initialTarget={{ id: selection.target.id, title: selection.target.title,sourceId:selection.target.sourceId==null?undefined:String(selection.target.sourceId) }} />}
  </div>;
}
