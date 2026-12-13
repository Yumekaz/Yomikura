import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mockSdk } from "../../src/api/graphql/mockSdk";
import { chooseOption } from "./fixtures/themedSelect";

const origin = "http://127.0.0.1:45671";
const other = "http://127.0.0.1:45672";
const quick = (page: Page) => page.getByRole("combobox", {name: "Quick Open", exact: true});
const launch = (page: Page) => page.getByRole("button", {name: "Quick Open", exact: true});
async function open(page: Page, path = "/library") {
  const sent: string[] = [];
  await page.addInitScript(({ origin, other }) => {
    if (!localStorage.getItem("yomikura-settings")) localStorage.setItem("yomikura-settings", JSON.stringify({version: 0, state: {
      serverBaseUrl: origin, activeProfileId: "one", connectionStatus: "connected", mockMode: false,
      profiles: [{id:"one",name:"First",url:origin},{id:"two",name:"Second",url:other}],
    }}));
  }, {origin, other});
  await page.route("**/api/graphql", async route => {
    const {operationName, query, variables = {}} = route.request().postDataJSON();
    const name = operationName || /(?:query|mutation)\s+(\w+)/.exec(query)?.[1];
    const first = route.request().url().startsWith(origin);
    let data: unknown;
    if (name === "GetLibrary") {
      const library = await mockSdk.GetLibrary();
      data = {mangas: {...library.mangas, nodes: library.mangas.nodes.map((book,i) => ({
        ...book, title: first ? i ? "Lanterns" : "Lantern" : "Different " + i, thumbnailUrl: null,
      }))}};
    } else if (name === "GetCategories") {
      data = { categories: { nodes: [{ id: 1, name: "Winter picks", order: 1 }] } };
    } else if (name === "GetSources") {
      const source = (await mockSdk.GetSources()).sources.nodes[0];
      const nodes = ["A", "B"].map(id => ({ ...source, id, name: "Shelf " + id }));
      data = { sources: { nodes, totalCount: 2, pageInfo: {hasNextPage:false} } };
    } else if (name === "FetchSourceManga") {
      sent.push(variables.input.source + ":" + variables.input.query);
      data = {fetchSourceManga: {mangas: [],hasNextPage:false}};
    } else {
      const method = (mockSdk as unknown as Record<string, (input: unknown) => Promise<unknown>>)[name];
      data = method ? await method(variables) : { __typename:"Query" };
    }
    await route.fulfill({json: {data}});
  });
  await page.goto(path);
  await expect(launch(page)).toBeVisible();
  if (path === "/library") await expect(page.locator(".yomi-book")).toHaveCount(2);
  return sent;
}

test("Quick Open ranks local matches, restores focus and opens the selected book", async ({page}) => {
  const sent = await open(page);
  await launch(page).click();
  const input = quick(page);
  await expect(input).toBeFocused();
  await input.fill("lantern");
  await expect(page.getByRole("option").first()).toHaveText(/^LanternYomikura/);
  await expect(page.locator(".quick-summary")).toContainText("2 books");
  await input.press("ArrowDown");
  await expect(input).toHaveAttribute("aria-activedescendant", "quick-option-1");
  await input.press("Escape");
  await expect(launch(page)).toBeFocused();
  await page.keyboard.press("Alt+k");
  await input.fill("lantern");
  await input.press("Enter");
  await expect(page).toHaveURL(/manga\/10001$/);
  expect(sent).toEqual([]);
});

