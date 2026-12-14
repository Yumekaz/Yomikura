import {useState,useRef} from "react";
import {useQuery} from "@tanstack/react-query";
import {archiveSections, backupFlags, describeSections} from "../../api/suwayomi/backupFlags";
import {type RestoreFlags} from "../../api/suwayomi/backupUpload";
import {useFeedback} from "../ui/FeedbackProvider";
import {backupOwner, checkBackupOwner} from "../../api/suwayomi/backupOwner";
import {type ProgressBackend} from "../../api/suwayomi/backendIdentity";
import {assertLibrarySession} from "../../api/suwayomi/librarySession";
import {pendingLibraryRestore} from "../../api/suwayomi/restoreIdentity";
import {subscribeDesktopAuth} from "../../api/suwayomi/desktopAuth";
import {useSettingsStore} from "../../stores/useSettingsStore";
import {createGraphqlClient} from "../../api/graphql/client";
import type {BackupScheduleFieldsFragment as Schedule} from "../../api/graphql/generated/graphql";
import {ThemedSelect} from "../ui/ThemedSelect";

export function SectionChoices({value,onChange,disabled=false}:{
  value:RestoreFlags;onChange:(next:RestoreFlags)=>void;disabled?:boolean;
}) {
  return <fieldset disabled={disabled} className="space-y-2">
    <legend className="mb-2 font-semibold">Backup sections</legend>
    {archiveSections.map(([key,label])=>{
      const blocked=!value.includeManga && ["includeChapters","includeHistory","includeTracking"].includes(key);
      return <label key={key} className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={!blocked && value[key]} disabled={blocked}
          onChange={event=>onChange({...value,[key]:event.target.checked})}/>
        {key==="includeCategories" && !value.includeManga ? "Collections" : label}
      </label>;
    })}
    <p className="text-xs leading-5 text-slate-400">Suwayomi may keep collection names even when memberships are off. Progress, history and tracker links require books. Client metadata and server settings can include private configuration.</p>
  </fieldset>;
}

function sections(s:Schedule):RestoreFlags {
  return {includeManga:s.autoBackupIncludeManga,includeCategories:s.autoBackupIncludeCategories,
    includeChapters:s.autoBackupIncludeChapters,includeHistory:s.autoBackupIncludeHistory,
    includeTracking:s.autoBackupIncludeTracking,includeClientData:s.autoBackupIncludeClientData,
    includeServerSettings:s.autoBackupIncludeServerSettings};
}

