import { test, expect, type Page } from "@playwright/test";
import { mockSdk } from "../../src/api/graphql/mockSdk";
import { chooseOption } from "./fixtures/themedSelect";
const server = "http://127.0.0.1:45671";
const marker = "11111111-1111-4111-8111-111111111111";
const button = (page:Page,name:string) => page.getByRole("button",{name,exact:true});
async function setup(page:Page, options:{local?:boolean; device?:boolean; member?:boolean}={}) {
  const calls = { deleted:[] as number[],queued:[] as number[],writes:[] as string[],fail:false,stale:false,active:false,hold:false,release:()=>{} };
  const title = "Night at the station", sourceId=options.local?"0":"602";
  const chapters = Array.from({length:5},(_,i)=>({
    id:10+i, mangaId:42, name:"Part "+(i+1), chapterNumber:i===2?2.5:i+1, sourceOrder:i+1,
    pageCount:4,lastPageRead:1,isRead:i===3,isBookmarked:i===0||i===2,isDownloaded:i<3,
    scanlator:i===2?null:"Star",uploadDate: "2026-11-01",
  }));
  const manga = {id:42, title,sourceId,author:"A Writer",artist:null,genre:["Mystery"],source:{name:"Night Press"},
    inLibrary:!!options.member, realUrl:"https://example.com/books/42", initialized:true, thumbnailUrl:null,categories:{nodes:[]},chapters:{nodes:chapters}};
  await page.addInitScript(({server,marker})=>{
    localStorage.setItem("yomikura-library-sessions-v1", JSON.stringify({[server]:{marker}}));
    if(!localStorage.getItem("yomikura-settings"))localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
      mockMode:false,connectionStatus:"connected",serverBaseUrl:server,autoDownloadCount:0,autoDeleteReadChapters:false
    }}));
  },{server,marker});
  await page.route("**/api/graphql",async route=>{
    const {operationName:name,variables:v={}}=route.request().postDataJSON();
    const id=v.input?.id??v.id;
    const row=chapters.find(c=>c.id===id);
    let data:unknown;
    if(name==="GetMangaDetails"||name==="GetMigrationManga") data={manga};
    else if(name==="GetCategories") data={categories:{nodes:[{id:3,name:"Weekends",order:1}]}};
    else if(name==="GetLibrary") data={mangas:{totalCount:1,pageInfo:{hasNextPage:false}, nodes:[
      {id:65, title:"Winter sky", sourceId:"A", source:{name:"Other press"},genre:["Mystery"],author:"Other",categories:{nodes:[]},unreadCount:2,downloadCount:0}
    ]}};
    else if(name==="GetDownloadStatus") data={downloadStatus:{state:"STOPPED",queue:calls.active?[{chapter:{id:10}}]:[]}};
    else if(name==="GetRemovalChapter") data={chapter:{...row,manga:{title,sourceId}}};
    else if(name==="GetSavedChapters") data={chapters:{pageInfo:{hasNextPage:false},nodes:chapters.filter(c=>c.isDownloaded).map(c=>({...c,manga:{title,sourceId}}))}};
    else if(name==="DeleteDownloadedChapter"){
      calls.deleted.push(id);
      if(calls.hold)await new Promise<void>(resolve=>{calls.release=resolve;calls.hold=false;});
      if(calls.fail) return route.fulfill({json:{errors:[{message:"Forbidden"}]}});
      if(!calls.stale)row!.isDownloaded=false;
      data={deleteDownloadedChapter:{chapters:{id,isDownloaded:false}}};
    } else if(name==="EnqueueChapterDownload"){
      if(calls.fail) return route.fulfill({json:{errors:[{message:"Forbidden"}]}});
      calls.queued.push(id);
      data={enqueueChapterDownload:{downloadStatus:{state:"STARTED",queue:[{chapter:{id}}]}}};
    } else {
      if(["UpdateChapterProgress","ToggleMangaLibrary","UpdateMangaCategories"].includes(name))calls.writes.push(name);
      const method=(mockSdk as unknown as Record<string,(args:unknown)=>Promise<unknown>>)[name];
      data=method?await method(v):{__typename:"Query"};
    }
    await route.fulfill({json:{data}});
  });
  await page.goto("/manga/42");
  await expect(page.locator(".yomi-chapter-row")).toHaveCount(5);
  if(options.device){
    await page.evaluate(async ({chapter,server,marker,title})=>{
      const req=indexedDB.open("yomikura-offline",4);
      const db=await new Promise<IDBDatabase>(resolve=>{req.onsuccess=()=>resolve(req.result);});
      const tx=db.transaction("chapters","readwrite");
      tx.objectStore("chapters").put({...chapter,mangaTitle:title,cacheKey:server+"::10::library:"+marker,libraryId:marker,serverBaseUrl:server,isDemo:false,cachedAt:100,pages:["/fixture"],cachedUrls:[],totalSizeBytes:40});
      await new Promise<void>(resolve=>{tx.oncomplete=()=>resolve();});
      db.close();
    },{chapter:chapters[0],server,marker,title});
    await page.reload();
    await expect(button(page,"Remove offline download of Part 1")).toBeVisible();
  }
  return {calls,chapters};
}
async function deviceRows(page:Page,replace=false){
  return page.evaluate(async replace=>{
    const req=indexedDB.open("yomikura-offline",4);
    const db=await new Promise<IDBDatabase>(resolve=>{req.onsuccess=()=>resolve(req.result);});
    const tx=db.transaction("chapters","readwrite"), store=tx.objectStore("chapters");
    const rows=await new Promise<any[]>(resolve=>{const all=store.getAll();all.onsuccess=()=>resolve(all.result);});
    if(replace) store.put({...rows[0],cachedAt:200});
    await new Promise<void>(resolve=>{tx.oncomplete=()=>resolve();});
    db.close();
    return rows;
  },replace);
}