test("Quick Open reuses Settings and omits desktop-only controls on web", async ({page}) => {
  await open(page);
  await launch(page).click();
  await quick(page).fill("optimize tall images");
  await expect(page.getByRole("option", {name:/Optimize tall/})).toHaveCount(0);
  await quick(page).fill("smart fit");
  await page.getByRole("option", {name:/Page scaling/}).click();
  await expect(page).toHaveURL(/settings\/reader#reader-page-scaling$/);
  await expect(page.getByRole("combobox",{name:"Page scaling"})).toBeFocused();
  await page.keyboard.press("Alt+k");
  await expect(quick(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(launch(page)).toBeFocused();
});

test("IME, repeats, open menus and typing keep priority over shortcuts", async ({page}) => {
  await open(page);
  const search = page.getByRole("searchbox",{name:"Search library"});
  await search.press("Alt+2");
  await expect(page).toHaveURL(/library$/);
  await page.getByRole("button",{name:"Filters",exact:true}).click();
  await page.keyboard.press("Alt+k");
  await expect(quick(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  for (const options of [{repeat:true},{isComposing:true}]) {
    await page.locator("body").dispatchEvent("keydown",{key:"k",altKey:true,...options});
    await expect(quick(page)).toHaveCount(0);
  }
  await page.keyboard.press("Alt+k");
  await quick(page).dispatchEvent("keydown",{key:"Enter",isComposing:true});
  await quick(page).dispatchEvent("keydown",{key:"Escape",isComposing:true});
  await expect(quick(page)).toBeFocused();
  await quick(page).press("Escape");
  await page.keyboard.press("Alt+5");
  await expect(page).toHaveURL(/downloads$/);
  await page.goto("/reader/20001");
  await page.keyboard.press("Alt+k");
  await expect(quick(page)).toHaveCount(0);
});

test("filters on the current Library and isolates equal IDs on profile switch", async ({page}) => {
  await open(page);
  await launch(page).click();
  await quick(page).fill("title:Lanterns");
  await page.getByRole("option",{name:/Filter Library/}).click();
  await expect(page.locator(".yomi-book")).toHaveCount(1);
  expect(page.url()).not.toContain("Lanterns");
  await chooseOption(page.getByRole("combobox",{name:"Server profile"}),"two");
  await expect(page.getByRole("searchbox",{name:"Search library"})).toHaveValue("");
  await launch(page).click();
  await quick(page).fill("lantern");
  await expect(page.getByRole("option",{name:/Lantern/})).toHaveCount(0);
  await quick(page).fill("different");
  await expect(page.locator(".quick-summary")).toContainText("2 books");
});

test("Discover receives an editable title and keeps the selected source", async ({page}) => {
  const sent = await open(page,"/browse/sources");
  const scope = page.getByRole("combobox",{name:"Search in"});
  await chooseOption(scope,"B");
  await launch(page).click();
  await quick(page).fill("My story");
  await page.getByRole("option",{name:/Review in Discover/}).click();
  const field = page.getByRole("searchbox",{name:"Search titles"});
  await expect(field).toHaveValue("My story");
  await expect(scope).toHaveAttribute("data-value","B");
  expect(sent).toEqual([]);
  await field.fill("Edited");
  await field.press("Enter");
  await expect.poll(()=>sent).toEqual(["B:Edited"]);
});

test("compact More opens one accessible dialog with keyboard focus and no horizontal overflow",async ({page})=>{
  await open(page);
  await page.setViewportSize({width:360,height:720});
  const more = page.getByRole("button",{name:"More",exact:true});
  await more.click();
  await launch(page).click();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(quick(page)).toBeFocused();
  expect((await new AxeBuilder({page}).include(".quick-open").analyze()).violations).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await quick(page).press("Escape");
  await expect(more).toBeFocused();
});

test("the active global source scope receives a draft without running it or widening it", async ({page}) => {
  const sent = await open(page, "/browse/search?source=B&q=first");
  const field = page.getByRole("textbox", {name:"Search manga title globally"});
  await expect.poll(() => sent).toEqual(["B:first"]);
  await launch(page).click();
  await quick(page).fill("replacement");
  await page.getByRole("option", {name:/Review in Discover/}).click();
  await expect(field).toHaveValue("replacement");
  await expect(page.getByRole("button", {name:"Sources: 1"})).toBeVisible();
  expect(sent).toEqual(["B:first"]);
  await field.press("Enter");
  await expect.poll(() => sent).toEqual(["B:first","B:replacement"]);
  await chooseOption(page.getByRole("combobox",{name:"Server profile"}),"two");
  await expect(page).toHaveURL(/browse\/sources$/);
  await expect(page.getByRole("searchbox", {name:"Search titles"})).toHaveValue("");
  expect(sent).toEqual(["B:first","B:replacement"]);
});

test("a catalog draft stays with the chosen source and requires a separate submit", async ({page}) => {
  const sent = await open(page, "/browse/B?query=first");
  const field = page.getByRole("textbox", {name:"Search manga in source"});
  await expect.poll(() => sent).toEqual(["B:first"]);
  await launch(page).click();
  await quick(page).fill("different");
  await page.getByRole("option", {name:/Review in this source/}).click();
  await expect(field).toHaveValue("different");
  expect(sent).toEqual(["B:first"]);
  await field.press("Enter");
  await expect.poll(() => sent).toEqual(["B:first","B:different"]);
});

test("browser keys stay available and the privacy curtain prevents shortcut dispatch",async ({page})=>{
  await open(page);
  for (const keys of [{key:"p",ctrlKey:true},{key:"k",ctrlKey:true},{key:"F11"},{key:"ArrowLeft",altKey:true}]) {
    expect(await page.evaluate(options=>document.body.dispatchEvent(new KeyboardEvent("keydown",{...options,bubbles:true,cancelable:true})),keys)).toBe(true);
  }
  await page.goto("/settings/privacy");
  await page.getByRole("checkbox",{name:"Hide books when you switch away"}).check();
  await page.evaluate(()=>window.dispatchEvent(new Event("blur")));
  await expect(page.locator(".yomi-privacy-curtain")).toBeVisible();
  await page.keyboard.press("Alt+k");
  await page.keyboard.press("Alt+1");
  await expect(page.locator(".quick-open")).toHaveCount(0);
  await expect(page).toHaveURL(/settings\/privacy$/);
});

test("a cold offline start can find saved titles without a source request", async ({page}) => {
  const sent = await open(page);
  await page.route("**/api/graphql", route => route.abort("connectionrefused"));
  await page.goto("/history");
  await launch(page).click();
  await quick(page).fill("Lantern");
  await expect(page.locator(".quick-summary")).toContainText("2 books");
  await expect(page.getByRole("option",{name:/Review in Discover/})).toHaveCount(0);
  expect(sent).toEqual([]);
});

test("Quick Open loads on demand and keeps a library query on the current shelf", async ({page})=>{
  const assets: string[] = [];
  page.on("request",r=>{ if (r.resourceType()==="script") assets.push(r.url()); });
  await open(page);
  expect(assets.some(url=>url.includes("/QuickOpen-"))).toBe(false);
  await page.getByRole("button", {name:"Next collection"}).click();
  const collection = page.getByRole("combobox",{name:"Collection",exact:true});
  const before = await collection.getAttribute("data-value");
  await launch(page).click();
  await quick(page).fill("genre:Fantasy");
  await page.getByRole("option",{name:/Filter Library/}).click();
  await expect(collection).toHaveAttribute("data-value",before!);
  await expect(page.getByRole("searchbox",{name:"Search library"})).toHaveValue("genre:Fantasy");
  expect(assets.some(url=>url.includes("/QuickOpen-"))).toBe(true);
});

test("facet completion edits the draft without submitting or leaving the dialog", async ({page}) => {
  const sent = await open(page);
  await launch(page).click();
  const field = quick(page);
  await field.fill("genre:Fa");
  await field.press("Enter");
  await expect(field).toHaveValue('genre:"Fantasy" ');
  await field.pressSequentially("-collection:win");
  await page.getByRole("option",{name:/Winter picks/}).click();
  await expect(field).toHaveValue('genre:"Fantasy" -collection:"Winter picks" ');
  await expect(field).toBeFocused();
  await field.press("Escape");
  expect(sent).toEqual([]);
  await expect(page.getByRole("searchbox",{name:"Search library"})).toHaveValue("");
});
