import {expect,test,type Page} from "@playwright/test";
import {installTrackerFixture,trackerFixture,trackingHeads} from "./fixtures/tracking";

const button=(page:Page,name:string)=>page.getByRole("button",{name,exact:true});
async function setup(page:Page,conflict=false) {
  const book=trackerFixture({linked:true});
  await installTrackerFixture(page,[book]);
  const settings={syncYomiEnabled:true,syncDataManga:true,syncDataHistory:false,syncDataCategories:true,
    syncDataTracking:false,syncDataChapters:true,syncInterval:"PT1H",koreaderSyncChecksumMethod:"BINARY",
    koreaderSyncStrategyForward:"PROMPT",koreaderSyncStrategyBackward:"PROMPT",koreaderSyncPercentageTolerance:.01};
  const fixture={book,settings,ignored:false,decline:false,requests:[] as string[],patches:[] as object[],run:null as null|{state:string;startDate:string}};
  await page.route("**/api/graphql",route=>{
    const {operationName:name,variables:v,query}=route.request().postDataJSON();
    fixture.requests.push(name);
    const send=(data:unknown)=>route.fulfill({json:{data}});
    const chapter={...book.chapter,manga:{title:book.title}};
    if(name==="ExternalSyncStatus"){
      expect(query).not.toMatch(/apiKey|userkey|username|password/i);
      return send({settings,koSyncStatus:{isLoggedIn:true},lastSyncStatus:fixture.run});
    }
    if(name==="SaveSyncControls"){
      fixture.patches.push(v.input.settings);
      if(!fixture.ignored)Object.assign(settings,v.input.settings);
      return send({setSettings:{settings}});
    }
    if(name==="RequestLibrarySync"){
      if(fixture.decline)return send({startSync:{result:"SYNC_IN_PROGRESS"}});
      fixture.run={state:"UPLOADING",startDate:"100"};
      return send({startSync:{result:"SUCCESS"}});
    }
    if(name==="GetChapter")return send({chapter,koSyncStatus:{isLoggedIn:true}});
    if(name==="FetchChapterPages")return send({fetchChapterPages:{chapter,pages:["/0","/1"],
      syncConflict:conflict?{deviceName:"My tablet",remotePage:1}:null}});
    if(name==="SendReaderPosition")return send({pushKoSyncProgress:{chapter,success:true}});
    if(name==="CheckReaderPosition")return send({pullKoSyncProgress:{chapter,syncConflict:{deviceName:"My tablet",remotePage:1}}});
    return route.fallback();
  });
  return fixture;
}
async function settingsPage(page:Page) {
  await page.goto("/settings/advanced");
  // Wait for the connected Settings tree before expanding its lazy controls.
  await expect(page.getByText(/Choose the matching edition on a book/)).toBeVisible({timeout:15000});
  await page.getByText("SyncYomi and KOReader",{exact:true}).click();
  await expect(button(page,"Sync now")).toBeVisible();
}
test("server sync sends only reviewed options and tracks accepted, active and finished states",async({page},info)=>{
  const state=await setup(page);
  await settingsPage(page);
  await page.getByRole("checkbox",{name:"History",exact:true}).check();
  await button(page,"Save sync settings").click();
  await button(page,"Save changes").click();
  await expect(page.getByText("Server settings verified.")).toBeVisible();
  expect(state.patches).toEqual([{syncDataHistory:true}]);
  await button(page,"Sync now").click();
  await button(page,"Start sync").click();
  await expect(page.getByText(/Last run.*uploading/i)).toBeVisible();
  await expect(button(page,"Sync now")).toBeDisabled();
  state.run!.state="SUCCESS";
  await expect(page.getByText("Latest server run succeeded.")).toBeVisible({timeout:10000});
  expect(state.requests.filter(n=>n==="RequestLibrarySync")).toHaveLength(1);
  await page.setViewportSize({width:390,height:844});
  await button(page,"Sync now").scrollIntoViewIfNeeded();
  await page.screenshot({path:info.outputPath("external-mobile.png")});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
test("a rejected settings change stays unconfirmed and stale settings never start sync",async({page})=>{
  const state=await setup(page);
  await settingsPage(page);
  state.ignored=true;
  await page.getByRole("checkbox",{name:"History",exact:true}).check();
  await button(page,"Save sync settings").click();
  await button(page,"Save changes").click();
  await expect(page.getByText(/server did not confirm/i)).toBeVisible();
  await button(page,"Refresh status").click();
  await button(page,"Sync now").click();
  state.settings.syncDataTracking=true;
  await button(page,"Start sync").click();
  await expect(page.getByText(/settings or sync status changed/i)).toBeVisible();
  expect(state.requests).not.toContain("RequestLibrarySync");
});
test("an unresolved KOReader conflict never emits a progress write or tracker completion",async({page})=>{
  const state=await setup(page,true);
  await page.goto("/reader/12");
  await expect(page.getByText(/My tablet/)).toBeVisible();
  const other = await page.context().newPage();
  await other.route("**/review-probe", route => route.fulfill({contentType:"text/html",body:"<title>Review probe</title>"}));
  await other.goto("/review-probe");
  const canWrite = () => other.evaluate(async () => {
    const { held } = await navigator.locks.query();
    const review = held?.find(item => item.name?.startsWith("yomikura-review:"));
    if (!review?.name) return true;
    return navigator.locks.request(review.name, { ifAvailable: true }, lock => !!lock);
  });
  await expect.poll(canWrite).toBe(false);
  await expect(page.locator('[data-reading-surface] img').first()).toHaveCSS("opacity","1");
  await page.waitForTimeout(950);
  expect(state.requests).not.toContain("UpdateChapterProgress");
  await page.getByRole("region",{name:"KOReader"}).getByRole("button").last().click();
  await expect(page.getByText("2 of 2 pages",{exact:true})).toBeVisible();
  await expect.poll(canWrite).toBe(true);
  await other.close();
  await page.waitForTimeout(950);
  expect(state.book.chapter.isRead).toBe(false);
  expect(state.book.trackCalls).toBe(0);
});
test("KOReader has explicit check and send actions and never claims peer success",async({page})=>{
  const state=await setup(page);
  await page.goto("/reader/12");
  await expect(page.locator('[data-reading-surface] img').first()).toHaveCSS("opacity","1");
  await expect.poll(()=>state.requests.includes("UpdateChapterProgress")).toBe(true);
  await button(page,"Page actions").click();
  await page.getByRole("menuitem",{name:"Send position to KOReader"}).click();
  await button(page,"Send position").click();
  await expect(page.getByText(/Check KOReader to confirm delivery/)).toBeVisible();
  await button(page,"Page actions").click();
  await page.getByRole("menuitem",{name:"Check KOReader position"}).click();
  await button(page,"Check position").click();
  await expect(page.getByText(/My tablet/)).toBeVisible();
  expect(state.requests.filter(n=>n==="CheckReaderPosition" || n==="SendReaderPosition")).toEqual(["SendReaderPosition","CheckReaderPosition"]);
});
test("Incognito uses known page URLs without invoking the automatic KOReader pull",async({page})=>{
  const state=await setup(page);
  await page.goto("/library");
  await page.getByRole("switch",{name:"Incognito reading"}).click();
  await page.goto("/reader/12");
  await expect(page.locator('[data-reading-surface] img').first()).toHaveCSS("opacity","1");
  await button(page,"Page actions").click();
  await expect(page.getByRole("menuitem",{name:/KOReader/})).toHaveCount(0);
  expect(state.requests).not.toContain("FetchChapterPages");
  expect(state.requests).not.toContain("UpdateChapterProgress");
});

for(const optIn of [false,true])test("mark-read tracking requires explicit opt-in · "+optIn,async({page})=>{
  const state=trackerFixture({linked:true});
  await installTrackerFixture(page,[state]);
  await page.goto("/settings/privacy");
  const manual=page.getByRole("checkbox",{name:"Update linked trackers when I mark chapters read"});
  await expect(manual).not.toBeChecked();
  await page.getByRole("checkbox",{name:"Update linked trackers after reading"}).uncheck();
  if(optIn)await manual.check();
  await page.reload();
  await expect(manual).toBeChecked({checked:optIn});
  await page.goto("/manga/42");
  await button(page,"Actions for Tracker chapter").click();
  await page.getByRole("menuitem",{name:"Mark read",exact:true}).click();
  await expect.poll(()=>state.chapter.isRead).toBe(true);
  if(optIn)await expect.poll(()=>state.trackCalls).toBe(1);
  else {await page.waitForTimeout(1100); expect(state.trackCalls).toBe(0);}
});

test("KOReader comparison never silently applies a remote-wins position",async({page})=>{
  const state=await setup(page);
  state.settings.koreaderSyncStrategyBackward="KEEP_REMOTE";
  await page.goto("/reader/12");
  await expect.poll(()=>state.requests.includes("UpdateChapterProgress")).toBe(true);
  await button(page,"Page actions").click();
  await page.getByRole("menuitem",{name:"Check KOReader position"}).click();
  await button(page,"Check position").click();
  await expect(page.getByText(/Choose Ask me/)).toBeVisible();
  expect(state.requests).not.toContain("CheckReaderPosition");
});

test("SyncYomi distinguishes a competing run and never submits a stale scope",async({page})=>{
  const state=await setup(page);
  state.decline=true;
  await settingsPage(page);
  await button(page,"Sync now").click();
  await expect(page.getByText(/remove library entries/)).toBeVisible();
  await button(page,"Start sync").click();
  await expect(page.getByText("A sync is already running.")).toBeVisible();
  expect(state.requests.filter(name=>name==="RequestLibrarySync")).toHaveLength(1);
});

test("a changed edition cannot inherit a retry after the provider fails",async({page})=>{
  const state=trackerFixture({linked:true,failure:true});
  await installTrackerFixture(page,[state]);
  await page.goto("/reader/12");
  await expect(page.locator("[data-reading-surface] img").first()).toHaveCSS("opacity","1");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText(/Tracker sync pending/)).toContainText("not confirmed");
  expect(state.trackCalls).toBe(1);
  state.records=[state.makeRecord(1,"999","Other edition")];
  state.failure=false;
  await button(page,"Retry sync").click();
  await expect(page.getByText(/Tracker sync pending/)).toContainText("Linked work or pending progress changed");
  expect(state.trackCalls).toBe(1);
});

test("another tab keeps a saved chapter change queued until the KOReader review closes", async ({page,context}) => {
  const state = await setup(page,true);
  await page.goto("/reader/12");
  await expect(page.getByText(/My tablet/)).toBeVisible();
  const other = await context.newPage();
  await installTrackerFixture(other,[state.book]);
  const writes: string[] = [];
  other.on("request", request => {
    if (request.url().endsWith("/api/graphql") && request.postDataJSON()?.operationName === "UpdateChapterProgress")
      writes.push("progress");
  });
  await other.goto("/manga/42");
  await button(other,"Actions for Tracker chapter").click();
  await other.getByRole("menuitem",{name:"Mark read",exact:true}).click();
  await expect.poll(async () => (await trackingHeads(other)).some(head =>
    head.chapter.chapterId === 12 && head.patch.isRead && head.sequence > head.acknowledgedSequence)).toBe(true);
  await expect(other.getByRole("status",{name:"Progress synchronization"}).first()).toContainText("pending");
  expect(writes).toHaveLength(0);
  expect(state.book.chapter.isRead).toBe(false);
  await page.close();
  await other.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => state.book.chapter.isRead).toBe(true);
  expect(writes).toHaveLength(1);
});
