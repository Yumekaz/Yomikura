// @vitest-environment happy-dom
import {expect,it} from "vitest";
import {defaults,discoveryId,inScope,seenReleases} from "./updateScope";

it("treats explicit and implicit uncategorized membership alike, with exclusions winning",()=>{
  const release=(...ids:number[])=>({mangaId:42,scanlator:"Moon",manga:{categories:{nodes:ids.map(id=>({id}))}}});
  const scope={...defaults,include:[0,2],exclude:[1]};
  expect(inScope(release(),scope,"Sun")).toBe(true);
  expect(inScope(release(0),scope,"Sun")).toBe(true);
  expect(inScope(release(2,1),scope,"Sun")).toBe(false);
  expect(inScope(release(2),{...scope,respectGroups:true},"Sun")).toBe(false);
  expect(inScope({...release(2),scanlator:null},{...scope,respectGroups:true},"Moon")).toBe(false);
  expect(inScope({mangaId:42,manga:{}},scope,"all")).toBe(false);
});
it("retains distinct releases within a second, matches server time units and bounds seen storage",()=>{
  const row={id:7,mangaId:4,fetchedAt:1800000000};
  const id=discoveryId(row);
  expect(discoveryId({...row,fetchedAt:1800000000000})).toBe(id);
  expect(discoveryId({...row,id:8})).not.toBe(id);
  expect(discoveryId({...row,mangaId:5})).not.toBe(id);
  expect(seenReleases("broken").size).toBe(0);
  const stored=seenReleases(JSON.stringify(Array.from({length:5100},(_,i)=>String(i))));
  expect(stored.size).toBe(5000);
  expect(stored.has("0")).toBe(false);
});
