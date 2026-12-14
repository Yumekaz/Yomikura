import { useLayoutEffect,useRef,useState } from "react";
import {createGraphqlClient} from "../../api/graphql/client";
import {currentAuthRevision} from "../../api/suwayomi/desktopAuth";
import {isSelectedLibrary} from "../../api/suwayomi/libraryUpdateState";
import {assertLibrarySession} from "../../api/suwayomi/librarySession";
import {getProgressOperations, getProgressHead} from "../../api/suwayomi/progressStorage";
import {useSettingsStore} from "../../stores/useSettingsStore";
import {useFeedback} from "../../components/ui/FeedbackProvider";
import type {ProgressBackend} from "../../api/suwayomi/backendIdentity";
import type {ReaderChapter} from "./readerChapter";

type Props={chapter:ReaderChapter;backend:ProgressBackend;page:number;check:()=>boolean;
  onPosition:(page:number,device:string)=>void;close:()=>void};

export default function ReaderSync({chapter,backend,page,check,onPosition,close}:Props){
  const {confirm,notify}=useFeedback();
  const [busy,setBusy]=useState(false);
  const request=useRef<AbortController>();
  useLayoutEffect(()=>()=>request.current?.abort(),[]);
  async function run(push:boolean){
    if(request.current)return;
    const abort=new AbortController();
    request.current=abort;
    const profile=useSettingsStore.getState().activeProfileId,auth=currentAuthRevision();
    const valid=()=>{
      const state=useSettingsStore.getState();
      return !abort.signal.aborted && check() && state.activeProfileId===profile && auth===currentAuthRevision() &&
        state.connectionStatus==="connected" && !state.experience.incognito && isSelectedLibrary(backend);
    };
    setBusy(true);
    try{
      const answer=await confirm({title:push?"Send position to KOReader?":"Check KOReader position?",
        detail:push?"Suwayomi will send the saved position for this chapter. This may replace the position on another device.":
          "Checks the saved position. If it differs, you can choose which page to view.",
        confirmLabel:push?"Send position":"Check position"});
      if(!answer || !valid())return;
      const id=chapter.id;
      await assertLibrarySession(backend.serverBaseUrl,backend.libraryId);
      if(!valid())return;
      const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(20000)]);
      const sdk=createGraphqlClient(backend.serverBaseUrl+"/api/graphql",{libraryId:backend.libraryId,signal},"live");
      const head=await getProgressHead(backend,id);
      const {chapter:row,koSyncStatus}=await sdk.GetChapter({id,checkKoReader:true});
      if(!koSyncStatus?.isLoggedIn || row.id!==id || row.mangaId!==chapter.mangaId || row.manga.title!==chapter.mangaTitle ||
        row.name!==chapter.name || row.sourceOrder!==chapter.sourceOrder || row.chapterNumber!==chapter.chapterNumber ||
        row.pageCount!==chapter.pages.length || row.lastPageRead!==page) {
        notify("Check your KOReader connection and wait for this page to sync before retrying.","info");return;
      }
      if(!push){
        const {settings}=await sdk.ExternalSyncStatus();
        if(!settings || ![settings.koreaderSyncStrategyForward,settings.koreaderSyncStrategyBackward].every(strategy=>
            ["DISABLED","KEEP_LOCAL","PROMPT"].includes(strategy))){
          notify("Choose Ask me in KOReader settings before comparing positions here. Your current rules may replace server progress.","info");return;
        }
      }
      const settled=async()=>valid() && !(await getProgressOperations(backend)).some(op=>op.chapter.chapterId===id) &&
        (await getProgressHead(backend,id))?.sequence===head?.sequence && valid();
      if(!await settled()){if(valid())notify("Reading progress changed. Wait for synchronization and try again.","info");return;}
      if(push){
        const sent=(await sdk.SendReaderPosition({input:{chapterId:id}})).pushKoSyncProgress;
        if(!sent?.success || sent.chapter?.id!==id || sent.chapter.lastPageRead!==page)throw Error();
        if(valid())notify("Suwayomi processed the request. Check KOReader to confirm delivery.","info");
      }else{
        const result=(await sdk.CheckReaderPosition({input:{chapterId:id}})).pullKoSyncProgress;
        const updated=result?.chapter;
        if(!updated || updated.id!==id || updated.mangaId!==chapter.mangaId || updated.isRead!==row.isRead)throw Error();
        if(updated.lastPageRead!==row.lastPageRead){
          if(valid())notify("Server position changed. Reopen the chapter to review progress.","error");
          return;
        }
        const next=result?.syncConflict?.remotePage??updated.lastPageRead;
        if(!Number.isInteger(next) || next<0 || next>=chapter.pages.length)throw Error();
        if(!await settled())return;
        if(next===page)notify("No different position reported by Suwayomi.","info");
        else onPosition(next,result?.syncConflict?.deviceName?.trim().slice(0,80)||"KOReader");
      }
      if(valid())close();
    }catch{if(valid())notify("KOReader sync unconfirmed. Check both devices before retrying.","error");}
    finally{request.current=undefined;setBusy(false);}
  }
  return <>
    <button role="menuitem" type="button" disabled={busy} onClick={()=>void run(false)}>Check KOReader position</button>
    <button role="menuitem" type="button" disabled={busy} onClick={()=>void run(true)}>Send position to KOReader</button>
  </>;
}
