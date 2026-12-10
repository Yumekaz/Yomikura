import { expect, test, type Page } from "@playwright/test";
import { mockSdk } from "../../src/api/graphql/mockSdk";
import { chapterConnection } from "./fixtures/chapterConnection";
import type { ReaderExperience } from "../../src/stores/readerExperience";
import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";
import { openReaderPagePreviews } from "../../scripts/fixtures/reader-controls.mjs";
const backend = "http://127.0.0.1:45679";
async function fixture(page: Page, options: { mode?: string; wide?: boolean; crop?: boolean; count?: number; reader?: Partial<ReaderExperience>; navigation?: "edge" | "wide" | "disabled" } = {}) {
  const count = options.count ?? 3;
  const chapter = { id: 12, name: "Chapter 1", chapterNumber: 1, sourceOrder: 1, mangaId: 10002, isRead: false, isBookmarked: false, lastPageRead: 0, pageCount: count, scanlator: "A" };
  const writes: { isRead?: boolean; lastPageRead?: number }[] = [];
  await page.addInitScript(({ backend, options }) => {
    if (!localStorage.getItem("yomikura-settings")) localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: { serverBaseUrl: backend, mockMode: false, readerMode: options.mode ?? "LTR", fitMode: "FIT_SCREEN", pageSpread: "SINGLE", connectionStatus: "connected", infiniteChapterReading: false, autoDownloadCount: 0, cropBorders: options.crop ?? false, readerNavigationMode: options.navigation ?? "edge", experience: { reader: { showReadingMode: false, ...options.reader } } } }));
  }, { backend, options });
  await page.route("**/api/graphql", async (route) => {
    const { query, variables = {}, operationName } = route.request().postDataJSON();
    const name = operationName || /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1] || "ConnectionTest";
    let data: unknown;
    if (name === "GetChapter") data = { chapter: { ...chapter, manga: { title: "Reader experience fixture" } } };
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
