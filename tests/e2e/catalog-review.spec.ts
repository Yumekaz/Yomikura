import { expect, test, type Page } from "@playwright/test";
import { mockSdk } from "../../src/api/graphql/mockSdk";
import { chooseOption } from "./fixtures/themedSelect";

const server = "http://127.0.0.1:45673";
const sourceId = "9007199254740993";
const marker = "33333333-3333-4333-8333-333333333333";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function setup(page: Page) {
  const books = ["Summer Rain","Moonlit","Moonlit","Starlight","Snow","Cedar"].map((title, i) => ({
    id: i+1, title, sourceId, inLibrary: i === 0, categories: i === 0 ? [1] : [] as number[],
  }));
  const sources = [[sourceId,"Blue","en"],["20","Gold","fr"],["21","Green","ja"],["0","Local","localsourcelang"]]
    .map(([id,name,lang])=>({id,name,lang,supportsLatest:id === sourceId,isConfigurable:false,isNsfw:false,extension:{isInstalled:true,pkgName:"test"}}));
  const cats = [{id:1,name:"Weekends",order:1,default:true},{id:2,name:"Fantasy",order:2,default:false}];
  const log = { writes: [] as number[], patches: [] as number[], searches: [] as string[], fail: 0, switchAfter: 0,
    inventoryFail: false, duplicateAfter: false, busy: 0, peak: 0, hold: false, release: () => {} };
  let identity = marker;
  await page.addInitScript(({ server })=>{
    if (!localStorage.getItem("yomikura-settings")) localStorage.setItem("yomikura-settings", JSON.stringify({ version:0, state:{
      serverBaseUrl:server, mockMode:false, connectionStatus:"connected", activeProfileId:"one", profiles:[{id:"one",name:"First",url:server}],
    }}));
  },{server});
  await page.route("**/api/graphql",async route=>{
    const {operationName:name,variables:v={}}=route.request().postDataJSON();
    const book = books.find(b=>b.id === (v.id ?? v.input?.id));
    const snapshot = (b:typeof books[number])=>({...b,categories:{nodes:b.categories.map(id=>({id}))},thumbnailUrl:null,source:{name:"Blue"}});
    const connection = (nodes:unknown[])=>({nodes,totalCount:nodes.length,pageInfo:{hasNextPage:false,endCursor:null}});
    let data:unknown;
    if (name === "YomikuraLibraryIdentity") data = {metas:{nodes:[{key:"yomikura.library.identity.v1",value:identity}]}};
    else if (name === "GetSources") data = {sources:connection(sources)};
    else if (name === "GetSourceFilters") data={source:{id:v.id, name:"Blue",filters:[]}};
    else if (name === "GetCategories") data={categories:{nodes:cats}};
    else if (name === "GetLibrary") {
      if (log.inventoryFail && log.patches.length) return route.fulfill({json:{errors:[{message:"Interrupted"}]}});
      data={mangas:connection(books.filter(b=>b.inLibrary).map(snapshot))};
    } else if (name === "FetchSourceManga") {
      if (v.input.type === "SEARCH") {
        log.searches.push(v.input.source);
        log.peak=Math.max(log.peak,++log.busy);
        await new Promise(resolve=>setTimeout(resolve,50));
        log.busy--;
      }
      data={fetchSourceManga:{hasNextPage:v.input.page===1,mangas:(v.input.page===1 ? books.slice(0,5) : books.slice(5)).map(snapshot)}};
    } else if (name === "GetMigrationManga" || name === "GetMangaDetails") {
      if (log.hold && name === "GetMigrationManga") await new Promise<void>(resolve=>{log.release=resolve; log.hold=false;});
      data={manga:{...snapshot(book!),initialized:true,chapters:{nodes:[]}}};
    } else if (name === "ToggleMangaLibrary") {
      log.writes.push(book!.id);
      book!.inLibrary = v.input.patch.inLibrary;
      data={updateManga:{manga:snapshot(book!)}};
    } else if (name === "UpdateMangaCategories") {
      log.patches.push(book!.id);
      expect(v.input.patch.removeFromCategories).toEqual([]);
      if(log.fail===book!.id) return route.fulfill({json:{errors:[{message:"Denied"}]}});
      book!.categories=[...new Set<number>([...book!.categories,...v.input.patch.addToCategories])];
      if (log.switchAfter===book!.id) identity="44444444-4444-4444-8444-444444444444";
      if(log.duplicateAfter) books[0].title="Snow";
      data={updateMangaCategories:{manga:{id:book!.id}}};
    } else {
      const method=(mockSdk as unknown as Record<string,(args:unknown)=>Promise<unknown>>)[name];
      data=method ? await method(v) : {__typename:"Query"};
    }
    await route.fulfill({json:{data}});
  });
  await page.goto("/browse/"+sourceId);
  await expect(button(page,"Default collection")).toBeVisible();
  return {books,cats,log};
}