test("manual queue offers Add once and opens the existing category picker without inventing reading activity",async ({page})=>{
  const {calls}=await setup(page);
  await button(page,"Download Part 4 through Suwayomi").click();
  await expect(page.getByText("Add to library?",{exact:true})).toBeVisible();
  await button(page,"Add").click();
  await expect(page.getByRole("checkbox",{name:"Weekends"})).toBeVisible();
  await button(page,"Cancel").click();
  await button(page,"Download Part 5 through Suwayomi").click();
  await expect.poll(()=>calls.queued).toEqual([13,14]);
  await expect(page.getByText("Add to library?",{exact:true})).toHaveCount(0);
  expect(calls.writes).toEqual([]);
});

test("existing membership does not offer Add",async ({page})=>{
  const {calls}=await setup(page,{member:true});
  await button(page,"Download Part 4 through Suwayomi").click();
  await expect.poll(()=>calls.queued).toEqual([13]);
  await expect(page.getByText("Add to library?",{exact:true})).toHaveCount(0);
});

for(const location of ["this device","server","both"]){
  test("explicit removal of "+location+" preserves other data",async ({page})=>{
    const {calls,chapters}=await setup(page,{device:true});
    await button(page,"Remove offline download of Part 1").click();
    await button(page,"Cancel").click();
    expect(calls.deleted).toEqual([]);
    await button(page,"Remove offline download of Part 1").click();
    await button(page,location==="both"?"Remove both":"Remove from "+location+" (1)").click();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    expect(calls.deleted).toEqual(location==="this device"?[]:[10]);
    expect(await deviceRows(page)).toHaveLength(location==="server"?1:0);
    expect(chapters[0]).toMatchObject({isRead:false,isBookmarked:true,lastPageRead:1});
    expect(calls.writes).toEqual([]);
  });
}
for(const failure of ["denied","stale","queued","replaced","renamed"]){
  test("both keeps device data for "+failure+" copy",async ({page})=>{
    const {calls,chapters}=await setup(page,{device:true});
    await button(page,"Remove offline download of Part 1").click();
    await expect(button(page,"Remove both")).toBeVisible();
    calls.fail=failure==="denied";
    calls.stale=failure==="stale";
    calls.active=failure==="queued";
    if(failure==="replaced")await deviceRows(page,true);
    if(failure==="renamed")chapters[0].name="Changed";
    await button(page,"Remove both").click();
    await expect(page.getByText(/Server removal unconfirmed/)).toBeVisible();
    expect(await deviceRows(page)).toHaveLength(1);
    expect(calls.deleted).toEqual(calls.fail||calls.stale?[10]:[]);
    expect(calls.writes).toEqual([]);
  });
}
test("Local source never offers server removal",async ({page})=>{
  const {calls}=await setup(page,{device:true,local:true});
  await button(page,"Remove offline download of Part 1").click();
  await expect(button(page,"Remove from this device (1)")).toBeVisible();
  await expect(button(page,"Remove both")).toHaveCount(0);
  await expect(page.getByText(/Remove from server/)).toHaveCount(0);
  expect(calls.deleted).toEqual([]);
});

