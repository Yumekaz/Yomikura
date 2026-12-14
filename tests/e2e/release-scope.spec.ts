import {expect,test,type Page} from "@playwright/test";
import {mockSdk} from "../../src/api/graphql/mockSdk";

const server="http://127.0.0.1:45672", marker="11111111-1111-4111-8111-111111111111";
const button=(page:Page,name:string)=>page.getByRole("button",{name,exact:true});
const notice=(page:Page)=>page.getByRole("complementary",{name:"New chapters"});
async function fixture(page:Page,opts:{quiet?:boolean;filtered?:boolean;incognito?:boolean;badge?:boolean}={}) {
  const key=JSON.stringify(["live",server]);
  const owner=JSON.stringify(["reading",key,marker]);
  const start=Date.now()-60000;
  const state={beforeReply:undefined as undefined | (()=>Promise<void>),missing:false,unrelated:false,start,completed:[42],read:false,newer:false,empty:false,requests:0,mutations:[] as string[],marker};
  await page.addInitScript(({server,marker,opts,key,owner})=>{
    if(!localStorage.getItem("yomikura-settings")){
      localStorage.setItem("yomikura-library-sessions-v1",JSON.stringify({[server]:{marker}}));
      localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
        serverBaseUrl:server,activeProfileId:"reading",profiles:[{id:"reading",url:server,name:"Reading"}],
        mockMode:false,connectionStatus:"connected",chapterPolicies:{[JSON.stringify([key,"42",marker])]:{scanlator:"Sun"}},
        experience:{incognito:!!opts.incognito,chapterNotices:{enabled:true,showBadge:!!opts.badge,quietFrom:opts.quiet?"22:00":"",quietUntil:opts.quiet?"07:00":""}}
      }}));
      if(opts.filtered)localStorage.setItem("yomi-updates-scope:"+owner,JSON.stringify({include:[1],exclude:[2],respectGroups:true}));
    }
    if(opts.badge){
      const original=window.matchMedia.bind(window);
      window.matchMedia=q=>q==="(display-mode: standalone)"?original("(min-width: 1px)"):original(q);
      Object.defineProperty(navigator,"setAppBadge",{configurable:true,value:async(n:number)=>{sessionStorage.setItem("badge",String(n));}});
      Object.defineProperty(navigator,"clearAppBadge",{value:async()=>sessionStorage.setItem("badge","0")});
    }
  },{server,marker,opts,key,owner});
  const entry=(id:number,book:number,scanlator:string,ids:number[])=>({
    id,mangaId:book,name:"Episode "+id,chapterNumber:id,scanlator,isRead:state.read && book===42,
    isDownloaded:false,isBookmarked:false,lastPageRead:0,pageCount:10,uploadDate:start,fetchedAt:String(Math.floor(start/1000)+2),
    manga:{id:book,title:"Title "+book,thumbnailUrl:null,inLibraryAt:String(start-86400000),categories:{nodes:ids.map(id=>({id}))}},
  });
  await page.route("**/api/graphql",async route=>{
    const {query,variables={},operationName}=route.request().postDataJSON();
    const name=operationName||/\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1];
    const send=(data:unknown)=>route.fulfill({json:{data}});
    if(name==="UpdateLibrary" || name==="UpdateChapterProgress")state.mutations.push(name);
    if(name==="YomikuraLibraryIdentity")return send({metas:{nodes:[{key:"yomikura.library.identity.v1",value:state.marker}]}});
    const jobsInfo={totalJobs:1,finishedJobs:1,isRunning:false,skippedMangasCount:0};
    if(name==="GetLibraryUpdateStatus")return send({lastUpdateTimestamp:{timestamp:String(state.start)},libraryUpdateStatus:{jobsInfo}});
    if(name==="GetLibraryUpdateResults")return send({libraryUpdateStatus:{jobsInfo,mangaUpdates:state.completed.map(id=>({status:"COMPLETE",manga:{id,title:"Title "+id}}))}});
    if(name==="GetCategories")return send({categories:{nodes:state.missing ? [{id:1,name:"Morning"}]:[{id:1,name:"Morning"},{id:2,name:"Hidden"}]}});
    if(name==="GetUpdates"){
      state.requests++;
      const first=[entry(2,42,"Moon",[1]),entry(3,43,"Sun",[1,2]),...(state.unrelated?[entry(7,47,"Sun",[1])]:[])];
      const second=state.empty?[]:[entry(1,42,"Sun",[1]),...(state.newer?[entry(4,42,"Sun",[1])]:[])];
      const next=!variables.after;
      if(!next && variables.filter?.mangaId && state.beforeReply) await state.beforeReply();
      return send({chapters:{nodes:next?first:second,pageInfo:{hasNextPage:next,endCursor:next?"older":null}}});
    }
    const method=(mockSdk as unknown as Record<string,(args:unknown)=>Promise<unknown>>)[name];
    return send(method?await method(variables):{__typename:"Query"});
  });
  return state;
}