test("source defaults apply to single and bulk add, explicit empty and inherit survive reload", async ({page})=>{
  const {log}=await setup(page);
  for (const [value,category] of [["Fantasy","Fantasy"],["No collection",""],["Use library default","Weekends"]]) {
    await button(page,"Default collection").click();
    await page.getByRole("radio",{name:value}).check();
    await button(page,"Save default").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.reload();
    await button(page,"Add Starlight to library").click();
    const dialog=page.getByRole("dialog");
    await expect(dialog.getByRole("checkbox")).toHaveCount(2);
    await expect(dialog.locator("input:checked")).toHaveCount(category ? 1 : 0);
    if(category) await expect(dialog.getByRole("checkbox",{name:new RegExp(category)})).toBeChecked();
    await button(page,"Cancel").click();
    await button(page,"Add books").click();
    await expect(dialog.getByText("Collections for selected books")).toBeVisible();
    await expect(dialog.locator("input:checked")).toHaveCount(category ? 1 : 0);
    await button(page,"Cancel").click();
  }
  expect(log.writes).toEqual([]);
});

test("stale category identity cannot silently select a replacement with the same name", async ({page})=>{
  const {cats,log}=await setup(page);
  await button(page,"Default collection").click();
  await page.getByRole("radio",{name:"Fantasy"}).check();
  await button(page,"Save default").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  cats[1].id=77;
  await button(page,"Add books").click();
  await expect(page.getByText(/saved collection changed/i)).toBeVisible();
  await expect(page.getByRole("dialog").locator("input:checked")).toHaveCount(0);
  await button(page,"Cancel").click();
  expect(log.writes).toEqual([]);
});

test("duplicate approvals are per edition and category failure is never counted as success",async ({page})=>{
  const {log,books}=await setup(page);
  log.fail=4;
  await button(page,"Add books").click();
  await button(page,"Select all visible").click();
  await expect(page.getByRole("dialog").getByText("Summer Rain")).toHaveCount(0);
  const save=button(page,"Add to library (4)");
  await expect(save).toBeDisabled();
  await page.getByRole("checkbox",{name:"Add edition #2 anyway"}).check();
  await expect(save).toBeDisabled();
  await page.getByRole("checkbox",{name:"Add edition #3 anyway"}).check();
  await page.getByRole("checkbox",{name:"Fantasy"}).check();
  await save.click();
  await expect(page.getByText("3 of 4 added")).toBeVisible();
  await expect(page.getByText("Starlight (#4) · Not confirmed")).toBeVisible();
  expect(log.writes).toEqual([2,3,4,5]);
  expect(books[1].categories).toEqual([1,2]);
  expect(books[0].categories).toEqual([1]);
  await button(page,"Done").click();
  await expect(button(page,"Add Snow to library")).toHaveCount(0);
  await expect(button(page,"Add Starlight to library")).toBeVisible();
});

for(const scenario of ["later duplicate","inventory loss","changed marker","retained memberships","changed title","wrong source"]) {
  test("bulk add handles "+scenario,async ({page})=>{
    const {log,books}=await setup(page);
    await button(page,"Add books").click();
    await page.getByRole("checkbox",{name:"Starlight"}).check();
    await page.getByRole("checkbox",{name:"Snow"}).check();
    if(scenario==="inventory loss") log.inventoryFail=true;
    if(scenario==="later duplicate") log.duplicateAfter=true;
    if(scenario==="changed marker") log.switchAfter=4;
    if(scenario==="retained memberships") books[3].categories=[2];
    if(scenario==="changed title") books[3].title="Replacement";
    if(scenario==="wrong source") books[3].sourceId="20";
    await button(page,"Add to library (2)").click();
    const firstOnly=["inventory loss","later duplicate","changed marker"].includes(scenario);
    await expect(page.getByText(scenario==="changed marker" ? "0 of 2 added" : "1 of 2 added")).toBeVisible();
    expect(log.writes).toEqual(firstOnly?[4]:[5]);
    if(scenario==="inventory loss") await expect(page.getByText(/Snow .*Not attempted/)).toBeVisible();
    if(scenario==="later duplicate") await expect(page.getByText(/Snow .*Review again/)).toBeVisible();
  });
}

