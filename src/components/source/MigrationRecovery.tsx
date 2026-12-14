import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { currentAuthRevision, useDesktopAuthRevision } from "../../api/suwayomi/desktopAuth";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";
import { createGraphqlClient } from "../../api/graphql/client";
import { migrationChanged, migrationScope, receiptsFor, retireReceipt, editionDigest, withMigrationLock, type Receipt } from "./migrationJournal";

export default function MigrationRecovery() {
  const backend=useProgressBackend();
  const profile=useSettingsStore(s=>s.activeProfileId);
  const auth=useDesktopAuthRevision();
  const scope=backend && (backend.libraryId || backend.isDemo) ? migrationScope(backend,profile) : "";
  const [result,setResult]=useState<{token:string; message:string; checked:boolean}>();
  const [busy,setBusy]=useState(false);
  const {data,refetch,isError}=useQuery({queryKey:["migration-recovery",scope,auth],queryFn:()=>receiptsFor(scope),enabled:!!scope,staleTime:0});
  useEffect(()=>{
    const refresh=()=>{if(scope)void refetch();};
    window.addEventListener(migrationChanged,refresh);
    return ()=>window.removeEventListener(migrationChanged,refresh);
  },[refetch,scope]);
  if(!backend || !scope || !data?.length)return isError?<p role="alert">Migration records could not be opened.</p>:null;
  const check=async(row:Receipt,archive=false)=>{
    const guard=()=>{
      if(scope!==row.scope || !isSelectedLibrary(backend) || useSettingsStore.getState().activeProfileId!==profile ||
         currentAuthRevision()!==auth)throw Error();
    };
    setBusy(true);
    try {
      await withMigrationLock(backend,async()=>{
        guard();
        if(!backend.isDemo)await assertLibrarySession(backend.serverBaseUrl,backend.libraryId);
        guard();
        const sdk=createGraphqlClient(backend.serverBaseUrl+"/api/graphql",{libraryId:backend.libraryId},backend.isDemo?"demo":"live");
        const [source,target]=await Promise.all([row.source,row.target].map(async id=>
          (await sdk.GetMigrationManga({id},undefined,AbortSignal.timeout(15000))).manga));
        if(await editionDigest(source,target)!==row.editions || typeof source.inLibrary!=="boolean" || typeof target.inLibrary!=="boolean")throw Error();
        if(!backend.isDemo)await assertLibrarySession(backend.serverBaseUrl,backend.libraryId);
        guard();
        const message="Original "+(source.inLibrary?"in library":"outside library")+" · Destination "+(target.inLibrary?"in library":"outside library");
        if(archive && !navigator.locks) throw Error();
        if(archive && result?.checked && result.message===message && result.token===row.token){
          await retireReceipt(row);await refetch();setResult(undefined);
        } else setResult({token:row.token,message,checked:true});
      });
    } catch {setResult({token:row.token,message:"Could not verify both editions. Check your connection and library. The record was kept.",checked:false});}
    finally {setBusy(false);}
  };
  return <section className="yomi-surface mb-4 space-y-3 p-4 text-sm">
    <h3 className="font-semibold">Migration recovery</h3>
    <p>These transfers stopped before confirmation. Check membership and review both books. A timed-out server request can still finish. No changes are replayed.</p>
    {data.map(row=><div className="space-y-2 border-t border-white/10 pt-3" key={row.token}>
      <p>{row.mode==="copy"?"Copy":"Replace"} · {row.stage} · {row.selected} chapters · {new Date(row.updated).toLocaleString()}</p>
      <button type="button" className="yomi-text-link" disabled={busy} onClick={()=>void check(row)}>Check both entries</button>
      {result?.token===row.token && <div role="status"><p>{result.message}</p>
        {result.checked && <><p>Membership alone does not confirm chapters, notes or links.</p>
          <div className="mt-2 flex flex-wrap gap-3">
            <Link className="yomi-text-link" to={"/manga/"+row.source}>Original #{row.source}</Link>
            <Link className="yomi-text-link" to={"/manga/"+row.target}>Destination #{row.target}</Link>
            {navigator.locks ? <button type="button" disabled={busy} className="yomi-button yomi-button-secondary" onClick={()=>void check(row,true)}>Dismiss record only</button> : <p>Use a browser with Web Locks to dismiss this record safely.</p>}
          </div></>}
      </div>}
    </div>)}
  </section>;
}
