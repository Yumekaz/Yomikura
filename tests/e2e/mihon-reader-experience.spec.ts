import { expect, test, type Page } from "@playwright/test";
import { mockSdk } from "../../src/api/graphql/mockSdk";
import { chapterConnection } from "./fixtures/chapterConnection";
import type { ReaderExperience } from "../../src/stores/readerExperience";
import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";
import { openReaderPagePreviews } from "../../scripts/fixtures/reader-controls.mjs";
const backend = "http://127.0.0.1:45679";
async function fixture(page: Page, options: { tags?: string[]; spread?: string; mode?: string; wide?: boolean; crop?: boolean; count?: number; reader?: Partial<ReaderExperience>; navigation?: "edge" | "wide" | "disabled" } = {}) {
  const count = options.count ?? 3;
  const chapter = { id: 12, name: "Chapter 1", chapterNumber: 1, sourceOrder: 1, mangaId: 10002, isRead: false, isBookmarked: false, lastPageRead: 0, pageCount: count, scanlator: "A" };
  const writes: { isRead?: boolean; lastPageRead?: number }[] = [];
  await page.addInitScript(({ backend, options }) => {
    if (!localStorage.getItem("yomikura-settings")) localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: { serverBaseUrl: backend, mockMode: false, readerMode: options.mode ?? "LTR", fitMode: "FIT_SCREEN", pageSpread: options.spread ?? "SINGLE", connectionStatus: "connected", infiniteChapterReading: false, autoDownloadCount: 0, cropBorders: options.crop ?? false, readerNavigationMode: options.navigation ?? "edge", experience: { reader: { showReadingMode: false, ...options.reader } } } }));
  }, { backend, options });
  await page.route("**/api/graphql", async (route) => {
    const { query, variables = {}, operationName } = route.request().postDataJSON();
    const name = operationName || /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1] || "ConnectionTest";
    let data: unknown;
    if (name === "GetChapter") data = { chapter: { ...chapter, manga: { title: "Reader experience fixture", genre: options.tags } } };
    else if (name === "GetReadingChapters") data = chapterConnection(10002, [chapter, { ...chapter, id: 13, chapterNumber: 2, name: "Chapter 2", sourceOrder: 2 }]);
    else if (name === "FetchChapterPages") data = { fetchChapterPages: { pages: Array.from({ length: count }, (_, index) => `${backend}/api/v1/manga/10002/chapter/1/page/${index}`) } };
    else if (name === "UpdateChapterProgress") { writes.push(variables.input.patch); Object.assign(chapter, variables.input.patch); data = { updateChapter: { chapter } }; }
    else { const method = (mockSdk as unknown as Record<string, (args: unknown) => Promise<unknown>>)[name]; data = method ? await method(variables) : { __typename: "Query" }; }
    await route.fulfill({ json: { data } });
  });
  const width = options.wide ? 1200 : 600, height = options.wide ? 800 : 900;
  const image = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="white"/><rect x="40" y="50" width="${width - 80}" height="${height - 100}" fill="#264653"/></svg>`;
  await page.route("**/api/v1/manga/*/chapter/*/page/*", (route) => route.fulfill({ contentType: "image/svg+xml", headers: { "access-control-allow-origin": "*" }, body: image }));
  return { chapter, writes };
}
const images = (page: Page) => page.locator('[id^="reader-page-"]');

test("the wide tap guide matches mouse navigation at its labels and in the reader margin", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 850 });
  await fixture(page, { navigation: "wide", reader: { showTapZones: true, doubleTapZoom: false } });
  await page.goto("/reader/12");
  const guide = page.locator(".yomi-tap-hints");
  const next = guide.getByText("Next page", { exact: true });
  await expect(next).toBeVisible();
  const box = (await next.boundingBox())!;
  expect(box.x).toBeCloseTo(1400 * .58, 0);
  expect(box.width).toBeCloseTo(1400 * .42, 0);
  await page.mouse.click(910, 330);
  await expect(images(page).getByRole("img", { name: "Page 2", exact: true })).toBeVisible();
  await page.mouse.click(1380, 115);
  await expect(images(page).getByRole("img", { name: "Page 3", exact: true })).toBeVisible();
});

test("manual scrolling cancels a queued tap before it can turn the page", async ({ page }) => {
  await fixture(page, { reader: { doubleTapZoom: true } });
  await page.goto("/reader/12");
  const first = images(page).getByRole("img", { name: "Page 1", exact: true });
  await expect(first).toHaveCSS("opacity", "1");
  await page.clock.install();
  await page.mouse.click(page.viewportSize()!.width - 20, 115);
  await page.locator("[data-reader-session]").dispatchEvent("wheel", { deltaY: 16 });
  await page.clock.runFor(300);
  await expect(first).toBeVisible();
  await page.mouse.click(page.viewportSize()!.width - 20, 115);
  await page.clock.runFor(300);
  await expect(images(page).getByRole("img", { name: "Page 2", exact: true })).toBeVisible();
});

test.describe("touch navigation guide", () => {
  test.use({ hasTouch: true, viewport: { width: 420, height: 820 } });
  test("the vertical guide stays above the footer and its lower zone scrolls", async ({ page }) => {
    await fixture(page, { mode: "WEBTOON", navigation: "wide", reader: { showTapZones: true, tapLayout: "vertical", webtoonTapNavigation: true, doubleTapZoom: false } });
    await page.goto("/reader/12");
    const lowerZone = page.locator(".yomi-tap-hints").getByText("Scroll down", { exact: true });
    await expect(lowerZone).toBeVisible();
    const box = (await lowerZone.boundingBox())!;
    const footer = (await page.locator(".yomi-reader-bottom").boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(footer.y + 1);
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(200);
  });

  test("vertical reading without tap navigation shows one controls zone", async ({ page }) => {
    await fixture(page, { mode: "WEBTOON", navigation: "wide", reader: { showTapZones: true, tapLayout: "vertical", doubleTapZoom: false } });
    await page.goto("/reader/12");
    const guide = page.locator(".yomi-tap-hints");
    await expect(guide.locator("span")).toHaveCount(1);
    await expect(guide).toHaveText("Toggle controls");
    await page.touchscreen.tap(380, 230);
    await expect(page.getByRole("button", { name: "Reader shortcuts", exact: true })).toHaveCount(0);
  });
});

test("chapter exports preserve image bytes and page order without advancing reading progress", async ({ page }) => {
  const state = await fixture(page); await page.goto("/reader/12");
  await expect(images(page).getByRole("img", { name: "Page 1", exact: true })).toHaveCSS("opacity", "1");
  await page.getByRole("button", { name: "Page actions", exact: true }).click();
  const download = page.waitForEvent("download"); await page.getByRole("menuitem", { name: "Export chapter as CBZ", exact: true }).click();
  const file = await download; expect(file.suggestedFilename()).toBe("Reader experience fixture - Chapter 1.cbz");
  const bytes = await readFile((await file.path())!); let offset = 0;
  for (let index = 1; index <= 3; index++) {
    expect(bytes.readUInt32LE(offset)).toBe(0x04034b50); const nameLength = bytes.readUInt16LE(offset + 26), length = bytes.readUInt32LE(offset + 18);
    expect(bytes.subarray(offset + 30, offset + 30 + nameLength).toString()).toBe(`${String(index).padStart(4, "0")}.svg`);
    expect(bytes.subarray(offset + 30 + nameLength, offset + 30 + nameLength + length).toString()).toContain('fill="#264653"');
    offset += 30 + nameLength + length;
  }
  expect(bytes.readUInt32LE(offset)).toBe(0x02014b50); expect(state.chapter.isRead).toBe(false); expect(state.chapter.lastPageRead).toBe(0);
});

test("cancelling a chapter export leaves no download and preserves the reader position", async ({ page }) => {
  const state = await fixture(page); let release!: () => void, entered = false;
  const wait = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/v1/manga/10002/chapter/1/page/1", async (route) => { if (route.request().resourceType() === "fetch") { entered = true; await wait; } await route.fallback(); });
  await page.goto("/reader/12"); await expect(images(page).getByRole("img", { name: "Page 1", exact: true })).toHaveCSS("opacity", "1");
  let downloads = 0; page.on("download", () => downloads++);
  try {
    await page.getByRole("button", { name: "Page actions", exact: true }).click(); await page.getByRole("menuitem", { name: "Export chapter as CBZ", exact: true }).click();
    await expect.poll(() => entered).toBe(true); await page.getByRole("menuitem", { name: "Cancel export", exact: true }).click();
    await expect(page.getByText("Export cancelled.", { exact: true })).toBeVisible();
    expect(downloads).toBe(0); expect(state.chapter.isRead).toBe(false); expect(state.chapter.lastPageRead).toBe(0);
  } finally { release(); }
});

test("the original image can be shared where supported and closing it restores reader focus", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "canShare", { value: ({ files }: ShareData) => files?.length === 1 });
    Object.defineProperty(navigator, "share", { value: async ({ files }: ShareData) => {
      sessionStorage.setItem("shared-page", await files![0].text());
    } });
  });
  const state = await fixture(page);
  await page.goto("/reader/12");
  await expect(images(page).getByRole("img", { name: "Page 1", exact: true })).toHaveCSS("opacity", "1");
  const actions = page.getByRole("button", { name: "Page actions", exact: true });
  await actions.click();
  await page.getByRole("menuitem", { name: "Open image", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Page 1 image", exact: true });
  const image = dialog.getByRole("img", { name: "Original page 1", exact: true });
  await expect(image).toHaveAttribute("src", /^blob:/);
  const url = await image.getAttribute("src");
  await dialog.getByRole("button", { name: "Share page", exact: true }).click();
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("shared-page"))).toContain('fill="#264653"');
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(actions).toBeFocused();
  expect(await page.evaluate(async (address) => fetch(address!).then(() => false, () => true), url)).toBe(true);
  expect(state.chapter.isRead).toBe(false);
  expect(state.chapter.lastPageRead).toBe(0);
});
test("paper background and persistent page numbers follow actual navigation", async ({ page }) => {
  await fixture(page, { reader: { background: "paper", showPageNumber: true, doubleTapZoom: false } }); await page.goto("/reader/12");
  await expect(images(page).getByRole("img", { name: "Page 1", exact: true })).toBeVisible();
  await expect(page.locator("[data-reader-session]")).toHaveCSS("background-color", "rgb(244, 236, 220)");
  const surface = page.getByRole("region", { name: "Reading surface", exact: true });
  await surface.click({ position: { x: 450, y: 300 } });
  const pageNumber = page.getByRole("status", { name: "Reading position", exact: true });
  await expect(pageNumber).toHaveText("1 / 3");
  await surface.press("ArrowRight"); await expect(pageNumber).toHaveText("2 / 3");
});
test("a split landscape spread completes only after its second half", async ({ page }) => {
  const state = await fixture(page, { wide: true, count: 1, reader: { widePages: "split", doubleTapZoom: false } }); await page.goto("/reader/12");
  await expect(images(page)).toHaveAttribute("data-reader-half", "0"); await expect.poll(() => state.writes.length).toBeGreaterThan(0); expect(state.writes.some((patch) => patch.isRead)).toBe(false);
  await page.getByRole("region", { name: "Reading surface" }).press("ArrowRight");
  await expect(images(page)).toHaveAttribute("data-reader-half", "1"); await expect.poll(() => state.chapter.isRead).toBe(true);
  await page.getByRole("region", { name: "Reading surface" }).press("ArrowLeft"); await expect(images(page)).toHaveAttribute("data-reader-half", "0"); expect(state.chapter.isRead).toBe(true);
});
test("vertical split spreads retain both halves and wait for the end of the final image", async ({ page }) => {
  const state = await fixture(page, { mode: "WEBTOON", wide: true, count: 1, reader: { wideWebtoon: "split" } }); await page.goto("/reader/12");
  await expect(images(page)).toHaveCount(2);
  await expect.poll(() => images(page).locator("img").evaluateAll((nodes) => nodes.every((node) => (node as HTMLImageElement).naturalWidth > 0))).toBe(true);
  await expect.poll(() => state.writes.length).toBeGreaterThan(0); expect(state.writes.some((patch) => patch.isRead)).toBe(false);
  await page.mouse.wheel(0, 2600); await expect.poll(() => state.chapter.isRead).toBe(true);
});
test("border cropping detects the actual blank strips and zoom/pan preserves navigation", async ({ page }) => {
  await fixture(page, { crop: true }); await page.goto("/reader/12");
  await expect(images(page)).toHaveAttribute("data-border-crop", "checked");
  const image = images(page).getByRole("img", { name: "Page 1", exact: true });
  expect(Number.parseFloat(await image.evaluate((node) => (node as HTMLElement).style.left))).toBeLessThan(0);
  await image.dblclick(); await expect(images(page)).toHaveAttribute("data-image-zoom", "2.00");
  const bounds = (await images(page).boundingBox())!; const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x - 80, y - 70, { steps: 8 }); await page.mouse.up();
  await expect(page).toHaveURL(/\/reader\/12$/); await page.getByRole("button", { name: "Fit page", exact: true }).click(); await expect(images(page)).toHaveAttribute("data-image-zoom", "1.00");
});

test("a displayed cross-origin page can be cropped when the anonymous image retry fails", async ({ page }) => {
  await fixture(page, { crop: true, count: 1 });
  let analysisRequest = false;
  await page.route("**/api/v1/manga/*/chapter/*/page/*", async (route) => {
    const request = route.request();
    const headers = await request.allHeaders();
    if (request.resourceType() === "image" && headers.origin) return route.abort("failed");
    if (request.resourceType() === "fetch" && headers.origin) analysisRequest = true;
    await route.fallback();
  });
  await page.goto("/reader/12");
  const pageImage = images(page).getByRole("img", { name: "Page 1", exact: true });
  await expect(pageImage).toHaveCSS("opacity", "1");
  await expect(images(page)).toHaveAttribute("data-border-crop", "checked");
  expect(analysisRequest).toBe(true);
});
test("fullscreen can be entered and is restored when leaving the reader", async ({ page }) => {
  await fixture(page); await page.goto("/reader/12"); await page.getByRole("button", { name: "Enter fullscreen", exact: true }).click();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await page.getByRole("link", { name: "Back to manga details", exact: true }).click(); await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
});
test("page tools save the original decoded image with a meaningful filename", async ({ page }) => {
  await fixture(page); await page.goto("/reader/12"); await page.getByRole("button", { name: "Page actions", exact: true }).click();
  const download = page.waitForEvent("download"); await page.getByRole("menuitem", { name: "Save page", exact: true }).click();
  expect((await download).suggestedFilename()).toBe("Reader experience fixture - Page 1.svg");
});
test("a chapter pause holds the boundary until the reader explicitly continues", async ({ page }) => {
  await fixture(page, { count: 1, reader: { pauseBetweenChapters: true } }); await page.goto("/reader/12"); await expect(images(page).getByRole("img", { name: "Page 1", exact: true })).toBeVisible();
  await page.getByRole("region", { name: "Reading surface" }).press("ArrowRight"); await expect(page.getByRole("region", { name: "Chapter transition" })).toBeVisible(); await expect(page).toHaveURL(/\/reader\/12$/);
  await page.getByRole("region", { name: "Chapter transition", exact: true }).getByRole("button", { name: "Continue reading", exact: true }).click(); await expect(page).toHaveURL(/\/reader\/13$/);
});
test("the vertical navigator has independent keyboard focus and reflects real page jumps", async ({ page }) => {
  await fixture(page, { reader: { verticalNavigator: true, navigatorLeft: true } }); await page.goto("/reader/12");
  const navigator = page.getByRole("slider", { name: "Vertical page navigator", exact: true }); await navigator.focus(); await navigator.press("End");
  await expect(navigator).toHaveValue("2"); await expect(images(page).getByRole("img", { name: "Page 3", exact: true })).toBeVisible();
});
test("two touch taps zoom the page and the fit control restores its reading position", async ({ page, context }) => {
  await fixture(page, { reader: { doubleTapZoom: true } }); await page.goto("/reader/12");
  await expect(images(page).getByRole("img", { name: "Page 1", exact: true })).toHaveCSS("opacity", "1");
  const box = await images(page).boundingBox(); if (!box) throw new Error("Reading image is unavailable");
  const input = await context.newCDPSession(page), point = { x: box.x + box.width / 2, y: Math.min(box.y + box.height / 2, 500), id: 1 };
  for (let index = 0; index < 2; index++) { await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] }); await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); }
  await expect(images(page)).toHaveAttribute("data-image-zoom", "2.00"); await page.getByRole("button", { name: "Fit page", exact: true }).click(); await expect(images(page)).toHaveAttribute("data-image-zoom", "1.00"); await expect(page).toHaveURL(/\/reader\/12$/);
});
test("reader preferences persist through reload with themed controls in light and dark modes", async ({ page }) => {
  await fixture(page); await page.goto("/settings/reader");
  await page.getByRole("combobox", { name: "Reader background", exact: true }).click(); await page.getByRole("option", { name: "Warm paper", exact: true }).click();
  await page.getByRole("checkbox", { name: "Skip duplicate chapter editions", exact: true }).check();
  await page.getByRole("combobox", { name: "Wide pages in vertical reading", exact: true }).click(); await page.getByRole("option", { name: "Stack the two halves", exact: true }).click();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("yomikura-settings")!).state.experience.reader);
  expect(saved).toMatchObject({ background: "paper", skipDuplicates: true, wideWebtoon: "split" });
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Reader background", exact: true })).toContainText("Warm paper");
  await expect(page.getByRole("checkbox", { name: "Skip duplicate chapter editions", exact: true })).toBeChecked();
  expect((await new AxeBuilder({ page }).include("main").analyze()).violations).toEqual([]);
  await page.getByRole("button", { name: "Appearance", exact: true }).click(); await page.getByRole("button", { name: "Light", exact: true }).click(); await page.getByRole("button", { name: "Reader", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Reader background", exact: true })).toContainText("Warm paper");
  expect((await new AxeBuilder({ page }).include("main").analyze()).violations).toEqual([]);
});
test("screen wake requests are not duplicated by focus and are released on reader exit", async ({ page }) => {
  await fixture(page, { reader: { keepAwake: true } });
  await page.addInitScript(() => {
    const counts = { requests: 0, releases: 0 }; Object.assign(window, { parityWakeCounts: counts });
    Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request: async () => { counts.requests++; const sentinel = { released: false, release: async () => { sentinel.released = true; counts.releases++; } }; return sentinel; } } });
  });
  await page.goto("/reader/12");
  await expect.poll(() => page.evaluate(() => { const counts = (window as any).parityWakeCounts; return counts.requests - counts.releases; })).toBe(1);
  const beforeFocus = await page.evaluate(() => (window as any).parityWakeCounts.requests);
  await page.evaluate(() => { window.dispatchEvent(new Event("focus")); window.dispatchEvent(new Event("focus")); });
  expect(await page.evaluate(() => (window as any).parityWakeCounts.requests)).toBe(beforeFocus);
  await page.getByRole("link", { name: "Back to manga details", exact: true }).click();
  await expect.poll(() => page.evaluate(() => { const counts = (window as any).parityWakeCounts; return counts.requests - counts.releases; })).toBe(0);
});

test("a compact overlay keeps its footer height and can seek inside a long chapter", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  const { writes } = await fixture(page, { count: 180 });
  await page.goto("/reader/12");
  const dock = page.locator(".yomi-reader-dock");
  const layout = dock.getByRole("button", { name: "Layout", exact: true });
  await expect(images(page).getByRole("img", { name: "Page 1", exact: true })).toHaveCSS("opacity", "1");
  await page.getByRole("button",{name:"Reader controls",exact:true}).click();
  await expect(layout).toBeVisible();
  const height = (await dock.boundingBox())!.height;
  await layout.click();
  const region = dock.getByRole("region", { name: "Layout", exact: true });
  await expect(region).toBeVisible();
  expect((await dock.boundingBox())!.height).toBeCloseTo(height, 0);
  const panel = (await region.boundingBox())!;
  expect(panel.x).toBeGreaterThanOrEqual(0);
  expect(panel.x + panel.width).toBeLessThanOrEqual(391);
  await expect(region).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(region.getByRole("combobox", { name: "Reading mode" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(region).toHaveCount(0);
  await expect(layout).toBeFocused();

  const seek = dock.getByRole("slider", { name: "Reading position", exact: true });
  const strip = dock.getByRole("group", { name: "Reading position", exact: true });
  await expect(strip).toHaveCount(0);
  await openReaderPagePreviews(page);
  const bar = (await seek.boundingBox())!;
  expect(await strip.getByRole("button").count()).toBeLessThanOrEqual(11);
  await page.mouse.move(bar.x + bar.width * .67, bar.y + bar.height / 2);
  await page.mouse.down();
  await expect.poll(async () => Number(await seek.inputValue())).toBeGreaterThan(80);
  await expect(images(page).getByRole("img", { name: "Page 1", exact: true })).toBeVisible();
  const targetPage = Number(await seek.inputValue()) + 1;
  expect(writes.every((patch) => patch.lastPageRead !== targetPage - 1)).toBe(true);
  await page.mouse.up();
  await expect(images(page).getByRole("img", { name: "Page " + targetPage, exact: true })).toHaveCSS("opacity", "1");
  await expect(seek).toHaveAttribute("aria-valuetext", new RegExp(String(targetPage)));
  expect(await strip.getByRole("button").count()).toBeLessThanOrEqual(11);
});

const screenPage = (page: Page, n: number) => images(page).getByRole("img",{name:"Page "+n,exact:true});
const button = (page:Page,name:string) => page.getByRole("button",{name,exact:true});
async function turnFixture(page:Page, options: Parameters<typeof fixture>[1] = {}) {
  const state = await fixture(page,{...options,reader:{turnSeconds:2,...options.reader}});
  await page.goto("/reader/12");
  await expect(screenPage(page,1)).toHaveCSS("opacity","1",{timeout:12000});
  return state;
}

test("paged playback advances without switching mode, stops on the last page and leaves the next chapter alone", async ({page})=>{
  await turnFixture(page);
  await button(page,"Scroll").click();
  await button(page,"Start turns").click();
  await expect(screenPage(page,2)).toBeVisible({timeout:5500});
  await expect(screenPage(page,3)).toBeVisible({timeout:5500});
  await expect(button(page,"Start turns")).toBeVisible();
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem("yomikura-settings")!).state.readerMode)).toBe("LTR");
  await expect(page).toHaveURL(/reader\/12$/);
});

test("automatic reading stops for manual input, a dialog, or a hidden window",async({page})=>{
  await turnFixture(page);
  const surface=page.getByRole("region",{name:"Reading surface"});
  await surface.press("p");
  await expect(button(page,"Pause page turns")).toBeVisible();
  await page.mouse.click(640,360);
  await expect(button(page,"Pause page turns")).toHaveCount(0);
  await surface.press("p");
  await expect(button(page,"Pause page turns")).toBeVisible();
  await surface.press("?");
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(button(page,"Pause page turns")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await surface.press("p");
  await expect(button(page,"Pause page turns")).toBeVisible();
  await page.evaluate(()=>window.dispatchEvent(new Event("blur")));
  await expect(button(page,"Pause page turns")).toHaveCount(0);
  await expect(screenPage(page,1)).toBeVisible();
});

test("automatic turns cannot skip a failed final page",async({page})=>{
  const state=await fixture(page,{count:2,reader:{turnSeconds:2}});
  await page.route("**/chapter/1/page/1",route=>route.abort());
  await page.goto("/reader/12");
  await expect(screenPage(page,1)).toHaveCSS("opacity","1");
  await page.getByRole("region",{name:"Reading surface"}).press("p");
  await expect(button(page,"Pause page turns")).toBeVisible();
  await expect(page.locator(".yomi-reader-page-error")).toBeVisible({timeout:18000});
  await expect(button(page,"Pause page turns")).toHaveCount(0);
  expect(state.writes.some(w=>w.isRead)).toBe(false);
  await expect(page).toHaveURL(/reader\/12$/);
});

test("remapped jumps, speed and hidden controls work without intercepting edited text",async ({page})=>{
  await turnFixture(page,{reader:{startHidden:true},count:5});
  const surface=page.getByRole("region",{name:"Reading surface"});
  await expect(button(page,"Reader shortcuts")).toHaveCount(0);
  await surface.press("Escape");
  await button(page,"Reader shortcuts").click();
  await expect(page.getByRole("dialog").getByText("First page",{exact:true})).toBeVisible();
  await page.keyboard.press("Escape");
  await surface.press("End");
  await expect(screenPage(page,5)).toBeVisible();
  await surface.press("Home");
  await expect(screenPage(page,1)).toBeVisible();
  await surface.press(",");
  await button(page,"Scroll").click();
  await expect(page.getByRole("slider",{name:"Page interval in seconds"})).toHaveValue("3");
  await page.keyboard.press("Escape");
  await page.goto("/settings/reader");
  await button(page,"Record for Last page").click();
  await page.keyboard.press("j");
  await page.goto("/reader/12");
  await expect(screenPage(page,1)).toHaveCSS("opacity","1");
  await surface.press("j");
  await expect(screenPage(page,5)).toBeVisible();
});

for (const mode of ["LTR","RTL"]) {
  test("spread export preserves both originals and the visible pixel order in "+mode,async({page})=>{
    const state=await fixture(page,{mode,spread:"DOUBLE"});
    const svg=(n:number)=>'<svg xmlns="http://www.w3.org/2000/svg" width="80" height="120"><rect width="80" height="120" fill="'+(n===0?"red":"blue")+'"/></svg>';
    await page.route("**/chapter/1/page/*",route=>route.fulfill({contentType:"image/svg+xml",body:svg(Number(route.request().url().split("/").pop())),headers:{"access-control-allow-origin":"*"}}));
    await page.goto("/reader/12");
    await expect(screenPage(page,2)).toHaveCSS("opacity","1");
    const download = async(name:string)=>{
      await button(page,"Page actions").click();
      const event=page.waitForEvent("download");
      await page.getByRole("menuitem",{name,exact:true}).click();
      return readFile((await (await event).path())!);
    };
    expect((await download("Save page 1")).toString()).toBe(svg(0));
    expect((await download("Save page 2")).toString()).toBe(svg(1));
    const png=await download("Save spread as PNG");
    const pixels=await page.evaluate(async data=>{
      const img=new Image();img.src="data:image/png;base64,"+data;await img.decode();
      const canvas=document.createElement("canvas");canvas.width=img.width;canvas.height=img.height;
      const ctx=canvas.getContext("2d")!;ctx.drawImage(img,0,0);
      return [img.width,img.height,ctx.getImageData(5,5,1,1).data[0],ctx.getImageData(100,5,1,1).data[0]];
    },png.toString("base64"));
    expect(pixels).toEqual(mode==="LTR"?[160,120,255,0]:[160,120,0,255]);
    expect(state.chapter.isRead).toBe(false);
    await page.getByRole("region",{name:"Reading surface"}).press("End");
    await expect(screenPage(page,3)).toBeVisible();
    await button(page,"Page actions").click();
    await expect(page.getByRole("menuitem",{name:"Save spread as PNG"})).toHaveCount(0);
  });
}

test("a cancelled spread never downloads or advances the reader", async ({page})=>{
  const state=await turnFixture(page,{spread:"DOUBLE"});
  let release=()=>{};
  const gate=new Promise<void>(done=>{release=done;});
  await expect(screenPage(page,2)).toHaveCSS("opacity","1");
  await expect.poll(()=>state.chapter.lastPageRead).toBe(1);
  const before = state.writes.length;
  let downloads=0;
  page.on("download",()=>downloads++);
  await page.route("**/chapter/1/page/*",async route=>{await gate;await route.abort().catch(()=>{});});
  await button(page,"Page actions").click();
  await page.getByRole("menuitem",{name:"Save spread as PNG"}).click();
  const cancel=page.getByRole("menuitem",{name:/Cancel export/i});
  try {
    await expect(cancel).toBeFocused();
    await cancel.press("Enter");
    await expect(cancel).toHaveCount(0);
  } finally {release();}
  expect(downloads).toBe(0);
  expect(state.writes).toHaveLength(before);
  expect(state.chapter.lastPageRead).toBe(1);
});

test("one-handed guide matches taps with inverted horizontal zones",async({page})=>{
  await page.setViewportSize({width:360,height:740});
  await turnFixture(page,{reader:{showTapZones:true,tapLayout:"oneHand",invertTapZones:"horizontal",doubleTapZoom:false}});
  const next=page.locator(".yomi-tap-hints").getByText("Next page",{exact:true});
  const rect=(await next.boundingBox())!;
  expect(rect.x).toBeCloseTo(0);
  await page.mouse.click(rect.x+rect.width/2,rect.y+rect.height/2);
  await expect(screenPage(page,2)).toBeVisible();
});

test("a one-title tap layout survives reload without changing the global preference",async({page})=>{
  await turnFixture(page);
  await button(page,"Layout").click();
  await button(page,"Remember reader settings for this manga").click();
  const control=page.getByRole("combobox",{name:"Tap zones"});
  await control.click();
  await page.getByRole("option",{name:"L-shaped"}).click();
  await page.reload();
  await button(page,"Layout").click();
  await expect(control).toHaveAttribute("data-value","corner");
  await button(page,"Remember reader settings for this manga").click();
  await expect(control).toHaveAttribute("data-value","horizontal");
});

test("a horizontal swipe obeys the chapter boundary preference and excludes multi-touch",async({page,context})=>{
  await page.setViewportSize({width:420,height:780});
  await turnFixture(page,{count:2,reader:{swipePages:true,swipeAcrossChapters:false}});
  const session=await context.newCDPSession(page);
  async function swipe(x:number){
    await session.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x,y:400}]});
    for (const fraction of [.25,.5,.75,1]) await session.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:x-150*fraction,y:400}]});
    await session.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
  }
  const fingers = (x:number) => [{x,y:350,id:1},{x,y:450,id:2}];
  await session.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:fingers(350)});
  await session.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:fingers(180)});
  await session.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
  await expect(screenPage(page,1)).toBeVisible();
  // Allow the pinch guard to clear before the deliberate one-finger gesture.
  await page.waitForTimeout(650);
  await expect(screenPage(page,1)).toBeVisible();
  await swipe(350);
  await expect(screenPage(page,2)).toHaveCSS("opacity","1");
  await swipe(350);
  await expect(page).toHaveURL(/reader\/12$/);
  await expect(screenPage(page,2)).toBeVisible();
  await session.detach();
});

test("e-ink cadence counts actual turns and respects system reduced motion",async({page})=>{
  await page.emulateMedia({reducedMotion:"no-preference"});
  await turnFixture(page,{count:5,reader:{eInkFlash:true,flashEvery:2,darkFlash:true}});
  await page.evaluate(()=>{
    sessionStorage.setItem("flash","0");
    new MutationObserver(mutations=>{
      for(const mutation of mutations)for(const n of mutation.addedNodes){
        if(n instanceof HTMLElement && n.matches(".yomi-reader-eink-refresh")){
          sessionStorage.setItem("color",n.style.backgroundColor);
          sessionStorage.setItem("flash",String(Number(sessionStorage.getItem("flash"))+1));
        }
      }
    }).observe(document.body,{subtree:true,childList:true});
  });
  const flashes=()=>page.evaluate(()=>Number(sessionStorage.getItem("flash")));
  for(const n of [2,3,4,5]){
    if(n===4)await page.emulateMedia({reducedMotion:"reduce"});
    await page.getByRole("region",{name:"Reading surface"}).press("ArrowRight");
    await expect(screenPage(page,n)).toHaveCSS("opacity","1");
    expect(await flashes()).toBe(n===2?0:1);
  }
  expect(await page.evaluate(()=>sessionStorage.getItem("color"))).toBe("rgb(0, 0, 0)");
});

test("320px and short landscape reader controls fit the viewport",async({page},info)=>{
  await turnFixture(page);
  for(const [width,height] of [[320,670],[740,360]]){
    await page.setViewportSize({width,height});
    if(width===320) await button(page,"Reader controls").click();
    await button(page,"Scroll").click();
    const panel=page.locator('[data-panel="scroll"].yomi-reader-panel');
    await expect(panel).toBeVisible();
    const box=(await panel.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x+box.width).toBeLessThanOrEqual(width+1);
    expect(box.y).toBeGreaterThanOrEqual(0);
    await expect(button(page,"Start turns")).toBeInViewport();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({path:info.outputPath("controls-"+width+".png")});
    await page.keyboard.press("Escape");
  }
});

test("legacy unassigned commands stay empty while new reader shortcuts are available", async ({ page }) => {
  await turnFixture(page);
  await page.evaluate(() => {
    const key = "yomikura-settings";
    const saved = JSON.parse(localStorage.getItem(key)!);
    saved.state.customKeybinds = { nextPage: ["p"], cycleFit: [] };
    localStorage.setItem(key, JSON.stringify(saved));
  });
  await page.reload();
  await expect(screenPage(page, 1)).toHaveCSS("opacity", "1");
  await button(page, "Reader shortcuts").click();
  const binding = (name: string) => page.getByRole("dialog").locator("dt").filter({ hasText: name }).locator("..").locator("dd");
  await expect(binding("Previous page")).toHaveText("Unassigned");
  await expect(binding("Cycle fit mode")).toHaveText("Unassigned");
  await expect(binding("Start or pause automatic reading")).toHaveText("Unassigned");
  await expect(binding("Last page")).toHaveText("END");
  await page.keyboard.press("Escape");
  await page.getByRole("region", { name: "Reading surface" }).press("p");
  await expect(screenPage(page, 2)).toBeVisible();
});

test("CBZ chapter details include only the requested portable reading metadata", async ({ page }) => {
  const state = await turnFixture(page);
  await button(page, "Page actions").click();
  const event = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Export CBZ with chapter details", exact: true }).click();
  const file = await event;
  expect(file.suggestedFilename()).toBe("Ch. 1 - Reader experience fixture - Chapter 1.cbz");
  const zip = await readFile((await file.path())!);
  const xml = zip.toString().match(/<ComicInfo>[\s\S]*?<\/ComicInfo>/)?.[0];
  expect(zip.includes("ComicInfo.xml")).toBe(true);
  expect(xml?.replace(/\s+</g, "<")).toBe(
    "<ComicInfo><Title>Chapter 1</Title><Series>Reader experience fixture</Series><Number>1</Number><PageCount>3</PageCount></ComicInfo>"
  );
  expect(state.chapter).toMatchObject({ lastPageRead: 0, isRead: false });
});

test("tall strip keeps its extent with bounded mounted images", async ({ page }, info) => {
  await page.setViewportSize({width:1280,height:800});
  await fixture(page,{count:120,mode:"WEBTOON"});
  await page.route("**/chapter/1/page/*", route=>route.fulfill({
    contentType:"image/svg+xml",headers:{"access-control-allow-origin":"*"},
    body:'<svg xmlns="http://www.w3.org/2000/svg" width="600" height="14000"><rect width="600" height="14000" fill="blue"/></svg>',
  }));
  const started=Date.now();
  await page.goto("/reader/12");
  await expect(screenPage(page,1)).toHaveCSS("opacity","1",{timeout:12000});
  const first=Date.now()-started;
  const measured=page.locator('[data-reader-page="0"]').first();
  await expect.poll(async()=> (await measured.boundingBox())!.height).toBeGreaterThan(14000);
  const height=(await measured.boundingBox())!.height;
  await page.mouse.move(600,400);
  await page.mouse.wheel(0,height+400);
  await expect(screenPage(page,2)).toHaveCSS("opacity","1");
  await expect.poll(async()=> (await measured.boundingBox())!.height).toBeCloseTo(height,0);
  const mounted=await images(page).locator("img").count();
  expect(mounted).toBeLessThan(10);
  const session=await page.context().newCDPSession(page);
  const heap=await session.send("Runtime.getHeapUsage");
  console.log("Tall strip sample", first, height, mounted, heap.usedSize);
  await session.detach();
});

test("strip detection is opt-in and yields to a remembered paged mode",async({page})=>{
  await fixture(page,{tags:["Manhwa"],reader:{autoWebtoon:true}});
  await page.goto("/reader/12");
  await expect(page.locator("[data-reader-page]").first()).toBeVisible();
  await button(page,"Layout").click();
  await button(page,"Remember reader settings for this manga").click();
  await page.getByRole("combobox",{name:"Reading mode",exact:true}).click();
  await page.getByRole("option",{name:"Right to left",exact:true}).click();
  await expect(page.locator("[data-reader-page]")).toHaveCount(0);
  await page.reload();
  await expect(screenPage(page,1)).toHaveCSS("opacity","1");
  await expect(page.locator("[data-reader-page]")).toHaveCount(0);
});
test("strip width keeps the active tall page and zoom policy after reload",async({page})=>{
  await page.setViewportSize({width:1450,height:780});
  await turnFixture(page,{mode:"WEBTOON",count:7,reader:{disableStripZoomOut:false}});
  await button(page,"Layout").click();
  const control=page.getByRole("combobox",{name:"Strip width"});
  await control.click();
  await page.getByRole("option",{name:"1080 px"}).click();
  await expect(screenPage(page,1)).toHaveCSS("width","1080px");
  await page.reload();
  await expect(screenPage(page,1)).toHaveCSS("width","1080px");
  await page.getByRole("region",{name:"Reading surface"}).press("-");
  for(let i=0;i<9;i++)await page.keyboard.press("-");
  await expect(page.locator("[data-image-zoom]").first()).toHaveAttribute("data-image-zoom","0.20");
});
test("standalone landscape pages never skip their portrait neighbors",async({page})=>{
  await fixture(page,{spread:"DOUBLE",count:6,reader:{isolateWide:true}});
  await page.route("**/chapter/1/page/{1,2}",route=>route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"/>'}));
  await page.goto("/reader/12");
  const surface=page.getByRole("region",{name:"Reading surface"});
  await expect(screenPage(page,1)).toHaveCSS("opacity","1");
  await expect(images(page)).toHaveCount(1);
  for(const n of [2,3,4,6]){
    await surface.press("ArrowRight");
    await expect(screenPage(page,n)).toHaveCSS("opacity","1");
  }
  for(const n of [4,3,2,1]){
    await surface.press("ArrowLeft");
    await expect(screenPage(page,n)).toHaveCSS("opacity","1");
  }
});

test("a late standalone landscape partner cannot be skipped by Next",async({page})=>{
  const state=await fixture(page,{spread:"DOUBLE",count:3,reader:{isolateWide:true}});
  let resume!:()=>void;
  const wait=new Promise<void>(resolve=>{resume=resolve;});
  await page.route("**/chapter/1/page/1",async route=>{
    await wait;
    await route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"/>'});
  });
  try {
    await page.goto("/reader/12");
    await expect(screenPage(page,1)).toHaveCSS("opacity","1");
    await page.getByRole("region",{name:"Reading surface"}).press("ArrowRight");
    await expect(page.getByText("2 of 3 pages",{exact:true})).toBeVisible();
  } finally {resume();}
  await expect(screenPage(page,2)).toHaveCSS("opacity","1");
  await expect(images(page)).toHaveCount(1);
  expect(state.chapter.isRead).toBe(false);
  await expect(screenPage(page,3)).toHaveCount(0);
});

test("metered and slow connection changes constrain speculative page requests",async({page})=>{
  await fixture(page,{count:12});
  await page.addInitScript(()=>{
    const network=Object.assign(new EventTarget(),{type:"cellular",effectiveType:"4g",saveData:true});
    Object.defineProperty(navigator,"connection",{configurable:true,value:network});
  });
  const requested=new Set<number>();
  page.on("request",r=>{
    const match=r.url().match(/chapter\/1\/page\/(\d+)$/);
    if(match)requested.add(Number(match[1]));
  });
  await page.goto("/reader/12");
  await expect(screenPage(page,1)).toHaveCSS("opacity","1");
  expect([...requested]).toEqual([0]);
  const change=(type:string)=>page.evaluate(type=>{
    const connection=(navigator as Navigator & {connection:EventTarget}).connection;
    Object.assign(connection,{saveData:false,effectiveType:type});
    connection.dispatchEvent(new Event("change"));
  },type);
  await change("2g");
  await expect.poll(()=>requested.size).toBe(2);
  await change("4g");
  await expect.poll(()=>requested.size).toBe(4);
  expect([...requested].sort()).toEqual([0,1,2,3]);
});

test("AVIF art decodes in the reader and original export is byte exact",async({page})=>{
  // Solid 6 x 12 green test image.
  const bytes=Buffer.from("AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAETAAAALAAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAABgAAAAwAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAANG1kYXQSAAoIGAjttEBDQaEyHhTHh4ZlAgggnlAAAAC+s0J6iSMP+FYLdTCnrsd1QA==","base64");
  await fixture(page);
  await page.route("**/chapter/1/page/0",route=>route.fulfill({contentType:"image/avif",headers:{"access-control-allow-origin":"*"},body:bytes}));
  await page.goto("/reader/12");
  await expect(screenPage(page,1)).toHaveCSS("opacity","1");
  await expect(screenPage(page,1)).toHaveJSProperty("naturalHeight",12);
  await button(page,"Page actions").click();
  const event=page.waitForEvent("download");
  await page.getByRole("menuitem",{name:/Save page/i}).first().click();
  const file=await event;
  expect(file.suggestedFilename()).toMatch(/\.avif$/);
  expect(await readFile((await file.path())!)).toEqual(bytes);
});

test("flow can be enabled for just one book and restored to its original spread",async({page},info)=>{
  await page.setViewportSize({width:390,height:830});
  await turnFixture(page,{spread:"DOUBLE",count:9});
  await button(page,"Reader controls").click();
  await button(page,"Layout").click();
  const remember=button(page,"Remember reader settings for this manga");
  await remember.click();
  const toggle=page.getByRole("checkbox",{name:"Continuous horizontal scrolling"});
  await toggle.check();
  await page.keyboard.press("Escape");
  const strip=page.locator("[data-horizontal-strip]");
  await expect(strip).toBeVisible();
  await page.reload();
  await expect(strip).toBeVisible();
  await expect(strip.locator("img").first()).toHaveCSS("opacity","1");
  await page.screenshot({path:info.outputPath("strip-compact.png")});
  await button(page,"Reader controls").click();
  await button(page,"Layout").click();
  await remember.click();
  await expect(strip).toHaveCount(0);
  await expect(images(page)).toHaveCount(2);
});

test("swapped spreads align to the requested gutter without changing the saved cursor",async({page})=>{
  await page.setViewportSize({width:1250,height:600});
  const state=await turnFixture(page,{spread:"DOUBLE",count:4,reader:{gutter:24,swapPages:true}});
  await expect(screenPage(page,2)).toHaveCSS("opacity","1");
  const first=await screenPage(page,1).boundingBox(),second=await screenPage(page,2).boundingBox();
  expect(first!.x-second!.x-second!.width).toBeCloseTo(24,0);
  // Observe the debounced server acknowledgement before testing a presentation-only swap.
  await expect.poll(()=>state.chapter.lastPageRead).toBe(1);
  const writes = state.writes.length;
  await button(page,"Layout").click();
  const swap=page.getByRole("checkbox",{name:"Swap left and right pages"});
  await swap.uncheck();
  await expect.poll(async()=> (await screenPage(page,1).boundingBox())!.x).toBeLessThan(first!.x);
  await page.waitForTimeout(1200); // Include the sync debounce in the negative check.
  expect(state.writes).toHaveLength(writes);
  expect(state.chapter).toMatchObject({isRead:false,lastPageRead:1});
});