test("Downloads server inventory is independent of queue and removes only the reviewed filter",async ({page})=>{
  const {calls}=await setup(page);
  await page.goto("/downloads");
  await page.getByRole("button",{name:/On server/}).click();
  await button(page,"Manage server downloads").click();
  await page.getByRole("searchbox",{name:"Filter saved chapters"}).fill("Part 2");
  await button(page,"Select listed").click();
  await button(page,"Review removal (1)").click();
  await button(page,"Remove from server (1)").click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(calls.deleted).toEqual([11]);
});
test("compound filters bound bulk deletion",async ({page})=>{
  const {calls}=await setup(page);
  await button(page,"Chapter search and filters").click();
  await chooseOption(page.getByRole("combobox",{name:"Downloaded condition"}),"yes");
  await chooseOption(page.getByRole("combobox",{name:"Bookmarked condition"}),"yes");
  await expect(page.locator(".yomi-chapter-row")).toHaveCount(2);
  await button(page,"Select chapters").click();
  await button(page,"Select visible").click();
  await page.getByRole("checkbox",{name:"Unknown scanlator only"}).check();
  await expect(page.locator(".yomi-chapter-row")).toHaveCount(1);
  await button(page,"Remove downloads…").click();
  await button(page,"Remove from server (1)").click();
  await expect.poll(()=>calls.deleted).toEqual([12]);
});

test("personal rating, grid and local suggestions survive return without tracking writes",async ({page})=>{
  const {calls}=await setup(page);
  await button(page,"4 stars").click();
  await button(page,"Chapter grid view").click();
  await page.reload();
  await expect(button(page,"4 stars")).toHaveAttribute("aria-pressed","true");
  await expect(button(page,"Chapter grid view")).toHaveAttribute("aria-pressed","true");
  await button(page,"Similar books in my library").click();
  await expect(page.getByRole("link",{name:/Winter sky/})).toContainText("Other press");
  await button(page,"Clear rating").click();
  await expect(button(page,"4 stars")).toHaveAttribute("aria-pressed","false");
  expect(calls.writes).toEqual([]);
});

test("dismiss keeps manual download independent and a rejected enqueue never prompts",async ({page})=>{
  const {calls}=await setup(page);
  calls.fail=true;
  await button(page,"Download Part 4 through Suwayomi").click();
  await expect(page.getByText(/Forbidden/).first()).toBeVisible();
  await expect(button(page,"Dismiss library suggestion")).toHaveCount(0);
  calls.fail=false;
  await button(page,"Download Part 4 through Suwayomi").click();
  await button(page,"Dismiss library suggestion").click();
  await button(page,"Download Part 5 through Suwayomi").click();
  await expect.poll(()=>calls.queued).toEqual([13,14]);
  await expect(button(page,"Dismiss library suggestion")).toHaveCount(0);
  expect(calls.writes).toEqual([]);
});

test("chapter context and touch hold open the same scoped review without a read action",async ({page})=>{
  const {calls}=await setup(page);
  const row=page.locator(".yomi-chapter-row").first();
  await row.click({button:"right"});
  await page.getByRole("menuitem",{name:"Remove downloads…"}).click();
  await expect(button(page,"Remove from server (1)")).toBeVisible();
  await page.keyboard.press("Escape");
  await row.locator("a").dispatchEvent("pointerdown",{pointerType:"touch",pointerId:7,isPrimary:true,clientX:120,clientY:100});
  await expect(page.getByRole("menuitem",{name:"Remove downloads…"})).toBeVisible();
  await row.locator("a").dispatchEvent("pointerup",{pointerType:"touch",pointerId:7,isPrimary:true,clientX:120,clientY:100});
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/manga\/42/);
  expect(calls.writes).toEqual([]);
  expect(calls.deleted).toEqual([]);
});

