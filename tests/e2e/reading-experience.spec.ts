import { expect, test, type Page } from "@playwright/test";
import { mockSdk } from "../../src/api/graphql/mockSdk";
import { chapterConnection } from "./fixtures/chapterConnection";
const backend = "http://127.0.0.1:45679";
async function fixture(page: Page, options: { allRead?: boolean; marathon?: boolean; cardActivity?: boolean } = {}) {
  const now = Date.now() - 60_000;
  const chapters = Array.from({ length: 100 }, (_, index) => ({ id: index + 1, mangaId: 10002, name: `Chapter ${index + 1}`, chapterNumber: index + 1, sourceOrder: index + 1, isRead: !!options.allRead || index < 50, isBookmarked: false, isDownloaded: false, lastPageRead: index < 50 ? 2 : index === 50 ? 1 : 0, pageCount: 3, scanlator: "Group A", uploadDate: "2026-10-25" }));
  const second = { ...chapters[0], id: 2000, mangaId: 20002, isRead: false, name: "Other chapter", chapterNumber: 1 };
  let online = true;
  const writes: { id: number; patch: unknown }[] = [];
  const seenCursors: unknown[] = [];
  await page.addInitScript((backend) => {
    localStorage.setItem("yomikura-library-sessions-v1", JSON.stringify({ [backend]: { marker: "11111111-1111-4111-8111-111111111111" } }));
    if (!localStorage.getItem("yomikura-settings")) localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: { serverBaseUrl: backend, mockMode: false, connectionStatus: "connected", readerMode: "LTR", pageSpread: "SINGLE", autoDownloadCount: 0, infiniteChapterReading: false } }));
  }, backend);
  const history = options.marathon ? Array.from({ length: 500 }, (_, index) => ({ ...chapters[0], id: index + 1, name: `Past chapter ${index + 1}`, chapterNumber: index + 1, lastReadAt: String(now + index), manga: { id: 10002, title: "Fixture comic", thumbnailUrl: null } })) : chapters.filter((chapter) => chapter.isRead).map((chapter) => ({ ...chapter, lastReadAt: String(now + chapter.id), manga: { id: 10002, title: "Fixture comic", thumbnailUrl: null } }));
  history.push({ ...second, lastReadAt: String(now - 1), manga: { id: 20002, title: "Another comic", thumbnailUrl: null } });
  await page.route("**/api/graphql", async (route) => {
    if (!online) return route.abort("connectionrefused");
    const { query, variables = {}, operationName } = route.request().postDataJSON();
    const name = operationName || /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1] || "ConnectionTest";
    const id = variables.id ?? variables.input?.id ?? variables.input?.chapterId;
    const chapter = [...chapters, second].find((chapter) => chapter.id === id);
    let data: unknown;
    if (name === "GetMangaDetails") {
      const original = await mockSdk.GetMangaDetails({ id: 10002 });
      data = { manga: { ...original.manga, initialized: true, title: "Fixture comic", author: "Story creator", artist: "Art creator", thumbnailUrl: null, chapters: { nodes: chapters }, categories: { nodes: [] } } };
    } else if (name === "GetLibrary") data = { mangas: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [
      { id: 10002, title: "Fixture comic", thumbnailUrl: null, unreadCount: chapters.filter((chapter) => !chapter.isRead).length, downloadCount: 0, lastReadChapter: options.cardActivity ? { ...chapters[50], lastReadAt: String(now + 51) } : null, categories: { nodes: [] } },
      { id: 20002, title: "Another comic", thumbnailUrl: null, unreadCount: 1, downloadCount: 0, lastReadChapter: null, categories: { nodes: [] } },
    ] } };
    else if (name === "FindHistoryBookIds") {
      const ids = new Set(history.filter((entry) => entry.manga.title.toLowerCase().includes(variables.title.toLowerCase())).map((entry) => entry.mangaId));
      data = { mangas: { nodes: [...ids].map((id) => ({ id })), pageInfo: { hasNextPage: false, endCursor: null } } };
    } else if (name === "GetHistory") {
      const filters = variables.filter?.or;
      if (!filters) seenCursors.push(variables.after);
      const ordered = history.filter((entry) => !filters || filters.some((filter: { name?: { includesInsensitive: string }; mangaId?: { in: number[] } }) =>
        filter.name && entry.name.toLowerCase().includes(filter.name.includesInsensitive) || filter.mangaId?.in.includes(entry.mangaId)))
        .sort((a, b) => Number(b.lastReadAt) - Number(a.lastReadAt));
      const offset = Number(variables.after ?? 0), size = variables.first ?? 40;
      data = { chapters: { nodes: ordered.slice(offset, offset + size), pageInfo: { hasNextPage: offset + size < ordered.length, endCursor: offset + size < ordered.length ? String(offset + size) : null } } };
    } else if (name === "FetchChapters") data = { fetchChapters: { chapters } };
    else if (name === "GetReadingChapters") data = chapterConnection(10002, chapters);
    else if (name === "GetChapter") data = { chapter: { ...chapter, manga: { title: chapter?.mangaId === 20002 ? "Another comic" : "Fixture comic" } } };
    else if (name === "FetchChapterPages") data = { fetchChapterPages: { pages: [0, 1, 2].map((index) => `${backend}/api/v1/manga/10002/chapter/${chapter!.sourceOrder}/page/${index}`) } };
    else if (name === "UpdateChapterProgress") {
      writes.push({ id, patch: variables.input.patch }); Object.assign(chapter!, variables.input.patch);
      const event = { ...chapter!, lastReadAt: String(Date.now()), manga: { id: 10002, title: "Fixture comic", thumbnailUrl: null } };
      const index = history.findIndex((entry) => entry.id === id); if (index >= 0) history[index] = event; else history.push(event);
      data = { updateChapter: { chapter } };
    } else {
      const method = (mockSdk as unknown as Record<string, (args: unknown) => Promise<unknown>>)[name];
      data = method ? await method(variables) : { __typename: "Query" };
    }
    await route.fulfill({ json: { data } });
  });
  await page.route("**/api/v1/manga/*/chapter/*/page/*", (route) => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="600" height="900" fill="#31483b"/></svg>' }));
  return { chapters, writes, seenCursors, offline: () => { online = false; } };
}

