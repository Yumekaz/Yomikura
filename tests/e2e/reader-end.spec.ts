import { goToReaderPage } from "../../scripts/fixtures/reader-controls.mjs";
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mkdir } from "node:fs/promises";
import { mockSdk } from "../../src/api/graphql/mockSdk";
import { chapterConnection } from "./fixtures/chapterConnection";

const backend = "http://127.0.0.1:45676";
const title = "Chapter ending fixture";
const picture = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="700"><rect width="600" height="700" fill="#264653"/></svg>';

async function fixture(page: Page, options: { failLastPage?: boolean; failMiddlePage?: boolean; filteredNext?: boolean; lightPalette?: string; autoAdvance?: boolean; gap?: boolean; paged?: boolean; infinite?: boolean; skipIntermediate?: boolean; filteredPrevious?: boolean; firstOnly?: boolean } = {}) {
  let includeNext = options.filteredNext || options.autoAdvance || options.gap || options.skipIntermediate;
  const next = options.gap || options.skipIntermediate ? 62 : 60;
  const listedChapters = () => [
    ...(options.filteredPrevious ? [{ id: 11, chapterNumber: 58, name: "Chapter 58", sourceOrder: 58, isRead: true }] : []),
    { id: 12, chapterNumber: 59, name: "Chapter 59", sourceOrder: 59, isRead: read },
    ...(includeNext ? [{ id: 13, chapterNumber: next, name: `Chapter ${next}`, sourceOrder: options.skipIntermediate ? 61 : 60, isRead: !!options.filteredNext }] : []),
    ...(options.skipIntermediate ? [{ id: 14, chapterNumber: 60, name: "Chapter 60", sourceOrder: 60, isRead: true }] : []),
  ];
  const pageRequests: number[] = [];
  const pageCount = options.failMiddlePage ? 3 : 2;
  let failSecondPage = options.failLastPage || options.failMiddlePage;
  let currentPage = 0, read = false;
  const patches: { isRead?: boolean; lastPageRead?: number }[] = [];
  await page.addInitScript(({ backend, filteredNext, lightPalette, autoAdvance, paged, infinite }) => {
    localStorage.setItem("yomikura-library-sessions-v1", JSON.stringify({ [backend]: { marker: "11111111-1111-4111-8111-111111111111" } }));
    localStorage.setItem("yomikura-settings", JSON.stringify({ state: {
      serverBaseUrl: backend, mockMode: false, connectionStatus: "connected", readerMode: paged ? "LTR" : "WEBTOON", pageTransition: "none", infiniteChapterReading: infinite, autoDownloadCount: 0, autoDeleteReadChapters: false,
      themeMode: lightPalette ? "light" : "dark", colorPalette: lightPalette || "ember",
      experience: { reader: { pauseBetweenChapters: !autoAdvance, skipRead: filteredNext } },
    }, version: 0 }));
  }, { backend, filteredNext: !!(options.filteredNext || options.skipIntermediate || options.filteredPrevious), lightPalette: options.lightPalette, autoAdvance: options.autoAdvance, paged: !!options.paged, infinite: !!options.infinite });
  await page.route(`${backend}/api/graphql`, async (route) => {
    const { query, variables = {}, operationName } = route.request().postDataJSON();
    const operation = operationName || /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1] || "ConnectionTest";
    const id = variables.id ?? variables.input?.chapterId ?? variables.input?.id;
    let data: unknown;
    if (operation === "GetHistory" && options.firstOnly) data = { chapters: { nodes: [], pageInfo: { hasNextPage: false }, totalCount: 0 } };
    else if (operation === "GetMangaDetails" && options.firstOnly) {
      const base = await mockSdk.GetMangaDetails({ id });
      data = { manga: { ...base.manga, title, inLibrary: false, categories: { nodes: [] } } };
    }
    else if (operation === "GetChapter") data = { chapter: {
      ...listedChapters().find((chapter) => chapter.id === id),
      mangaId: 42, pageCount,
      isBookmarked: false, isDownloaded: false, lastPageRead: id === 12 ? currentPage : 0,
      manga: { title, chapters: { edges: listedChapters().map((node) => ({ node })) } },
    } };
    else if (operation === "GetReadingChapters") data = chapterConnection(42, listedChapters());
    else if (operation === "FetchChapterPages") {
      pageRequests.push(id);
      const sourceOrder = listedChapters().find((chapter) => chapter.id === id)?.sourceOrder;
      data = { fetchChapterPages: { pages: Array.from({ length: pageCount }, (_, index) => `${backend}/api/v1/manga/42/chapter/${sourceOrder}/page/${index}`) } };
    }
    else if (operation === "UpdateChapterProgress") {
      const patch = variables.input.patch;
      if (id === 12) {
        patches.push(patch);
        read = patch.isRead ?? read; currentPage = patch.lastPageRead ?? currentPage;
      }
      data = { updateChapter: { chapter: { id, isRead: id === 12 ? read : patch.isRead, lastPageRead: id === 12 ? currentPage : patch.lastPageRead } } };
    } else {
      const method = (mockSdk as unknown as Record<string, (input: unknown) => Promise<unknown>>)[operation];
      if (!method) throw new Error(`Unhandled reader-end fixture operation ${operation}`);
      data = await method(variables);
    }
    await route.fulfill({ json: { data } });
  });
  await page.route(`${backend}/api/v1/manga/42/chapter/*/page/*`, (route) => {
    if (failSecondPage && /\/page\/1(?:\?|$)/.test(route.request().url())) return route.abort("failed");
    return route.fulfill({ contentType: "image/svg+xml", body: options.firstOnly ? picture.replace('height="700"', 'height="2600"') : picture });
  });
  await page.goto("/reader/12");
  await expect(page.getByText("Chapter 59", { exact: true }).first()).toBeVisible();
  if (!options.firstOnly) await goToReaderPage(page, 2);
  if (!failSecondPage) {
    await expect(page.getByRole("region", { name: "Reading surface", exact: true })).toHaveAttribute("aria-busy", "false");
    await expect(page.locator('[id^="reader-page-"]').getByRole("img", { name: options.firstOnly ? "Page 1" : "Page 2", exact: true })).toHaveCSS("opacity", "1");
  }
  return { addNext: () => { includeNext = true; }, restoreSecondPage: () => { failSecondPage = false; }, patches, pageRequests };
}