test("scoped arrivals cross a hidden first page and separate seen, unread and equal-time discoveries",async({page})=>{
  const state=await fixture(page,{filtered:true,badge:true});
  await page.goto("/updates");
  await expect(button(page,"Mark listed as seen (1)")).toBeEnabled();
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(notice(page)).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem("badge"))).toBe("1");
  await button(page,"Mark listed as seen (1)").click();
  await expect(button(page,"Mark listed as seen (0)")).toBeVisible();
  await expect(page.getByRole("article")).toContainText("1 unread");
  await page.getByLabel("Unseen only").check();
  await expect(page.getByRole("article")).toHaveCount(0);
  state.newer=true;
  await button(page,"Refresh feed").click();
  await expect(button(page,"Mark listed as seen (1)")).toBeEnabled();
  await expect(page.getByRole("article")).toContainText("Episode 4");
  expect(await page.evaluate(()=>sessionStorage.getItem("badge"))).toBe("1");
  expect(state.mutations).toEqual([]);
});

test("excluded group and collection never produce a notice or positive badge",async({page})=>{
  const state=await fixture(page,{filtered:true,badge:true});
  state.empty=true;
  await page.goto("/updates");
  await expect.poll(()=>page.evaluate(()=>Object.keys(localStorage).some(key=>key.startsWith("yomikura-chapter-notice-v1:")))).toBe(true);
  await expect(notice(page)).toHaveCount(0);
  await expect(page.getByRole("article")).toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem("badge"))).toBe("0");
  await expect(button(page,"Check for updates")).toBeVisible();
  await button(page,"Release filters · 2").click();
  await page.getByLabel("Use each book’s scanlator filter").uncheck();
  await expect(page.getByRole("article")).toContainText("Episode 2");
  await expect(page.getByRole("article")).toHaveCount(1);
});

test("incognito does not record seen or publish a notice",async({page})=>{
  await fixture(page,{incognito:true,badge:true});
  await page.goto("/updates");
  await expect(page.getByRole("article").first()).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  await expect(page.getByLabel("Unseen only")).toHaveCount(0);
  expect(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.includes("updates-seen")||k.includes("chapter-notice-v1")))).toEqual([]);
});

test("a quiet-hour discovery survives a later empty check and can be dismissed",async({page})=>{
  await page.clock.setFixedTime(new Date(2026,10,15,23));
  const state=await fixture(page,{quiet:true,filtered:true});
  const ledger=()=>page.evaluate(()=>JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith("yomikura-chapter-notice-v1:"))??"")??"{}"));
  await page.goto("/updates");
  await expect.poll(async()=>(await ledger()).pending).toBe(state.start);
  await expect(notice(page)).toHaveCount(0);
  state.completed=[];state.start+=40000;
  await page.reload();
  await expect.poll(async()=>(await ledger()).checked).toBe(state.start);
  await page.clock.setFixedTime(new Date(2026,10,16,8));
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await expect(notice(page)).toBeVisible();
  await expect(notice(page)).not.toContainText("Title");
  await button(page,"Dismiss new chapters notice").click();
  await expect.poll(async()=>(await ledger()).pending).toBeUndefined();
  await page.reload();
  await expect(page.getByRole("article")).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
});

test("collection exclusions and exact scanlator filters persist independently of seen history",async({page},info)=>{
  await page.setViewportSize({width:390,height:844});
  await fixture(page);
  await page.goto("/updates");
  await button(page,"Release filters").click();
  await button(page,"Morning · Any").click();
  await button(page,"Hidden · Any").click();
  await button(page,"Hidden · Include").click();
  await page.getByLabel("Use each book’s scanlator filter").check();
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("Episode 1");
  await page.screenshot({path:info.outputPath("filters.png")});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.reload();
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("Episode 1");
  await button(page,"Select chapters").click();
  await button(page,"Select visible").click();
  await expect(page.getByText("1 visible selected")).toBeVisible();
  await button(page,"Release filters · 2").click();
  await button(page,"Morning · Include").click();
  await expect(page.getByText("0 visible selected")).toBeVisible();
});

test("a deleted collection does not silently broaden an excluded feed",async({page})=>{
  const state=await fixture(page,{filtered:true,badge:true});
  state.missing=true;
  await page.goto("/updates");
  await expect(page.getByText(/Release filters need review/)).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(0);
  await expect(notice(page)).toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem("badge"))).toBe("0");
  await button(page,"Release filters · 2").click();
  await button(page,"Reset release filters").click();
  await expect(page.getByRole("article")).toHaveCount(2);
});

test("an unrelated manual arrival cannot replace a read quiet-hours candidate",async({page})=>{
  await page.clock.setFixedTime(new Date(2026,10,15,23));
  const state=await fixture(page,{quiet:true,filtered:true});
  const ledger=()=>page.evaluate(()=>JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith("yomikura-chapter-notice-v1:"))??"")??"{}"));
  await page.goto("/updates");
  await expect.poll(async()=>(await ledger()).pending).toBe(state.start);
  state.completed=[];state.read=true;state.unrelated=true;state.start+=40000;
  await page.clock.setFixedTime(new Date(2026,10,16,8));
  await page.reload();
  await expect.poll(async()=>(await ledger()).checked).toBe(state.start);
  expect((await ledger()).pending).toBeUndefined();
  await expect(notice(page)).toHaveCount(0);
});

