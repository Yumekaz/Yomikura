import { matchesCopy } from "./manualRemoval";
import { useMemo, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { createGraphqlClient } from "../../api/graphql/client";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { useDownloadStore } from "../../stores/useDownloadStore";
import { useSettingsStore } from "../../stores/useSettingsStore";
import RemoveCopies from "./RemoveCopies";
import type { CopyTarget, Removal } from "./manualRemoval";

export default function ManageCopies({backend, server}: {backend: ProgressBackend; server: boolean}) {
  const {activeProfileId: profile, connectionStatus} = useSettingsStore();
  const {cachedChapters} = useDownloadStore();
  const [review, setReview] = useState<Removal>();
  const [selected, select] = useState<number[]>([]);
  const [filter, search] = useState("");
  const enabled = server && !!backend.libraryId && connectionStatus === "connected" && !backend.isDemo;
  const remote = useInfiniteQuery({
    queryKey: ["server-copies", backend.key, backend.libraryId, profile],
    enabled, initialPageParam:"", retry:false,
    queryFn: async ({pageParam,signal}) => {
      const sdk = createGraphqlClient(backend.serverBaseUrl + "/api/graphql", {libraryId:backend.libraryId,signal}, "live");
      const {chapters} = await sdk.GetSavedChapters({after:pageParam || undefined});
      await assertLibrarySession(backend.serverBaseUrl, backend.libraryId);
      if (chapters.pageInfo.hasNextPage && (!chapters.nodes.length || typeof chapters.pageInfo.endCursor !== "string" ||
        !chapters.pageInfo.endCursor || chapters.pageInfo.endCursor === pageParam)) throw new Error("Invalid server page");
      return chapters;
    },
    getNextPageParam: page => page.pageInfo.hasNextPage ? String(page.pageInfo.endCursor) : undefined,
  });
  const rows = useMemo(() => {
    const devices = new Map(cachedChapters.map(c => [c.id,c]));
    const targets = new Map<number,CopyTarget>();
    if (server) {
      for (const page of remote.data?.pages ?? []) for (const c of page.nodes) {
        const local = devices.get(c.id);
        const device = local && matchesCopy(c, local) && local.mangaTitle === c.manga?.title ? local : undefined;
        if (c.isDownloaded && c.manga?.sourceId != null && String(c.manga.sourceId) !== "0")
          targets.set(c.id, {...c, mangaTitle:c.manga.title, sourceId:String(c.manga.sourceId), server:true, device});
      }
    } else for (const c of cachedChapters) targets.set(c.id,{...c,server:false,device:c});
    return [...targets.values()].filter(c => (c.mangaTitle+" "+c.name).toLowerCase().includes(filter.trim().toLowerCase()));
  }, [cachedChapters,remote.data,server,filter]);
  const targets = rows.filter(c => selected.includes(c.id));
  if (server && !enabled) return <p>Reconnect to manage server downloads.</p>;
  return <section className="yomi-surface my-4 space-y-3 p-4">
    <h2 className="font-display text-2xl">{server ? "Server downloads" : "Device copies"}</h2>
    <input type="search" className="yomi-field w-full" aria-label="Filter saved chapters" placeholder="Find a book or chapter…" value={filter} onChange={e=>{search(e.target.value);select([]);}}/>
    {server && remote.isPending ? <p role="status">Checking downloads…</p> : server && remote.isError ?
      <button className="yomi-text-link" onClick={()=>void remote.refetch()}>Couldn’t check server downloads. Retry</button> :
      <>
        <div className="max-h-72 overflow-auto">
          {rows.map(c => <label key={c.id} className="flex min-h-12 items-center gap-3 border-b border-white/10 text-sm">
            <input type="checkbox" checked={selected.includes(c.id)} onChange={e => select(e.target.checked ? [...selected,c.id] : selected.filter(id=>id!==c.id))}/>
            <span className="min-w-0 break-words">{c.mangaTitle} · {c.name} {c.scanlator}</span>
          </label>)}
          {!rows.length && <p>No matching saved chapters in this list.</p>}
        </div>
        <div className="flex flex-wrap gap-3">
          {server && remote.hasNextPage && <button className="yomi-text-link" disabled={remote.isFetching} onClick={()=>void remote.fetchNextPage()}>Load more chapters</button>}
          <button className="yomi-text-link" disabled={!rows.length} onClick={()=>select(targets.length===rows.length?[]:rows.map(c=>c.id))}>{targets.length===rows.length && rows.length ? "Deselect all" : "Select listed"}</button>
          <button className="yomi-button yomi-button-secondary" disabled={!targets.length} onClick={()=>setReview({backend,profile,targets})}>Review removal ({targets.length})</button>
        </div>
      </>}
    {review && <RemoveCopies review={review} close={()=>{setReview(undefined);select([]);}}/>}
  </section>;
}