test("book details distinguish author and artist when both are supplied", async ({ page }) => {
  await fixture(page);
  await page.goto("/manga/10002");
  await expect(page.getByText("Story creator", { exact: true })).toBeVisible();
  await expect(page.getByText("Art: Art creator", { exact: true })).toBeVisible();
});

test("Resume advances from 50 completed chapters to chapter 51 in either display direction", async ({ page }) => {
  const state = await fixture(page);
  await page.goto("/manga/10002");
  const resume = page.getByRole("link", { name: "Resume", exact: true });
  await expect(resume).toHaveAttribute("href", "/reader/51");
  await page.getByRole("button", { name: "Chapter search and filters" }).click();
  await page.getByRole("button", { name: "Ascending chapters", exact: true }).click();
  await expect(resume).toHaveAttribute("href", "/reader/51");
  await expect(page.locator(".yomi-chapter-row").first()).toContainText("Chapter 100");
  await page.getByRole("button", { name: "Select chapters", exact: true }).click();
  await page.getByRole("checkbox", { name: "Select Chapter 50", exact: true }).check();
  await page.getByRole("button", { name: "Mark unread", exact: true }).click();
  await expect.poll(() => state.chapters[49].isRead).toBe(false);
  await expect(page.getByRole("link", { name: "Continue", exact: true })).toHaveAttribute("href", "/reader/50");
});

