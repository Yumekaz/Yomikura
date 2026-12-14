import { test, expect } from "@playwright/test";
import { mockSdk } from "../../src/api/graphql/mockSdk";

test("source queue keeps moves scoped and cancels only the confirmed series", async ({ page }) => {
  const server="http://127.0.0.1:45678", marker="11111111-1111-4111-8111-111111111111";
  await page.addInitScript(({server,marker})=>{
    localStorage.setItem("yomikura-library-sessions-v1", JSON.stringify({[server]:{marker}}));
    localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{serverBaseUrl:server,connectionStatus:"connected",mockMode:false,themeMode:"dark",colorPalette:"ember",autoDownloadCount:0}}));
  },{server,marker});
  let queue=[1,2,3,4,5,6].map(id=>({
    position:id,progress:id===1?0.6:0,state:id===1?"DOWNLOADING":"QUEUED",tries:0,
    chapter:{id,name:"Chapter "+id,chapterNumber:id,uploadDate:String(id)},
    manga:{id:id<3?1:id,title:id<3?"Moonlit Courier":"Paper Garden",thumbnailUrl:null,sourceId:id<=4?"100":"200",source:{name:id<=4?"Source A":"Source B"}}
  }));
  const canceled:number[][]=[];
  await page.route(server+"/api/graphql",async route=>{
    const {query,operationName,variables}=route.request().postDataJSON();
    const name=operationName||/\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1];
    const send=(data:unknown)=>route.fulfill({json:{data}});
    if(name==="YomikuraLibraryIdentity")return send({metas:{nodes:[{key:"yomikura.library.identity.v1",value:marker}]}});
    if(name==="GetDownloadStatus")return send({downloadStatus:{queue,state:"STOPPED"}});
    if(name==="MoveServerDownload"){
      const {chapterId,to}=variables.input;
      queue.splice(to,0,...queue.splice(queue.findIndex(x=>x.chapter.id===chapterId),1));
      return send({reorderChapterDownload:{downloadStatus:{queue}}});
    }
    if(name==="CancelServerSeries"){
      canceled.push(variables.input.ids);
      queue=queue.filter(x=>!variables.input.ids.includes(x.chapter.id));
      return send({dequeueChapterDownloads:{downloadStatus:{queue}}});
    }
    const method=(mockSdk as unknown as Record<string,(args:unknown)=>Promise<unknown>>)[name];
    return send(method?await method(variables):{__typename:"Query"});
  });
  await page.goto("/downloads");
  await page.getByRole("button",{name:/^On server/}).click();
  await expect(page.locator(".dq-group")).toHaveCount(2);
  await expect(page.getByText("60%")).toBeVisible();
  await page.getByRole("button",{name:"Reorder Chapter 4"}).dragTo(page.locator('[data-id="2"]'));
  await expect.poll(()=>queue.map(x=>x.chapter.id)).toEqual([1,4,2,3,5,6]);
  await page.getByRole("button",{name:"Actions for Chapter 2"}).click();
  await page.getByRole("button",{name:"Cancel all for this series"}).click();
  await page.getByRole("alertdialog").getByRole("button",{name:"Cancel downloads"}).click();
  await expect.poll(()=>canceled).toEqual([[1,2]]);
  await page.setViewportSize({width:360,height:800});
  await expect(page.locator(".dq-row")).toHaveCount(4);
  expect(await page.evaluate(()=>document.body.scrollWidth<=innerWidth)).toBe(true);
  await page.getByRole("button",{name:"Storage",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Device storage",exact:true})).toBeVisible();
});

for (const stale of [false,true]) test(stale?"retry stops on a changed server attempt without dequeuing":"server retry requeues only errors without cancellation and explains shared resume",async({page})=>{
  const server="http://127.0.0.1:45678", marker="11111111-1111-4111-8111-111111111111";
  await page.addInitScript(({server,marker})=>{
    localStorage.setItem("yomikura-library-sessions-v1", JSON.stringify({[server]:{marker}}));
    localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{serverBaseUrl:server,connectionStatus:"connected",mockMode:false,themeMode:"dark",colorPalette:"ember",autoDownloadCount:0}}));
  },{server,marker});
  let queue=[1,2,3,4,5,6].map(id=>({
    position:id,progress:id===1?0.6:0,state:id===1?"DOWNLOADING":"QUEUED",tries:0,
    chapter:{id,name:"Chapter "+id,chapterNumber:id,uploadDate:String(id)},
    manga:{id:id<3?1:id,title:id<3?"Moonlit Courier":"Paper Garden",thumbnailUrl:null,sourceId:id<=4?"100":"200",source:{name:id<=4?"Source A":"Source B"}}
  }));
  queue[2].state=queue[4].state="ERROR";
  const retries:number[]=[];
  const canceled:number[][]=[];
  await page.route(server+"/api/graphql",async route=>{
    const {query,operationName,variables}=route.request().postDataJSON();
    const name=operationName||/\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1];
    const send=(data:unknown)=>route.fulfill({json:{data}});
    if(name==="YomikuraLibraryIdentity")return send({metas:{nodes:[{key:"yomikura.library.identity.v1",value:marker}]}});
    if(name==="GetDownloadStatus")return send({downloadStatus:{queue,state:"STOPPED"}});
    if(name==="EnqueueChapterDownload"){
      const id=variables.input.id;
      retries.push(id);
      queue.find(row=>row.chapter.id===id)!.state="QUEUED";
      return send({enqueueChapterDownload:{downloadStatus:{state:"STARTED",queue}}});
    }
    if(name==="MoveServerDownload"){
      const {chapterId,to}=variables.input;
      queue.splice(to,0,...queue.splice(queue.findIndex(x=>x.chapter.id===chapterId),1));
      return send({reorderChapterDownload:{downloadStatus:{queue}}});
    }
    if(name==="CancelServerSeries"){
      canceled.push(variables.input.ids);
      queue=queue.filter(x=>!variables.input.ids.includes(x.chapter.id));
      return send({dequeueChapterDownloads:{downloadStatus:{queue}}});
    }
    const method=(mockSdk as unknown as Record<string,(args:unknown)=>Promise<unknown>>)[name];
    return send(method?await method(variables):{__typename:"Query"});
  });

  await page.goto("/downloads");
  await page.getByRole("button",{name:/^On server/}).click();
  const click=(name:string)=>page.getByRole("button",{name,exact:true}).click();
  await click("Actions for Chapter 3");
  await click("Retry chapter");
  await expect(page.getByText(/resume the entire server queue/)).toBeVisible();
  await page.keyboard.press("Escape");
  expect(retries).toEqual([]);
  await click("Actions for Chapter 3");
  await click("Retry chapter");
  await click("Retry on server");
  await expect.poll(()=>retries).toEqual([3]);
  await click("Sort and manage queue");
  await click("Retry failed downloads");
  if(stale)queue[4].tries++;
  await click("Retry on server");
  if(stale)await expect(page.getByText(/Queue retry stopped/).first()).toBeVisible();
  await expect.poll(()=>retries).toEqual(stale?[3]:[3,5]);
  expect(canceled).toEqual([]);
});