test("previous unread follows reading order under reverse sort and selection stays a preview",async ({page})=>{
  const {calls}=await setup(page);
  await button(page,"Chapter search and filters").click();
  const query = page.getByRole("searchbox",{name:"Search chapters"});
  await query.fill("2.5-2.5");
  await expect(page.locator(".yomi-chapter-row")).toHaveCount(1);
  await expect(button(page,"Actions for Part 3")).toBeVisible();
  await query.fill("");
  await button(page,"Ascending chapters").click();
  await button(page,"Actions for Part 5").click();
  await page.getByRole("menuitem",{name:"Select previous unread"}).click();
  for(const n of [1,2,3])await expect(page.getByRole("checkbox",{name:"Select Part "+n})).toBeChecked();
  await expect(page.getByRole("checkbox",{name:"Select Part 4"})).not.toBeChecked();
  await expect(page.getByRole("checkbox",{name:"Select Part 5"})).not.toBeChecked();
  await expect(page).toHaveURL(/manga\/42/);
  expect(calls.writes).toEqual([]);
});

test("a user-pasted image needs a preview decision and an invalid image keeps the existing cover",async ({page})=>{
  await setup(page);
  await button(page,"Preview cover").click();
  const paste=button(page,"Paste image");
  const inject=async(valid:boolean)=>paste.evaluate((element,good)=>{
    const transfer=new DataTransfer();
    const image=document.createElement("canvas");
    const pixels=good?Uint8Array.from(atob(image.toDataURL().split(",")[1]),c=>c.charCodeAt(0)):new Uint8Array([1,2,3]);
    transfer.items.add(new File([pixels],"test.png",{type:"image/png"}));
    element.dispatchEvent(new ClipboardEvent("paste",{bubbles:true,clipboardData:transfer}));
  },valid);
  await inject(true);
  await button(page,"Discard preview").click();
  await expect(button(page,"Restore original")).toHaveCount(0);
  await inject(true);
  await button(page,"Use this image").click();
  await expect(button(page,"Restore original")).toBeVisible();
  await inject(false);
  await button(page,"Use this image").click();
  await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
  await expect(button(page,"Restore original")).toBeVisible();
});

test("a legacy duplicate or an unfinished device job blocks both removals",async ({page})=>{
  const {calls}=await setup(page,{device:true});
  for(const duplicate of [true,false]){
    await button(page,"Remove offline download of Part 1").click();
    await expect(button(page,"Remove both")).toBeVisible();
    await page.evaluate(async duplicate=>{
      const req=indexedDB.open("yomikura-offline",4);
      const db=await new Promise<IDBDatabase>(resolve=>{req.onsuccess=()=>resolve(req.result);});
      const tx=db.transaction(["chapters","download-jobs"],"readwrite");
      const chapters=tx.objectStore("chapters");
      const rows=await new Promise<any[]>(resolve=>{const all=chapters.getAll();all.onsuccess=()=>resolve(all.result);});
      const row=rows.find(r=>r.cacheKey!=="legacy");
      if(duplicate) chapters.put({...row,cacheKey:"legacy",cachedAt:1});
      else {
        chapters.delete("legacy");
        tx.objectStore("download-jobs").put({...row,chapterId:10,jobKey:"legacy-job",status:"downloading"});
      }
      await new Promise<void>(resolve=>{tx.oncomplete=()=>resolve();});
      db.close();
    },duplicate);
    await button(page,"Remove both").click();
    await expect(page.getByText(/Server removal unconfirmed/)).toBeVisible();
    expect(calls.deleted).toEqual([]);
    await page.getByRole("alertdialog").getByRole("button",{name:"Close"}).click();
  }
});

