import { chooseOption } from "./fixtures/themedSelect";
import { expect, test, type Page } from "@playwright/test";
import { mockSdk } from "../../src/api/graphql/mockSdk";

const backend = "http://127.0.0.1:45677";
const chapter = (id: number, mangaId: number, number: number, state = {}) => ({ id, mangaId, name: number === 1 ? "Chapter One" : "Chapter Two", chapterNumber: number, sourceOrder: number, pageCount: 10,lastReadAt:"0",
  isRead: false, isBookmarked: false, lastPageRead: 0, isDownloaded: false, uploadDate: "2026-10-23T10:00:00Z", scanlator: "Fixture", ...state });

test("duplicate scans reach titles beyond the first thousand library entries", async ({ page }) => {
  await fixture(page);
  const items = Array.from({ length: 1002 }, (_, index) => ({
    id: index + 1, title: index < 1000 ? `Ordinary fixture ${index + 1}` : "Late duplicate",
    thumbnailUrl: null, sourceId: String(index % 2), categories: { nodes: [] },
  }));
  const pages = new Set<number>();
  await page.route(backend + "/api/graphql", async (route) => {
    const { operationName, variables } = route.request().postDataJSON();
    if (operationName !== "GetLibrary") return route.fallback();
    const start = Number(variables.after ?? 0);
    const end = Math.min(start + variables.first, items.length);
    pages.add(start);
    await route.fulfill({ json: { data: { mangas: {
      totalCount: items.length, nodes: items.slice(start, end),
      pageInfo: { hasNextPage: end < items.length, endCursor: String(end) },
    } } } });
  });
  await page.goto("/settings/advanced");
  await expect(page.getByRole("heading", { name: "Title: “Late duplicate”", exact: true })).toBeVisible();
  expect([...pages]).toEqual([0, 250, 500, 750, 1000]);
});

