import { expect, test, type Page } from "@playwright/test";
import { mockSdk } from "../../src/api/graphql/mockSdk";
import { chooseOption } from "./fixtures/themedSelect";

const backend = "http://127.0.0.1:45678";

async function historyFixture(page: Page) {
  const writes: string[] = [];
  await page.addInitScript((serverBaseUrl) => localStorage.setItem("yomikura-settings", JSON.stringify({ state: { serverBaseUrl, connectionStatus: "connected", mockMode: false }, version: 0 })), backend);
  await page.route("**/api/graphql", async (route) => {
    if (new URL(route.request().url()).origin !== backend) return route.abort("connectionrefused");
    const { query, variables, operationName } = route.request().postDataJSON();
    const name = operationName || /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1] || "ConnectionTest";
    if (query.trim().startsWith("mutation")) writes.push(name);
    const chapter = (id: number, mangaId: number, title: string, isRead: boolean) => ({
      id, mangaId, name: "Chapter 2", chapterNumber: 2, isRead, isBookmarked: true, pageCount: 10, lastPageRead: 3,
      sourceOrder: 2, lastReadAt: String(Date.now() - id), manga: { id: mangaId, title, thumbnailUrl: "/placeholder-cover.svg" },
    });
    const saved = chapter(51, 10002, "Saved comic", true);
    const visiting = chapter(61, 10003, "Visiting comic", false);
    let data: unknown;
    if (name === "GetHistory") data = { chapters: { pageInfo: { hasNextPage: false }, nodes: [saved, visiting] } };
    else if (name === "GetLibrary") data = { mangas: { totalCount: 1, pageInfo: { hasNextPage: false }, nodes: [{ ...saved.manga, unreadCount: 0 }] } };
    else if (name === "GetReadingChapters") data = { chapters: { totalCount: 1, pageInfo: { hasNextPage: false }, nodes: [saved] } };
    else {
      const handler = (mockSdk as unknown as Record<string, (variables: unknown) => Promise<unknown>>)[name];
      data = handler ? await handler(variables) : { __typename: "Query" };
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto("/history");
  return writes;
}

test("library membership combines with chapter state and keeps the outside-library heart", async ({ page }) => {
  const writes = await historyFixture(page);
  const rows = page.locator(".yomi-history-row");
  const membership = page.getByRole("combobox", { name: "Library membership" });
  await expect(rows).toHaveCount(2);
  await expect(rows.getByRole("button", { name: "Add Visiting comic to library" })).toBeVisible();
  await chooseOption(membership, "library");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Saved comic");
  await page.getByRole("button", { name: "In progress", exact: true }).click();
  await expect(rows).toHaveCount(0);
  await chooseOption(membership, "outside");
  await expect(rows).toHaveCount(1);
  await expect(rows.getByRole("button", { name: "Add Visiting comic to library" })).toBeVisible();
  expect(writes).toEqual([]);
});

test("history menu keyboard restores focus, confirms reset separately, and can reopen the last chapter", async ({ page }) => {
  const writes = await historyFixture(page);
  const trigger = page.getByRole("button", { name: "History actions for Saved comic" });
  const menu = page.getByRole("menu", { name: "History actions for Saved comic" });
  await page.getByRole("button", { name: "Open next chapter after Chapter 2" }).first().click();
  await expect(page.getByText("No next chapter matches this title's order and filters.")).toBeVisible();
  await expect(page).toHaveURL(/\/history$/);
  await trigger.press("ArrowDown");
  const reread = menu.getByRole("menuitem", { name: "Read again" });
  await expect(reread).toBeFocused();
  await reread.press("Escape");
  await expect(trigger).toBeFocused();
  await trigger.press("Enter");
  await reread.press("End");
  const reset = menu.getByRole("menuitem", { name: "Reset chapter progress" });
  await expect(reset).toBeFocused();
  await reset.press("Enter");
  const confirmation = page.getByRole("alertdialog", { name: "Reset reading progress?" });
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole("button", { name: "Cancel" }).click();
  expect(writes).toEqual([]);
  await trigger.press("Enter");
  await reread.press("Enter");
  await expect(page).toHaveURL(/\/reader\/51$/);
});
