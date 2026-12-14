import { goToReaderPage, openReaderPagePreviews } from "../../scripts/fixtures/reader-controls.mjs";
import { expect, test, type Page } from "@playwright/test";
import { mockSdk } from "../../src/api/graphql/mockSdk";
import { chapterConnection } from "./fixtures/chapterConnection";

const backend = "http://127.0.0.1:45677";
const title = "Reader continuity fixture";
const libraryMarker = "11111111-1111-4111-8111-111111111111";
const fullPage = (page: Page, chapter: number, index: number) => page.locator(`[data-reader-chapter="${chapter}"][data-reader-page="${index}"]`).getByRole("img", { name: `Page ${index + 1}`, exact: true });
const layout = (page: Page) => page.getByRole("button", { name: "Layout", exact: true });
const readingSurface = (page: Page) => page.getByRole("region", { name: "Reading surface", exact: true });
const pagedImage = (page: Page, number: number) =>
  page.locator('[id^="reader-page-"]').getByRole("img", { name: `Page ${number}`, exact: true });

async function chooseMode(page: Page, mode: string) {
  await page.getByRole("combobox", { name: "Reading mode", exact: true }).click();
  await page.getByRole("option", { name: mode, exact: true }).click();
}
const picture = (chapter: number, index: number, height: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="${height}"><rect width="600" height="${height}" fill="${chapter === 12 ? "#264653" : "#563d55"}"/><text x="35" y="100" font-size="30" fill="white">Chapter ${chapter} / Page ${index + 1}</text></svg>`;

async function fixture(page: Page, options: { flow?: "LTR" | "RTL"; pause?: boolean; saved?: number; single?: boolean; failNext?: boolean; nextGate?: Promise<void>; offline?: boolean; delayed?: boolean; cachedCount?: number; paged?: boolean; fitWidth?: boolean; chapterSource?: boolean; chapterCount?: number; tallPages?: boolean } = {}) {
  const records = new Map([
    [12, { name: "First chapter", number: 1, heights: options.single ? [400] : options.tallPages ? [400, 3200, 2400, 3000] : [400, 900, 700, 500], page: options.saved ?? 0, read: false, bookmarked: false }],
    [13, { name: "Second chapter", number: 2, heights: [500, 1000], page: 0, read: false, bookmarked: false }],
    [14, { name: "Third chapter", number: 3, heights: [650, 550, 800], page: 0, read: false, bookmarked: false }],
  ]);
  for (let number = 4; number <= (options.chapterCount ?? 3); number++) {
    records.set(number + 11, { name: `Chapter ${number}`, number, heights: [650, 550, 800], page: 0, read: false, bookmarked: false });
  }
  const writes: { id: number; patch: { lastPageRead: number; isRead: boolean; isBookmarked?: boolean } }[] = [];
  const lastReadAt = new Map<number, number>();
  const pageFetches: number[] = [];
  const metadataFetches: number[] = [];
  let allowNext = !options.failNext;
  let online = !options.offline;
  await page.addInitScript(({ backend, paged, fitWidth, libraryMarker, flow, pause }) => { localStorage.setItem("yomikura-library-sessions-v1", JSON.stringify({ [backend]: { marker: libraryMarker } })); if (!localStorage.getItem("yomikura-settings")) localStorage.setItem("yomikura-settings", JSON.stringify({ state: {
    serverBaseUrl: backend, mockMode: false, connectionStatus: "connected", readerMode: flow ?? (paged ? "LTR" : "WEBTOON"), experience: {reader:{continuous:!!flow,pauseBetweenChapters:pause}}, fitMode: fitWidth ? "FIT_WIDTH" : "FIT_SCREEN", autoDownloadCount: 0,
    autoDeleteReadChapters: false, infiniteChapterReading: true, pageTransition: "none",
  }, version: 0 })); }, { backend, flow:options.flow, pause:options.pause, paged: options.paged ?? false, fitWidth: options.fitWidth ?? false, libraryMarker });
  await page.route("**/api/graphql", async (route) => {
    if (new URL(route.request().url()).origin !== backend || !online) return route.abort("connectionrefused");
    const { query, variables = {}, operationName } = route.request().postDataJSON();
    const name = operationName || /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1] || "ConnectionTest";
    const id = variables.id ?? variables.input?.chapterId ?? variables.input?.id;
    const record = records.get(id);
    let data: unknown;
    if (name === "YomikuraLibraryIdentity") {
      data = { metas: { nodes: [{ key: "yomikura.library.identity.v1", value: libraryMarker }] } };
    } else if (name === "GetChapter") {
      metadataFetches.push(id);
      if (id === 13 && metadataFetches.filter((item) => item === 13).length === 1) await options.nextGate;
      if (id === 13 && !allowNext) return route.fulfill({ status: 503, json: { errors: [{ message: "Fixture next chapter is temporarily unavailable" }] } });
      if (!record) throw new Error(`Unknown continuity fixture chapter ${id}`);
      data = { chapter: { id, name: record.name, chapterNumber: record.number, mangaId: 42, sourceOrder: record.number, pageCount: record.heights.length, isRead: record.read, lastPageRead: record.page,
        isBookmarked: record.bookmarked, lastReadAt: lastReadAt.get(id), realUrl: options.chapterSource ? "https://reader-origin.example/chapter/" + id : null,
        manga: { title, chapters: { edges: [...records].map(([id, value]) => ({ node: { id, chapterNumber: value.number } })) } } } };
    } else if (name === "GetReadingChapters") {
      const offset = Number(variables.after ?? 0);
      const size = variables.first ?? 200;
      const nodes = [...records].slice(offset, offset + size).map(([id, record]) =>
        ({ id, chapterNumber: record.number, name: record.name, isRead: record.read }));
      const end = offset + nodes.length;
      data = { chapters: {
        ...chapterConnection(42, nodes).chapters,
        totalCount: records.size,
        pageInfo: { hasNextPage: end < records.size, endCursor: String(end) },
      } };
    } else if (name === "FetchChapterPages") {
      pageFetches.push(id);
      data = { fetchChapterPages: { pages: record!.heights.map((_height, index) => `${backend}/api/v1/manga/42/chapter/${record!.number}/page/${index}`) } };
    } else if (name === "UpdateChapterProgress") {
      writes.push(variables.input);
      Object.assign(record!, { read: variables.input.patch.isRead ?? record!.read, page: variables.input.patch.lastPageRead ?? record!.page, bookmarked: variables.input.patch.isBookmarked ?? record!.bookmarked });
      if (options.tallPages) lastReadAt.set(id, Date.now());
      data = { updateChapter: { chapter: { id, isRead: record!.read, lastPageRead: record!.page, isBookmarked: record!.bookmarked, lastReadAt: lastReadAt.get(id) } } };
    } else {
      const method = (mockSdk as unknown as Record<string, (variables: unknown) => Promise<unknown>>)[name];
      if (!method) throw new Error(`Unhandled continuity fixture operation ${name}`);
      data = await method(variables);
    }
    await route.fulfill({ json: { data } });
  });
  await page.route(`${backend}/api/v1/manga/42/chapter/*/page/*`, async (route) => {
    if (!online) return route.abort("connectionrefused");
    const match = /chapter\/(\d+)\/page\/(\d+)/.exec(route.request().url())!;
    const record = [...records].find(([, value]) => value.number === Number(match[1]))!;
    const index = Number(match[2]);
    if (options.delayed && record[0] === 12 && index === 1) await new Promise((resolve) => setTimeout(resolve, 850));
    await route.fulfill({ contentType: "image/svg+xml", body: picture(record[0], index, record[1].heights[index]) });
  });
  if (options.offline || options.cachedCount !== undefined) {
    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "Appearance and theme", exact: true })).toBeVisible();
    await page.evaluate(async ({ backend, title, chapters, libraryMarker }) => {
      const cache = await caches.open("yomikura-page-cache");
      const open = indexedDB.open("yomikura-offline", 4);
      open.onupgradeneeded = () => {
        const db = open.result;
        const cached = db.createObjectStore("chapters", { keyPath: "cacheKey" });
        cached.createIndex("serverBaseUrl", "serverBaseUrl"); cached.createIndex("id", "id"); cached.createIndex("mangaId", "mangaId");
        const history = db.createObjectStore("reading-history", { keyPath: "historyKey" });
        history.createIndex("serverBaseUrl", "serverBaseUrl"); history.createIndex("readAt", "readAt"); history.createIndex("mangaId", "mangaId");
        const jobs = db.createObjectStore("download-jobs", { keyPath: "jobKey" });
        jobs.createIndex("serverBaseUrl", "serverBaseUrl"); jobs.createIndex("updatedAt", "updatedAt");
      };
      const db = await new Promise<IDBDatabase>((resolve) => { open.onsuccess = () => resolve(open.result); });
      try {
        for (const chapter of chapters) {
          for (let i = 0; i < chapter.pages.length; i += 1) await cache.put(chapter.pages[i], new Response(chapter.images[i], { headers: { "content-type": "image/svg+xml" } }));
          await new Promise<void>((resolve, reject) => {
            const tx = db.transaction("chapters", "readwrite"); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
            tx.objectStore("chapters").put({ cacheKey: `${backend}::${chapter.id}`, libraryId: libraryMarker, serverBaseUrl: backend, id: chapter.id, name: chapter.name, chapterNumber: chapter.number, mangaId: 42, mangaTitle: title, sourceOrder: chapter.number, pages: chapter.pages, cachedUrls: chapter.pages, pageCount: chapter.pages.length, cachedAt: Date.now(), totalSizeBytes: 1, lastPageRead: chapter.page, isRead: false });
          });
        }
      } finally { db.close(); }
    }, { backend, title, libraryMarker, chapters: [...records].slice(0, options.cachedCount ?? 2).map(([id, value]) => ({ id, ...value,
      pages: value.heights.map((_height, index) => `${backend}/api/v1/manga/42/chapter/${value.number}/page/${index}`), images: value.heights.map((height, index) => picture(id, index, height)),
    })) });
  }
  await page.goto("/reader/12");
  await expect(page.locator(".yomi-reader-top").getByText("First chapter", { exact: true })).toBeVisible({ timeout: 15_000 });
  return {
    records, writes, pageFetches, metadataFetches,
    allowNext: () => { allowNext = true; },
    setOnline: (value: boolean) => { online = value; },
    setRemotePage: (id: number, index: number) => {
      records.get(id)!.page = index;
      lastReadAt.set(id, Math.max(Date.now(), (lastReadAt.get(id) ?? 0) + 1000));
    },
  };
}