const supported = /^v?(2\.3\.2243|2\.4\.2373)$/;
export function ServerSchedule({backend}:{backend:ProgressBackend}) {
  const owner = backupOwner();
  const {confirm}=useFeedback();
  const [busy,setBusy]=useState(false);
  const [message,status]=useState("");
  const [draft,edit]=useState<Schedule>();
  const baseline = useRef<Schedule>();
  const changed = (a:Schedule|undefined,b:Schedule|undefined) => JSON.stringify(a)!==JSON.stringify(b);
  const sdk=createGraphqlClient(backend.serverBaseUrl+"/api/graphql",{libraryId:backend.libraryId},"live");
  const read=async()=>{
    const data=await sdk.BackupSchedule(undefined,undefined,AbortSignal.timeout(12000));
    if(!data.settings || !Number.isInteger(data.settings.backupInterval) || !Number.isInteger(data.settings.backupTTL) ||
        typeof data.settings.backupTime!=="string" || !Object.values(sections(data.settings)).every(v=>typeof v==="boolean")) throw Error("Incomplete schedule");
    if(data.aboutServer?.name!=="Suwayomi-Server" || !supported.test(data.aboutServer.version) || !data.settings)
      throw Error("Unsupported schedule");
    return data.settings;
  };
  const query=useQuery({queryKey:["backup-schedule",owner,backend.libraryId],queryFn:read,retry:false,
    refetchOnWindowFocus:false,refetchOnReconnect:false,staleTime:0});
  const saved=query.data;
  if(query.isError)return <p role="status">Schedule unavailable. Check server version and permissions. <button type="button" className="yomi-text-link" onClick={()=>void query.refetch()}>Retry schedule</button></p>;
  if(!saved)return <p role="status">Checking server schedule…</p>;
  const value=draft??saved;
  const patch=(changes:Partial<Schedule>)=>{if (!draft) baseline.current=saved;status("");edit({...value,...changes});};
  const updateSections=(flags:RestoreFlags)=>patch({
    autoBackupIncludeManga:flags.includeManga,autoBackupIncludeCategories:flags.includeCategories,
    autoBackupIncludeChapters:flags.includeManga && flags.includeChapters,autoBackupIncludeHistory:flags.includeManga && flags.includeHistory,
    autoBackupIncludeTracking:flags.includeManga && flags.includeTracking,autoBackupIncludeClientData:flags.includeClientData,
    autoBackupIncludeServerSettings:flags.includeServerSettings,
  });
  const check=()=>{
    checkBackupOwner(owner);
    if(useSettingsStore.getState().connectionStatus!=="connected" || pendingLibraryRestore(backend.serverBaseUrl))
      throw Error("Review connection");
  };
  const validTime=/^([01]?\d|2[0-3]):[0-5]\d$/.test(value.backupTime);
  async function apply(){
    if(!draft || !saved || busy)return;
    if(changed(baseline.current,saved)){
      edit(undefined);status("Server schedule changed. Review the latest values before saving.");return;
    }
    const diff=Object.fromEntries(Object.entries(draft).filter(([key,v])=>saved[key as keyof Schedule]!==v));
    if(!Object.keys(diff).length){edit(undefined);return;}
    let flags;
    try {flags=draft.backupInterval ? backupFlags(sections(draft)) : sections(draft);} catch {status("Select at least one backup section.");return;}
    setBusy(true);
    try {
      if(!await confirm({title:"Change server backups?",confirmLabel:"Save server schedule",
        detail:(draft.backupInterval ? "Server time "+draft.backupTime+". Day interval "+draft.backupInterval+". "+describeSections(flags)+". " : "Turn off automatic server backups. ")+
        (draft.backupTTL ? "Suwayomi may delete automatic backups older than "+draft.backupTTL+" days before it creates the next file. " : "Keep all automatic backups. ")+
        "This affects everyone on this server. A due backup can run immediately with earlier settings while changes are applied. Keep an independent copy."}))return;
      check();
      const fresh=await read();
      check();
      if(changed(saved,fresh)){
        edit(undefined);await query.refetch();status("Server schedule changed. Review the latest values before saving.");return;
      }
      await assertLibrarySession(backend.serverBaseUrl,backend.libraryId);
      check();
      const barrier=new AbortController();
      const stopAuth=subscribeDesktopAuth(()=>barrier.abort());
      const stop=useSettingsStore.subscribe(()=>{try{check();}catch{barrier.abort();}});
      try {
        await sdk.SaveBackupSchedule({input:{settings:diff}},undefined,AbortSignal.any([barrier.signal,AbortSignal.timeout(15000)]));
      } finally {stop();stopAuth();}
      check();
      const verified=await query.refetch({throwOnError:true});
      check();
      if(changed(verified.data,draft))throw Error("Unconfirmed");
      edit(undefined);
      status("Server settings verified. Check the server’s backup folder to confirm the next file.");
    } catch {
      edit(undefined);
      status("Schedule change unconfirmed. Reload the server schedule before making another change.");
      if (backupOwner()===owner) void query.refetch();
    } finally {setBusy(false);}
  }
  return <div className="mt-4 space-y-4 text-sm">
    <p className="text-slate-400">Suwayomi saves to its configured backup folder while the server runs. Quitting Desktop stops its managed server. An independent server can run with Yomikura closed. Multi-day intervals restart at the beginning of each month.</p>
    <fieldset disabled={busy || query.isFetching} className="space-y-3">
      <label className="yomi-preference-choice">Server backup schedule
        <ThemedSelect aria-label="Server backup schedule" value={value.backupInterval} disabled={busy || query.isFetching} onValueChange={v=>patch({backupInterval:Number(v)})}>
          {Array.from(new Set([0,1,2,3,7,14,value.backupInterval])).map(n=><option key={n} value={n}>{n===0?"Off":n===1?"Daily":"Day interval "+n}</option>)}
        </ThemedSelect>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>Server time<input className="yomi-field mt-1 w-full" type="time" value={value.backupTime ? value.backupTime.padStart(5,"0") : ""} onChange={e=>patch({backupTime:e.target.value})}/></label>
        <label>Keep for days (0 keeps all)<input className="yomi-field mt-1 w-full" type="number" min="0" max="2147483647" value={Number.isFinite(value.backupTTL)?value.backupTTL:""} onChange={e=>patch({backupTTL:e.target.valueAsNumber})}/></label>
      </div>
      <SectionChoices value={sections(value)} onChange={updateSections}/>
      <div className="flex flex-wrap gap-3">
        <button className="yomi-button yomi-button-primary" type="button" disabled={!draft || !validTime || !Number.isSafeInteger(value.backupTTL) || value.backupTTL<0 || value.backupTTL>2147483647} onClick={()=>void apply()}>Review server schedule</button>
        <button type="button" className="yomi-text-link" onClick={()=>{edit(undefined);status("");void query.refetch();}}>Reload server schedule</button>
      </div>
    </fieldset>
    {message && <p role="status">{message}</p>}
  </div>;
}