test("switching catalogs resets query and pagination, Back restores the exact previous page", async ({page})=>{
  const {log}=await setup(page);
  await page.goto("/browse/"+sourceId+"?query=Rain&page=2");
  await expect(page.getByRole("link",{name:"Cedar"})).toBeVisible();
  await switchSource(page, "20");
  await expect(page).toHaveURL(/browse\/20$/);
  await expect(button(page,"Latest")).toHaveCount(0);
  await expect(page.getByRole("textbox",{name:"Search manga in source"})).toHaveValue("");
  await page.goBack();
  await expect(page.getByRole("link",{name:"Cedar"})).toBeVisible();
  await button(page,"Add books").click();
  await button(page,"Select all visible").click();
  await button(page,"Add to library (1)").click();
  await expect(page.getByText("1 of 1 added")).toBeVisible();
  expect(log.writes).toEqual([6]);
});
async function switchSource(page:Page, value:string) {
  await page.getByRole("combobox",{name:"Switch source"}).click();
  await page.locator('[role="option"][data-value="'+value+'"]').click();
}

test("multiple languages and hidden pins constrain Discover, global requests and the switcher", async ({page})=>{
  const {log}=await setup(page);
  await page.goto("/browse/sources");
  await button(page,"Pin Blue").click();
  await button(page,"Source visibility").click();
  await button(page,"EN").click();
  await button(page,"FR").click();
  await page.getByRole("checkbox",{name:"Blue · EN"}).check();
  await button(page,"Apply").click();
  await page.reload();
  await expect(page.getByRole("link",{name:"Browse Gold"})).toBeVisible();
  await expect(page.getByRole("link",{name:"Browse Local"})).toBeVisible();
  await expect(page.getByRole("link",{name:"Browse Blue"})).toHaveCount(0);
  await expect(page.getByRole("link",{name:"Browse Green"})).toHaveCount(0);
  await page.getByRole("searchbox",{name:"Search titles"}).fill("Night");
  await button(page,"Search").click();
  await expect.poll(()=>log.searches.length).toBe(2);
  expect(log.searches.sort()).toEqual(["0","20"]);
  await page.goto("/browse/"+sourceId);
  await expect(page.getByRole("heading",{name:"Blue",exact:true})).toBeVisible();
  await page.getByRole("combobox",{name:"Switch source"}).click();
  await expect(page.getByRole("option",{name:/Green/})).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.goto("/browse/sources");
  await page.getByRole("button",{name:/Source visibility/}).click();
  await button(page,"Show all").click();
  await button(page,"Apply").click();
  await expect(button(page,"Unpin Blue")).toBeVisible();
});

test("an explicit stop finishes only the in-flight title and reports the rest",async ({page})=>{
  const {log}=await setup(page);
  await button(page,"Add books").click();
  await page.getByRole("checkbox",{name:"Starlight"}).check();
  await page.getByRole("checkbox",{name:"Snow"}).check();
  log.hold=true;
  await button(page,"Add to library (2)").click();
  await expect.poll(()=>log.hold).toBe(false);
  await button(page,"Stop after current book").click();
  log.release();
  await expect(page.getByText("1 of 2 added")).toBeVisible();
  await expect(page.getByText(/Snow .*Not attempted/)).toBeVisible();
  expect(log.writes).toEqual([4]);
});

test("search concurrency can be lowered without excluding any providers",async ({page})=>{
  const {log}=await setup(page);
  await page.goto("/settings/browse");
  await chooseOption(page.getByRole("combobox",{name:"Simultaneous source searches"}),"1");
  await page.goto("/browse/search?q=Quiet");
  await expect.poll(()=>log.searches.length).toBe(4);
  expect(log.peak).toBe(1);
});

test("OPDS clipboard denial leaves the feed address available for manual copy",async ({page})=>{
  await setup(page);
  await page.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:undefined}));
  await page.goto("/settings/advanced");
  await button(page,"Copy URL").click();
  await expect(page.getByText(/Clipboard unavailable/)).toBeVisible();
  await expect(page.getByText(server+"/api/opds/v1.2",{exact:true})).toBeVisible();
});

