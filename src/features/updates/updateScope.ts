import { updateTimestamp } from "./updateFeed";
import { isMetadataSnapshot } from "../../api/suwayomi/libraryMetadata";
import type { SuwayomiSdk } from "../../api/graphql/client";
import { useMemo, useSyncExternalStore } from "react";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { currentAuthRevision, useDesktopAuthRevision } from "../../api/suwayomi/desktopAuth";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { chapterPolicyKey } from "../../stores/mangaReaderSettings";

type Release = { mangaId:number; scanlator?:string|null; manga:{ categories?:{ nodes:{id:number}[] } } };
export type Scope = { include:number[]; exclude:number[]; respectGroups:boolean };
export const defaults:Scope = {include:[], exclude:[], respectGroups:false};
export function inScope(row:Release, scope:Scope, scanlator:string) {
  if (scope.respectGroups && scanlator!=="all" && row.scanlator!==scanlator) return false;
  if (!scope.include.length && !scope.exclude.length) return true;
  const groups=row.manga.categories?.nodes;
  if (!groups) return false;
  const ids=groups.length ? groups.map(c=>c.id) : [0];
  return !ids.some(id=>scope.exclude.includes(id)) &&
    (!scope.include.length || ids.some(id=>scope.include.includes(id)));
}

const eventName="yomikura-update-view";
function listen(fn:()=>void) {
  window.addEventListener("storage",fn);
  window.addEventListener(eventName,fn);
  return ()=>{window.removeEventListener("storage",fn);window.removeEventListener(eventName,fn);};
}
export function readLocal(key:string) {
  try {return key ? localStorage.getItem(key) : null;} catch {return "unavailable";}
}
export function useLocalValue(key:string) {
  return useSyncExternalStore(listen,()=>readLocal(key));
}
export function storeLocal(key:string,value:unknown) {
  if(!key)throw Error("Unavailable library identity");
  localStorage.setItem(key,JSON.stringify(value));
  window.dispatchEvent(new Event(eventName));
}
function parseScope(raw:string|null):Scope|null {
  if(raw===null)return defaults;
  try {
    const value=JSON.parse(raw??"null");
    if (typeof value?.respectGroups==="boolean" && Array.isArray(value?.include) && Array.isArray(value.exclude) &&
        [...value.include,...value.exclude].every(Number.isSafeInteger))
      return {...value,respectGroups:value.respectGroups===true};
  } catch { /* Reject corrupt settings. */ }
  return null;
}
export function useUpdateScope(backend:ProgressBackend|null) {
  const profile=useSettingsStore(s=>s.activeProfileId);
  const policies=useSettingsStore(s=>s.chapterPolicies);
  const auth=useDesktopAuthRevision();
  const owner=backend && (backend.libraryId || backend.isDemo) ? JSON.stringify([profile,backend.key,backend.libraryId]) : "";
  const key=owner ? "yomi-updates-scope:"+owner : "";
  const raw=useLocalValue(key);
  return useMemo(()=>{
    const parsed=parseScope(raw);
    const scope=parsed??defaults;
    // Standalone browser windows share a badge. A background window must
    // defer to the last persisted profile and privacy controls.
    const sharedAllowed=(badge:boolean)=>{
      if(isTauri())return true;
      try {
        const saved=JSON.parse(localStorage.getItem("yomikura-settings")??"null")?.state;
        const experience=saved?.experience;
        const prefs=experience?.chapterNotices;
        const local=useSettingsStore.getState().experience.chapterNotices;
        if (!prefs || (prefs.quietFrom??"")!==local.quietFrom || (prefs.quietUntil??"")!==local.quietUntil ||
            (prefs.respectDataSaver!==false)!==local.respectDataSaver) return false;
        if(scope.respectGroups && JSON.stringify(saved.chapterPolicies??{})!==JSON.stringify(policies))return false;
        return !!backend && saved?.activeProfileId===profile && !saved.mockMode &&
          saved.serverBaseUrl?.replace(/\/+$/,"")===backend.serverBaseUrl && saved.connectionStatus==="connected" &&
          !experience?.incognito && !experience?.privacyCurtain &&
          (badge ? experience?.chapterNotices?.showBadge : experience?.chapterNotices?.enabled)===true;
      } catch {return false;}
    };
    const verify=async(sdk:SuwayomiSdk,signal:AbortSignal)=>{
      if(!parsed) throw Error("Review release filters in Updates.");
      const ids=[...scope.include,...scope.exclude].filter(id=>id!==0);
      if(!ids.length)return;
      const result=await sdk.GetCategories(undefined,undefined,signal);
      if(isMetadataSnapshot(result)||ids.some(id=>!result.categories.nodes.some(c=>c.id===id)))
        throw Error("Review release filters in Updates.");
    };
    const chosen=new Map<number,string>();
    const group=(id:number)=>{
      if(!chosen.has(id))chosen.set(id,backend && owner ? policies[chapterPolicyKey(backend,id)]?.scanlator ?? "all" : "all");
      return chosen.get(id)!;
    };
    const allows=(row:Release,rules=scope)=>inScope(row,rules,group(row.mangaId));
    const current=()=>!!backend && isSelectedLibrary(backend) && currentAuthRevision()===auth &&
      useSettingsStore.getState().activeProfileId===profile && useSettingsStore.getState().chapterPolicies===policies && readLocal(key)===raw;
    return {owner,profile,auth,scope,allows,current,key,raw,policies,verify,valid:!!parsed,sharedAllowed};
  },[backend,profile,auth,raw,policies,key,owner]);
}

export type UpdateScope = ReturnType<typeof useUpdateScope>;
export function seenReleases(raw:string|null):Set<string> {
  try {
    const ids=JSON.parse(raw??"[]");
    if(Array.isArray(ids))return new Set(ids.filter(id=>typeof id==="string").slice(-5000));
  } catch { /* A malformed ledger cannot hide new chapters. */ }
  return new Set();
}
export const discoveryId=(row:{id:number; mangaId:number; fetchedAt?:unknown})=>JSON.stringify([row.mangaId,row.id,updateTimestamp(row,"discovered")]);