test("cold webtoon restore and thumbnail jumps position real images with delayed, differing heights", async ({ page }, info) => {
  const data = await fixture(page, { saved: 2, delayed: true });
  await expect(fullPage(page, 12, 2)).toHaveCSS("opacity", "1");
  await expect.poll(() => fullPage(page, 12, 2).evaluate((image) => Math.round(image.getBoundingClientRect().top))).toBeGreaterThanOrEqual(70);
  await expect.poll(() => fullPage(page, 12, 2).evaluate((image) => Math.round(image.getBoundingClientRect().top))).toBeLessThan(180);
  await expect(page.getByText("3 of 4 pages", { exact: true })).toBeVisible();
  for (const index of [0, 2, 3]) {
    await goToReaderPage(page, index + 1);
    await expect(fullPage(page, 12, index)).toHaveCSS("opacity", "1");
    await expect(fullPage(page, 12, index)).toBeInViewport({ ratio: 0.2 });
    await expect(page.getByText(`${index + 1} of 4 pages`, { exact: true })).toBeVisible();
  }
  await expect.poll(() => data.records.get(12)!.page).toBe(3);
  await page.setViewportSize({ width: 800, height: 800 });
  await expect(fullPage(page, 12, 3)).toBeInViewport({ ratio: 0.2 });
  await expect(page.getByText("4 of 4 pages", { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath("webtoon-restored-and-resized.png") });
});

test("offscreen pages retain their measured height through cached remounts", async ({ page }) => {
  await fixture(page, { saved: 2 });
  const wrapper = page.locator('[data-reader-chapter="12"][data-reader-page="2"]');
  await expect(fullPage(page, 12, 2)).toHaveCSS("opacity", "1");
  const height = (await wrapper.boundingBox())!.height;
  await goToReaderPage(page, 4);
  await expect(fullPage(page, 13, 0)).toHaveCSS("opacity", "1");
  await page.mouse.move(640, 400); await page.mouse.wheel(0, 2400);
  await expect(wrapper.locator("img")).toHaveCount(0);
  expect(Math.abs((await wrapper.boundingBox())!.height - height)).toBeLessThan(2);
  await wrapper.scrollIntoViewIfNeeded(); await expect(fullPage(page, 12, 2)).toHaveCSS("opacity", "1");
  expect(Math.abs((await wrapper.boundingBox())!.height - height)).toBeLessThan(2);
  await expect(page.getByText("3 of 4 pages", { exact: true })).toBeVisible();
});

test("crossing an appended chapter updates controls, survives acknowledgement and reloads the active chapter", async ({ page }) => {
  const data = await fixture(page);
  await goToReaderPage(page, 4);
  await expect(fullPage(page, 13, 0)).toHaveCSS("opacity", "1");
  await page.mouse.wheel(0, 1400);
  await fullPage(page, 13, 0).scrollIntoViewIfNeeded();
  await expect(page.getByText("Second chapter", { exact: true }).first()).toBeVisible();
  await expect(page).toHaveURL(/\/reader\/13$/);
  await expect(page.getByText("1 of 2 pages", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Prev", exact: true })).toHaveAttribute("href", "/reader/12");
  await expect(page.getByRole("link", { name: "Next", exact: true })).toHaveAttribute("href", "/reader/14");
  await openReaderPagePreviews(page);
  await expect(page.getByRole("button", { name: /^Go to page \d+$/ })).toHaveCount(2);
  await expect.poll(() => data.writes.some((write) => write.id === 13)).toBe(true);
  expect(data.pageFetches.filter((id) => id === 12)).toHaveLength(1);
  await expect(page.locator('[data-reader-chapter="12"]')).toHaveCount(4);
  await expect(page.locator('[data-reader-chapter="13"]')).toHaveCount(2);
  await page.reload();
  await expect(page.getByText("Second chapter", { exact: true }).first()).toBeVisible();
  await expect(fullPage(page, 13, 0)).toHaveCSS("opacity", "1");
});

test("paged mode and thumbnails use the active appended chapter", async ({ page }) => {
  const data = await fixture(page);
  await goToReaderPage(page, 4);
  await expect(fullPage(page, 13, 0)).toHaveCSS("opacity", "1");
  await page.mouse.wheel(0, 1400); await fullPage(page, 13, 0).scrollIntoViewIfNeeded();
  await expect(page).toHaveURL(/\/reader\/13$/);
  await layout(page).click();
  await chooseMode(page, "Left to right");
  await layout(page).click();
  const first = page.locator('[id^="reader-page-"]').getByRole("img", { name: "Page 1", exact: true });
  await expect(first).toHaveAttribute("src", /chapter\/2\/page\/0/);
  const readingSurface = page.getByRole("region", { name: "Reading surface", exact: true });
  for (let step = 0; step < 8 && !await readingSurface.evaluate((element) => document.activeElement === element); step += 1) await page.keyboard.press("Tab");
  await expect(readingSurface).toBeFocused();
  await page.keyboard.press("ArrowRight");
  const next = page.locator('[id^="reader-page-"]').getByRole("img", { name: "Page 2", exact: true });
  await expect(next).toHaveCSS("opacity", "1");
  await expect(next).toHaveAttribute("src", /chapter\/2\/page\/1/);
  await expect.poll(() => data.records.get(13)!.page).toBe(1);
});

test("chapter actions follow the active strip chapter in a compact reader", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const data = await fixture(page, { chapterSource: true });
  const bookmark = page.getByRole("button", { name: "Bookmark chapter", exact: true });
  const source = page.getByRole("link", { name: "Open source chapter", exact: true });
  await expect(source).toHaveAttribute("href", "https://reader-origin.example/chapter/12");
  await goToReaderPage(page, 4);
  await expect(fullPage(page, 13, 0)).toHaveCSS("opacity", "1");
  await page.mouse.move(180, 400);
  await page.mouse.wheel(0, 800);
  await fullPage(page, 13, 0).scrollIntoViewIfNeeded();
  await expect(page).toHaveURL(/\/reader\/13$/);
  await expect(source).toHaveAttribute("href", "https://reader-origin.example/chapter/13");
  await expect(source).toBeInViewport({ ratio: 1 });
  await bookmark.focus();
  await page.keyboard.press("Enter");
  await expect(bookmark).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => data.records.get(13)!.bookmarked).toBe(true);
  expect(data.records.get(12)!.bookmarked).toBe(false);
  expect(data.writes.filter(({ patch }) => patch.isBookmarked !== undefined).map(({ id }) => id)).toEqual([13]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test("Original Size and Smart Fit keep the selected page through resize and spreads", async ({ page }) => {
  const data = await fixture(page, { saved: 1, paged: true });
  const artwork = pagedImage(page, 2);
  await expect(artwork).toHaveCSS("opacity", "1");
  await layout(page).click();
  const fit = page.getByRole("group", { name: "Page Scaling", exact: true });
  await fit.getByRole("button", { name: "Original Size", exact: true }).click();
  await expect(artwork).toHaveCSS("width", "600px");
  await expect(artwork).toHaveCSS("height", "900px");
  await fit.getByRole("button", { name: "Smart Fit", exact: true }).click();
  await expect(artwork).toHaveCSS("width", "896px");
  await page.setViewportSize({ width: 640, height: 760 });
  await expect.poll(() => artwork.evaluate((image) => parseFloat(image.style.width))).toBeLessThan(660);
  await page.getByRole("group", { name: "Page Spread" }).getByRole("button", { name: "Double", exact: true }).click();
  await expect(artwork).toHaveCSS("opacity", "1");
  await page.getByRole("group", { name: "Page Spread" }).getByRole("button", { name: "Single", exact: true }).click();
  await expect(page.getByText("2 of 4 pages", { exact: true })).toBeVisible();
  await expect(artwork).toHaveCSS("opacity", "1");
  expect(data.records.get(12)).toMatchObject({ page: 1, read: false });
});

test("changing spread and switching to the strip keeps the selected page and leaves the chapter unread", async ({ page }) => {
  const data = await fixture(page, { saved: 2, paged: true });
  await expect(pagedImage(page, 3)).toHaveCSS("opacity", "1");
  await layout(page).click();
  await page.getByRole("button", { name: "Double", exact: true }).click();
  await expect(pagedImage(page, 4)).toHaveCSS("opacity", "1");
  await expect(page.getByText("3 of 4 pages", { exact: true })).toBeVisible();
  // Give a layout-only progress write time to reach the backend.
  await page.waitForTimeout(1150);
  expect(data.records.get(12)).toMatchObject({ page: 2, read: false });
  await page.setViewportSize({ width: 760, height: 900 });
  await expect(pagedImage(page, 3)).toBeInViewport({ ratio: 0.5 });
  await expect(pagedImage(page, 4)).toBeInViewport({ ratio: 0.5 });
  await page.getByRole("button", { name: "Spread", exact: true }).click();
  await expect(pagedImage(page, 2)).toHaveCSS("opacity", "1");
  await expect(page.getByText("3 of 4 pages", { exact: true })).toBeVisible();
  await chooseMode(page, "Long strip");
  await layout(page).click();
  await expect(fullPage(page, 12, 2)).toBeInViewport({ ratio: 0.2 });
  await expect(page.getByText("3 of 4 pages", { exact: true })).toBeVisible();
  await layout(page).click();
  await chooseMode(page, "Right to left");
  await layout(page).click();
  await expect(pagedImage(page, 3)).toBeInViewport({ ratio: 0.5 });
  await expect(page.getByText("3 of 4 pages", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText("3 of 4 pages", { exact: true })).toBeVisible();
  expect(data.writes.every(({ id, patch }) => id !== 12 || !patch.isRead && patch.lastPageRead === 2)).toBe(true);
  await goToReaderPage(page, 4);
  await expect(pagedImage(page, 4)).toHaveCSS("opacity", "1");
  await expect.poll(() => data.records.get(12)!.read).toBe(true);
});

test("Fit Width starts tall pages at the top and resets the scroll offset when turning", async ({ page }) => {
  await fixture(page, { saved: 1, paged: true, fitWidth: true });
  const surface = readingSurface(page);
  await expect(pagedImage(page, 2)).toHaveCSS("opacity", "1");
  await expect.poll(() => surface.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeGreaterThan(250);
  await expect.poll(() => pagedImage(page, 2).evaluate((node) => node.getBoundingClientRect().top)).toBeGreaterThan(55);
  await surface.evaluate((node) => { node.scrollTop = 420; });
  await expect.poll(() => surface.evaluate((node) => node.scrollTop)).toBeGreaterThan(250);
  await goToReaderPage(page, 3);
  await expect(pagedImage(page, 3)).toHaveCSS("opacity", "1");
  await expect.poll(() => surface.evaluate((node) => node.scrollTop)).toBe(0);
  await layout(page).click();
  await chooseMode(page, "Vertical pages");
  await layout(page).click();
  await goToReaderPage(page, 2);
  await expect(pagedImage(page, 2)).toHaveCSS("opacity", "1");
  await surface.press("ArrowDown");
  await expect.poll(() => surface.evaluate((node) => node.scrollTop)).toBeGreaterThan(250);
  await expect(page.getByText("2 of 4 pages", { exact: true })).toBeVisible();
  await surface.evaluate((node) => { node.scrollTop = node.scrollHeight; });
  await surface.press("ArrowDown");
  await expect(pagedImage(page, 3)).toHaveCSS("opacity", "1");
  await expect.poll(() => surface.evaluate((node) => node.scrollTop)).toBe(0);
  await surface.press("ArrowUp");
  await expect(pagedImage(page, 2)).toHaveCSS("opacity", "1");
  await expect.poll(() => surface.evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop)).toBeLessThan(3);
});

test("vertical pages turn with arrow keys, one wheel gesture and the matching touch zones", async ({ page }, info) => {
  await fixture(page, { saved: 1, paged: true });
  await page.setViewportSize({ width: 420, height: 820 });
  await page.getByRole("button", { name: "Reader controls", exact: true }).click();
  await layout(page).click();
  await chooseMode(page, "Vertical pages");
  await expect(page.getByRole("combobox", { name: "Reading mode", exact: true })).toHaveAttribute("data-value", "VERTICAL");
  await page.screenshot({ path: info.outputPath("compact-vertical-layout.png") });
  await layout(page).click();
  const surface = readingSurface(page);
  await surface.press("ArrowUp");
  await expect(pagedImage(page, 1)).toHaveCSS("opacity", "1");
  await surface.press("ArrowDown");
  await expect(pagedImage(page, 2)).toHaveCSS("opacity", "1");
  await surface.evaluate((element) => {
    for (let step = 0; step < 4; step++) element.dispatchEvent(new WheelEvent("wheel", { deltaY: 70, bubbles: true, cancelable: true }));
  });
  await expect(pagedImage(page, 3)).toHaveCSS("opacity", "1");
  await expect(page.getByText("3 of 4 pages", { exact: true })).toBeVisible();
  await page.mouse.click(210, 600); // Lower tap zone, above the floating controls.
  await expect(pagedImage(page, 4)).toHaveCSS("opacity", "1");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(420);
});

test.describe("vertical page touch input", () => {
  test.use({ viewport: { width: 420, height: 820 }, hasTouch: true });

  test("one vertical swipe turns one page while a horizontal swipe leaves it in place", async ({ page, context }) => {
    await fixture(page, { paged: true });
    await page.getByRole("button", { name: "Reader controls", exact: true }).click();
    await layout(page).click();
    await chooseMode(page, "Vertical pages");
    await layout(page).click();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 180, y: 420 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 260, y: 420 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(page.getByText("1 of 4 pages", { exact: true })).toBeVisible();
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 200, y: 450 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 200, y: 300 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(pagedImage(page, 2)).toHaveCSS("opacity", "1");
    await expect(page.getByText("2 of 4 pages", { exact: true })).toBeVisible();
  });
});

test("long-strip spacing keeps the visible page and can be remembered for one title", async ({ page }, info) => {
  const data = await fixture(page, { saved: 2, delayed: true });
  const wrapper = page.locator('[data-reader-chapter="12"][data-reader-page="2"]');
  const gap = () => wrapper.evaluate((node) => Math.round(node.getBoundingClientRect().top - node.previousElementSibling!.getBoundingClientRect().bottom));
  const spacing = page.getByRole("slider", { name: "Gap between long-strip pages" });
  await expect(fullPage(page, 12, 2)).toHaveCSS("opacity", "1");
  await expect.poll(gap).toBe(0);
  await layout(page).click();
  const track = (await spacing.boundingBox())!;
  const trackY = track.y + track.height / 2;
  await page.mouse.move(track.x + 10, trackY);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width / 2, trackY, { steps: 5 });
  await expect(page.locator(".yomi-gap-value")).toHaveText("24");
  await expect(page.locator(".yomi-gap-value")).toHaveCSS("opacity", "1");
  await page.mouse.up();
  await spacing.press("ArrowLeft");
  await expect(spacing).toHaveValue("23");
  await spacing.press("ArrowRight");
  await expect(spacing).toHaveValue("24");
  await expect(page.locator(".yomi-gap-value")).toHaveText("24");
  await expect(page.locator(".yomi-gap-value")).toHaveCSS("opacity", "1");
  await expect(spacing).toHaveAttribute("aria-valuetext", "24 pixels");
  await expect.poll(gap).toBe(24);
  await layout(page).click();
  await expect(page.getByText("3 of 4 pages", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 760, height: 900 });
  await expect(fullPage(page, 12, 2)).toBeInViewport({ ratio: 0.2 });
  await expect(page.getByText("3 of 4 pages", { exact: true })).toBeVisible();
  await layout(page).click();
  const remember = page.getByRole("button", { name: "Remember reader settings for this manga" });
  await remember.click();
  await spacing.fill("36");
  await expect.poll(gap).toBe(36);
  await expect(readingSurface(page)).toHaveAttribute("aria-busy", "false");
  await expect(page.getByText("3 of 4 pages", { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath("long-strip-spacing.png") });
  await page.reload();
  await expect(page.getByText("3 of 4 pages", { exact: true })).toBeVisible();
  await layout(page).click();
  await expect(spacing).toHaveValue("36");
  await remember.click();
  await expect(spacing).toHaveValue("24");
  await expect.poll(gap).toBe(24);
  expect(data.writes.every(({ id, patch }) => id !== 12 || patch.lastPageRead === 2 && !patch.isRead)).toBe(true);
});

test("an append failure remains retryable without collapsing the current chapter", async ({ page }) => {
  const data = await fixture(page, { single: true, failNext: true });
  await expect(page.getByRole("button", { name: "Retry next chapter", exact: true })).toBeVisible();
  expect(data.metadataFetches.filter((id) => id === 13)).toHaveLength(1);
  data.allowNext();
  await page.getByRole("button", { name: "Retry next chapter", exact: true }).click();
  await expect(page.locator('[data-reader-chapter="13"]')).toHaveCount(2);
  await expect(page.locator('[data-reader-chapter="12"]')).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Retry next chapter", exact: true })).toHaveCount(0);
});

test("offline continuation resolves appended chapters from the device cache", async ({ page }) => {
  await fixture(page, { saved: 3, offline: true });
  await expect(fullPage(page, 12, 3)).toHaveCSS("opacity", "1", { timeout: 15_000 });
  await expect(fullPage(page, 13, 0)).toHaveCSS("opacity", "1");
  await page.mouse.wheel(0, 1400); await fullPage(page, 13, 0).scrollIntoViewIfNeeded();
  await expect(page).toHaveURL(/\/reader\/13$/);
  await expect(page.getByText("1 of 2 pages", { exact: true })).toBeVisible();
  await expect(fullPage(page, 13, 0)).toHaveAttribute("src", /^blob:/);
});

test("floating tools and a chapter search keep the reading position until a chapter is opened", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await fixture(page, { saved: 1, chapterCount: 600 });
  await expect(fullPage(page, 12, 1)).toHaveCSS("opacity", "1");
  await expect(readingSurface(page)).toHaveAttribute("aria-busy", "false");
  await expect(page.getByText("2 of 4 pages", { exact: true })).toBeVisible();
  const position = () => fullPage(page, 12, 1).evaluate((image) => ({ top: image.getBoundingClientRect().top, scroll: window.scrollY }));
  const before = await position();
  const seek = page.locator(".folio-slider input");
  await seek.hover({position:{x:8,y:14}});
  await expect(page.locator(".folio-peek")).toContainText("Page 1");
  await expect(seek).toHaveValue("1");
  expect(await position()).toEqual(before);
  const chapters = page.getByRole("button", { name: "Chapters", exact: true });
  const picker = page.getByRole("region", { name: "Chapters", exact: true });
  await chapters.click();
  await expect(picker.getByRole("button", { name: /^First chapter/ })).toHaveAttribute("aria-current", "true");
  await picker.getByRole("searchbox", { name: "Search chapters" }).fill("600");
  await expect(picker.getByRole("link")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(chapters).toBeFocused();
  await page.mouse.click(635, 390);
  await expect(chapters).toBeHidden();
  expect(await position()).toEqual(before);
  await page.mouse.click(595, 390);
  await expect(chapters).toBeVisible();
  expect(await position()).toEqual(before);
  await chapters.click();
  await picker.getByRole("searchbox", { name: "Search chapters" }).fill("600");
  await picker.getByRole("link", { name: "Chapter 600", exact: true }).click();
  await expect(page).toHaveURL(/\/reader\/611$/);
  await expect(fullPage(page, 611, 0)).toHaveCSS("opacity", "1");
});

test("reconnecting restores uncached chapter continuation without resetting the active page", async ({ page }) => {
  const data = await fixture(page, { offline: true, cachedCount: 1 });
  await expect(fullPage(page, 12, 0)).toHaveCSS("opacity", "1");
  await expect(page.getByText("Offline continuation uses saved chapters only.", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Next", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Chapters", exact: true }).click();
  const picker = page.getByRole("region", { name: "Chapters", exact: true });
  await expect(picker.getByRole("button", { name: /^First chapter/ })).toBeVisible();
  await expect(picker.getByRole("link")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await goToReaderPage(page, 2);
  await expect(page.getByText("2 of 4 pages", { exact: true })).toBeVisible();

  data.setOnline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByText("Offline continuation uses saved chapters only.", { exact: true })).toHaveCount(0);
  await expect(page.getByText("2 of 4 pages", { exact: true })).toBeVisible();
  await expect(fullPage(page, 12, 1)).toBeInViewport({ ratio: 0.2 });
  await expect(page.getByRole("link", { name: "Next", exact: true })).toHaveAttribute("href", "/reader/13");
  await page.getByRole("link", { name: "Next", exact: true }).click();
  await expect(page).toHaveURL(/\/reader\/13$/);
  await expect(fullPage(page, 13, 0)).toHaveCSS("opacity", "1");
  expect(data.pageFetches).toContain(13);
});

test("moving backward after completion stays read when synchronization becomes unavailable", async ({ page }) => {
  // Earlier images can unmount beyond the preload margin. Keep this chapter
  // downloaded so moving backward remains readable after the server goes away.
  const data = await fixture(page, { saved: 3, cachedCount: 1 });
  await expect(fullPage(page, 12, 3)).toHaveCSS("opacity", "1");
  await expect(page.getByRole("region", { name: "Reading surface", exact: true })).toHaveAttribute("aria-busy", "false");
  // A restored position at the top of the last image is not its completion.
  expect(data.records.get(12)!.read).toBe(false);
  // Read past the actual footer, rather than treating obscured pixels as read.
  const distance = await fullPage(page, 12, 3).evaluate((image) => Math.max(0, image.getBoundingClientRect().bottom - document.querySelector(".yomi-reader-bottom")!.getBoundingClientRect().top + 24));
  await page.mouse.move(640, 400); await page.mouse.wheel(0, distance);
  await expect.poll(() => data.records.get(12)!.read).toBe(true);
  await expect(page.getByRole("status", { name: "Progress synchronization" })).toHaveCount(0);
  data.setOnline(false);
  await goToReaderPage(page, 2);
  await expect(fullPage(page, 12, 1)).toBeInViewport({ ratio: 0.2 });
  await expect(fullPage(page, 12, 1)).toHaveAttribute("src", /^blob:/);
  await expect(fullPage(page, 12, 1)).toHaveCSS("opacity", "1");
  await expect.poll(async () => page.evaluate(async () => {
    const open = indexedDB.open("yomikura-progress");
    const db = await new Promise<IDBDatabase>((resolve) => { open.onsuccess = () => resolve(open.result); });
    try {
      return await new Promise((resolve) => { const read = db.transaction("heads", "readonly").objectStore("heads").getAll(); read.onsuccess = () => resolve(read.result.find((head) => head.chapter.chapterId === 12)?.patch); });
    } finally { db.close(); }
  })).toEqual({ isRead: true, lastPageRead: 1 });
});

test("auto-scroll crosses chapters and pauses on manual scrolling", async ({ page }) => {
  const data = await fixture(page, { single: true });
  await expect(fullPage(page, 12, 0)).toHaveCSS("opacity", "1");
  await page.getByRole("button", { name: "Scroll", exact: true }).click();
  await page.getByRole("slider").fill("10");
  await page.getByRole("button", { name: "Start Scroll", exact: true }).click();
  await expect(page).toHaveURL(/\/reader\/13$/);
  await expect(page.getByText("Second chapter", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Pause Scroll", exact: true })).toBeVisible();
  await expect.poll(() => data.writes.some((write) => write.id === 13)).toBe(true);
  await page.mouse.wheel(0, -120);
  await expect(page.getByRole("button", { name: "Start Scroll", exact: true })).toBeVisible();
});

test("auto-scroll pauses on a failed append and resumes the same chapter after retry", async ({ page }) => {
  let finish!: () => void;
  const nextGate = new Promise<void>((resolve) => { finish = resolve; });
  try {
    const data = await fixture(page, { single: true, failNext: true, nextGate });
    await expect(fullPage(page, 12, 0)).toHaveCSS("opacity", "1");
    await page.getByRole("button", { name: "Scroll", exact: true }).click();
    await page.getByRole("slider", { name: "Scrolling speed" }).fill("10");
    await page.getByRole("button", { name: "Start Scroll", exact: true }).click();
    await expect(page.getByRole("button", { name: "Pause Scroll", exact: true })).toBeVisible();
    await expect.poll(() => data.metadataFetches.includes(13)).toBe(true);
    finish();
    const retry = page.getByRole("button", { name: "Retry next chapter", exact: true });
    await expect(retry).toBeVisible();
    await expect(page.getByRole("button", { name: "Start Scroll", exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/reader\/12$/);
    expect(data.writes.every(({ id }) => id !== 13)).toBe(true);
    data.allowNext();
    await retry.click();
    await expect(fullPage(page, 13, 0)).toHaveCSS("opacity", "1");
    await expect(page).toHaveURL(/\/reader\/12$/);
    await expect(page.getByRole("button", { name: "Start Scroll", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Start Scroll", exact: true }).click();
    await expect(page).toHaveURL(/\/reader\/13$/);
  } finally { finish(); }
});

// Confirm the visible page reaches the backend before leaving. This separates
// reader restoration from a server crash before a write was acknowledged.
test("a saved middle page survives leaving, reopening and a cold reader reload", async ({ page }) => {
  const data = await fixture(page, { delayed: true });
  await goToReaderPage(page, 3);
  await expect(page.getByText("3 of 4 pages", { exact: true })).toBeVisible();
  await expect.poll(() => data.records.get(12)!.page).toBe(2);
  await page.getByRole("link", { name: "Back to manga details", exact: true }).click();
  await expect(page).toHaveURL(/\/manga\/42$/);
  await page.goto("/reader/12");
  await expect(page.getByText("3 of 4 pages", { exact: true })).toBeVisible();
  await expect(fullPage(page, 12, 2)).toHaveCSS("opacity", "1");
  await page.reload();
  await expect(page.getByText("3 of 4 pages", { exact: true })).toBeVisible();
  await expect(fullPage(page, 12, 2)).toBeInViewport({ ratio: 0.2 });
  // Deliberate backward reading still changes the saved position.
  await goToReaderPage(page, 2);
  await expect(page.getByText("2 of 4 pages", { exact: true })).toBeVisible();
  await expect.poll(() => data.records.get(12)!.page).toBe(1);
  await page.reload();
  await expect(page.getByText("2 of 4 pages", { exact: true })).toBeVisible();
});

const stripOffset = (page: Page, index = 1) => fullPage(page, 12, index).evaluate((image) => {
  const { top, height } = image.getBoundingClientRect();
  return -top / height;
});

async function waitForStripPage(page: Page, index = 1) {
  await expect(page.getByText(`${index + 1} of 4 pages`, { exact: true })).toBeVisible();
  await expect(fullPage(page, 12, index)).toHaveCSS("opacity", "1");
  await expect(readingSurface(page)).toHaveAttribute("aria-busy", "false");
}

async function scrollInsideStripPage(page: Page, fraction: number, index = 1) {
  await fullPage(page, 12, index).evaluate((image, fraction) => {
    const { top, height } = image.getBoundingClientRect();
    window.scrollBy({ top: top + height * fraction, behavior: "instant" });
  }, fraction);
  await expect.poll(() => stripOffset(page, index)).toBeCloseTo(fraction, 1);
  await waitForStripPage(page, index);
}

async function waitForSavedStripOffset(page: Page, fraction: number, index = 1) {
  await expect.poll(async () => {
    const offset = await page.evaluate(async (index) => {
      const open = indexedDB.open("yomikura-progress");
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      try {
        return await new Promise<number>((resolve, reject) => {
          const records = db.transaction("heads", "readonly").objectStore("heads").getAll();
          records.onsuccess = () => {
            const head = records.result.find(({ chapter }) => chapter.chapterId === 12);
            const hint = head?.stripHint;
            resolve(hint?.page === index && hint.sequence === head.sequence && hint.revision === (head.stripRevision ?? 0) ? hint.fraction : 0);
          };
          records.onerror = () => reject(records.error);
        });
      } finally {
        db.close();
      }
    }, index);
    // Persistence anchors a reading line inside the viewport, while the DOM
    // measurement above uses the viewport edge.
    return Math.abs(offset - fraction);
  }).toBeLessThan(0.08);
}

test("a tall strip page resumes its artwork fraction after resize and offline reload, while a thumbnail jump opens its top", async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 700 });
  const data = await fixture(page, { cachedCount: 1, tallPages: true });
  await goToReaderPage(page, 2);
  await waitForStripPage(page);
  await expect.poll(() => data.records.get(12)!.page).toBe(1);
  const initialHeight = await fullPage(page, 12, 1).evaluate((image) => image.getBoundingClientRect().height);
  await scrollInsideStripPage(page, 0.5);
  await waitForSavedStripOffset(page, 0.5);

  await page.setViewportSize({ width: 960, height: 820 });
  await page.reload();
  await waitForStripPage(page);
  expect(await fullPage(page, 12, 1).evaluate((image) => image.getBoundingClientRect().height)).toBeGreaterThan(initialHeight * 1.25);
  await expect.poll(() => stripOffset(page)).toBeCloseTo(0.5, 1);

  data.setOnline(false);
  await page.reload();
  await waitForStripPage(page);
  await expect(fullPage(page, 12, 1)).toHaveAttribute("src", /^blob:/);
  await expect.poll(() => stripOffset(page)).toBeCloseTo(0.5, 1);

  await goToReaderPage(page, 2);
  await waitForStripPage(page);
  await expect.poll(async () => Math.abs(await stripOffset(page))).toBeLessThan(0.1);
});

test("Incognito ignores and preserves the normal tall strip resume position", async ({ page }) => {
  const data = await fixture(page, { tallPages: true });
  await goToReaderPage(page, 2);
  await waitForStripPage(page);
  await expect.poll(() => data.records.get(12)!.page).toBe(1);
  await scrollInsideStripPage(page, 0.5);
  await waitForSavedStripOffset(page, 0.5);
  await page.reload();
  await waitForStripPage(page);
  await expect.poll(() => stripOffset(page)).toBeCloseTo(0.5, 1);

  await page.goto("/library");
  await page.getByRole("switch", { name: "Incognito reading" }).click();
  await page.goto("/reader/12");
  await waitForStripPage(page);
  await expect.poll(async () => Math.abs(await stripOffset(page))).toBeLessThan(0.1);
  const before = data.writes.length;
  await scrollInsideStripPage(page, 0.75);

  await page.goto("/library");
  await page.getByRole("button", { name: "Turn off Incognito" }).click();
  expect(data.writes).toHaveLength(before);
  await page.goto("/reader/12");
  await waitForStripPage(page);
  await expect.poll(() => stripOffset(page)).toBeCloseTo(0.5, 1);
});

test("a newer server page supersedes a saved tall strip fraction", async ({ page }) => {
  const data = await fixture(page, { tallPages: true });
  await goToReaderPage(page, 2);
  await waitForStripPage(page);
  await expect.poll(() => data.records.get(12)!.page).toBe(1);
  await scrollInsideStripPage(page, 0.5);
  await waitForSavedStripOffset(page, 0.5);
  await page.reload();
  await waitForStripPage(page);
  await expect.poll(() => stripOffset(page)).toBeCloseTo(0.5, 1);

  await page.goto("/library");
  data.setRemotePage(12, 2);
  await page.goto("/reader/12");
  await waitForStripPage(page, 2);
  await expect.poll(async () => Math.abs(await stripOffset(page, 2))).toBeLessThan(0.1);
});

test("a restored tall strip final page completes when the reader reaches its end", async ({ page }) => {
  const data = await fixture(page, { tallPages: true });
  await goToReaderPage(page, 4);
  await waitForStripPage(page, 3);
  await expect.poll(() => data.records.get(12)!.page).toBe(3);
  await scrollInsideStripPage(page, 0.5, 3);
  await waitForSavedStripOffset(page, 0.5, 3);
  expect(data.records.get(12)!.read).toBe(false);

  await page.reload();
  await waitForStripPage(page, 3);
  await expect.poll(() => stripOffset(page, 3)).toBeCloseTo(0.5, 1);
  expect(data.records.get(12)!.read).toBe(false);

  const distance = await fullPage(page, 12, 3).evaluate(image => image.getBoundingClientRect().bottom - window.innerHeight / 2);
  await page.mouse.move(400, 320);
  await page.mouse.wheel(0, distance);
  await expect.poll(() => data.records.get(12)!.read).toBe(true);
});

test("a newer server timestamp on the same page invalidates a tall strip hint", async ({ page }) => {
  const data = await fixture(page, { tallPages: true });
  await goToReaderPage(page, 2);
  await waitForStripPage(page);
  await expect.poll(() => data.records.get(12)!.page).toBe(1);
  await scrollInsideStripPage(page, 0.5);
  await waitForSavedStripOffset(page, 0.5);

  await page.goto("/library");
  data.setRemotePage(12, 1);
  await page.goto("/reader/12");
  await waitForStripPage(page);
  await expect.poll(async () => Math.abs(await stripOffset(page))).toBeLessThan(0.1);
});

test("Reader finds and opens chapter 10037 without mounting the entire series", async ({page}) => {
  const cursors = new Set<string>();
  page.on("request", request => {
    if (!request.url().endsWith("/api/graphql") || request.method() !== "POST") return;
    const body = request.postDataJSON();
    if (body.query?.includes("GetReadingChapters")) cursors.add(String(body.variables?.after ?? 0));
  });
  await fixture(page, {chapterCount:10037});
  const chapters = page.getByRole("button",{name:"Chapters",exact:true});
  await chapters.click();
  const picker = page.getByRole("region",{name:"Chapters",exact:true});
  await expect(picker.locator(".yomi-reader-chapter-option")).toHaveCount(200);
  expect(cursors.size).toBe(51);
  await picker.getByRole("searchbox").fill("10037");
  await picker.getByRole("link",{name:"Chapter 10037",exact:true}).click();
  await expect(page).toHaveURL(/\/reader\/10048$/);
  await expect(fullPage(page,10048,0)).toHaveCSS("opacity","1");
  await chapters.click();
  await expect(picker.locator("[aria-current= true]")).toContainText("Chapter 10037");
});

test("picker requests one verified chapter without opening it or repeating the queue request",async ({page})=>{
  const state=await fixture(page,{paged:true});
  const requests:number[]=[];
  await page.route("**/api/graphql",async route=>{
    const {operationName,variables}=route.request().postDataJSON();
    if(operationName==="GetRemovalChapter")return route.fulfill({json:{data:{chapter:{
      id:13,name:"Second chapter",chapterNumber:2,mangaId:42,sourceOrder:2,scanlator:null,isDownloaded:false,manga:{title,sourceId:"123"}
    }}}});
    if(operationName==="EnqueueChapterDownload"){
      requests.push(variables.input.id);
      return route.fulfill({json:{data:{enqueueChapterDownload:{downloadStatus:{state:"STARTED",queue:[]}}}}});
    }
    return route.fallback();
  });
  const open = page.getByRole("button",{name:"Chapters",exact:true});
  await open.click();
  const queue = page.getByRole("button",{name:"Download on server · Second chapter",exact:true});
  await queue.click();
  await expect(page.getByText("Requested",{exact:true})).toBeVisible();
  await expect(queue).toHaveCount(0);
  expect(requests).toEqual([13]);
  await expect(page).toHaveURL(/reader\/12$/);
  expect(state.writes.some(w=>w.id===13)).toBe(false);
});

test("chapter shortcuts follow the filtered list and leave editable search to the picker",async({page})=>{
  await fixture(page,{paged:true});
  await page.getByRole("button",{name:"Chapters",exact:true}).click();
  const field=page.getByRole("searchbox",{name:"Search chapters"});
  await field.press("]");
  await expect(field).toHaveValue("]");
  await expect(page).toHaveURL(/reader\/12$/);
  await field.press("Escape");
  await readingSurface(page).press("]");
  await expect(page).toHaveURL(/reader\/13$/);
  await expect(page.locator(".yomi-reader-top").getByText("Second chapter",{exact:true})).toBeVisible();
  await readingSurface(page).press("[");
  await expect(page).toHaveURL(/reader\/12$/);
});

for (const flow of ["LTR","RTL"] as const) {
  test("horizontal flow follows the center across chapters and resize in " + flow,async({page})=>{
    await page.setViewportSize({width:1000,height:700});
    const state=await fixture(page,{flow,saved:1});
    const rail=page.locator("[data-horizontal-strip]");
    const step=flow==="RTL"?-1:1;
    await expect(rail).toBeVisible();
    await expect.poll(()=>rail.evaluate(el=>el.scrollLeft)).toBe(step*540);
    await expect(page.getByText("2 of 4 pages",{exact:true})).toBeVisible();
    await page.mouse.move(440,350);
    await page.mouse.wheel(0,135);
    await expect.poll(()=>rail.evaluate(el=>el.scrollLeft)).toBe(step*675);
    await page.setViewportSize({width:440,height:760});
    await expect.poll(()=>rail.evaluate(el=>el.scrollLeft)).toBe(step*448);
    expect(state.records.get(12)!.read).toBe(false);
    await page.mouse.move(220,360);
    await page.mouse.wheel(0,390);
    await expect(page.getByText("3 of 4 pages",{exact:true})).toBeVisible();
    await readingSurface(page).press(flow==="RTL"?"ArrowLeft":"ArrowRight");
    await expect(page.getByText("4 of 4 pages",{exact:true})).toBeVisible();
    await expect(rail.locator('[data-flow-chapter="13"]')).not.toHaveCount(0);
    await expect(page).toHaveURL(/reader\/12$/);
    expect(state.writes.some(w=>w.id===13)).toBe(false);
    await page.mouse.wheel(0,448);
    await expect(page).toHaveURL(/reader\/13$/);
    await expect(page.getByText("1 of 2 pages",{exact:true})).toBeVisible();
    await expect.poll(()=>state.writes.some(w=>w.id===13)).toBe(true);
    await page.mouse.move(step>0?40:400,360);
    await page.mouse.down();
    await page.mouse.move(step>0?380:60,360,{steps:6});
    await page.mouse.up();
    await expect(page).toHaveURL(/reader\/12$/);
    expect(state.pageFetches.filter(id=>id===13)).toHaveLength(1);
  });
}
test("flow restore on the last page does not complete a chapter by reflow",async({page})=>{
  const state=await fixture(page,{flow:"RTL",saved:3});
  await expect(page.locator('[data-flow-page="3"] img')).toHaveCSS("opacity","1");
  await page.setViewportSize({width:420,height:850});
  await expect(page.getByText("4 of 4 pages",{exact:true})).toBeVisible();
  await expect.poll(()=>state.writes.length).toBeGreaterThan(0);
  expect(state.records.get(12)!.read).toBe(false);
});

test("horizontal flow rejects passive focus scrolling into a buffered chapter",async({page})=>{
  const data=await fixture(page,{flow:"LTR",single:true});
  const rail=page.locator("[data-horizontal-strip]");
  await expect(rail.locator('[data-flow-chapter="13"]')).not.toHaveCount(0);
  await rail.evaluate(node=>{node.scrollLeft=node.scrollWidth;});
  await expect.poll(()=>rail.evaluate(node=>node.scrollLeft)).toBe(0);
  await expect(page).toHaveURL(/reader\/12$/);
  expect(data.records.get(12)!.read).toBe(false);
  await readingSurface(page).press("ArrowRight");
  await expect(page).toHaveURL(/reader\/13$/);
  await expect.poll(()=>data.records.get(12)!.read).toBe(true);
});

test("horizontal flow keeps offline chapter ownership during an emulated touch swipe",async({page,context})=>{
  await page.setViewportSize({width:420,height:760});
  await fixture(page,{flow:"LTR",offline:true});
  const rail = page.locator("[data-horizontal-strip]");
  await expect(rail.locator('[data-flow-page="0"] img')).toHaveCSS("opacity","1");
  const session=await context.newCDPSession(page);
  await session.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:390,y:380}]});
  for (const x of [340,280,220,160,100,80,72,70]) {
    await session.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x,y:380}]});
  }
  await session.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
  await expect(page.getByText("2 of 4 pages",{exact:true})).toBeVisible();
  await expect(rail.locator('[data-flow-page="1"] img')).toHaveCSS("opacity","1");
  await expect(page).toHaveURL(/reader\/12$/);
  await session.detach();
});

test("horizontal flow has no Incognito progress writes",async({page})=>{
  const data=await fixture(page,{flow:"LTR"});
  await expect.poll(()=>data.writes.length).toBeGreaterThan(0);
  await page.goto("/library");
  await page.getByRole("switch",{name:"Incognito reading"}).click();
  await page.goto("/reader/12");
  await expect(page.locator("[data-horizontal-strip]")).toBeVisible();
  const before=data.writes.length;
  await readingSurface(page).press("End");
  await expect(page.getByText("4 of 4 pages",{exact:true})).toBeVisible();
  await expect(page.locator('[data-flow-page="3"] img')).toHaveCSS("opacity","1");
  await expect(page.getByRole("button",{name:"Mark read",exact:true})).toHaveCount(0);
  await page.goto("/library");
  await page.getByRole("button",{name:"Turn off Incognito"}).click();
  expect(data.writes).toHaveLength(before);
});

test("one-page horizontal flow completes only after explicit Continue reading",async({page})=>{
  const data=await fixture(page,{flow:"LTR",single:true});
  const action=page.getByRole("button",{name:"Continue reading",exact:true});
  await expect(action).toBeVisible();
  await expect(page.getByText("Finished",{exact:true})).toHaveCount(0);
  expect(data.records.get(12)!.read).toBe(false);
  await action.click();
  await expect(page).toHaveURL(/reader\/13$/);
  await expect.poll(()=>data.records.get(12)!.read).toBe(true);
});

test("paused horizontal flow waits for confirmation before completing or fetching the next chapter",async({page})=>{
  const data=await fixture(page,{flow:"LTR",single:true,pause:true});
  await expect(page.locator("[data-flow-page] img").first()).toHaveCSS("opacity","1");
  await readingSurface(page).press("ArrowRight");
  const panel=page.locator(".yomi-chapter-transition");
  await expect(panel).toBeVisible();
  await page.mouse.click(page.viewportSize()!.width - 45,180);
  await page.waitForTimeout(350); // Allow a queued artwork tap to expire.
  await expect(panel).toBeVisible();
  await expect(page).toHaveURL(/reader\/12$/);
  expect(data.pageFetches).not.toContain(13);
  expect(data.records.get(12)!.read).toBe(false);
  await panel.getByRole("button",{name:"Continue reading"}).click();
  await expect(page).toHaveURL(/reader\/13$/);
  await expect.poll(()=>data.records.get(12)!.read).toBe(true);
});

test("changing strip width offline keeps the same fractional position inside tall artwork",async({page})=>{
  await page.setViewportSize({width:1280,height:800});
  await fixture(page,{tallPages:true,offline:true,saved:1});
  await waitForStripPage(page);
  await scrollInsideStripPage(page,.6);
  await layout(page).click();
  await page.getByRole("combobox",{name:"Strip width"}).click();
  await page.getByRole("option",{name:"640 px"}).click();
  await expect(fullPage(page,12,1)).toHaveCSS("width","640px");
  await page.keyboard.press("Escape");
  await waitForStripPage(page);
  await expect.poll(()=>stripOffset(page)).toBeCloseTo(.6,1);
});

test("per-book offline window saves just the next unread chapter on this device",async({page})=>{
  const data=await fixture(page,{paged:true});
  await expect(pagedImage(page,1)).toHaveCSS("opacity","1");
  await layout(page).click();
  await page.getByRole("button",{name:"Remember reader settings for this manga"}).click();
  await page.getByRole("combobox",{name:"Keep ahead on this device"}).click();
  await page.getByRole("option",{name:"Next 1 unread",exact:true}).click();
  await expect.poll(()=>data.pageFetches.includes(13)).toBe(true);
  await page.goto("/downloads");
  await expect(page.getByRole("button",{name:"Keep offline · Second chapter"})).toBeVisible();
  expect(data.pageFetches.includes(14)).toBe(false);
  expect(data.writes.some(x=>x.id===13)).toBe(false);
});