test("the confirmed latest chapter has a meaningful ending and can discover a later chapter", async ({ page }) => {
  const data = await fixture(page);
  const ending = page.getByRole("region", { name: "Chapter end", exact: true });
  await ending.scrollIntoViewIfNeeded();
  await expect(ending.getByText("Finished", { exact: true })).toBeVisible();
  await expect(ending.getByText("There’s no next chapter.", { exact: true })).toBeVisible();
  await page.mouse.wheel(0, 100000);
  await expect(ending.getByText("There’s no next chapter.", { exact: true })).toBeInViewport();
  await expect(ending.getByRole("link", { name: "View chapters", exact: true })).toHaveAttribute("href", "/manga/42");
  await expect.poll(() => data.patches.some((patch) => patch.isRead === true)).toBe(true);

  data.addNext();
  await ending.getByRole("button", { name: "Check chapter list", exact: true }).click();
  await expect(ending.getByText("There’s no next chapter.", { exact: true })).toHaveCount(0);
  await expect(ending.getByText("Next chapter", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Next", exact: true })).toHaveAttribute("href", "/reader/13");
  await expect(page.getByText("2 of 2 pages", { exact: true })).toBeVisible();
});

test("a filtered next chapter is not announced as the source's last chapter", async ({ page }) => {
  await fixture(page, { filteredNext: true });
  const ending = page.getByRole("region", { name: "Chapter end", exact: true });
  await ending.scrollIntoViewIfNeeded();
  await expect(ending.getByText("No next chapter in this reading list.", { exact: true })).toBeVisible();
  await expect(ending.getByText("There’s no next chapter.", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Next", exact: true })).toHaveCount(0);
});

for (const palette of ["ember", "sakura", "forest", "moonstone"]) {
  test(`the chapter ending has readable light-${palette} text on a black reading canvas`, async ({ page }) => {
    await fixture(page, { lightPalette: palette });
    const ending = page.getByRole("region", { name: "Chapter end", exact: true });
    await ending.scrollIntoViewIfNeeded();
    await expect(ending.getByText("Finished", { exact: true })).toBeVisible();
    await expect(ending.getByText("There’s no next chapter.", { exact: true })).toBeInViewport();
    const contrast = await new AxeBuilder({ page }).include('[aria-label="Chapter end"]').withRules(["color-contrast"]).analyze();
    expect(contrast.violations).toEqual([]);
    await mkdir(".cache/reader-release-review", { recursive: true });
    await page.screenshot({ path: `.cache/reader-release-review/reader-end-light-${palette}.png` });
  });
}

test("a failed final image never becomes a finished chapter announcement", async ({ page }) => {
  const data = await fixture(page, { failLastPage: true });
  await expect(page.getByText("Failed to load page 2", { exact: true })).toBeVisible({ timeout: 15000 });
  const ending = page.getByRole("region", { name: "Chapter end", exact: true });
  await ending.scrollIntoViewIfNeeded();
  await expect(ending.getByText("Some pages couldn’t be loaded.", { exact: true })).toBeVisible();
  await expect(ending.getByText("Finished", { exact: true })).toHaveCount(0);
  await expect(ending.getByText("There’s no next chapter.", { exact: true })).toHaveCount(0);
  expect(data.patches.every((patch) => patch.isRead !== true)).toBe(true);
});

test("a failed middle image allows a later position to save without reading completion, then retry allows completion", async ({ page }) => {
  const data = await fixture(page, { failMiddlePage: true });
  const failed = page.getByText("Failed to load page 2", { exact: true });
  await expect(failed).toBeVisible({ timeout: 15_000 });
  await goToReaderPage(page, 3);
  const ending = page.getByRole("region", { name: "Chapter end", exact: true });
  await ending.scrollIntoViewIfNeeded();
  await expect(ending.getByText("Some pages couldn’t be loaded.", { exact: true })).toBeVisible();
  await expect.poll(() => data.patches.some((patch) => patch.lastPageRead === 2)).toBe(true);
  expect(data.patches.every((patch) => patch.isRead !== true)).toBe(true);

  data.restoreSecondPage();
  await failed.scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(failed).toHaveCount(0);
  await expect(page.locator('[id^="reader-page-"]').getByRole("img", { name: "Page 2", exact: true })).toHaveCSS("opacity", "1");
  await goToReaderPage(page, 3);
  // Wait for the thumbnail jump to finish before scrolling past the last page.
  // Otherwise its next animation frame can undo the scroll to the ending.
  await expect(page.getByRole("region", { name: "Reading surface", exact: true })).toHaveAttribute("aria-busy", "false");
  await ending.scrollIntoViewIfNeeded();
  await page.mouse.move(640, 320);
  await page.mouse.wheel(0, 100000);
  await expect(ending.getByRole("heading", { name: "Chapter 59", exact: true })).toBeInViewport();
  await expect(ending.getByText("Finished", { exact: true })).toBeVisible();
  await expect.poll(() => data.patches.filter((patch) => patch.isRead === true)).toHaveLength(1);
});

test("leaving the bottom cancels the pending long-strip automatic transition", async ({ page }) => {
  await fixture(page, { autoAdvance: true });
  await page.clock.install();
  const scroll = (atEnd: boolean) => page.evaluate(async (bottom) => {
    window.scrollTo({ top: bottom ? document.documentElement.scrollHeight : 0, behavior: "instant" });
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }, atEnd);

  await scroll(true);
  await page.clock.runFor(200);
  await scroll(false);
  await page.clock.runFor(900);
  await expect(page).toHaveURL(/\/reader\/12$/);

  await scroll(true);
  await page.clock.runFor(1000);
  await expect(page).toHaveURL(/\/reader\/13$/);
});

const gapWarning = "2 possible missing chapters detected";

test("paged reader asks before crossing a numeric chapter gap with keyboard or Next", async ({ page }) => {
  const data = await fixture(page, { paged: true, gap: true });
  const next = page.getByRole("button", { name: "Next", exact: true });
  await expect(next).toBeVisible();
  await page.getByRole("region", { name: "Reading surface", exact: true }).press("ArrowRight");
  const warning = page.getByRole("alertdialog", { name: gapWarning });
  await expect(warning.getByRole("button", { name: "Stay here" })).toBeFocused();
  await warning.getByRole("button", { name: "Stay here" }).click();
  await expect(warning).toHaveCount(0);
  await expect(page).toHaveURL(/\/reader\/12$/);
  expect(data.pageRequests).not.toContain(13);

  await next.click();
  await warning.getByRole("button", { name: "Continue reading" }).click();
  await expect(page).toHaveURL(/\/reader\/13$/);
  await expect(page.getByText("Chapter 62", { exact: true }).first()).toBeVisible();
});

for (const infinite of [true, false]) {
  test(`a long-strip chapter gap blocks ${infinite ? "prefetch and append" : "timed transition"} until Continue`, async ({ page }) => {
    const data = await fixture(page, { autoAdvance: true, gap: true, infinite });
    const ending = page.getByRole("region", { name: "Chapter end", exact: true });
    await page.clock.install();
    await ending.scrollIntoViewIfNeeded();
    await expect(ending.getByText(gapWarning)).toBeVisible();
    await page.clock.runFor(1200);
    await expect(page).toHaveURL(/\/reader\/12$/);
    expect(data.pageRequests).not.toContain(13);

    await ending.getByRole("button", { name: "Continue reading" }).click();
    await expect(page).toHaveURL(/\/reader\/13$/);
    await page.clock.runFor(500);
    await expect(page.getByText("Chapter 62", { exact: true }).first()).toBeVisible();
  });
}

test("a chapter hidden by the read filter does not trigger a numeric gap warning", async ({ page }) => {
  await fixture(page, { skipIntermediate: true, paged: true });
  const next = page.getByRole("link", { name: "Next", exact: true });
  await expect(next).toHaveAttribute("href", "/reader/13");
  await next.click();
  await expect(page).toHaveURL(/\/reader\/13$/);
  await expect(page.getByRole("alertdialog", { name: gapWarning })).toHaveCount(0);
});

for (const paged of [true, false]) {
  test(`the chapter start keeps page one and its History heart in ${paged ? "paged" : "long-strip"} mode`, async ({ page }) => {
    const data = await fixture(page, { firstOnly: true, paged });
    await expect.poll(() => data.patches.some((patch) => patch.lastPageRead === 0 && patch.isRead === false)).toBe(true);
    const patchCount = data.patches.length;
    const start = page.getByRole("region", { name: "Chapter start", exact: true });
    if (paged) {
      await page.getByRole("region", { name: "Reading surface", exact: true }).press("ArrowLeft");
    } else {
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    }
    await expect(start.getByText("Chapter 59", { exact: true })).toBeInViewport();
    await expect(start.getByText("There’s no previous chapter.", { exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/reader\/12$/);
    await expect(page.locator('[id^="reader-page-"]').getByRole("img", { name: "Page 1", exact: true })).toBeInViewport();
    await page.goto("/history");
    await page.getByRole("button", { name: `Add ${title} to library`, exact: true }).click();
    const categories = page.getByRole("dialog", { name: "Add to library", exact: true });
    await expect(categories.getByRole("button", { name: "Save to library", exact: true })).toBeEnabled();
    await categories.getByRole("button", { name: "Cancel", exact: true }).click();
    expect(data.patches).toHaveLength(patchCount);
    expect(data.patches.every((patch) => patch.lastPageRead === 0 && patch.isRead === false)).toBe(true);
  });
}

test("an earlier filtered chapter does not make the current chapter the first source chapter", async ({ page }) => {
  await fixture(page, { firstOnly: true, paged: true, filteredPrevious: true });
  await page.getByRole("region", { name: "Reading surface", exact: true }).press("ArrowLeft");
  const start = page.getByRole("region", { name: "Chapter start", exact: true });
  await expect(start.getByText("No previous chapter in this reading list.", { exact: true })).toBeVisible();
  await expect(start.getByText("There’s no previous chapter.", { exact: true })).toHaveCount(0);
});

test("Pause at the strip boundary survives another scroll event and resumes only on request",async({page})=>{
  await fixture(page,{autoAdvance:true});
  await page.clock.install();
  await page.keyboard.press("Escape");
  await page.getByRole("button",{name:"Scroll",exact:true}).click();
  await page.getByRole("button",{name:"Start Scroll",exact:true}).click();
  await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
  await page.clock.runFor(150);
  await page.getByRole("button",{name:"Pause Scroll",exact:true}).click();
  await page.evaluate(()=>window.dispatchEvent(new Event("scroll")));
  await page.clock.runFor(1200);
  await expect(page).toHaveURL(/reader\/12$/);
  await page.getByRole("button",{name:"Start Scroll",exact:true}).click();
  await page.clock.runFor(1100);
  await expect(page).toHaveURL(/reader\/13$/);
});
