import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createGraphqlClient } from "../../api/graphql/client";
import type { SyncControlsFragment as Controls } from "../../api/graphql/generated/graphql";
import { currentAuthRevision, useDesktopAuthRevision } from "../../api/suwayomi/desktopAuth";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";
import { getProgressOperations } from "../../api/suwayomi/progressStorage";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { useFeedback } from "../ui/FeedbackProvider";
import { ThemedSelect } from "../ui/ThemedSelect";

const scopes = [
  ["syncDataManga","Books"], ["syncDataChapters","Chapter progress"], ["syncDataCategories","Collections"],
  ["syncDataHistory","History"], ["syncDataTracking","Tracker links"],
] as const;
const strategies=[["DISABLED","Disabled"],["PROMPT","Ask me"],["KEEP_LOCAL","Keep Suwayomi"],["KEEP_REMOTE","Use KOReader"]];
const terminal=(state?:string)=>!state || state==="SUCCESS" || state==="ERROR";
const durations=[["PT0S","No separate schedule"],["PT30M","Every 30 minutes"],["PT1H","Hourly"],["PT6H","Every 6 hours"],["PT24H","Daily"],["PT168H","Weekly"]];

export default function ExternalSyncPanel(){
  const backend=useProgressBackend();
  const auth=useDesktopAuthRevision();
  const profile=useSettingsStore(s=>s.activeProfileId);
  const connected=useSettingsStore(s=>s.connectionStatus==="connected" && !s.experience.incognito);
  if(!backend?.libraryId || !connected || backend.isDemo)
    return <p role="status">Connect a verified library outside Incognito to manage sync.</p>;
  return <ServerControls key={JSON.stringify([backend.key,backend.libraryId,profile,auth])}
    backend={backend} profile={profile} auth={auth}/>;
}
type Props={backend:NonNullable<ReturnType<typeof useProgressBackend>>;profile:string;auth:number};
function ServerControls({backend,profile,auth}:Props){
  const client=useQueryClient();
  const {confirm}=useFeedback();
  const [changes,change]=useState<Partial<Controls>>({});
  const [busy,setBusy]=useState(false);
  const [message,report]=useState("");
  const [started,start]=useState<string>();
  const active=useRef(false);
  useLayoutEffect(()=>{active.current=true;return ()=>{active.current=false;};},[]);
  const current=()=>{
    const state=useSettingsStore.getState();
    if(!active.current || state.activeProfileId!==profile || currentAuthRevision()!==auth ||
      !isSelectedLibrary(backend) || state.connectionStatus!=="connected" || state.experience.incognito) throw Error();
  };
  const sdk=createGraphqlClient(backend.serverBaseUrl+"/api/graphql",{libraryId:backend.libraryId},"live");
  const read=async(signal?:AbortSignal)=>{
    await assertLibrarySession(backend.serverBaseUrl,backend.libraryId);
    current();
    const data=await sdk.ExternalSyncStatus(undefined,undefined,signal??AbortSignal.timeout(15000));
    current();
    await assertLibrarySession(backend.serverBaseUrl,backend.libraryId);
    current();
    if(!data.settings || !data.koSyncStatus || typeof data.settings.syncYomiEnabled!=="boolean")throw Error();
    return data;
  };
  const query=useQuery({
    queryKey:["external-sync",backend.key,backend.libraryId,profile,auth],
    queryFn:({signal})=>read(AbortSignal.any([signal,AbortSignal.timeout(15000)])),retry:false,gcTime:0,
    refetchInterval:q=>!terminal(q.state.data?.lastSyncStatus?.state) || started && (!q.state.data?.lastSyncStatus?.startDate || started===String(q.state.data.lastSyncStatus.startDate)) ? 3000 : false,
    refetchOnWindowFocus:false,
  });
  const job=query.data?.lastSyncStatus;
  const waiting=!!started && (!job?.startDate || started===String(job.startDate));
  useEffect(()=>{
    if(!started || query.isError)return;
    if(!waiting && terminal(job?.state)){
      start(undefined);
      report(job?.state==="SUCCESS"?"Latest server run succeeded.":"Check the server sync status.");
      for(const key of ["library","updates","manga","manga-trackers","categories","history"])void client.invalidateQueries({queryKey:[key]});
      return;
    }
    if(!waiting)return;
    const timer=setTimeout(()=>{start(undefined);report("A new run was not confirmed. Refresh status before trying again.");},30000);
    return ()=>clearTimeout(timer);
  },[job?.state,started,waiting,client,query.isError]);
  const saved=query.data?.settings;
  if(query.isError || (!saved && !query.isPending))return <p role="alert">Sync settings unavailable for this server or account. <button className="yomi-text-link" onClick={()=>void query.refetch()}>Retry status</button></p>;
  if(!saved)return <p role="status">Checking server capabilities…</p>;
  const values={...saved,...changes};
  const pending=Object.keys(changes).length>0;
  const locked=busy || waiting || !terminal(job?.state);
  const patch=(field:keyof Controls,value:unknown)=>{
    report("");
    const next={...changes,[field]:value};
    if(value===saved[field])delete next[field];
    change(next);
  };
  const run=async(sync:boolean)=>{
    if(locked)return;
    setBusy(true); report("");
    try {
      if(!await confirm(sync?{title:"Sync this library now?",detail:"SyncYomi can remove library entries or propagate earlier collection deletions even if those groups are off. Check backups first. Enabled groups: "+scopes.filter(([field])=>saved[field]).map(([,name])=>name).join(", ")+".",confirmLabel:"Start sync"}:
        {title:"Change server sync settings?",detail:"Applies to all clients on this server. Library updates may also sync. A sync can remove library entries or propagate earlier collection deletions even with those groups off.",confirmLabel:"Save changes"}))return;
      current();
      const fresh=await read();
      if(JSON.stringify(fresh.settings)!==JSON.stringify(saved) || !terminal(fresh.lastSyncStatus?.state) ||
        fresh.lastSyncStatus?.startDate!==job?.startDate){change({});report("Server settings or sync status changed. Review again.");return;}
      if(sync) {
        if((await getProgressOperations(backend)).length){report("Resolve pending reading progress before syncing libraries.");return;}
        current();
        const result=await sdk.RequestLibrarySync({input:{}},undefined,AbortSignal.timeout(30000));
        current();
        if(result.startSync?.result==="SUCCESS") {
          start(String(job?.startDate??"idle")); report("Sync requested. Waiting for a new server run.");
        } else report(result.startSync?.result==="SYNC_IN_PROGRESS"?"A sync is already running.":"Sync was not started. Check the server configuration.");
      } else {
        current();
        await sdk.SaveSyncControls({input:{settings:changes}},undefined,AbortSignal.timeout(15000));
        const verified=await read();
        if(Object.entries(changes).some(([key,value])=>verified.settings[key as keyof Controls]!==value))
          throw Error();
        change({});report("Server settings verified.");
      }
    }catch{report("The server did not confirm the change. Check status before retrying.");}
    finally{setBusy(false);if(active.current)void query.refetch();}
  };
  const choice=(field:keyof Controls,label:string,options:string[][])=>
    <label className="yomi-preference-choice"><span>{label}</span>
      <ThemedSelect aria-label={label} value={String(values[field])} disabled={locked} onValueChange={v=>patch(field,v)}>
        {!options.some(([k])=>k===values[field]) && <option value={String(values[field])}>{String(values[field])}</option>}
        {options.map(([k,name])=><option key={k} value={k}>{name}</option>)}
      </ThemedSelect>
    </label>;
  return <div className="yomi-reader-preferences mt-4 space-y-4">
    <h3>SyncYomi</h3>
    <p>Configure the destination and API key in Suwayomi first. The server can sync during library updates even without a separate schedule. Sync may affect membership and pending collection deletions regardless of the groups below.</p>
    <p role="status">{job ? "Last run · "+job.state.replace(/_/g," ").toLowerCase() : "No reported sync runs"}</p>
    <label className="yomi-preference-toggle"><strong>Enable SyncYomi</strong>
      <input type="checkbox" checked={values.syncYomiEnabled} disabled={locked} onChange={e=>patch("syncYomiEnabled",e.target.checked)}/>
    </label>
    {choice("syncInterval","Sync schedule",durations)}
    <fieldset disabled={locked} className="flex flex-wrap gap-4 text-sm"><legend className="mb-2">Data groups requested from Suwayomi</legend>
      {scopes.map(([field,label])=><label key={field} className="flex items-center gap-2"><input type="checkbox" checked={values[field]} onChange={e=>patch(field,e.target.checked)}/>{label}</label>)}
    </fieldset>
    <button type="button" className="yomi-button yomi-button-secondary" disabled={locked || pending || !saved.syncYomiEnabled || !scopes.some(([field])=>saved[field])} onClick={()=>void run(true)}>Sync now</button>
    <h3>KOReader</h3>
    <p>{query.data?.koSyncStatus.isLoggedIn?"Connected through Suwayomi.":"Sign in through Suwayomi to exchange positions."} Pulling can change the server position. Ask me lets you compare pages.</p>
    <div className="yomi-preference-grid">
      {choice("koreaderSyncStrategyForward","When KOReader is newer",strategies)}
      {choice("koreaderSyncStrategyBackward","When KOReader is older",strategies)}
      {choice("koreaderSyncChecksumMethod","Match documents by",[["BINARY","File contents"],["FILENAME","File name"]])}
      <label className="yomi-preference-choice"><span>Position tolerance (%)</span>
        <input type="number" min="0" max="100" step="any" disabled={locked} className="yomi-field" value={Number.isFinite(values.koreaderSyncPercentageTolerance)?Number((values.koreaderSyncPercentageTolerance*100).toFixed(4)):""}
          onChange={e=>patch("koreaderSyncPercentageTolerance",Math.max(1e-15,e.target.valueAsNumber/100))}/>
      </label>
    </div>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="yomi-button yomi-button-primary" disabled={locked || !pending || !(values.koreaderSyncPercentageTolerance>=0 && values.koreaderSyncPercentageTolerance<=1) ||
        values.syncYomiEnabled && !scopes.some(([field])=>values[field])} onClick={()=>void run(false)}>Save sync settings</button>
      <button type="button" className="yomi-text-link" disabled={busy} onClick={()=>{change({});report("");void query.refetch();}}>Refresh status</button>
    </div>
    {message && <p role="status">{message}</p>}
  </div>;
}
