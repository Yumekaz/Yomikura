import { setDevicePin } from "../../api/suwayomi/offlineCache";
import { LibraryCover } from "../../components/library/LibraryCover";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowUpDown, ChevronDown, GripVertical, Download, Play, Pause, Ellipsis, RefreshCw, BookOpen, HardDrive, Server, X } from "lucide-react";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { createGraphqlClient } from "../../api/graphql/client";
import { getErrorMessage } from "../../api/suwayomi/errors";
import { useTranslation } from "../../hooks/useTranslation";
import { useFeedback } from "../../components/ui/FeedbackProvider";
import { canSaveBrowserChapters, useDownloadStore } from "../../stores/useDownloadStore";
import { resolveBackendUrl } from "../../api/suwayomi/pageUrls";
import { progressBackend, type ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { rememberedLibrary, assertLibrarySession } from "../../api/suwayomi/librarySession";
import { isCurrentProgressBackend } from "../../api/suwayomi/progressSync";
import type { GetDownloadStatusQuery } from "../../api/graphql/generated/graphql";
import { changeQueue } from "./serverQueuePriority";

const downloadClient = (backend: ProgressBackend) => createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live");

import { SavedDownloads, StoragePanel, formatBytes } from "./SavedDownloads";
import "./downloads.css";

type Queue = GetDownloadStatusQuery["downloadStatus"]["queue"];
type Item = Queue[number];
const source = (item: Item) => String(item.manga.sourceId ?? "unknown");
const group = (items: Queue) => {
  const groups = new Map<string, Item[]>();
  for (const item of items) {
    const key = source(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  }
  return groups;
};

const ManageCopies = lazy(() => import("./ManageCopies"));
export default function DownloadsPage() {
  const { t } = useTranslation();
  const { confirm, notify } = useFeedback();
  const { cachedChapters, activeDownloads, loadCachedChapters, cancelDownload, retryDownload, repairChapter, restoreDownloadJobs, recoveryError } = useDownloadStore();
  const savedBytes = cachedChapters.reduce((sum, chapter) => sum + (chapter.totalSizeBytes || 0), 0);
  const sizeLabel = cachedChapters.every(c=>c.totalSizeBytes>0)?formatBytes(savedBytes):savedBytes?"At least "+formatBytes(savedBytes):"Size unknown";
  const { activeProfileId, serverBaseUrl, connectionStatus, mockMode } = useSettingsStore();
  const queryClient = useQueryClient();
  const marker = rememberedLibrary(serverBaseUrl)?.marker;
  const target = useMemo(() => progressBackend(serverBaseUrl, mockMode), [serverBaseUrl, mockMode, marker]);
  const isUnconnected = (connectionStatus === "error" || connectionStatus === "disconnected") && !mockMode;

  useEffect(() => { void loadCachedChapters(); }, [loadCachedChapters, serverBaseUrl]);

  // Fetch Download Queue and Downloader state
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["downloads", target.key, target.libraryId],
    queryFn: ({ signal }) => createGraphqlClient(`${target.serverBaseUrl}/api/graphql`, { signal, libraryId: target.libraryId ?? null }, target.isDemo ? "demo" : "live").GetDownloadStatus(),
    enabled: !!serverBaseUrl && !isUnconnected,
    refetchInterval: isUnconnected ? undefined : 3000, // Poll every 3 seconds while active
  });

  const downloaderState = data?.downloadStatus?.state || "STOPPED";
  const queue = data?.downloadStatus.queue ?? [];
  const desktop = isTauri();
  const [tab, select] = useState(0);
  const [managing, manage] = useState(false);
  const [order, setOrder] = useState<string[]>([]);
  const [menu, setMenu] = useState<{ profile:string; item?: Item; snapshot: Queue; backend: ProgressBackend }>();
  const dialog = useRef<HTMLDialogElement>(null);
  const groups = group(queue);
  const keys = Array.from(new Set([...order.filter(k => groups.has(k)), ...groups.keys()]));
  const change = useMutation({
    mutationFn: async ({backend, snapshot, action, item, profile=activeProfileId}: {profile?:string;backend: ProgressBackend; snapshot: Queue; action: string; item?: Item}) => {
      if (!backend.libraryId || backend.isDemo) throw Error("Reconnect to manage the queue.");
      await assertLibrarySession(backend.serverBaseUrl, backend.libraryId);
      const current = () => isCurrentProgressBackend(backend) && useSettingsStore.getState().activeProfileId === profile;
      if (!current()) throw Error("Library changed.");
      const sdk = downloadClient(backend);
      if (action === "retry" || action === "retryFailed") {
        const failed = snapshot.filter(row=>row.state==="ERROR" && (!item || row.chapter.id===item.chapter.id));
        let sent = 0;
        for (const row of failed) {
          try {
            const live = (await sdk.GetDownloadStatus()).downloadStatus.queue.find(x=>x.chapter.id===row.chapter.id);
            if (!current() || !live || live.state!=="ERROR" || live.tries!==row.tries ||
                live.manga.id!==row.manga.id || live.manga.title!==row.manga.title || source(live)!==source(row) ||
                live.chapter.name!==row.chapter.name || live.chapter.chapterNumber!==row.chapter.chapterNumber) throw Error();
            // Suwayomi resets an existing Error entry on enqueue. Never dequeue to retry.
            await sdk.EnqueueChapterDownload({input:{id:row.chapter.id}});
            if (!current()) return;
            const after = (await sdk.GetDownloadStatus()).downloadStatus.queue.find(x=>x.chapter.id===row.chapter.id);
            if (!after || after.state==="ERROR" || after.manga.id!==row.manga.id) throw Error();
            sent++;
          } catch {
            throw Error("Queue retry stopped. "+sent+" of "+failed.length+" confirmed. Check Downloads before retrying.");
          }
        }
        if (current()) notify("Retry confirmed for "+sent+" server download"+(sent===1?"":"s")+".","success");
        return;
      }
      if (action === "start") return void await sdk.StartDownloader({input:{}});
      if (action === "stop") return void await sdk.StopDownloader({input:{}});
      if (action === "clear" || action === "remove") {
        const fresh = (await sdk.GetDownloadStatus()).downloadStatus.queue;
        if (!current() || fresh.length !== snapshot.length || fresh.some((entry,i) => entry.chapter.id !== snapshot[i].chapter.id))
          throw Error("Queue changed. Review it again.");
        const ids = action==="clear" ? snapshot.map(x=>x.chapter.id) : [item!.chapter.id];
        const result = await sdk.CancelServerSeries({input:{ids}});
        const remaining = result.dequeueChapterDownloads?.downloadStatus.queue;
        if(!remaining || remaining.some(row=>ids.includes(row.chapter.id))) throw Error("Cancellation unconfirmed. Review the queue.");
        return;
      }
      await changeQueue(sdk, snapshot, action, item?.chapter.id ?? 0, current);
    },
    onError: (error,{backend}) => {if(isCurrentProgressBackend(backend)) notify(error instanceof Error && /^(Queue|Pause|Cancellation|Series)/.test(error.message)?error.message:"Change unconfirmed. Check the refreshed queue before retrying.","error");},
    onSettled: (_,__,{backend})=>queryClient.invalidateQueries({queryKey:["downloads",backend.key,backend.libraryId]}),
  });
  const locked = isLoading || change.isPending || !target.libraryId || target.isDemo || isUnconnected || isError;
  useEffect(()=>{setOrder([]); dialog.current?.close();},[target,activeProfileId]);
  const open = (item?: Item) => {
    setMenu({profile:activeProfileId,item, snapshot:queue,backend:target});
    dialog.current?.showModal();
  };
  const command = async (action:string) => {
    dialog.current?.close();
    if (!menu || locked || !isCurrentProgressBackend(menu.backend)) return;
    const {item,snapshot}=menu;
    if (action.startsWith("retry") && !await confirm({
      title:"Retry server downloads?", detail:"Suwayomi can resume the entire server queue when retrying. Other waiting chapters may start too.",
      confirmLabel:"Retry on server",
    })) return;
    const series = action==="cancelSeries";
    if (series || action==="remove" || action==="clear") {
      const subject = !item ? "every download in the server queue" : series ?
        "all queued chapters of “"+item.manga.title+"” from "+(item.manga.source?.name || "this source") :
        "“"+item.manga.title+" · "+item.chapter.name+"”";
      if (!await confirm({title:!item?"Clear the server queue?":"Cancel downloads?",detail:"Cancel "+subject+"? This can interrupt active downloads. Device copies stay intact.",confirmLabel:!item?"Clear queue":"Cancel downloads",danger:true})) return;
    }
    change.mutate({...menu,action,snapshot});
  };
  const grip = (item?: Item, key?:string) => ({
    onPointerDown(e:React.PointerEvent<HTMLButtonElement>){
      if(e.button!==0 || !e.isPrimary) return;
      const handle=e.currentTarget;
      handle.setPointerCapture(e.pointerId);
      const node=handle.closest<HTMLElement>(item?".dq-row":".dq-group")!;
      let dest:HTMLElement|null=null;
      const startX=e.clientX,startY=e.clientY;
      let moved=false, frame=0;
      const scroller=handle.closest("main");
      function scroll(ev: PointerEvent){
        if(!scroller || !handle.isConnected || !handle.hasPointerCapture(ev.pointerId)) return;
        const bounds=scroller.getBoundingClientRect();
        const dy=ev.clientY<bounds.top+50?-10:ev.clientY>Math.min(innerHeight,bounds.bottom)-65?10:0;
        if(dy){
          scroller.scrollTop+=dy;
          point(ev);
          frame=requestAnimationFrame(()=>scroll(ev));
        }
      }
      function clear(){
        cancelAnimationFrame(frame);
        node.classList.remove("lifting");
        dest?.classList.remove("drop-before","drop-after");
        handle.onpointermove=handle.onpointerup=handle.onlostpointercapture=null;
      }
      function point(ev:PointerEvent){
        if(!moved && Math.hypot(ev.clientY-startY,ev.clientX-startX)<5)return;
        moved=true;
        node.classList.add("lifting");
        dest?.classList.remove("drop-before","drop-after");
        dest=document.elementFromPoint(ev.clientX,ev.clientY)?.closest<HTMLElement>(item?".dq-row[data-waiting]":".dq-group")??null;
        if(!dest || dest===node || (item && dest.parentElement!==node.parentElement)){dest=null;return;}
        dest.classList.add(node.compareDocumentPosition(dest)&4?"drop-after":"drop-before");
      }
      handle.onpointermove=ev=>{cancelAnimationFrame(frame);point(ev);if(moved)scroll(ev);};
      handle.onlostpointercapture=clear;
      handle.onpointerup=ev=>{
        point(ev);
        clear();
        if(!dest || handle.disabled)return;
        if(item){
          const action=(node.compareDocumentPosition(dest)&4?"after:":"before:")+dest.dataset.id;
          change.mutate({action,backend:target,snapshot:queue,item});
        }else if(key){
          const next=keys.filter(k=>k!==key);
          next.splice(keys.indexOf(dest.dataset.group!),0,key);
          setOrder(next);
        }
      };
    },
    onKeyDown(e:React.KeyboardEvent){
      if(!["ArrowUp","ArrowDown","ArrowLeft","ArrowRight"].includes(e.key))return;
      e.preventDefault();
      const delta=["ArrowUp","ArrowLeft"].includes(e.key)?-1:1;
      if(item){
        const list=groups.get(source(item))!.filter(x=>x.state==="QUEUED");
        const to=list[list.indexOf(item)+delta];
        if(to)change.mutate({action:(delta<0?"before:":"after:")+to.chapter.id,backend:target,snapshot:queue,item});
      }else if(key){
        const next=keys.slice(),i=keys.indexOf(key);
        if(next[i+delta]){next.splice(i,1);next.splice(i+delta,0,key);setOrder(next);}
      }
    }
  });

  const saved = <><SavedDownloads activeOnly={tab===1} chapters={cachedChapters} activeDownloads={activeDownloads}
    repairAvailable={mockMode || connectionStatus === "connected" && !!target.libraryId && (isTauri() || canSaveBrowserChapters())}
    onPin={async chapter=>{
      try {
        await setDevicePin(chapter,()=>isCurrentProgressBackend(target) && useSettingsStore.getState().activeProfileId===activeProfileId);
        notify(chapter.pinned?"Automatic cleanup allowed again.":"Pinned on this device. Manual removal and browser storage limits still apply.","info");
      } catch { notify("Could not update pin. Check the selected library.","error"); }
      await loadCachedChapters();
    }}
    onHold={async (id,resume)=>{
      try {
        const state=useDownloadStore.getState();
        await (resume ? state.resumeDownload : state.pauseDownload)(id,target);
      } catch (error) {
        notify(error instanceof Error && error.message.startsWith("Reconnect to your library") ? error.message : "Save changed or storage is unavailable. Refresh Downloads before retrying.", "error");
      }
    }}
    onRepair={(chapter) => repairChapter(chapter.id, chapter.mangaTitle, target).catch((error) => { notify(error instanceof Error ? error.message : "Repair could not start.", "error"); })}
    onCancel={(id) => cancelDownload(id, target)} onRetry={(id) => retryDownload(id, undefined, target).catch((error) => { notify(error instanceof Error ? error.message : "Download retry could not start.", "error"); })} onDelete={async (chapter) => {
    if (await confirm({ title: "Remove saved chapter?", detail: (chapter.pinned ? "This copy is pinned. " : "") + `Delete the offline pages for “${chapter.mangaTitle} · ${chapter.name}”?`, confirmLabel: "Remove download", danger: true })) {
      if (!isCurrentProgressBackend(target)) return;
      try {
        const {removeCopies} = await import("./manualRemoval");
        const result = await removeCopies({backend:target,profile:activeProfileId,targets:[{...chapter,server:false,device:chapter}]}, "device", new AbortController().signal);
        await loadCachedChapters();
        if (result.failures.length) notify(result.failures[0],"error");
      } catch (error) { notify(error instanceof Error ? error.message : "Saved chapter could not be removed.", "error"); }
    }
  }} />
    {recoveryError && <div role="alert" className="rounded-lg border border-amber-200/20 p-3 text-sm text-slate-300">{recoveryError}<button type="button" className="ml-3 text-yomi-jade underline" onClick={() => void restoreDownloadJobs()}>Retry saved jobs</button></div>}</>;

  const unavailable = isUnconnected || isError || !serverBaseUrl;
  const status=unavailable?"Server queue unavailable":isLoading?t("loading_server_queue"):!queue.length?"Server queue is clear":downloaderState==="STARTED"?"Downloader is working":"Downloader is paused";
  const selected=menu?.item;
  const actions=selected?[["top","Move to top"],["bottom","Move to bottom"],["seriesTop","Move series to top"],["seriesBottom","Move series to bottom"],["remove","Cancel chapter"],["cancelSeries","Cancel all for this series"]]:[["new","Newest upload first"],["old","Oldest upload first"],["asc","Chapter number · low to high"],["desc","Chapter number · high to low"],["clear","Clear queue"]];
  return <div className="yomi-workspace dq">
    <div className="yomi-workspace-head"><h1 className="yomi-workspace-title">{t("downloads")}</h1><span className="yomi-status-chip">{cachedChapters.length} saved · {sizeLabel}</span></div>
    <div className="dq-scene"><span>{tab===1?"Suwayomi":tab===2?"Storage overview":"Offline library"}</span>
      <h2>{tab===1?<>Download <em>queue.</em></>:tab===2?<>Your <em>space.</em></>:<>{cachedChapters.length?"Ready":"Save"} <em>offline.</em></>}</h2>
      <p>{tab===1?(unavailable||isLoading?status:queue.length+" chapters · "+groups.size+" sources"):tab===2?(desktop?"This PC":"This browser"):cachedChapters.length+" saved · "+formatBytes(savedBytes)}</p></div>
    <div className="dq-tabs">{[desktop?"Downloaded":"This device",desktop?"Activity":"On server","Storage"].map((name,i)=>{
      const Icon=[BookOpen,desktop?Download:Server,HardDrive][i];
      return <button key={name} aria-pressed={tab===i} onClick={()=>{manage(false);select(i);}}><Icon/>{name}{i!==2&&<small>{i===0?cachedChapters.length:unavailable||isLoading?"–":queue.length}</small>}</button>;
    })}</div>
    {tab===2?<StoragePanel savedBytes={savedBytes} onReview={()=>select(0)}/>:<>
      {((tab===0 && cachedChapters.length>0) || (tab===1 && !mockMode)) && <div className="my-3">
        <button className="yomi-text-link" aria-expanded={managing} onClick={()=>manage(!managing)}>{tab===0 ? "Manage device copies" : "Manage server downloads"}</button>
        {managing && <Suspense fallback={<p>Loading…</p>}><ManageCopies key={JSON.stringify([target,activeProfileId,tab])} backend={target} server={tab===1}/></Suspense>}
      </div>}
      {tab===0&&<>{saved}<button className="dq-status" onClick={()=>{manage(false);select(1);}}>{status}</button></>}
      {isError&&<div role="alert"><h2>{t("queue_unavailable")}</h2>{getErrorMessage(error)}<button className="yomi-button" onClick={()=>refetch()}><RefreshCw/> Retry</button></div>}
      {tab===1&&<>
        {unavailable||isLoading?<p>Saved chapters remain accessible under {desktop?"Downloaded":"This device"}.</p>:<>
        <div className="dq-bar"><h2>By source</h2><small>{status}</small>
          {!!queue.length&&<><button className="yomi-button yomi-button-secondary" disabled={locked} aria-label="Sort and manage queue" onClick={()=>open()}><ArrowUpDown/> Sort</button>
          <button className="yomi-button yomi-button-primary" disabled={locked} onClick={()=>change.mutate({backend:target,snapshot:queue,action:downloaderState==="STARTED"?"stop":"start"})}>{downloaderState==="STARTED"?<><Pause/>Pause</>:<><Play/>Resume</>}</button></>}
        </div>
        {!queue.length&&<p>New Suwayomi downloads will appear here.</p>}
        <div className="dq-groups">{keys.map(key=>{
          const list=groups.get(key)!;
          const name=list[0].manga.source?.name||"Unknown source";
          return <details open key={key} data-group={key} className="dq-group">
            <summary><b>{name.slice(0,1)}</b><strong>{name}</strong><small>{list.length}</small><ChevronDown/></summary>
            {keys.length>1&&<button className="dq-grab dq-source" {...grip(undefined,key)} aria-label={"Reorder source display · "+name}><GripVertical/></button>}
            {list.map(item=>{
              const waiting=item.state==="QUEUED",pct=Math.round(Math.min(1,Math.max(0,item.progress))*100);
              const url=item.manga.thumbnailUrl?resolveBackendUrl(serverBaseUrl,item.manga.thumbnailUrl):"identity/missing-cover.webp";
              return <div key={item.chapter.id} className="dq-row" data-id={item.chapter.id} data-waiting={waiting||undefined}>
                {waiting?<button className="dq-grab" disabled={locked} aria-label={"Reorder "+item.chapter.name} {...grip(item)} onClick={e=>{if(!e.detail)open(item)}}><GripVertical/></button>:<Download/>}
                <LibraryCover cache={false} loading="lazy" src={url} alt="" className="dq-cover"/>
                <div><Link to={"/manga/"+item.manga.id}>{item.manga.title}</Link>
                <small><span>{item.chapter.name}</span>{item.state==="DOWNLOADING"?pct+"%":item.state.toLowerCase()}{item.tries>0?" · tries "+item.tries:""}</small>
                {!waiting&&<progress max={100} value={pct}/>}</div>
                <button disabled={locked} aria-label={"Actions for "+item.chapter.name} onClick={()=>open(item)}><Ellipsis/></button>
              </div>
            })}
          </details>
        })}</div>
        {!!queue.length&&<p className="dq-hint">Drag waiting chapters within their source or use arrow keys. Pause before sorting or making multi-step moves. Moving a source changes display order only. Server downloads require Suwayomi to read.</p>}
        </>}
        {desktop&&saved}
      </>}
    </>}
    <dialog className="dq-dialog" ref={dialog} aria-labelledby="dq-title" onClose={()=>setMenu(undefined)}>
      <div className="dq-bar"><h2 id="dq-title">{selected?.manga.title||"Server queue"}</h2><button aria-label="Close" onClick={()=>dialog.current?.close()}><X/></button></div>
      <p>{selected?selected.chapter.name+" · Moves affect waiting chapters in this source.":"Sort waiting chapters within each source."}</p>
      {selected?.state==="ERROR" && <button disabled={locked} onClick={()=>void command("retry")}>Retry chapter</button>}
      {!selected && queue.some(row=>row.state==="ERROR") && <button disabled={locked} onClick={()=>void command("retryFailed")}>Retry failed downloads</button>}
      {actions.map(([a,label])=><button key={a} disabled={locked||((a==="top"||a==="bottom")&&selected?.state!=="QUEUED")} onClick={()=>void command(a)}>{label}</button>)}
    </dialog>
  </div>;
}
