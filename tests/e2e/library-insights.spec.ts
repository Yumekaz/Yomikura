import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mockSdk } from "../../src/api/graphql/mockSdk";
import { chooseOption } from "./fixtures/themedSelect";
test.use({ serviceWorkers: "block" });
const server = "http://127.0.0.1:45677";
async function fixture(page: Page, options: { incomplete?: boolean; rejectOrder?: boolean; light?: boolean } = {}) {
  await page.clock.setFixedTime(new Date("2026-10-10T12:00:00Z"));
  const categories = [{ id: 1, name: "Reading", order: 1 }, { id: 2, name: "Favorites", order: 2 }];
  const book = { id: 10001, title: "Weekly Lantern", thumbnailUrl: "/demo/paper-garden.webp", status: "ONGOING", genre: ["Fantasy"], unreadCount: 40, downloadCount: 3, lastReadChapter: { id: 20001 }, chapters: { totalCount: 100 }, trackRecords: { totalCount: 1 }, categories: { nodes: [{ id: 1, name: "Reading" }] } };
  const books = [book, { ...book, id: 10002, title: "Finished Garden", status: "COMPLETED", chapters: { totalCount: 20 }, unreadCount: 0, downloadCount: 0, trackRecords: { totalCount: 0 }, categories: { nodes: [{ id: 2, name: "Favorites" }] } }];
  const samples: number[] = [], moves: unknown[] = [];
  await page.addInitScript(({ server, light }) => { localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: { serverBaseUrl: server, mockMode: false, connectionStatus: "connected", themeMode: light ? "light" : "dark", colorPalette: light ? "moonstone" : "ember", profiles: [{ id: "one", name: "Reading library", url: server }], activeProfileId: "one" } })); }, { server, light: options.light });
  await page.route("**/api/graphql", async (route) => {
    const { operationName, query, variables = {} } = route.request().postDataJSON(), name = operationName || /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1]; let data: unknown;
    if (name === "GetLibraryInsights" || name === "GetLibrary") data = { mangas: { nodes: options.incomplete ? [book] : books, totalCount: 2, pageInfo: { hasNextPage: !!options.incomplete, endCursor: options.incomplete ? "repeated" : null } } };
    else if (name === "GetReleaseSample") { samples.push(variables.id); data = { chapters: { nodes: ["2026-10-08", "2026-10-01", "2026-09-24", "2026-09-17"].map((date, index) => ({ chapterNumber: 4 - index, uploadDate: `${date}T08:00:00Z` })) } }; }
    else if (name === "GetUpdates") data = { chapters: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [{ id: 20001, mangaId: 10001, name: "Chapter 4", chapterNumber: 4, isRead: false, lastPageRead: 3, pageCount: 20, isDownloaded: true, fetchedAt: "2026-10-10T11:00:00Z", uploadDate: "2026-10-08T08:00:00Z", scanlator: "Original source", manga: { ...book, inLibraryAt: "2026-01-01T00:00:00Z" } }] } };
    else if (name === "GetCategories") data = { categories: { nodes: [{ id: 0, name: "Default", order: 0 }, ...categories] } };
    else if (name === "UpdateCategoryOrder") { moves.push(variables.input); if (!options.rejectOrder) { const index = categories.findIndex((item) => item.id === variables.input.id); const [item] = categories.splice(index, 1); categories.splice(variables.input.position - 1, 0, item); categories.forEach((item, index) => item.order = index + 1); } data = { updateCategoryOrder: { categories } }; }
    else { const method = (mockSdk as unknown as Record<string, (value: unknown) => Promise<unknown>>)[name]; data = method ? await method(variables) : { __typename: "Query" }; }
    await route.fulfill({ json: { data } });
  });
  return { samples, moves, categories };
}
test("statistics use the entire library and keep server and device counts separate", async ({ page }) => {
  await fixture(page); await page.goto("/statistics"); const grid = page.locator("dl");
  await expect(grid.locator("div").filter({ has: page.getByText("Unread chapters", {exact:true}) }).locator("dd")).toHaveText("40");
  await expect(grid.locator("div").filter({ has: page.locator("dt", { hasText: "Chapters read" }) }).locator("dd")).toHaveText("80");
  await expect(grid.locator("div").filter({ has: page.locator("dt", { hasText: "Saved on the server" }) }).locator("dd")).toHaveText("3");
  await expect(grid.locator("div").filter({ has: page.locator("dt", { hasText: "Saved on this device" }) }).locator("dd")).toHaveText("0");
  await expect(grid.locator("div").filter({ has: page.getByText("Books in Reading", { exact: true }) }).locator("dd")).toHaveText("1");
  await expect(grid.locator("div").filter({ has: page.getByText("Books in Completed", { exact: true }) }).locator("dd")).toHaveText("1");
});
test("calendar estimates are selectable, filterable and exclude completed publications", async ({ page }) => {
  const data = await fixture(page); await page.goto("/upcoming"); const day = page.getByRole("button", { name: /Thursday, October 15, 2026, 1 estimated releases/ });
  await day.click(); await expect(day).toHaveAttribute("aria-pressed", "true"); await expect(page.getByRole("link", { name: /Weekly Lantern Estimated/ })).toBeVisible(); expect(data.samples).toEqual([10001]);
  await page.getByText("Filter collections", { exact: true }).click(); await page.getByRole("button", { name: "Reading: any", exact: true }).click(); await page.getByRole("button", { name: "Reading: include", exact: true }).click();
  await expect(page.getByText(/0 of 0 eligible books checked/)).toBeVisible(); await expect(page.getByRole("link", { name: /Weekly Lantern Estimated/ })).toHaveCount(0);
});
test("an incomplete library never becomes a false statistics total", async ({ page }) => {
  await fixture(page, { incomplete: true }); await page.goto("/statistics"); await expect(page.getByRole("alert")).toContainText("complete library couldn’t be loaded"); await expect(page.locator("dl")).toHaveCount(0);
});
test("updates show partial progress and truthful server availability", async ({ page }) => {
  await fixture(page); await page.goto("/updates");
  await page.getByRole("button", { name: /Show chapters for/ }).click();
  await expect(page.getByText("Page 4 of 20", { exact: true })).toBeVisible(); await expect(page.getByText("On server", { exact: true })).toBeVisible(); await expect(page.getByText("On this device", { exact: true })).toHaveCount(0);
});