test("a catalog refresh cannot retain consent for a replacement under the same ID", async ({page}) => {
  const {books,log} = await setup(page);
  await button(page,"Add books").click();
  await page.getByRole("checkbox",{name:"Starlight"}).check();
  books[3].title = "Different book";
  const refreshed = page.waitForResponse(response => response.request().method() === "POST" &&
    response.request().postDataJSON().operationName === "FetchSourceManga");
  await page.evaluate(()=>window.dispatchEvent(new Event("visibilitychange")));
  expect((await (await refreshed).json()).data.fetchSourceManga.mangas[3].title).toBe("Different book");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("link",{name:"Different book"})).toBeVisible();
  expect(log.writes).toEqual([]);
});

test("a new membership during review is never overwritten",async ({page})=>{
  const {books,log}=await setup(page);
  await button(page,"Add books").click();
  await page.getByRole("checkbox",{name:"Starlight"}).check();
  books[3].inLibrary=true;
  books[3].categories=[2];
  await button(page,"Add to library (1)").click();
  await expect(page.getByText(/Starlight .*Already in library/)).toBeVisible();
  expect(log.writes).toEqual([]);
  expect(log.patches).toEqual([]);
});

test("narrow Local catalog and source preferences keep review controls on screen",async ({page},info)=>{
  await page.setViewportSize({width:360,height:740});
  await setup(page);
  await page.goto("/browse/0");
  await expect(page.getByRole("link",{name:"Import options"})).toHaveAttribute("href","/settings/advanced");
  await button(page,"Add books").click();
  await button(page,"Select all visible").click();
  await expect(button(page,"Cancel")).toBeInViewport();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.screenshot({path:info.outputPath("review.png")});
  await button(page,"Cancel").click();
  await page.goto("/browse/sources");
  await page.getByRole("button",{name:/Source visibility/}).click();
  await expect(button(page,"Apply")).toBeInViewport();
  await page.screenshot({path:info.outputPath("visibility.png")});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("Local loads covers near the viewport and reaches the last entry of a long page",async ({page})=>{
  await page.setViewportSize({width:1280,height:800});
  await setup(page);
  const covers = new Set<string>();
  await page.route(server+"/covers/**",async route=>{
    covers.add(route.request().url().split("/").pop()!);
    await route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="80" height="120"><rect width="80" height="120" fill="green"/></svg>'});
  });
  await page.route("**/api/graphql",async route=>{
    const {operationName,variables}=route.request().postDataJSON();
    if(operationName!=="FetchSourceManga" || variables.input.source!=="0") return route.fallback();
    const mangas=Array.from({length:250},(_,i)=>({id:500+i,title:"Local book "+i,inLibrary:false,thumbnailUrl:"/covers/"+i}));
    await route.fulfill({json:{data:{fetchSourceManga:{hasNextPage:false,mangas}}}});
  });
  await page.goto("/browse/0");
  const last=page.getByRole("link",{name:"Local book 249",exact:true});
  await expect(last).toHaveCount(1);
  await expect.poll(()=>covers.has("0")).toBe(true);
  expect(covers.has("249")).toBe(false);
  expect(covers.size).toBeLessThan(125);
  await last.scrollIntoViewIfNeeded();
  await expect.poll(()=>covers.has("249")).toBe(true);
});

for(const enabled of [true,false]) {
  test("source sign-in stays on the verified server with WebView "+(enabled?"enabled":"disabled"),async ({page})=>{
    await setup(page);
    await page.route("**/api/graphql",async route=>{
      const {operationName,variables}=route.request().postDataJSON();
      if(operationName==="FetchSourceManga") return route.fulfill({json:{errors:[{message:"403 Forbidden"}]}});
      if(operationName==="GetSourceSignIn") {
        expect(variables.id).toBe("20");
        return route.fulfill({json:{data:{source:{id:"20",homeUrl:"https://fixture.example/catalog"},settings:{kcefEnabled:enabled}}}});
      }
      return route.fallback();
    });
    await page.goto("/browse/20?query=Keep&page=2");
    const link=page.getByRole("link",{name:"Sign in to source"});
    if (enabled) {
      await expect(link).toHaveAttribute("href",server+"/api/v1/webview#"+encodeURIComponent("https://fixture.example/catalog"));
      await expect(link).toHaveAttribute("target","_blank");
    } else {
      await expect(page.getByText(/WebView to be enabled/)).toBeVisible();
      await expect(link).toHaveCount(0);
    }
    await expect(page.getByRole("textbox",{name:"Search manga in source"})).toHaveValue("Keep");
    expect(new URL(page.url()).searchParams.get("page")).toBe("2");
  });
}
