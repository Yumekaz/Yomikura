import { chooseOption } from "./fixtures/themedSelect";
import { expect, test, type Page } from "@playwright/test";
import { mockSdk } from "../../src/api/graphql/mockSdk";

const title = `${"The Extraordinary Adventures of a Reader in Another World ".repeat(5)}WithAnUnexpectedlyLongUnbrokenSubtitleThatStillNeedsToFitInsideTheWindow`;
const backend = "http://127.0.0.1:45675";
const picture = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600">'
  + '<rect width="400" height="600" fill="#ac5a42"/>'
  + '<rect width="170" height="180" fill="#141112"/>'
  + '<rect x="170" width="110" height="180" fill="#f9fcf6"/>'
  + '<rect x="280" width="70" height="180" fill="#31574e"/>'
  + '<rect x="350" width="50" height="180" fill="#3a2e61"/></svg>';

async function fixture(page: Page, count = 1, firstChapterSaved = false,
  { readableCover = true, pureBlack = false }: { readableCover?: boolean; pureBlack?: boolean } = {}) {
  const categories = [{ id: 2, name: "Reading", order: 1 }, { id: 3, name: "Up next", order: 2 }];
  let selectedCategories = [2];
  const metadata = new Map<string, string>();
  const chapters = Array.from({ length: count }, (_, index) => ({
    id: 101 + index, name: "Chapter " + (index + 1), chapterNumber: index + 1, sourceOrder: index + 1,
    isRead: false, lastPageRead: index ? 0 : 1, pageCount: 4, isBookmarked: false,
    isDownloaded: firstChapterSaved && index === 0, uploadDate: "2026-11-03", scanlator: "Fixture",
  }));
  await page.addInitScript(({ backend, pureBlack }) => {
    localStorage.setItem("yomikura-library-sessions-v1", JSON.stringify({ [backend]: { marker: "11111111-1111-4111-8111-111111111111" } }));
    localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: {
      mockMode: false, serverBaseUrl: backend, connectionStatus: "connected", autoDownloadCount: 0,
      themeMode: pureBlack ? "dark" : "light", colorPalette: "moonstone", coverDynamicTheme: true,
      experience: { pureBlack },
    } }));
  }, { backend, pureBlack });
  await page.route("**/api/graphql", async (route) => {
    if (new URL(route.request().url()).origin !== backend) return route.abort("connectionrefused");
    const { query, variables = {}, operationName } = route.request().postDataJSON();
    const operation = operationName || /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1] || "ConnectionTest";
    let data: unknown;
    if (operation === "GetMangaDetails") {
      const base = await mockSdk.GetMangaDetails({ id: 10001 });
      data = { manga: { ...base.manga, id: 42, initialized: true, inLibrary: true, categories: { nodes: selectedCategories.map((id) => ({ id })) }, title, thumbnailUrl: "/covers/long-title.svg", realUrl: "https://source.example/series/long-title", author: "A Writer", artist: "An Artist", description: "A reader can move through the chapter list while the book details stay within view. ".repeat(14), source: { name: "Fixture source" }, chapters: { nodes: chapters } } };
    } else if (operation === "GetCategories") {
      data = { categories: { nodes: categories } };
    } else if (operation === "UpdateMangaCategories") {
      selectedCategories = variables.input.patch.addToCategories;
      data = { updateMangaCategories: { manga: { id: 42 } } };
    } else if (operation === "GetMangaNotes") {
      data = { manga: { id: 42, meta: [...metadata].map(([key, value]) => ({ key, value })) } };
    } else if (operation === "SaveBookNoteRevision") {
      const metas = variables.input.items[0].metas.map(({ key, value }: { key: string; value: string }) => {
        metadata.set(key, value);
        return { mangaId: 42, key, value };
      });
      data = { setMangaMetas: { metas } };
    } else if (operation === "FetchChapters") {
      data = { fetchChapters: { chapters } };
    } else if (operation === "GetChapter") {
      data = { chapter: { ...chapters.find((chapter) => chapter.id === variables.id), mangaId: 42, manga: { id: 42, title } } };
    } else if (operation === "FetchChapterPages") {
      data = { fetchChapterPages: { pages: Array.from({ length: 4 }, (_, page) => "/page/" + page) } };
    } else {
      const method = (mockSdk as unknown as Record<string, (input: unknown) => Promise<unknown>>)[operation];
      data = method ? await method(variables) : { __typename: "Query" };
    }
    await route.fulfill({ json: { data } });
  });
  await page.route(`${backend}/covers/long-title.svg`, (route) => route.fulfill({
    contentType: "image/svg+xml", body: picture,
    headers: { "access-control-allow-origin": readableCover ? "*" : "http://127.0.0.1:1" },
  }));
  await page.route(backend + "/api/v1/manga/42/chapter/*/page/*", (route) => route.fulfill({
    contentType: "image/svg+xml", body: picture, headers: { "access-control-allow-origin": "*" },
  }));
  await page.goto("/manga/42");
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible({ timeout: 12_000 });
  await expect.poll(() => page.locator(".yomi-manga-cover img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(400);
}

for (const width of [1100, 390]) {
  test(`comic details stay inside the app after horizontal wheel and cover drag at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await fixture(page);
    const main = page.locator(".yomi-main");
    const toolbar = page.locator(".yomi-book-actions");
    const heading = page.getByRole("heading", { name: title, exact: true });
    const dimensions = () => page.evaluate(() => ({
      viewport: innerWidth,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
      scrollX,
      main: document.querySelector<HTMLElement>(".yomi-main")!.scrollWidth,
      mainWidth: document.querySelector<HTMLElement>(".yomi-main")!.clientWidth,
    }));
    await expect.poll(async () => { const size = await dimensions(); return Math.max(size.document, size.body) - size.viewport; }).toBeLessThanOrEqual(1);
    await expect.poll(async () => { const size = await dimensions(); return size.main - size.mainWidth; }).toBeLessThanOrEqual(1);
    expect(await heading.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    if (width >= 1024) {
      const sidebar = (await page.locator(".yomi-sidebar").boundingBox())!;
      expect((await toolbar.boundingBox())!.x).toBeGreaterThanOrEqual(sidebar.x + sidebar.width - 1);
    }

    const cover = (await page.locator(".yomi-manga-cover").boundingBox())!;
    const x = cover.x + cover.width / 2, y = cover.y + Math.min(cover.height / 2, 120);
    await page.mouse.move(x, y);
    await page.mouse.wheel(1800, 0);
    await page.mouse.down(); await page.mouse.move(Math.max(1, x - width), y, { steps: 12 }); await page.mouse.up();
    await page.mouse.move(x, y);
    await page.mouse.down(); await page.mouse.move(Math.min(width - 1, x + width), y, { steps: 12 }); await page.mouse.up();
    const size = await dimensions();
    expect(size.scrollX).toBe(0);
    expect(Math.max(size.document, size.body)).toBeLessThanOrEqual(width + 1);
    expect(size.main).toBeLessThanOrEqual(size.mainWidth + 1);
    expect((await toolbar.boundingBox())!.x).toBeGreaterThanOrEqual(width >= 1024 ? 215 : 0);
    expect((await toolbar.boundingBox())!.x + (await toolbar.boundingBox())!.width).toBeLessThanOrEqual(width + 1);

    await page.mouse.move(width - 45, 420); await page.mouse.wheel(0, 800);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
    expect(await page.evaluate(() => scrollX)).toBe(0);
    await expect(page.getByRole("button", { name: "Refresh book and chapters", exact: true })).toBeVisible();
    await page.screenshot({ path: `.cache/reader-release-review/detail-overflow-light-${width}.png` });
  });
}

test("Book Details pins the overview and chapter toolbar after the banner and returns to one page scrollbar on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 680 });
  await fixture(page, 600);
  const summary = page.locator(".yomi-book-overview");
  const chapters = page.locator(".yomi-book-chapters");
  const search = page.getByRole("searchbox", { name: "Search chapters" });
  await expect(chapters.locator(".yomi-chapter-row")).toHaveCount(600);
  const [bookRect, chaptersRect] = await Promise.all([summary.boundingBox(), chapters.boundingBox()]);
  expect(chaptersRect!.x).toBeGreaterThanOrEqual(bookRect!.x + bookRect!.width);
  expect(chaptersRect!.y).toBeCloseTo(bookRect!.y, 0);
  expect(chaptersRect!.height).toBeGreaterThan(bookRect!.height);
  expect(await page.evaluate(() => document.scrollingElement!.scrollHeight <= innerHeight)).toBe(true);

  const back = page.getByRole("link", { name: "Back to library", exact: true });
  await expect(back).toHaveText("Library");
  const actions = page.getByRole("group", { name: "Book actions", exact: true });
  const [backRect, coverRect, actionsRect] = await Promise.all([
    back.boundingBox(), page.locator(".yomi-manga-cover").boundingBox(), actions.boundingBox(),
  ]);
  expect(backRect!.x).toBeCloseTo(coverRect!.x, 0);
  expect(actionsRect!.x + actionsRect!.width).toBeCloseTo(chaptersRect!.x + chaptersRect!.width, 0);
  const buttons = actions.getByRole("button");
  await expect(buttons).toHaveCount(4);
  const restingFill = await buttons.first().evaluate(element => getComputedStyle(element).backgroundColor);
  for (const control of [back, ...await buttons.all()]) {
    await expect(control).toHaveCSS("background-color", restingFill);
    await control.hover();
    await expect(control).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  }
  await page.mouse.move(0, 0);
  for (const button of await buttons.all()) {
    await expect(button).toHaveText("");
    const rect = await button.boundingBox();
    expect(rect!.width).toBe(36);
    expect(rect!.height).toBe(36);
  }
  await expect(chapters.locator(".yomi-chapter-row").first().locator(".yomi-chapter-progress")).toBeVisible();

  const rows = page.getByRole("region", { name: "600 Chapters" });
  const toolbar = chapters.locator(".yomi-chapter-controls");
  const scroller = page.locator(".yomi-manga-detail");
  const readScroll = () => scroller.evaluate(element => element.scrollTop);
  const pinned = summary.locator(".folio-card");
  await expect(pinned).toBeHidden();
  await scroller.hover();
  await page.mouse.wheel(0, 1800);
  await expect(pinned).toBeVisible();
  await expect(pinned).toHaveAttribute("href", await page.locator(".yomi-book-read").getAttribute("href") as string);
  await expect(pinned.locator("small")).toContainText("Page 2");
  await expect(summary.locator(".folio-anchor")).toHaveCSS("opacity","1");
  const y = (await summary.boundingBox())!.y;
  const toolbarTop = (await toolbar.boundingBox())!.y;
  await page.mouse.move(1080,420);
  await page.mouse.wheel(0, 850);
  await expect.poll(readScroll).toBeGreaterThan(1800);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  expect((await summary.boundingBox())!.y).toBeCloseTo(y, 0);
  expect((await toolbar.boundingBox())!.y).toBeCloseTo(toolbarTop, 0);
  await page.getByRole("button", { name: "Chapter search and filters" }).click();
  await expect(search).toBeInViewport();

  const overviewScroll = () => summary.evaluate(element => element.scrollTop);
  await expect.poll(overviewScroll).toBe(0);
  await summary.getByRole("button", { name: "Read synopsis", exact: true }).click();
  await summary.focus();
  await summary.press("End");
  await expect.poll(overviewScroll).toBeGreaterThan(0);
  await expect(summary.getByRole("button", { name: "Book tracking", exact: true })).toBeInViewport();
  await expect(toolbar).toBeInViewport();
  await expect(search).toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  const leftOffset = await overviewScroll();
  await rows.evaluate(element => element.focus({preventScroll:true}));
  await rows.press("End");
  await expect(chapters.getByRole("button", { name: "Actions for Chapter 600", exact: true })).toBeInViewport();
  expect(await overviewScroll()).toBe(leftOffset);
  await search.fill("Chapter 6");
  await expect(chapters.locator(".yomi-chapter-row").first()).toBeInViewport();

  await chapters.getByRole("button", { name: "Chapter grid view", exact: true }).click();
  await expect(rows).toHaveAttribute("data-layout", "grid");
  await expect(search).toHaveValue("Chapter 6");
  await expect(chapters.getByRole("button", { name: "Actions for Chapter 600", exact: true })).toHaveCount(1);
  await chapters.getByRole("button", { name: "Chapter list view", exact: true }).click();
  await expect(rows).toHaveAttribute("data-layout", "list");

  await scroller.evaluate(element => { element.scrollTop = 0; });
  await expect(pinned).toBeHidden();
  await expect(back).toBeInViewport();
  await expect(actions).toBeInViewport();
  await page.setViewportSize({ width: 390, height: 780 });
  await search.fill("");
  const last = chapters.getByRole("button", { name: "Actions for Chapter 600", exact: true });
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  expect(await readScroll()).toBe(0);
  expect(await overviewScroll()).toBe(0);
  await search.fill("Chapter 600");
  await expect(chapters.locator(".yomi-chapter-row")).toHaveCount(1);
  await expect(chapters.getByRole("button", { name: "Actions for Chapter 600", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("a verified browser shows one download control per chapter and can still save a separate offline copy", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await fixture(page, 2, true);
  const rows = page.getByRole("region", { name: "2 Chapters" });
  const [saved, unread] = await rows.locator(".yomi-chapter-row").all();
  await expect(saved.getByRole("button", { name: "Remove server download of Chapter 1" })).toBeVisible();
  await expect(saved.getByRole("button")).toHaveCount(2);
  await expect(unread.getByRole("button")).toHaveCount(2);
  await expect.poll(() => rows.evaluate((list) => list.scrollHeight === list.clientHeight)).toBe(true);

  const enqueue = page.waitForRequest((request) => request.url() === backend + "/api/graphql" &&
    request.method() === "POST" && request.postDataJSON()?.query.includes("EnqueueChapterDownload"));
  await unread.getByRole("button", { name: "Download Chapter 2 through Suwayomi" }).click();
  expect((await enqueue).postDataJSON().variables.input.id).toBe(102);

  const menu = page.getByRole("menu", { name: "Actions for Chapter 1" });
  await saved.getByRole("button", { name: "Actions for Chapter 1" }).click();
  await menu.getByRole("menuitem", { name: "Save on this device" }).click();
  await expect(saved.getByRole("button", { name: "Remove offline download of Chapter 1" })).toBeVisible();
  await expect(saved.locator(".yomi-chapter-download")).toHaveCount(1);

  const controls = page.locator(".yomi-chapter-controls");
  await controls.getByRole("button", { name: "Select chapters" }).click();
  await unread.getByRole("checkbox").check();
  await expect(controls.getByRole("button", { name: "Download", exact: true })).toBeVisible();
  await expect(controls.getByRole("button", { name: "Save on this device" })).toHaveCount(0);
  await controls.getByRole("button", { name: "More", exact: true }).click();
  await controls.getByRole("button", { name: "Save on this device" }).click();
  await expect(unread.getByRole("button", { name: "Remove offline download of Chapter 2" })).toBeVisible();
});

test("book actions open directly, with confirmed category and personal tag edits", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await fixture(page, 2);
  const toolbar = page.locator(".yomi-book-actions");
  const notesButton = toolbar.getByRole("button", { name: "Notes", exact: true });
  await expect(notesButton).toHaveText("");
  await expect(notesButton.locator("svg")).toBeVisible();
  await expect(toolbar.getByRole("button", { name: "Tracking", exact: true })).toHaveCount(0);
  await notesButton.click();
  const notes = page.getByRole("dialog", { name: "My notes" });
  const editor = notes.getByRole("textbox");
  await editor.fill("First thought\nSecond thought");
  await editor.press("ControlOrMeta+a");
  await notes.getByRole("button", { name: "Numbered list", exact: true }).click();
  await expect(editor).toHaveValue("1. First thought\n2. Second thought");
  await page.keyboard.press("Escape");
  await expect(toolbar.getByRole("button", { name: "Notes", exact: true })).toBeFocused();

  const editCategories = toolbar.getByRole("button", { name: "Edit categories", exact: true });
  await editCategories.click();
  const categoryDialog = page.getByRole("dialog", { name: "Edit categories" });
  await expect(categoryDialog.getByRole("checkbox", { name: "Reading" })).toBeChecked();
  await expect(categoryDialog.getByRole("button", { name: "Remove from library" })).toHaveCount(0);
  await categoryDialog.getByRole("checkbox", { name: "Up next" }).check();
  await categoryDialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(categoryDialog).toHaveCount(0);
  await expect(editCategories).toBeFocused();

  const tags = page.getByRole("group", { name: "Personal tags" });
  const addTag = tags.getByRole("button", { name: "Add tag", exact: true });
  await addTag.click();
  const tagDialog = page.getByRole("dialog", { name: "Add tag" });
  const tagName = tagDialog.getByRole("textbox", { name: "Tag name" });
  await expect(tagName).toBeFocused();
  await tagName.fill("  Cozy read  ");
  await tagName.press("Enter");
  await expect(tagDialog).toHaveCount(0);
  await expect(addTag).toBeFocused();

  await page.reload();
  await editCategories.click();
  await expect(categoryDialog.getByRole("checkbox", { name: "Up next" })).toBeChecked();
  await page.keyboard.press("Escape");
  await addTag.click();
  await tagName.fill("COZY READ");
  await expect(tagDialog.getByRole("button", { name: "Add tag" })).toBeDisabled();
  await tagDialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await tags.getByRole("button", { name: "Remove tag Cozy read", exact: true }).click();
  await expect(tags.getByText("Cozy read", { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("the cover preview fits the viewport, keeps edits local, and restores focus", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await fixture(page);
  const open = page.getByRole("button", { name: "Preview cover", exact: true });
  const cover = open.locator("img");
  const toolbar = page.locator(".yomi-book-actions");
  await expect.poll(() => toolbar.evaluate((element) =>
    getComputedStyle(element).getPropertyValue("--book-cover-color").trim())).toBe("rgb(49, 87, 78)");

  await expect(page.getByRole("button", { name: "Download cover", exact: true })).toHaveCount(0);
  await open.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Cover preview", exact: true });
  await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeFocused();
  const image = dialog.locator("img");
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)).toBe(true);
  const [previewBox, imageBox] = await Promise.all([dialog.boundingBox(), image.boundingBox()]);
  expect(previewBox!.height).toBeLessThanOrEqual(760);
  expect(imageBox!.width).toBeLessThan(previewBox!.width);

  await dialog.getByLabel("Cover image", { exact: true }).setInputFiles("public/demo/paper-garden.webp");
  await expect(cover).toHaveAttribute("src", /^blob:/);
  await expect(image).toHaveAttribute("src", /^blob:/);
  const pendingDownload = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download cover", exact: true }).click();
  expect((await pendingDownload).suggestedFilename()).toMatch(/ - Cover\.webp$/);
  await dialog.getByRole("button", { name: "Restore original", exact: true }).click();
  await expect(image).toHaveAttribute("src", /long-title\.svg/);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();
});

test("book atmosphere reuses the dominant top shade when returning to the same cover", async ({ page }) => {
  await page.addInitScript(() => {
    let coverReads = 0;
    Object.defineProperty(window, "coverReads", { get: () => coverReads });
    const readPixels = CanvasRenderingContext2D.prototype.getImageData;
    CanvasRenderingContext2D.prototype.getImageData = function (...args) {
      const result = readPixels.apply(this, args);
      if (args[2] === 40 && args[3] === 24) coverReads += 1;
      return result;
    };
  });
  await fixture(page);
  const details = page.locator(".yomi-manga-detail");
  const shade = () => details.evaluate(element => getComputedStyle(element).getPropertyValue("--book-cover-color"));
  const coverReads = () => page.evaluate(() => (window as Window & { coverReads?: number }).coverReads);
  await expect.poll(shade).toBe("rgb(49, 87, 78)");
  await expect.poll(coverReads).toBe(1);

  await page.getByRole("link", { name: "Back to library", exact: true }).click();
  await expect(details).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveCSS("overflow-y", "hidden");
  await page.goBack();
  await expect.poll(shade).toBe("rgb(49, 87, 78)");
  await expect.poll(() => details.locator(".yomi-manga-cover img").evaluate((image: HTMLImageElement) =>
    image.complete && image.naturalWidth === 400)).toBe(true);
  expect(await coverReads()).toBe(1);
});

for (const pureBlack of [false, true]) {
  test("unsampleable cover keeps the " + (pureBlack ? "pure-black canvas" : "palette wash"), async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await fixture(page, 1, false, { readableCover: false, pureBlack });
    const wash = page.locator(".yomi-manga-detail > .yomi-book-wash");
    if (pureBlack) await expect(wash).toBeHidden();
    else await expect.poll(() => wash.evaluate(element => {
      const style = getComputedStyle(element, "::before");
      return { opacity: style.opacity, duration: style.transitionDuration };
    })).toEqual({ opacity: "0.04", duration: "0s" });
    await expect(page.locator(".yomi-manga-detail")).not.toHaveAttribute("data-cover-sampled", "true");
  });
}

test("the compact book link respects reduced motion and keeps its destination at tablet width", async ({page}) => {
  await page.setViewportSize({width: 1024, height: 780});
  await page.emulateMedia({ reducedMotion: "reduce" });
  await fixture(page, 60);
  const card = page.locator(".folio-card");
  await expect(card).toBeHidden();
  const destination = await page.locator(".yomi-book-read").getAttribute("href");
  await page.evaluate(() => window.scrollTo(0, 1200));
  await expect(card).toBeInViewport();
  await expect(card).toHaveAttribute("href", destination!);
  await expect(page.locator(".folio-anchor")).toHaveCSS("transition-property","none");
  await page.evaluate(() => window.scrollTo(0,0));
  await expect(card).toBeHidden();
});

test("Book Details reaches every range of a 10037 chapter series", async ({page}) => {
  await page.setViewportSize({width:1440,height:900});
  await fixture(page, 10037);
  const rows = page.locator(".yomi-chapter-row");
  await expect(rows).toHaveCount(200);
  const ranges = page.getByRole("combobox", {name:"Chapter range",exact:true});
  await chooseOption(ranges,"50");
  await expect(rows).toHaveCount(37);
  await expect(rows.last()).toContainText("Chapter 10037");
  await page.getByRole("button",{name:"Previous range"}).click();
  await expect(rows.last()).toContainText("Chapter 10000");
  await page.getByRole("button",{name:"Chapter search and filters"}).click();
  await page.getByRole("searchbox",{name:"Search chapters"}).fill("4999-5001");
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText("Chapter 4999");
  await expect(rows.last()).toContainText("Chapter 5001");
});