test("a replaced library cannot receive a delayed mark-seen action",async({page})=>{
  const state=await fixture(page,{filtered:true});
  await page.goto("/updates");
  const mark=button(page,"Mark listed as seen (1)");
  await expect(mark).toBeEnabled();
  state.marker="22222222-2222-4222-8222-222222222222";
  await mark.click();
  await expect(page.getByText("Could not save seen chapters.")).toBeVisible();
  expect(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.includes("updates-seen")))).toEqual([]);
  expect(state.mutations).toEqual([]);
});

for (const changed of ["quiet hours","privacy","scanlator"] as const) test("a second window changing "+changed+" clears a simulated standalone badge",async({page,context})=>{
  await fixture(page,{filtered:true,badge:true});
  await page.goto("/updates");
  await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem("badge"))).toBe("1");
  const peer=await context.newPage();
  await peer.route("**/peer.html",route=>route.fulfill({contentType:"text/html",body:"<title>Storage peer</title>"}));
  await peer.goto("/peer.html");
  await peer.evaluate(changed=>{
    const saved=JSON.parse(localStorage.getItem("yomikura-settings")!);
    if(changed==="privacy")saved.state.experience.incognito=true;
    if(changed==="quiet hours")Object.assign(saved.state.experience.chapterNotices,{quietFrom:"15:00",quietUntil:"15:15"});
    if(changed==="scanlator")Object.assign(Object.values(saved.state.chapterPolicies)[0] as object,{scanlator:"Moon"});
    localStorage.setItem("yomikura-settings",JSON.stringify(saved));
  },changed);
  await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem("badge"))).toBe("0");
  await expect(notice(page)).toHaveCount(0);
  await peer.close();
});

test("Data Saver defers checks and badge permission failure leaves manual updates usable",async({page})=>{
  const state=await fixture(page,{filtered:true,badge:true});
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,"connection",{value:Object.assign(new EventTarget(),{saveData:true})});
    window.addEventListener("DOMContentLoaded",()=>{
      const installed=Object.getOwnPropertyDescriptor(navigator,"setAppBadge");
      if(installed?.configurable)Object.defineProperty(navigator,"setAppBadge",{value:async()=>{sessionStorage.setItem("denial","yes");throw Error("Denied");}});
    });
  });
  await page.goto("/updates");
  await expect(page.getByRole("article")).toBeVisible();
  const delivery=()=>page.evaluate(()=>Object.keys(localStorage).filter(k=>k.includes("chapter-notice-v1")));
  expect(await delivery()).toHaveLength(0);
  await page.evaluate(()=>{
    const network=(navigator as Navigator & {connection:EventTarget}).connection;
    Object.assign(network,{saveData:false});network.dispatchEvent(new Event("change"));
  });
  await expect(notice(page)).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem("denial"))).toBe("yes");
  await button(page,"Refresh feed").click();
  await expect(button(page,"Refresh feed")).toBeEnabled();
  expect(state.mutations).toEqual([]);
});

test("late arrivals from the same check remain eligible after quiet hours",async({page})=>{
  await page.clock.setFixedTime(new Date(2026,10,15,23));
  const state=await fixture(page,{filtered:true,quiet:true});
  const ledger=()=>page.evaluate(()=>JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith("yomikura-chapter-notice-v1:"))??"")??"{}"));
  await page.goto("/updates");
  await expect.poll(async()=>(await ledger()).candidates?.length).toBe(1);
  state.newer=true;
  await page.reload();
  await expect.poll(async()=>(await ledger()).candidates?.length).toBe(2);
  state.start+=40000;
  state.completed=[];
  await page.clock.setFixedTime(new Date(2026,10,16,8));
  await page.reload();
  await expect(notice(page)).toBeVisible();
  expect((await ledger()).candidates.map((c:{id:number})=>c.id).sort()).toEqual([1,4]);
});

test("a slow notice recheck cannot overwrite newer same-run candidates",async({page})=>{
  const data=await fixture(page,{quiet:true,filtered:true});
  await page.clock.setFixedTime(new Date(2026,10,15,23));
  const ledger=()=>page.evaluate(()=>JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith("yomikura-chapter-notice-v1:"))??"")??"{}"));
  await page.goto("/updates");
  await expect.poll(async()=>(await ledger()).pending).toBe(data.start);
  let release!:()=>void,started!:()=>void;
  const blocked=new Promise<void>(resolve=>release=resolve);
  const entered=new Promise<void>(resolve=>started=resolve);
  data.beforeReply=async()=>{started();await blocked;};
  try {
    await page.reload();
    await entered;
    await page.evaluate(()=>{
      const key=Object.keys(localStorage).find(k=>k.startsWith("yomikura-chapter-notice-v1:"))!;
      const newer=JSON.parse(localStorage.getItem(key)!);
      newer.candidates.push({...newer.candidates[0],id:4});
      localStorage.setItem(key,JSON.stringify(newer));
    });
  } finally {release();}
  await page.waitForLoadState("networkidle");
  expect((await ledger()).candidates.map((c:{id:number})=>c.id)).toEqual([1,4]);
});