async function fixture(page: Page, options: { tracker?:boolean; layout?:boolean; empty?: boolean; ambiguous?: boolean; changedPages?: boolean; fail?: boolean; duplicates?: boolean; notes?: boolean } = {}) {
  const titles = new Map([
    [1, { id: 1, title: "Migration fixture", inLibrary: true, sourceId: "fixture-source", categories: [5], chapters: [chapter(101, 1, 1, { isRead: true }), chapter(102, 1, 2, { isBookmarked: true, lastPageRead: 3 })] }],
    [2, { id: 2, title: options.duplicates ? "Migration fixture" : "Migration destination", inLibrary: !!options.duplicates, sourceId: "fixture-source", categories: [8], chapters: options.empty ? [] : [chapter(201, 2, 1, options.ambiguous ? { name: "Release A" } : {}), chapter(202, 2, 2, { pageCount: options.changedPages ? 20 : 10 })] }],
  ]);
  if (options.ambiguous) titles.get(2)!.chapters.push(chapter(203, 2, 1, { name: "Release B" }));
  const events: string[] = [];
  const notes = new Map<number, string>(options.notes ? [[1, "Original thought"], [2, "Destination thought"]] : []);
  const revisions = new Map<number, { key: string; value: string }[]>();
  const pagination: { mangaId: number; after?: string }[] = [];
  let failing = !!options.fail;
  await page.addInitScript(({ backend,layout }) => {
    if (!localStorage.getItem("yomikura-settings")) localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: { serverBaseUrl: backend, mockMode: false, connectionStatus: "connected", autoDownloadCount: 0, mangaSettingsOverrides:layout?{[JSON.stringify([JSON.stringify(["live",backend]),"1"])]:{readerMode:"RTL",autoDownloadCount:5,savedFor:"11111111-1111-4111-8111-111111111111"}}:{} } }));
  }, { backend,layout:options.layout });
  await page.route("**/api/graphql", async (route) => {
    if (new URL(route.request().url()).origin !== backend) return route.abort("connectionrefused");
    const { query, variables = {}, operationName } = route.request().postDataJSON();
    const name = operationName || /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1] || "ConnectionTest";
    const id = variables.id ?? variables.input?.id ?? variables.input?.mangaId;
    let data: unknown;
    if(name==="ProgressUpdateCapability") data={__type:{inputFields:[{name:"expectedProgress"}]}};
    else if (name === "GetMangaNotes") {
      data = { manga: { id, meta: [...(options.notes ? [{ key: "yomikura.notes.v1", value: id === 1 ? "Original thought" : "Destination thought" }] : []), ...(revisions.get(id) ?? [])] } };
    } else if (name === "SaveBookNoteRevision") {
      const { mangaIds: [mangaId], metas } = variables.input.items[0];
      revisions.set(mangaId, [...(revisions.get(mangaId) ?? []), ...metas]);
      notes.set(mangaId, JSON.parse(metas[0].value).text);
      events.push(`notes:${mangaId}`);
      data = { setMangaMetas: { metas: metas.map((row: { key: string; value: string }) => ({ mangaId, ...row })) } };
    }
    else if (name === "GetMangaDetails") {
      const base = await mockSdk.GetMangaDetails({ id }); const value = titles.get(id)!;
      data = { manga: { ...base.manga, id, sourceId:value.sourceId, title: value.title, inLibrary: value.inLibrary, source: { name: "Fixture source" }, categories: { nodes: value.categories.map((id) => ({ id })) }, chapters: { nodes: value.chapters } } };
    } else if (name === "GetSources") data = { sources: { totalCount: 1, nodes: [{ id: "fixture-source", name: "Fixture source", lang: "en", extension: { isInstalled: true } }] } };
    else if (name === "GetCategories") data = { categories: { nodes: [{ id: 0, name: "Default", order: 0 }, { id: 5, name: "Original category", order: 1 }, { id: 8, name: "Destination category", order: 2 }] } };
    else if (name === "FetchChapters") data = { fetchChapters: { chapters: titles.get(id)!.chapters } };
    else if (name === "FetchSourceManga") data = { fetchSourceManga: { hasNextPage: false, mangas: [...titles.values()].map((value) => ({ id: value.id, title: value.title, inLibrary: value.inLibrary, thumbnailUrl: "/placeholder-cover.svg" })) } };
    else if (name === "RefreshMigrationTarget") { events.push("refresh"); data = { fetchMangaAndChapters: { manga: { id }, chapters: titles.get(id)!.chapters.map(({ id }) => ({ id })) } }; }
    else if (name === "GetMigrationManga") {
      const value = titles.get(id)!; data = { manga: { id, url:"/edition/"+id,trackRecords:{nodes:options.tracker?[{id,mangaId:id,trackerId:7,remoteId:String(42+id),title:"Work "+id,private:true,status:1,score:0,lastChapterRead:1,tracker:{name:"Fixture service",isLoggedIn:true,isTokenExpired:false}}]:[]},title: value.title, sourceId: value.sourceId, inLibrary: value.inLibrary, categories: { nodes: value.categories.map((id) => ({ id })) } } };
    } else if (name === "GetMigrationChapters") {
      const value = titles.get(variables.mangaId)!; const after = variables.after; pagination.push({ mangaId: value.id, after });
      const nodes = value.chapters.slice(after ? 1 : 0, after ? undefined : 1);
      data = { chapters: { totalCount: value.chapters.length, pageInfo: { hasNextPage: !after && value.chapters.length > 1, endCursor: !after && value.chapters.length > 1 ? "next" : null }, nodes } };
    } else if (name === "GetChapter") {
      const record = [...titles.values()].flatMap((value) => value.chapters).find((chapter) => chapter.id === id)!;
      data = { chapter: { ...record, manga: { title: titles.get(record.mangaId)!.title, chapters: { edges: [] } } } };
    } else if (name === "UpdateChapterProgress") {
      if (id === 202 && failing) return route.fulfill({ status: 503, json: { errors: [{ message: "Fixture copy is temporarily unavailable" }] } });
      const record = [...titles.values()].flatMap((value) => value.chapters).find((chapter) => chapter.id === id)!;
      Object.assign(record, variables.input.patch); events.push(`progress:${id}`); data = { updateChapter: { chapter: { ...record } } };
    } else if (name === "ToggleMangaLibrary") {
      titles.get(id)!.inLibrary = variables.input.patch.inLibrary; events.push(`library:${id}:${variables.input.patch.inLibrary}`);
      data = { updateManga: { manga: { id, inLibrary: titles.get(id)!.inLibrary } } };
    } else if (name === "UpdateMangaCategories") {
      titles.get(id)!.categories = [...new Set([...titles.get(id)!.categories, ...variables.input.patch.addToCategories])]; events.push("categories");
      data = { updateManga: { manga: { id } } };
    } else if (name === "GetLibrary") data = { mangas: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [...titles.values()].filter((value) => value.inLibrary).map((value) => ({ id: value.id, title: value.title, thumbnailUrl: "/placeholder-cover.svg", unreadCount: 0, downloadCount: 0, lastReadChapter: null, categories: { nodes: value.categories.map((id) => ({ id })) } })) } };
    else {
      const method = (mockSdk as unknown as Record<string, (args: unknown) => Promise<unknown>>)[name]; data = method ? await method(variables) : { __typename: "Query" };
    }
    await route.fulfill({ json: { data } });
  });
  await page.route("https://images.unsplash.com/**", (route) => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="150"/>' }));
  return { titles, events, notes, pagination, allowCopy: () => { failing = false; } };
}

