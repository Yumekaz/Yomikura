import { openDeviceDatabase } from "../../api/suwayomi/deviceDatabase";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import type { MigrationReview, MigrationTitle } from "./mangaMigration";

export const migrationChanged = "yomi-migration-changed";
export type Stage = "Adding destination"|"Copying chapters"|"Copying collections"|"Copying notes"|"Copying extras"|"Verifying copy"|"Removing original";
export type Receipt = {
  key:string; token:string; scope:string; stage:Stage; updated:number; mode:"copy"|"replace";
  source:number; target:number; editions:string; selected:number;
};
export const migrationScope=(backend:ProgressBackend,profile:string)=>JSON.stringify([backend.key,backend.libraryId,profile]);
type Edition=Pick<MigrationTitle,"id"|"url"|"title"|"sourceId">;
export async function editionDigest(...books:Edition[]) {
  const payload=books.map(book=>[book.id,book.sourceId,book.title,book.url]);
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(payload)));
  return Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,"0")).join("");
}

async function records<T>(mode:IDBTransactionMode, run:(store:IDBObjectStore, rows:Receipt[])=>T) {
  const db=await openDeviceDatabase("yomikura-migration-checks",1,db=>db.createObjectStore("receipts",{keyPath:"key"}));
  try {
    return await new Promise<T>((resolve,reject)=>{
      const tx=db.transaction("receipts",mode,{durability:"strict"});
      const store=tx.objectStore("receipts");
      const request=store.getAll();
      let value:T;
      request.onsuccess=()=>{
        try { value=run(store,request.result); }
        catch(error){tx.abort();reject(error);}
      };
      tx.onabort=()=>reject(tx.error??Error("Could not save the migration checkpoint."));
      tx.oncomplete=()=>resolve(value);
    });
  } finally {db.close();}
}

export const receiptsFor=(scope:string)=>records("readonly",(_,rows)=>rows.filter(row=>row.scope===scope));
export async function retireReceipt(receipt:Receipt) {
  await records("readwrite",(store,rows)=>{
    const current=rows.find(row=>row.key===receipt.key);
    if(current?.token!==receipt.token || current.stage!==receipt.stage || current.updated!==receipt.updated)
      throw Error("Migration changed. Check its current status again.");
    store.delete(receipt.key);
  });
  if(typeof window!=="undefined")window.dispatchEvent(new Event(migrationChanged));
}

export async function startReceipt(review:MigrationReview,mode:Receipt["mode"],selected:number,reconcile=false) {
  const {source,target,backend,profile}=review;
  const scope=migrationScope(backend,profile);
  const token=crypto.randomUUID();
  let record:Receipt={
    key:JSON.stringify([scope,source.id,token]),token,scope,stage:"Adding destination",
    source:source.id,target:target.id,selected,mode,updated:Date.now(),editions:await editionDigest(source,target),
  };
  await records("readwrite",(store,rows)=>{
    for(const row of rows) {
      const [key,marker]=JSON.parse(row.scope);
      if(key!==backend.key || marker!==(backend.libraryId??null))continue;
      if(![row.source,row.target].some(id=>id===source.id||id===target.id))continue;
      const checked=review.prior.find(old=>old.token===row.token && old.stage===row.stage && old.updated===row.updated);
      if (!checked || !reconcile || row.scope!==scope || row.stage==="Removing original" || row.editions!==record.editions ||
          typeof window!=="undefined" && !navigator.locks)
        throw Error("An earlier transfer needs review. Check Migration recovery under Settings → Advanced.");
      store.delete(row.key);
    }
    store.put(record);
  });
  return {
    async stage(stage:Stage){
      const next={...record,stage,updated:Date.now()};
      await records("readwrite",(store,rows)=>{
        if(!rows.some(r=>r.key===record.key&&r.token===record.token))throw Error("Migration ownership changed.");
        store.put(next);
      });
      record=next;
    },
    async finish(){await retireReceipt(record);},
  };
}

export async function withMigrationLock<T>(backend:ProgressBackend,work:()=>Promise<T>) {
  if(typeof navigator==="undefined" || !navigator.locks)return work();
  return navigator.locks.request("yomikura-migration:"+backend.key,{ifAvailable:true},async lock=>{
    if(!lock)throw Error("Another migration is in progress. Wait for it to finish.");
    return work();
  });
}
