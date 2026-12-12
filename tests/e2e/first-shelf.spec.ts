import { expect, test, type Page } from "@playwright/test";
import { mockSdk } from "../../src/api/graphql/mockSdk";

const server = "http://127.0.0.1:45791";
async function openShelf(page: Page, mode: "empty" | "resume" | "new" | "failed" | "finished" | "hidden" | "desktop") {
  await page.addInitScript(({ server, mode }) => {
    const marker = "11111111-1111-4111-8111-111111111111";
    localStorage.setItem("yomikura-library-sessions-v1", JSON.stringify({ [server]: { marker } }));
    if (!localStorage.getItem("yomikura-settings")) localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0,
      state: { serverBaseUrl: server, mockMode: false, themeMode: "dark", connectionStatus: "connected",
        showReadingSpirit: mode !== "hidden", autoDownloadCount: 0 } }));
  }, { server, mode });
  await page.route("**/api/graphql", async route => {
    const { operationName: name, variables } = route.request().postDataJSON();
    const chapter = { id: 42, name: "A first meeting", mangaId: 7, chapterNumber: 1, sourceOrder: 1,
      isRead: mode === "finished", lastPageRead: mode === "resume" ? 1 : 0, pageCount: 4, lastReadAt: String(Date.now()) };
    const book = { id: 7, title: "The Paper Garden", author: "Yomikura", genre: ["Fantasy"], thumbnailUrl: "/demo/paper-garden.webp",
      unreadCount: chapter.isRead ? 0 : 1, downloadCount: 0, chapters: { totalCount: 1 }, categories: { nodes: [] },
      lastReadChapter: mode === "resume" || mode === "finished" ? chapter : null };
    const nodes = ["empty", "hidden", "desktop"].includes(mode) ? [] : [book];
    const pageInfo = { hasNextPage: false, endCursor: null };
    if (name === "GetReadingChapters" && mode === "failed") return route.abort();
    const method = (mockSdk as unknown as Record<string, (args: unknown) => Promise<unknown>>)[name];
    const data = name === "GetLibrary" ? { mangas: { nodes, pageInfo, totalCount: nodes.length } }
      : name === "GetReadingChapters" ? { chapters: { nodes: [chapter], pageInfo, totalCount: 1 } }
      : name === "GetServerSettings" ? { settings: { localSourcePath: "/server/local" } }
      : method ? await method(variables ?? {}) : { __typename: "Query" };
    await route.fulfill({ json: { data } });
  });
  await page.goto("/library");
  await expect(page.locator(".first-shelf")).toBeVisible();
}

test("an empty web shelf explains server import and returns from demo to the original server", async ({ page }) => {
  await openShelf(page, "empty");
  const local = page.getByRole("button", { name: /Open local comics/ });
  await local.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Local comics" });
  await expect(dialog).toContainText("/server/local");
  await expect(dialog.locator('input[type="file"]')).toHaveCount(0);
  await expect(dialog.getByRole("link", { name: "Open Local source" })).toHaveAttribute("href", "/browse/0");
  await page.keyboard.press("Escape");
  await expect(local).toBeFocused();
  await page.getByRole("button", { name: "Try the demo library" }).click();
  await expect(page.locator(".yomi-demo-notice")).toBeVisible();
  await expect(page.locator(".first-shelf")).toHaveCount(0);
  await page.getByRole("button", { name: "Connect your library" }).click();
  await expect(local).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("yomikura-settings")!).state.serverBaseUrl)).toBe(server);
});

test("narrow layouts keep the original mascot and all actions reachable", async ({ page }) => {
  await openShelf(page, "empty");
  for (const [width, height] of [[320, 568], [390, 844], [1280, 720], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await expect(page.locator(".shelf-painting img")).toHaveAttribute("src", "identity/spirit-reading-ember.webp");
    await expect(page.getByRole("button", { name: "Try the demo library" })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.getByRole("button", { name: "Switch light and dark" }).click();
  await expect(page.locator(".shelf-painting")).toHaveCSS("background-image", /first-shelf-day/);
  await page.getByRole("button", { name: "Search and organize library" }).click();
  await expect(page.getByRole("searchbox", { name: "Search library" })).toBeVisible();
});

test("hiding the reading spirit retains the first-book actions", async ({ page }) => {
  await openShelf(page, "hidden");
  await expect(page.locator(".shelf-painting")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Discover books" })).toHaveAttribute("href", "/browse/sources");
});

for (const [mode, action] of [["new", "Start reading"], ["resume", "Resume"], ["finished", "Read again"]] as const) {
  test("single book shelf offers " + action, async ({ page }) => {
    await openShelf(page, mode);
    await expect(page.getByRole("link", { name: action, exact: true })).toHaveAttribute("href", "/reader/42");
    await expect(page.getByRole("link", { name: "Book details" })).toHaveAttribute("href", "/manga/7");
    if (mode === "resume") await expect(page.locator(".shelf-feature")).toContainText("Page 2 of 4");
  });
}

test("a missing chapter list never creates a speculative reader link", async ({ page }) => {
  const failed = page.waitForEvent("requestfailed", req => req.postData()?.includes("GetReadingChapters") ?? false);
  await openShelf(page, "failed");
  await failed;
  await expect(page.locator('.shelf-feature a[href^="/reader/"]')).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Book details" })).toBeVisible();
});