test("desktop width and narrow phone keep the review choices reachable",async ({page},info)=>{
  await setup(page,{device:true});
  for(const width of [1440,360]){
    await page.setViewportSize({width,height:780});
    await button(page,"Remove offline download of Part 1").click();
    await expect(button(page,"Remove both")).toBeInViewport();
    await expect(button(page,"Cancel")).toBeFocused();
    await page.screenshot({path:info.outputPath("review-"+width+".png")});
    await button(page,"Cancel").click();
    await button(page,"Download Part 5 through Suwayomi").click();
    if(width===1440) await expect(button(page,"Dismiss library suggestion")).toBeInViewport();
    await button(page,"Chapter search and filters").click();
    await expect(page.getByRole("combobox",{name:"Bookmarked condition"})).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({path:info.outputPath("controls-"+width+".png")});
    await button(page,"Chapter search and filters").click();
    await page.reload();
  }
});
test("an offline device-only copy remains removable without contacting the server",async ({page})=>{
  const {calls}=await setup(page,{device:true});
  await page.route("**/api/graphql", route=>route.abort("connectionrefused"));
  await page.reload();
  await button(page,"Remove offline download of Part 1").click();
  await expect(button(page,"Remove both")).toHaveCount(0);
  await button(page,"Remove from this device (1)").click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(await deviceRows(page)).toHaveLength(0);
  expect(calls.deleted).toEqual([]);
});
test("a bulk request removes both visible chapters and preserves hidden ones",async ({page})=>{
  const {calls}=await setup(page);
  await button(page,"Chapter search and filters").click();
  await page.getByRole("searchbox",{name:"Search chapters"}).fill("1-2");
  await button(page,"Select chapters").click();
  await button(page,"Select visible").click();
  await button(page,"Remove downloads…").click();
  await button(page,"Remove from server (2)").click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(calls.deleted).toEqual([10,11]);
  expect(calls.writes).toEqual([]);
});

test("stopping a batch leaves the next server copy untouched",async ({page})=>{
  const {calls,chapters}=await setup(page);
  calls.hold=true;
  await button(page,"Select chapters").click();
  await button(page,"Select visible").click();
  await button(page,"Remove downloads…").click();
  await button(page,"Remove from server (3)").click();
  await expect.poll(()=>calls.deleted).toEqual([10]);
  await button(page,"Stop after current chapter").click();
  calls.release();
  await expect(page.getByText(/Remaining chapters were not processed/)).toBeVisible();
  expect(calls.deleted).toEqual([10]);
  expect(chapters[1].isDownloaded).toBe(true);
});

test("system sharing uses the original source link and a refused clipboard leaves a fallback",async ({page})=>{
  await page.addInitScript(()=>{
    Object.defineProperty(navigator, "share", {value:async (data:ShareData)=>{sessionStorage.setItem("shared",JSON.stringify(data));}});
    Object.defineProperty(navigator,"clipboard",{value:{writeText:async()=>{throw new Error("Unavailable");}}});
  });
  await setup(page);
  await button(page,"More book actions").click();
  await button(page,"Share book link").click();
  expect(await page.evaluate(()=>JSON.parse(sessionStorage.getItem("shared")!))).toEqual({title:"Night at the station",url:"https://example.com/books/42"});
  await button(page,"More book actions").click();
  await page.getByRole("button",{name:/Copy .*link/i}).click();
  await expect(page.getByText(/link couldn’t be copied/)).toBeVisible();
});

test("rating and chapter layout remain local to the selected profile", async ({page})=>{
  await setup(page);
  await button(page,"3 stars").click();
  await button(page,"Chapter grid view").click();
  await page.evaluate(()=>{
    const settings=JSON.parse(localStorage.getItem("yomikura-settings")!);
    settings.state.activeProfileId="elsewhere";
    settings.state.profiles=[{id:"elsewhere",name:"Other profile",url:settings.state.serverBaseUrl}];
    localStorage.setItem("yomikura-settings", JSON.stringify(settings));
  });
  await page.reload();
  await expect(button(page,"3 stars")).toHaveAttribute("aria-pressed","false");
  await expect(button(page,"Chapter list view")).toHaveAttribute("aria-pressed","true");
});

test("server removal can leave an independent device copy through the Downloads view", async ({page})=>{
  const {calls}=await setup(page,{device:true});
  await page.goto("/downloads");
  await page.getByRole("button",{name:/On server/}).click();
  await button(page,"Manage server downloads").click();
  await page.getByRole("checkbox",{name:/Part 1/}).check();
  await button(page,"Review removal (1)").click();
  await expect(button(page,"Remove both")).toBeVisible();
  await button(page,"Remove from server (1)").click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(calls.deleted).toEqual([10]);
  expect(await deviceRows(page)).toHaveLength(1);
});

