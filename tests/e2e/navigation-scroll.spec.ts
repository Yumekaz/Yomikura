import { goToReaderPage } from "../../scripts/fixtures/reader-controls.mjs";
import { expect, test } from "@playwright/test";
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: { mockMode: true, serverBaseUrl: "http://127.0.0.1:4567", connectionStatus: "connected", autoDeleteReadChapters: false, autoDownloadCount: 0 } })));
});
test("desktop Settings stays local to the current book and returns focus on close", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  await page.goto("/manga/10001"); await expect(page.getByText("My notes", { exact: false })).toBeVisible();
  const overview = page.getByRole("region", { name: "[Demo] The Paper Garden", exact: true });
  const scrollPosition = () => overview.evaluate(element => element.scrollTop);
  await overview.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await expect.poll(scrollPosition).toBeGreaterThan(0);
  const position = await scrollPosition();
  const settings = page.getByRole("link", { name: "Settings", exact: true });
  await settings.click();
  const dialog = page.getByRole("dialog", { name: "Settings", exact: true });
  await expect(dialog).toBeInViewport();
  await expect(dialog.getByRole("combobox", { name: "Search settings" })).toBeFocused();
  await expect.poll(scrollPosition).toBe(position);
  await dialog.getByRole("button", { name: "Reader", exact: true }).click();
  await expect(dialog.getByRole("combobox", { name: "Reader background" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(settings).toBeFocused();
  await expect(page.getByRole("heading", { name: "[Demo] The Paper Garden", exact: true })).toHaveCount(1);
  await expect.poll(scrollPosition).toBe(position);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});
test("switching settings sections starts at their heading after a long preferences page", async ({ page }) => {
  await page.goto("/settings/reader"); await expect(page.getByRole("combobox", { name: "Reader background", exact: true })).toBeVisible();
  await page.mouse.move(850, 500); await page.mouse.wheel(0, 2200); await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(400);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("button", { name: "Appearance", exact: true })).toBeInViewport(); await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

test("the book Back control restores the library's active search", async ({ page }) => {
  await page.goto("/library");
  const search = page.getByRole("searchbox", { name: "Search library", exact: true });
  await search.fill("Paper Garden");
  const book = page.locator(".yomi-book").and(page.getByRole("link", { name: "[Demo] The Paper Garden", exact: true }));
  await book.click();
  await page.getByRole("link", { name: "Back to library", exact: true }).click();
  await expect(search).toHaveValue("Paper Garden");
  await expect(book).toBeFocused();
});

test("the book Back control restores a filtered History list", async ({ page }) => {
  await page.goto("/reader/20001");
  await goToReaderPage(page, 2);
  await page.getByRole("link", { name: "Back to manga details", exact: true }).click();
  await page.getByRole("link", { name: "History", exact: true }).click();
  const search = page.getByRole("searchbox", { name: "Search reading history", exact: true });
  const book = page.locator(".yomi-history-title").filter({ hasText: "Paper Garden" });
  await search.fill("Paper Garden");
  await book.click();
  await page.getByRole("link", { name: "Back to history", exact: true }).click();
  await expect(search).toHaveValue("Paper Garden");
  await expect(book).toBeFocused();
});

for (const [path, title] of [
  ["/retired/reading-page", "Page not found"],
  ["/manga/10001-old", "Invalid book link"],
  ["/reader/2147483648", "Invalid chapter link"],
]) test(`an obsolete or malformed link can recover from ${path}`, async ({ page }) => {
  await page.goto(path);
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Open library", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
});