async function review(page: Page) {
  await page.goto("/manga/1");
  await page.getByRole("button", { name: "Migrate Source", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Source migration", exact: true });
  await chooseOption(dialog.getByRole("combobox", { name: "Target source", exact: true }), "fixture-source");
  await dialog.getByRole("button", { name: "Search matching titles", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Migration fixture (current title)", exact: true })).toBeDisabled();
  await dialog.getByRole("button", { name: "Migration destination", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Review: Migration fixture → Migration destination", exact: true })).toBeVisible();
  return dialog;
}

test("migration reviews fetched paginated chapters and copies while retaining the original by default", async ({ page }, info) => {
  const data = await fixture(page); const dialog = await review(page);
  expect(data.events).toEqual(["refresh"]);
  expect(data.pagination).toEqual([{ mangaId: 1 }, { mangaId: 1, after: "next" }, { mangaId: 2 }, { mangaId: 2, after: "next" }]);
  await expect(dialog.getByText("2 matched · 0 unmatched · 0 ambiguous", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: "Replace original in library", exact: true })).not.toBeChecked();
  await dialog.getByRole("button", { name: "Copy and keep original", exact: true }).click();
  await expect(dialog.getByText("The original is kept in your library.", { exact: true })).toBeVisible();
  expect(data.titles.get(1)!.inLibrary).toBe(true); expect(data.titles.get(2)!.inLibrary).toBe(true);
  expect(data.titles.get(2)!.chapters).toMatchObject([{ isRead: true }, { isBookmarked: true, lastPageRead: 3 }]);
  expect(data.titles.get(2)!.categories).toEqual([8, 5]);
  await page.screenshot({ path: info.outputPath("migration-copy-verified.png") });
});

test("replacement happens only after every selected transfer is confirmed", async ({ page }) => {
  const data = await fixture(page); const dialog = await review(page);
  await dialog.getByRole("checkbox", { name: "Replace original in library", exact: true }).check();
  await dialog.getByRole("button", { name: "Copy and replace original", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Selected progress and categories verified", exact: true })).toBeVisible();
  expect(data.events[data.events.length - 1]).toBe("library:1:false"); expect(data.titles.get(1)!.inLibrary).toBe(false);
});

test("migration reviews both notes and confirms their copy before replacing the original", async ({ page }) => {
  const data = await fixture(page, { notes: true }); const dialog = await review(page);
  await dialog.getByText("Notes to keep with the destination", { exact: true }).click();
  await expect(dialog).toContainText("Original thought"); await expect(dialog).toContainText("Destination thought");
  await dialog.getByRole("checkbox", { name: "Replace original in library", exact: true }).check();
  await dialog.getByRole("button", { name: "Copy and replace original", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Selected progress and categories verified", exact: true })).toBeVisible();
  expect(data.notes.get(2)).toContain("Original thought"); expect(data.notes.get(2)).toContain("Destination thought");
  expect(data.notes.get(1)).toBe("Original thought"); expect(data.events.indexOf("notes:2")).toBeLessThan(data.events.indexOf("library:1:false"));
});

test("the user can select a partial copy while replacement remains disabled", async ({ page }) => {
  const data = await fixture(page); const dialog = await review(page);
  await dialog.getByRole("checkbox", { name: "Copy Chapter Two", exact: true }).uncheck();
  await expect(dialog.getByRole("checkbox", { name: "Replace original in library", exact: true })).toBeDisabled();
  await dialog.getByRole("button", { name: "Copy and keep original", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Selected progress and categories verified", exact: true })).toBeVisible();
  expect(data.titles.get(2)!.chapters).toMatchObject([{ isRead: true }, { isBookmarked: false, lastPageRead: 0 }]);
  expect(data.titles.get(1)!.inLibrary).toBe(true);
});

test("an empty destination cannot change library membership", async ({ page }) => {
  const data = await fixture(page, { empty: true }); const dialog = await review(page);
  await expect(dialog.getByRole("button", { name: "Copy and keep original", exact: true })).toBeDisabled();
  await expect(dialog.getByRole("checkbox", { name: "Replace original in library", exact: true })).toBeDisabled();
  expect(data.events).toEqual(["refresh"]);
});

test("ambiguous chapter matches stay visible and cannot be selected", async ({ page }) => {
  const data = await fixture(page, { ambiguous: true }); const dialog = await review(page);
  await expect(dialog.getByText("1 matched · 0 unmatched · 1 ambiguous", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: "Copy Chapter One", exact: true })).toBeDisabled();
  await expect(dialog.getByRole("checkbox", { name: "Replace original in library", exact: true })).toBeDisabled();
  expect(data.events).toEqual(["refresh"]);
});

test("different page counts are disclosed and partial positions remain unchanged", async ({ page }) => {
  const data = await fixture(page, { changedPages: true }); const dialog = await review(page);
  await expect(dialog.getByText(/Page position will stay unchanged/)).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: "Replace original in library", exact: true })).toBeDisabled();
  await dialog.getByRole("button", { name: "Copy and keep original", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Selected progress and categories verified", exact: true })).toBeVisible();
  expect(data.titles.get(2)!.chapters[1]).toMatchObject({ isBookmarked: true, lastPageRead: 0 });
});

test("failed transfers retain the original and a refreshed retry finishes the copy", async ({ page }) => {
  const data = await fixture(page, { fail: true }); const dialog = await review(page);
  await dialog.getByRole("checkbox", { name: "Replace original in library", exact: true }).check();
  await dialog.getByRole("button", { name: "Copy and replace original", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Migration needs attention", exact: true })).toBeVisible();
  expect(data.titles.get(1)!.inLibrary).toBe(true); expect(data.events).not.toContain("library:1:false");
  data.allowCopy(); await dialog.getByRole("button", { name: "Refresh mapping", exact: true }).click();
  await expect(dialog.getByRole("button",{name:"Copy and keep original"})).toBeDisabled();
  await dialog.getByLabel("I reviewed both entries and want to retry").check();
  await expect(dialog.getByRole("heading", { name: /^Review:/ })).toBeVisible();
  await dialog.getByRole("checkbox", { name: "Replace original in library", exact: true }).check();
  await dialog.getByRole("button", { name: "Copy and replace original", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Selected progress and categories verified", exact: true })).toBeVisible();
  expect(data.titles.get(1)!.inLibrary).toBe(false);
});

test("closing a prepared review changes no library membership and restores focus", async ({ page }) => {
  const data = await fixture(page); const dialog = await review(page);
  await page.keyboard.press("Tab");
  expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape"); await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Migrate Source", exact: true })).toBeFocused();
  expect(data.events).toEqual(["refresh"]);
});

test("duplicate merging uses the same review and preserves bookmarks and partial reading", async ({ page }) => {
  const data = await fixture(page, { duplicates: true });
  await page.goto("/settings/advanced");
  await page.getByRole("button", { name: "Review merge into 2", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Source migration", exact: true });
  await expect(dialog.getByRole("heading", { name: /^Review:/ })).toBeVisible();
  expect(data.events).toEqual(["refresh"]);
  await dialog.getByRole("checkbox", { name: "Replace original in library", exact: true }).check();
  await dialog.getByRole("button", { name: "Copy and replace original", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Selected progress and categories verified", exact: true })).toBeVisible();
  expect(data.titles.get(1)!.inLibrary).toBe(false);
  expect(data.titles.get(2)!.chapters).toMatchObject([{ isRead: true }, { isBookmarked: true, lastPageRead: 3 }]);
});

test("a lost removal stays reviewable after reload without replaying a write",async({page})=>{
  const data=await fixture(page);
  const dialog=await review(page);
  let removes=0;
  await page.route("**/api/graphql",async route=>{
    const {operationName,variables}=route.request().postDataJSON();
    if(operationName==="ToggleMangaLibrary" && variables.input.id===1){
      removes++;
      return route.abort("connectionreset");
    }
    return route.fallback();
  });
  await dialog.getByRole("checkbox",{name:"Replace original in library"}).check();
  await dialog.getByRole("button",{name:"Copy and replace original"}).click();
  await expect(dialog.getByText(/membership could not be confirmed/)).toBeVisible();
  data.titles.get(1)!.inLibrary=false;
  await page.goto("/settings/advanced");
  await page.reload();
  await page.getByRole("button",{name:"Check both entries"}).click();
  await expect(page.getByText("Original outside library · Destination in library")).toBeVisible();
  await page.getByRole("button",{name:"Dismiss record only"}).click();
  await expect(page.getByRole("heading",{name:"Migration recovery"})).toHaveCount(0);
  expect(removes).toBe(1);
});

test("tracker collisions keep the original and never bind or unbind a service",async({page})=>{
  const calls:string[]=[];
  page.on("request",request=>{if(request.url().endsWith("/api/graphql"))calls.push(request.postDataJSON().operationName);});
  const data=await fixture(page,{tracker:true});
  const dialog=await review(page);
  await expect(dialog.getByText(/Fixture service.*Destination link kept/)).toBeVisible();
  await expect(dialog.getByRole("checkbox",{name:"Replace original in library"})).toBeDisabled();
  await dialog.getByRole("button",{name:"Copy and keep original"}).click();
  await expect(dialog.getByText("The original is kept in your library.")).toBeVisible();
  expect(data.titles.get(1)!.inLibrary).toBe(true);
  expect(calls.filter(name=>/bindtrack|trackprogress/i.test(name))).toEqual([]);
});

test("only a reviewed layout crosses editions and automatic download policy stays behind",async({page})=>{
  await fixture(page,{layout:true});
  const dialog=await review(page);
  const layout=dialog.getByRole("checkbox",{name:/Copy saved reader layout/});
  await expect(layout).not.toBeChecked();
  await layout.check();
  await dialog.getByRole("button",{name:"Copy and keep original"}).click();
  await expect(dialog.getByText("The original is kept in your library.")).toBeVisible();
  const values=await page.evaluate(()=>Object.values(JSON.parse(localStorage.getItem("yomikura-settings")!).state.mangaSettingsOverrides));
  expect(values).toContainEqual({readerMode:"RTL",savedFor:"11111111-1111-4111-8111-111111111111"});
  expect(values).toHaveLength(2);
});

test("a false removal success response does not show a completed replacement",async({page})=>{
  const data=await fixture(page);
  const dialog=await review(page);
  await page.route("**/api/graphql",route=>{
    const {operationName,variables}=route.request().postDataJSON();
    if(operationName==="ToggleMangaLibrary" && variables.input.id===1)
      return route.fulfill({json:{data:{updateManga:{manga:{id:1,inLibrary:false}}}}});
    return route.fallback();
  });
  await dialog.getByRole("checkbox",{name:"Replace original in library"}).check();
  await dialog.getByRole("button",{name:"Copy and replace original"}).click();
  await expect(dialog.getByText(/original is still in the library/)).toBeVisible();
  expect(data.titles.get(1)!.inLibrary).toBe(true);
});

test("variant search is bounded, deduplicated and never migrates by itself",async({page})=>{
  const data=await fixture(page);
  const terms:string[]=[];
  await page.route("**/api/graphql",route=>{
    const {operationName,variables}=route.request().postDataJSON();
    if(operationName==="FetchSourceManga")terms.push(variables.input.query);
    return route.fallback();
  });
  await page.goto("/manga/1");
  await page.getByRole("button",{name:"Migrate Source",exact:true}).click();
  const dialog=page.getByRole("dialog",{name:"Source migration"});
  await chooseOption(dialog.getByRole("combobox",{name:"Target source"}),"fixture-source");
  await dialog.getByLabel("Search query").fill("Night-Sky (Edition)");
  await dialog.getByLabel(/Additional terms/).fill("vol 2");
  await dialog.getByLabel(/Try title variants/).check();
  await dialog.getByRole("button",{name:"Search matching titles"}).click();
  await expect(dialog.getByRole("button",{name:"Migration destination"})).toHaveCount(1);
  expect(terms).toEqual(["Night-Sky (Edition) vol 2","Night-Sky vol 2","Night Sky vol 2"]);
  expect(data.events).toEqual([]);
});

test("a stock server without guarded writes keeps a partial position on the original",async({page})=>{
  const data=await fixture(page);
  await page.route("**/api/graphql",route=>route.request().postDataJSON().operationName==="ProgressUpdateCapability"
    ? route.fulfill({json:{data:{__type:{inputFields:[]}}}}) : route.fallback());
  const dialog=await review(page);
  await expect(dialog.getByText(/cannot check for simultaneous edits/)).toBeVisible();
  await expect(dialog.getByRole("checkbox",{name:"Replace original in library"})).toBeDisabled();
  await dialog.getByRole("button",{name:"Copy and keep original"}).click();
  await expect(dialog.getByText("The original is kept in your library.")).toBeVisible();
  expect(data.titles.get(2)!.chapters[1]).toMatchObject({isBookmarked:true,lastPageRead:0});
  expect(data.titles.get(1)!.chapters[1].lastPageRead).toBe(3);
});

test("reopening after a partial copy never sends another write",async({page})=>{
  const data=await fixture(page,{fail:true});
  const dialog=await review(page);
  await dialog.getByRole("button",{name:"Copy and keep original"}).click();
  await expect(dialog.getByRole("heading",{name:"Migration needs attention"})).toBeVisible();
  const before=[...data.events];
  data.allowCopy();
  await page.goto("/settings/advanced");
  await page.reload();
  await page.getByRole("button",{name:"Check both entries"}).click();
  await expect(page.getByText("Original in library · Destination in library")).toBeVisible();
  expect(data.events).toEqual(before);
  expect(data.titles.get(2)!.chapters[1].lastPageRead).toBe(0);
});

test("a reviewed batch runs only after confirmation and preserves the original",async({page})=>{
  const data=await fixture(page);
  await page.goto("/settings/advanced");
  await page.getByText("Migrate multiple titles",{exact:true}).click();
  await page.getByLabel(/Select original Migration fixture/).check();
  await page.getByRole("button",{name:"Review destination for Migration fixture"}).click();
  const dialog=page.getByRole("dialog",{name:"Source migration"});
  await chooseOption(dialog.getByRole("combobox",{name:"Target source"}),"fixture-source");
  await dialog.getByRole("button",{name:"Search matching titles"}).click();
  await dialog.getByRole("button",{name:"Migration destination"}).click();
  await dialog.getByRole("button",{name:"Add to migration batch"}).click();
  await page.getByRole("button",{name:"Run migration batch (1)"}).click();
  expect(data.events).toEqual(["refresh"]);
  await page.getByRole("button",{name:"Run migration batch",exact:true}).click();
  await expect(page.getByText("Copied. Original kept.")).toBeVisible();
  expect(data.titles.get(1)!.inLibrary).toBe(true);
  expect(data.titles.get(2)!.inLibrary).toBe(true);
});

test("on-demand duplicate evidence finds a shared provider across different titles",async({page})=>{
  const data=await fixture(page);
  data.titles.get(2)!.inLibrary=true;
  await page.route("**/api/graphql",route=>{
    if(route.request().postDataJSON().operationName!=="MigrationCandidates")return route.fallback();
    const nodes=[...data.titles.values()].map(({id,title})=>({id,title,trackRecords:{nodes:[{trackerId:7,remoteId:"9999999999999"}]}}));
    return route.fulfill({json:{data:{mangas:{nodes,totalCount:2,pageInfo:{hasNextPage:false}}}}});
  });
  await page.goto("/settings/advanced");
  await expect(page.getByRole("button",{name:"Review merge into 2"})).toHaveCount(0);
  await page.getByRole("checkbox",{name:/Also compare tracker IDs/}).check();
  await expect(page.getByText(/Matched by Tracker/)).toBeVisible();
  await expect(page.getByRole("button",{name:"Review merge into 2"})).toBeVisible();
  expect(data.events).toEqual([]);
});

test("device migration fetches independent artwork and keeps the pinned original bytes",async({page})=>{
  const data=await fixture(page);
  await page.goto("/manga/1");
  await page.getByRole("button",{name:"Migrate Source",exact:true}).waitFor();
  const url=backend+"/seed-original";
  await page.evaluate(async({backend,url})=>{
    const req=indexedDB.open("yomikura-offline",4);
    const db=await new Promise<IDBDatabase>(resolve=>{req.onsuccess=()=>resolve(req.result);});
    const marker="11111111-1111-4111-8111-111111111111";
    const cache=await caches.open("yomikura-page-cache");
    await cache.put(url,new Response("protected-original"));
    const tx=db.transaction("chapters","readwrite");
    tx.objectStore("chapters").put({id:101,mangaId:1,sourceOrder:1,chapterNumber:1,name:"Chapter One",mangaTitle:"Migration fixture",scanlator:"Fixture",
      pageCount:1,cachedAt:1,totalSizeBytes:18,cacheKey:backend+"::101::library:"+marker,libraryId:marker,serverBaseUrl:backend,isDemo:false,pinned:true,pages:[url],cachedUrls:[url]});
    await new Promise<void>(resolve=>{tx.oncomplete=()=>resolve();});
    db.close();
  },{backend,url});
  await page.route("**/api/graphql",route=>{
    const {operationName,variables}=route.request().postDataJSON();
    if(operationName==="FetchChapterPages") return route.fulfill({json:{data:{fetchChapterPages:{pages:["new-page"]}}}});
    if(operationName==="GetChapter" && variables.id===201)
      return route.fulfill({json:{data:{chapter:{...data.titles.get(2)!.chapters[0],manga:{title:"Migration destination",sourceId:"fixture-source"}}}}});
    return route.fallback();
  });
  await page.route("**/api/v1/manga/2/chapter/1/page/0",route=>route.fulfill({contentType:"image/svg+xml",headers:{"access-control-allow-origin":"*"},body:'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="40"><rect width="20" height="40" fill="blue"/></svg>'}));
  const dialog=await review(page);
  await dialog.getByLabel(/Queue fresh device copies/).check();
  await dialog.getByRole("button",{name:"Copy and keep original"}).click();
  await expect(dialog.getByText(/1 offline save requested/)).toBeVisible();
  await page.goto("/downloads");
  await expect(page.getByText("Migration destination",{exact:true}).first()).toBeVisible();
  await expect.poll(()=>page.evaluate(async()=>{
    const req=indexedDB.open("yomikura-offline",4);
    const db=await new Promise<IDBDatabase>(resolve=>{req.onsuccess=()=>resolve(req.result);});
    const read=db.transaction("chapters").objectStore("chapters").getAll();
    const rows=await new Promise<typeof read.result>(resolve=>{read.onsuccess=()=>resolve(read.result);});
    db.close();
    return rows.map(row=>row.id).sort();
  })).toEqual([101,201]);
  expect(await page.evaluate(async url=>(await (await caches.open("yomikura-page-cache")).match(url))?.text(),url)).toBe("protected-original");
});