test("download presets preview missing chapters and queue only the next unread",async({page})=>{
  const {calls}=await setup(page);
  await button(page,"Download chapters").click();
  const dialog=page.getByRole("dialog",{name:"Download chapters"});
  await expect(dialog.getByRole("listitem")).toHaveCount(1);
  await expect(dialog.getByRole("listitem")).toContainText("Part 5");
  await button(page,"Queue 1").click();
  await expect(dialog.getByRole("status")).toContainText("1 requested");
  expect(calls.queued).toEqual([14]);
  expect(calls.deleted).toEqual([]);
  await button(page,"Done").click();
});

test("pinning an offline chapter survives reload and requires confirmed manual removal",async({page})=>{
  const {calls}=await setup(page,{device:true});
  await page.goto("/downloads");
  const pin=button(page,"Keep offline · Part 1");
  await pin.click();
  await expect(pin).toHaveAttribute("aria-pressed","true");
  await page.reload();
  await expect(pin).toHaveAttribute("aria-pressed","true");
  await button(page,"Remove offline download Part 1").click();
  await expect(page.getByText(/This copy is pinned/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(pin).toHaveAttribute("aria-pressed","true");
  expect(calls.deleted).toEqual([]);
});

test("unread preset skips a chapter read since the preview",async({page})=>{
  const {calls}=await setup(page);
  await button(page,"Download chapters").click();
  await expect(button(page,"Queue 1")).toBeEnabled();
  await page.route("**/api/graphql",async route=>{
    if(route.request().postDataJSON().operationName!=="GetRemovalChapter")return route.fallback();
    return route.fulfill({json:{data:{chapter:{id:14,mangaId:42,name:"Part 5",sourceOrder:5,chapterNumber:5,
      isRead:true,isDownloaded:false,scanlator:"Star",manga:{title:"Night at the station",sourceId:"602"}}}}});
  });
  await button(page,"Queue 1").click();
  await expect(page.getByRole("dialog",{name:"Download chapters"})).toContainText("1 skipped");
  expect(calls.queued).toEqual([]);
});

test("Settings refuses to delete a copy replaced after confirmation opened",async({page})=>{
  const {calls}=await setup(page,{device:true});
  await page.goto("/settings/offline");
  await button(page,"Remove offline download Part 1").click();
  await page.evaluate(async()=>{
    const req=indexedDB.open("yomikura-offline",4);
    const db=await new Promise<IDBDatabase>(resolve=>{req.onsuccess=()=>resolve(req.result);});
    const tx=db.transaction("chapters","readwrite");
    const table=tx.objectStore("chapters");
    const read=table.getAll();
    read.onsuccess=()=>table.put({...read.result[0],pinned:true});
    await new Promise<void>(resolve=>{tx.oncomplete=()=>resolve();});
    db.close();
  });
  await button(page,"Remove download").click();
  await expect(page.getByText(/saved copy changed/i).first()).toBeVisible();
  await page.goto("/downloads");
  await expect(button(page,"Keep offline · Part 1")).toHaveAttribute("aria-pressed","true");
  expect(calls.deleted).toEqual([]);
});

test("compact download preview cancels without queuing and reports a rejected request",async({page},info)=>{
  await page.setViewportSize({width:360,height:740});
  const {calls}=await setup(page);
  await button(page,"Download chapters").click();
  const dialog=page.getByRole("dialog",{name:"Download chapters"});
  await expect(button(page,"Queue 1")).toBeEnabled();
  expect(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth+1)).toBe(true);
  await expect(dialog.getByText("1 chapter",{exact:true})).toBeVisible();
  await page.screenshot({path:info.outputPath("preset-compact.png")});
  await button(page,"Cancel").click();
  expect(calls.queued).toEqual([]);
  calls.fail=true;
  await button(page,"Download chapters").click();
  await button(page,"Queue 1").click();
  await expect(dialog).toContainText("Stopped after 0 requests");
  expect(calls.queued).toEqual([]);
});