test("the library Continue card advances past a completed latest chapter", async ({ page }) => {
  await fixture(page); await page.goto("/library");
  const banner = page.getByRole("region", { name: "Continue reading", exact: true });
  const resume = banner.getByRole("link", { name: "Resume", exact: true });
  await expect(resume).toHaveAttribute("href", "/reader/51");
  await expect(banner).toContainText("Chapter 51");
  await expect(banner.getByRole("link", { name: "View Fixture comic" })).toHaveAttribute("href", "/manga/10002");
  const fold = banner.getByRole("button");
  await fold.click();
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await expect(banner.locator("canvas")).toBeHidden();
  await expect(resume).toHaveAttribute("href", "/reader/51");
  await page.getByRole("button", { name: "Reading", exact: true }).click();
  await expect(banner).toHaveCount(0);
  await page.getByRole("button", { name: "All", exact: true }).click();
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await page.setViewportSize({ width: 320, height: 720 });
  await fold.press("Enter");
  await expect(fold).toHaveAttribute("aria-expanded", "true");
  expect(await banner.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(resume).toBeVisible();
});

test("Library card quick resume opens the saved chapter and shows chapter-only progress", async ({ page }) => {
  await fixture(page, { cardActivity: true });
  await page.goto("/library");
  const book = page.locator(".yomi-book-grid").getByRole("link", { name: "Fixture comic", exact: true });
  const card = page.locator(".yomi-library-card").filter({ has: page.getByRole("link", { name: "Fixture comic", exact: true }) });
  const cover = card.locator(".yomi-book-cover");
  const play = card.getByRole("button", { name: "Resume Fixture comic", exact: true });
  const progress = card.getByRole("progressbar", { name: "Current chapter progress for Fixture comic" });
  await expect(play).toHaveCSS("opacity", "0");
  await expect(progress).toHaveCSS("opacity", "0");
  await expect(progress).toHaveAttribute("aria-valuetext", "Page 2 of 3");
  await expect(progress).toHaveCSS("height", "3px");
  await expect(progress.locator("span")).toHaveAttribute("style", /66\.666/);
  const another = page.locator(".yomi-library-card").filter({ has: page.getByRole("link", { name: "Another comic", exact: true }) });
  await expect(another.getByRole("button")).toHaveCount(0);
  await expect(another.getByRole("progressbar")).toHaveCount(0);

  await book.hover();
  await expect(cover).toHaveCSS("transform", "matrix(1.012, 0, 0, 1.012, 0, -5)");
  await expect(play).toHaveCSS("opacity", "1");
  await expect(play).toHaveCSS("width", "36px");
  await expect(progress).toHaveCSS("opacity", "1");
  await expect(book.locator("h2")).toHaveCSS("color", "rgb(240, 153, 118)");
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await settings.getByRole("button", { name: "Appearance", exact: true }).click();
  await settings.getByRole("button", { name: "Light", exact: true }).click();
  await settings.getByRole("button", { name: "Forest", exact: true }).click();
  await settings.getByRole("button", { name: "Close", exact: true }).click();
  await book.hover();
  await expect(book.locator("h2")).toHaveCSS("color", "rgb(71, 102, 59)");
  await expect(play).toHaveCSS("background-color", "rgb(71, 102, 59)");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(cover).toHaveCSS("transform", "none");

  await page.getByRole("button", { name: "Library actions", exact: true }).click();
  await page.getByRole("button", { name: "Select books", exact: true }).click();
  await expect(page.getByRole("button", { name: "Fixture comic", exact: true })).toBeVisible();
  await expect(page.locator(".yomi-book-grid").getByRole("button", { name: /Resume/ })).toHaveCount(0);
  await expect(page.locator(".yomi-book-grid").getByRole("progressbar")).toHaveCount(0);
  await page.getByRole("button", { name: "Done", exact: true }).click();

  await book.click();
  await expect(page).toHaveURL(/\/manga\/10002$/);
  await page.goBack();
  await book.press("Tab");
  await expect(play).toBeFocused();
  await expect(play).toHaveCSS("opacity", "1");
  await play.press("Enter");
  await expect(page).toHaveURL(/\/reader\/51$/);
  await expect(page.locator('[id^="reader-page-"]').getByRole("img", { name: "Page 2", exact: true })).toBeVisible();
});

test("history keeps one latest activity per comic and continues a completed chapter forwards", async ({ page }) => {
  await fixture(page); await page.goto("/history");
  await expect(page.locator("article.yomi-history-row")).toHaveCount(2);
  const row = page.locator("article.yomi-history-row").filter({ hasText: "Fixture comic" });
  await expect(row).toHaveCount(1); await expect(row).toContainText("Chapter 50");
  await page.getByRole("button", { name: "In progress", exact: true }).click();
  await expect(row).toHaveCount(0);
  await page.getByRole("button", { name: "Finished", exact: true }).click();
  await expect(row).toHaveCount(1);
  await row.getByRole("button", { name: "Continue Fixture comic", exact: true }).first().click();
  await expect(page).toHaveURL(/\/reader\/51$/);
  await expect(page.locator('[id^="reader-page-"]').getByRole("img", { name: "Page 2", exact: true })).toBeVisible();
});

test("removing a comic hides all its earlier chapters, keeps progress, and permits new reading activity", async ({ page }) => {
  const state = await fixture(page); await page.goto("/history");
  await page.getByRole("button", { name: "Remove Fixture comic from history", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.locator("article.yomi-history-row")).toHaveCount(1);
  expect(state.writes).toHaveLength(0); expect(state.chapters[49].isRead).toBe(true);
  await page.reload(); await expect(page.locator("article.yomi-history-row").filter({ hasText: "Fixture comic" })).toHaveCount(0);
  await page.goto("/reader/51");
  await expect(page.locator('[id^="reader-page-"]').getByRole("img", { name: "Page 2", exact: true })).toBeVisible();
  await expect.poll(() => state.writes.length).toBeGreaterThan(0);
  await page.goto("/history");
  const row = page.locator("article.yomi-history-row").filter({ hasText: "Fixture comic" });
  await expect(row).toHaveCount(1); await expect(row).toContainText("Chapter 51");
  state.offline(); await page.reload();
  await expect(row).toHaveCount(1); await expect(row).toContainText("Chapter 51");
});

test("history removal survives older backend pages and searching keeps a usable clear action", async ({ page }) => {
  const state = await fixture(page, { marathon: true }); await page.goto("/history");
  await expect.poll(() => state.seenCursors.length).toBe(5);
  await page.getByRole("button", { name: "Remove Fixture comic from history", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByRole("button", { name: "Load older activity", exact: true }).click();
  await expect.poll(() => state.seenCursors.length).toBe(10);
  await expect(page.locator("article.yomi-history-row").filter({ hasText: "Fixture comic" })).toHaveCount(0);
  await page.getByRole("button", { name: "Load older activity", exact: true }).click();
  await expect(page.locator("article.yomi-history-row")).toHaveCount(1);
  await expect(page.locator("article.yomi-history-row")).toContainText("Another comic");
  await page.getByRole("searchbox", { name: "Search reading history", exact: true }).fill("missing title");
  await expect(page.getByRole("heading", { name: "No comics match your search", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Clear search", exact: true }).click();
  await expect(page.locator("article.yomi-history-row")).toHaveCount(1);
});

test("History searches an older comic without paginating the unfiltered list", async ({ page }) => {
  const state = await fixture(page, { marathon: true });
  await page.goto("/history");
  await expect.poll(() => state.seenCursors.length).toBe(5);
  const older = page.getByRole("link", { name: "Another comic", exact: true });
  await expect(older).toHaveCount(0);
  const search = page.getByRole("searchbox", { name: "Search reading history", exact: true });
  await search.fill("another comic");
  await expect(older).toBeVisible();
  await search.fill("other chapter");
  await expect(older).toBeVisible();
  expect(state.seenCursors).toEqual([undefined, "40", "80", "120", "160"]);
});

test("a fully read book offers Read again rather than pretending it has no chapters", async ({ page }) => {
  await fixture(page, { allRead: true }); await page.goto("/manga/10002");
  await expect(page.getByRole("link", { name: "Read again", exact: true })).toHaveAttribute("href", "/reader/1");
  await expect(page.getByRole("link", { name: "Resume", exact: true })).toHaveCount(0);
});

test("web setup prioritizes the server and preserves the connection form through retries", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "platform", { configurable: true, value: "Win32" }));
  await page.route("https://api.github.com/repos/Yumekaz/Yomikura/releases/latest", (route) => route.fulfill({ json: { assets: [{ name: "Yomikura_x64-setup.exe", browser_download_url: "https://github.com/Yumekaz/Yomikura/releases/download/v1/Yomikura_x64-setup.exe" }] } }));
  await page.route("**/api/graphql", async (route) => {
    if (new URL(route.request().url()).origin !== backend) return route.abort("connectionrefused");
    const { query, variables = {}, operationName } = route.request().postDataJSON();
    const name = operationName || /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1] || "ConnectionTest";
    const method = (mockSdk as unknown as Record<string, (args: unknown) => Promise<unknown>>)[name];
    await route.fulfill({ json: { data: method ? await method(variables) : { __typename: "Query" } } });
  });
  await page.goto("/library");
  await expect(page.getByRole("heading", { name: "Make yourself at home." })).toBeVisible();
  const onboardingFooter = page.locator(".yomi-welcome-footer");
  await expect(page.getByText("Page I of III", { exact: true })).toBeVisible();
  const expectNoPageScroll = async () => {
    const dimensions = await page.evaluate(() => ({
      height: document.documentElement.scrollHeight - window.innerHeight,
      width: document.documentElement.scrollWidth - window.innerWidth,
    }));
    expect(dimensions.height).toBeLessThanOrEqual(0);
    expect(dimensions.width).toBeLessThanOrEqual(0);
  };
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 650 }, { width: 1024, height: 600 }, { width: 390, height: 640 }, { width: 320, height: 568 }]) {
    await page.setViewportSize(viewport);
    await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("button", { name: /Moonstone/ })).toBeInViewport({ ratio: 1 });
    await expect(onboardingFooter).toBeInViewport({ ratio: 1 });
    await expectNoPageScroll();
  }
  await page.setViewportSize({ width: 1280, height: 650 });
  const visibleArtwork = page.locator(".yomi-welcome-art img:visible");
  const expectArtworkToFillPanel = async () => {
    const panel = await page.locator(".yomi-welcome-art").boundingBox();
    expect(panel).not.toBeNull();
    expect(await visibleArtwork.boundingBox()).toEqual(panel);
  };
  await expectArtworkToFillPanel();
  await expect(visibleArtwork).toHaveAttribute("src", "identity/sanctuary-ember-day.webp");
  for (const [label, asset] of [["Sakura", "sakura"], ["Forest", "forest"], ["Moonstone", "moonstone"]]) {
    await page.getByRole("button", { name: new RegExp(label) }).click();
    await expect(visibleArtwork).toHaveAttribute("src", `identity/sanctuary-${asset}-day.webp`);
  }
  await expect.poll(() => visibleArtwork.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThanOrEqual(768);
  await page.getByRole("button", { name: "Evening Ink", exact: true }).click();
  await expect(visibleArtwork).toHaveCSS("filter", "none");
  await expect(visibleArtwork).toHaveAttribute("src", "identity/sanctuary-moonstone-dark.webp");
  await expect.poll(() => visibleArtwork.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThanOrEqual(768);
  await page.emulateMedia({ colorScheme: "light" });
  await page.getByRole("button", { name: "System", exact: true }).click();
  await expect(visibleArtwork).toHaveAttribute("src", "identity/sanctuary-moonstone-dark.webp");
  await expect.poll(() => visibleArtwork.evaluate((img: HTMLImageElement) => img.currentSrc)).toContain("/identity/sanctuary-moonstone-day.webp");
  await page.getByRole("button", { name: "Warm Paper" }).click();
  await expect(page.locator("html")).toHaveClass(/light-theme/);
  const sakura = page.getByRole("button", { name: /Sakura/ });
  await sakura.click();
  await expect(sakura).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("link", { name: "Download Yomikura Desktop" })).toHaveCount(0);
  await expect(page.getByText("Set up on this computer")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "View setup guide" })).toHaveAttribute("href", "/setup");
  for (const viewport of [{ width: 1280, height: 650 }, { width: 320, height: 568 }]) {
    await page.setViewportSize(viewport);
    await expect(page.getByRole("button", { name: "Check", exact: true })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("button", { name: "Connect to library", exact: true })).toBeDisabled();
    await expectNoPageScroll();
  }
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(sakura).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const address = page.getByLabel("Server address", { exact: true });
  await address.fill("http://127.0.0.1:45678");
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(address).toHaveValue("http://127.0.0.1:45678");
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("We couldn’t reach your library");
  await expect(address).toHaveValue("http://127.0.0.1:45678");
  await address.fill(backend);
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(page.getByRole("button", { name: "Found", exact: true })).toBeVisible();
  await expect(page.getByText("Library found. You can use this address.")).toHaveCSS("color", "rgb(23, 107, 53)");
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByRole("button", { name: "OLED Black", exact: true }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByText("Library found. You can use this address.")).toHaveCSS("color", "rgb(134, 228, 164)");
  await address.fill(`${backend}/changed`);
  await expect(page.getByRole("button", { name: "Connect to library", exact: true })).toBeDisabled();
  await address.fill(backend);
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(page.getByRole("button", { name: "Found", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Connect to library", exact: true }).click();
  await expect(page.getByRole("heading", { name: "You’re all set." })).toBeVisible();
  await expect(page.getByText("Existing Suwayomi library", { exact: true })).toBeVisible();
  for (const viewport of [{ width: 1280, height: 650 }, { width: 320, height: 568 }]) {
    await page.setViewportSize(viewport);
    await expect(page.getByRole("button", { name: "Open my reading room" })).toBeInViewport({ ratio: 1 });
    await expectNoPageScroll();
  }
  await page.getByRole("button", { name: "Open my reading room" }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
});

test("Updates groups chapters by book, resumes saved progress, and confirms downloads", async ({ page }) => {
  const data = await fixture(page);
  const fetchedAt = Date.now() - 120_000;
  const chapters = [data.chapters[53], { ...data.chapters[52], isBookmarked: true }];
  const lastReadChapter = { ...data.chapters[50], lastReadAt: String(fetchedAt - 86_400_000) };
  const downloads: number[] = [];
  let queue: "QUEUED" | "DOWNLOADING" | "ERROR" | undefined;
  let manualChecks = 0;

  await page.route("**/api/graphql", async (route) => {
    const request = route.request().postDataJSON();
    switch (request.operationName) {
      case "GetUpdates": {
        const manga = { id: 10002, title: "Fixture comic", thumbnailUrl: "/demo/moonlit-courier.webp", inLibraryAt: String(fetchedAt - 172_800_000), lastReadChapter };
        const nodes = chapters.map((chapter, index) => ({ ...chapter, manga, fetchedAt: String(fetchedAt - index * 86_400_000) }));
        return route.fulfill({ json: { data: { chapters: { nodes, pageInfo: { hasNextPage: false, endCursor: null } } } } });
      }
      case "GetDownloadStatus":
        return route.fulfill({ json: { data: { downloadStatus: { state: "STARTED", queue: queue
          ? [{ state: queue, manga: { id: 10002, title: "Fixture comic" }, chapter: { id: chapters[0].id, name: chapters[0].name } }] : [] } } } });
      case "EnqueueChapterDownload":
        downloads.push(request.variables.input.id);
        queue = "QUEUED";
        return route.fulfill({ json: { data: { enqueueChapterDownload: { downloadStatus: { state: "STARTED" } } } } });
      case "UpdateLibrary":
        manualChecks++;
        return route.fulfill({ json: { data: await mockSdk.UpdateLibrary({ input: {} }) } });
      default:
        return route.fallback();
    }
  });

  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto("/updates");
  const book = page.getByRole("article", { name: "Fixture comic", exact: true });
  await expect(page.getByRole("button", { name: "Check for updates", exact: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Refresh feed", exact: true })).toHaveCount(1);
  await expect(page.getByText(/Library check results|chapters loaded/)).toHaveCount(0);
  await expect(book).toHaveCount(1);
  await expect(book.getByText("2 unread", { exact: true })).toBeVisible();
  await expect(book.getByText(/Latest: Chapter 54/)).toBeVisible();
  const newest = book.getByRole("group", { name: "Chapter 54", exact: true });
  const previous = book.getByRole("group", { name: "Chapter 53", exact: true });
  const expand = book.getByRole("button", { name: "Show chapters for Fixture comic" });
  await expect(expand).toHaveAttribute("aria-expanded", "false");
  const search = page.getByRole("searchbox", { name: "Search titles" });
  await search.fill("not in these updates");
  await expect(book).toHaveCount(0);
  await search.fill("Fixture");
  await expect(book).toHaveCount(1);
  await search.clear();
  await page.getByRole("button", { name: "Bookmarked", exact: true }).click();
  await expect(book.locator(".yomi-update-book-actions a")).toHaveAttribute("href", "/reader/53");
  await expand.click();
  await expect(newest).toHaveCount(0);
  await expect(previous).toBeVisible();
  await page.getByRole("button", { name: "Bookmarked", exact: true }).click();
  await expect(newest).toBeVisible();
  await expect(previous).toBeVisible();
  const rowColor = await newest.evaluate((row) => getComputedStyle(row).backgroundColor);
  await newest.hover();
  await expect(newest).not.toHaveCSS("background-color", rowColor);
  await expect(previous).toHaveCSS("background-color", rowColor);
  await page.mouse.move(1250, 240);
  await newest.getByRole("link", { name: "Read Chapter 54", exact: true }).press("Tab");
  await expect(newest.getByRole("button", { name: "Download Chapter 54", exact: true })).toBeFocused();
  await expect(newest).not.toHaveCSS("background-color", rowColor);
  const resume = book.getByRole("link", { name: "Resume Fixture comic, Chapter 51", exact: true });
  await expect(resume).toHaveAttribute("href", "/reader/51");

  await book.getByRole("button", { name: "Hide chapters for Fixture comic" }).click();
  await expect(newest).toHaveCount(0);
  await page.getByRole("button", { name: "Select chapters", exact: true }).click();
  await expect(newest.getByRole("checkbox")).toBeVisible();
  await expect(newest.getByRole("button", { name: "Download Chapter 54" })).toHaveCount(0);
  await page.getByRole("button", { name: "Done selecting", exact: true }).click();
  await book.getByRole("button", { name: "Show chapters for Fixture comic" }).click();

  expect(manualChecks).toBe(0);
  await page.getByRole("button", { name: "Check for updates", exact: true }).click();
  await expect.poll(() => manualChecks).toBe(1);
  await page.getByRole("button",{name:"Refresh feed",exact:true}).click();
  expect(manualChecks).toBe(1);
  await newest.getByRole("button", { name: "Download Chapter 54", exact: true }).click();
  await expect(newest.getByRole("img", { name: "Queued for download", exact: true })).toBeVisible();
  await expect.poll(() => downloads).toEqual([54]);
  await expect(newest.getByRole("img", { name: "Downloaded on server", exact: true })).toHaveCount(0);
  await expect(previous.getByRole("button", { name: "Download Chapter 53", exact: true })).toBeEnabled();

  queue = "DOWNLOADING";
  await expect(newest.getByRole("img", { name: "Downloading", exact: true })).toBeVisible({ timeout: 8000 });
  queue = "ERROR";
  await newest.getByRole("button", { name: "Retry download of Chapter 54", exact: true }).click({ timeout: 8000 });
  await page.getByRole("button",{name:"Retry on server",exact:true}).click();
  await expect(newest.getByRole("img", { name: "Queued for download", exact: true })).toBeVisible();
  await expect.poll(() => downloads).toEqual([54, 54]);
  chapters[0].isDownloaded = true;
  queue = undefined;
  await expect(newest.getByRole("img", { name: "Downloaded on server", exact: true })).toBeVisible({ timeout: 8000 });
  await expect(page).toHaveURL(/\/updates$/);

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await resume.click();
  await expect(page).toHaveURL(/\/reader\/51$/);
  await expect(page.locator('[id^="reader-page-"]').getByRole("img", { name: "Page 2", exact: true })).toBeVisible();
});

test("Book Details estimates a regular release from existing uploads without an extra request",async({page})=>{
  const data=await fixture(page);
  const now=new Date(2026,9,10,12);
  await page.clock.setFixedTime(now);
  data.chapters.forEach((row,index)=>row.uploadDate=String(now.getTime()-((99-index)*7+1)*86400000));
  let samples=0;
  await page.route("**/api/graphql",async route=>{
    const {operationName}=route.request().postDataJSON();
    if(operationName==="GetReleaseSample")samples++;
    if(operationName!=="GetMangaDetails")return route.fallback();
    const original=await mockSdk.GetMangaDetails({id:10002});
    await route.fulfill({json:{data:{manga:{...original.manga,status:"ONGOING",inLibrary:true,initialized:true,chapters:{nodes:data.chapters}}}}});
  });
  await page.goto("/manga/10002");
  await expect(page.getByRole("link",{name:/Estimated next release/})).toContainText("Oct 16");
  expect(samples).toBe(0);
});
