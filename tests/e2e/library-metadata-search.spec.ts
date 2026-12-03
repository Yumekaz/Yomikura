import { expect, test } from "@playwright/test";
import { mockSdk } from "../../src/api/graphql/mockSdk";
import { chooseOption } from "./fixtures/themedSelect";
import { installTrackerFixture, trackerBackend, trackerFixture } from "./fixtures/tracking";

test("combines saved book details across library pages and follows links from the book", async ({ page }) => {
  const marker = "11111111-1111-4111-8111-111111111111";
  await installTrackerFixture(page, [trackerFixture()]);
  const filler = Array.from({ length: 250 }, (_, index) => ({
    id: index + 10, title: `Filler ${index + 1}`, unreadCount: 1, downloadCount: 0, thumbnailUrl: null, categories: { nodes: [] },
  }));
  const common = { unreadCount: 1, downloadCount: 0, thumbnailUrl: null, categories: { nodes: [] } };
  const tracked = { ...common, id: 501, title: "Astral Drama", author: "Mira & Co.", artist: "Aki",
    genre: ["Science Fiction", "Drama"], sourceId: "9007199254740993", source: { name: "Nebula" }, trackRecords: { totalCount: 1 } };
  const untracked = { ...tracked, id: 502, title: "Zodiac Drama", author: "Aki", artist: "Mira & Co.", trackRecords: { totalCount: 0 } };
  const anotherGenre = { ...tracked, id: 503, title: "Cloud Folktale", genre: ["Fantasy"] };
  const requested = new Set<number>();
  let online = true;
  await page.route(trackerBackend + "/api/graphql", async (route) => {
    if (!online) return route.abort("connectionrefused");
    const { operationName, variables = {} } = route.request().postDataJSON();
    if (operationName === "YomikuraLibraryIdentity") return route.fulfill({ json: { data: { metas: { nodes: [{ key: "yomikura.library.identity.v1", value: marker }] } } } });
    if (operationName === "GetLibrary") {
      const start = Number(variables.after ?? 0);
      requested.add(start);
      const rows = [...filler, tracked, untracked, anotherGenre], next = Math.min(start + variables.first, rows.length);
      return route.fulfill({ json: { data: { mangas: { totalCount: rows.length, nodes: rows.slice(start, next),
        pageInfo: { hasNextPage: next < rows.length, endCursor: String(next) } } } } });
    }
    if (operationName === "GetMangaDetails" && variables.id === tracked.id) {
      const base = (await mockSdk.GetMangaDetails({ id: 10001 })).manga;
      return route.fulfill({ json: { data: { manga: { ...base, ...tracked, chapters: { nodes: base.chapters.edges.map(({ node }) => node) } } } } });
    }
    await route.fallback();
  });
  await page.goto("/library?genre=Science+Fiction");
  await expect(page.getByRole("link", { name: "Astral Drama", exact: true })).toBeVisible({ timeout: 15000 });
  await expect(page.getByRole("link", { name: "Zodiac Drama", exact: true })).toBeVisible();
  expect([...requested]).toEqual([0, 250]);
  await page.getByRole("searchbox", { name: "Creator", exact: true }).fill("mira & co.");
  await chooseOption(page.getByRole("combobox", { name: "Source", exact: true }), "9007199254740993");
  await chooseOption(page.getByRole("combobox", { name: "Tracking status", exact: true }), "tracked");
  await expect(page.getByRole("link", { name: "Zodiac Drama", exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: "Astral Drama", exact: true }).click();
  const genre = page.getByRole("link", { name: "Drama", exact: true });
  const creator = page.getByRole("link", { name: "Mira & Co.", exact: true });
  const source = page.getByRole("link", { name: "Nebula", exact: true });
  await expect(creator).toHaveAttribute("href", "/library?creator=Mira+%26+Co.");
  await expect(source).toHaveAttribute("href", "/library?source=9007199254740993");
  await genre.click();
  await expect(page).toHaveURL(/\/library\?genre=Drama$/);
  await expect(page.getByRole("link", { name: "Astral Drama", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Cloud Folktale", exact: true })).toHaveCount(0);
  await chooseOption(page.getByRole("combobox", { name: "Tracking status", exact: true }), "untracked");
  online = false;
  await page.reload();
  await expect(page.getByText(/Filtering the book details saved on this device/)).toBeVisible({ timeout: 20000 });
  await expect(page.getByRole("link", { name: "Zodiac Drama", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Astral Drama", exact: true })).toHaveCount(0);
});