test.describe("Updates across a local clock change", () => {
  test.use({ timezoneId: "America/New_York" });
  test("local day labels roll over and empty filters preserve pagination", async ({ page }) => {
    await fixture(page);
    await page.clock.install({ time: new Date("2026-03-09T03:59:00Z") });
    await page.route("**/api/graphql", async (route) => {
      const request = route.request().postDataJSON();
      const entry = (id: number, title: string, fetchedAt: string, isRead = false) => ({
        id, name: "Chapter 1", chapterNumber: 1, mangaId: id, isRead, lastPageRead: 0, pageCount: 3, isDownloaded: false,
        fetchedAt, uploadDate: fetchedAt, manga: { id, title, inLibraryAt: "2026-01-01T00:00:00Z" },
      });
      if (request.operationName === "GetUpdates") {
        const older = !!request.variables?.after;
        const nodes = older ? [entry(10003, "Older finished title", "2026-03-01T16:00:00Z", true)] : [
          entry(10001, "Sunday after midnight", "2026-03-08T05:15:00Z"),
          entry(10002, "Late Saturday", "2026-03-08T04:40:00Z"),
        ];
        await route.fulfill({ json: { data: { chapters: { nodes, pageInfo: { hasNextPage: !older, endCursor: older ? null : "older" } } } } });
      } else await route.fallback();
    });
    await page.goto("/updates");
    const group = (name: string) => page.getByRole("region", { name, exact: true });
    await expect(group("Today")).toContainText("Sunday after midnight");
    await expect(group("Yesterday")).toContainText("Late Saturday");
    await page.clock.fastForward(70_000);
    await expect(group("Yesterday")).toContainText("Sunday after midnight");
    await expect(group("Last 7 days")).toContainText("Late Saturday");
    await chooseOption(page.getByRole("combobox", { name: "Reading status", exact: true }), "read");
    await expect(page.getByRole("heading", { name: "No matching chapters in the loaded pages" })).toBeVisible();
    await page.getByRole("button", { name: "Load older chapters", exact: true }).click();
    await expect(group("Older")).toContainText("Older finished title");
  });
});
test("category order has keyboard accessible controls and confirmed backend positions", async ({ page }) => {
  const data = await fixture(page); await page.goto("/library"); await page.getByRole("button", { name: "Library actions", exact: true }).click(); await page.getByRole("button", { name: "Manage collections", exact: true }).click();
  const manager = page.getByRole("dialog", { name: "Manage Categories" }); await expect(manager.getByRole("button", { name: "Move Reading up", exact: true })).toBeDisabled();
  await manager.getByRole("button", { name: "Move Favorites up", exact: true }).click(); await expect.poll(() => data.moves).toEqual([{ id: 2, position: 1 }]); await expect(manager.getByRole("button", { name: "Move Favorites up", exact: true })).toBeDisabled();
  await expect(manager.getByRole("button", { name: "Delete category Default", exact: true })).toHaveCount(0);
});
test("a rejected category reorder leaves the saved order intact", async ({ page }) => {
  await fixture(page, { rejectOrder: true }); await page.goto("/library"); await page.getByRole("button", { name: "Library actions", exact: true }).click(); await page.getByRole("button", { name: "Manage collections", exact: true }).click(); await page.getByRole("button", { name: "Move Favorites up", exact: true }).click(); await expect(page.getByRole("alert")).toContainText("order wasn’t confirmed"); await expect(page.getByRole("button", { name: "Move Reading up", exact: true })).toBeDisabled();
});
for (const light of [false, true]) test(`insights remain accessible in ${light ? "light" : "dark"} mode`, async ({ page }) => {
  await fixture(page, { light }); await page.goto("/upcoming"); await expect(page.getByText(/1 of 1 eligible books checked/)).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  const settingsLink = page.getByRole("link", { name: "Settings", exact: true });
  await settingsLink.click();
  const settingsWindow = page.getByRole("dialog", { name: "Settings", exact: true });
  await settingsWindow.getByRole("combobox", { name: "Search settings" }).fill("reading time");
  await settingsWindow.getByRole("option", { name: "Statistics", exact: true }).click();
  await expect(settingsWindow.getByRole("heading", { name: "Statistics", exact: true })).toBeVisible();
  await expect(settingsWindow.getByText("Books in your library", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(settingsLink).toBeFocused();
  await expect(page).toHaveURL(/\/upcoming$/);

  await page.setViewportSize({ width: 430, height: 932 });
  expect(await page.locator("body").evaluate((element) => element.scrollWidth <= window.innerWidth)).toBe(true);
  const navigation = page.getByRole("navigation", { name: "Mobile navigation", exact: true });
  await expect(navigation.getByRole("link")).toHaveCount(4);
  await navigation.getByRole("button", { name: "More", exact: true }).click();
  const more = page.getByRole("dialog", { name: "More destinations", exact: true });
  expect((await new AxeBuilder({ page }).include("#compact-destinations").analyze()).violations).toEqual([]);
  await more.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Statistics", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Statistics", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Active reading time", exact: true })).toBeVisible();
  await expect(page.getByText("Books in your library", { exact: true })).toBeVisible();
  expect(await page.locator("body").evaluate((element) => element.scrollWidth <= window.innerWidth)).toBe(true);
  expect((await new AxeBuilder({ page }).include('[aria-label="Mobile navigation"]').analyze()).violations).toEqual([]);
});

test("week navigation, day selection and Today preserve the calendar on Back",async({page})=>{
  await fixture(page);
  await page.goto("/upcoming");
  await page.getByRole("button",{name:"Week view",exact:true}).click();
  const dates=page.getByRole("group",{name:"Calendar dates"});
  await expect(dates.getByRole("button")).toHaveCount(7);
  await page.getByRole("button",{name:"Next week"}).click();
  await dates.getByRole("button",{name:/Thursday, October 15, 2026, 1 estimated/}).click();
  await page.getByRole("link",{name:/Weekly Lantern Estimated/}).click();
  await page.goBack();
  await expect(dates.getByRole("button")).toHaveCount(7);
  await expect(dates.getByRole("button",{name:/Thursday, October 15/})).toHaveAttribute("aria-pressed","true");
  await page.getByRole("button",{name:"Today",exact:true}).click();
  await expect(dates.getByRole("button",{name:/Saturday, October 10/})).toHaveAttribute("aria-current","date");
});
