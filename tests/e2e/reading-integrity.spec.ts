import { chooseOption } from "./fixtures/themedSelect";
import { expect, test } from "@playwright/test";
import { expectReaderPage, goToReaderPage } from "../../scripts/fixtures/reader-controls.mjs";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/graphql", (route) => route.abort());
  await page.goto("/library");
  await page.getByRole("button", { name: /Explore Demo Library/ }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
});

test("demo bookmark and unfinished last page survive reading, reloading and unbookmarking", async ({ page }) => {
  await page.goto("/manga/10001");
  const row = page.locator(".yomi-chapter-row");
  const marked = row.getByLabel("Bookmarked", { exact: true });
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Bookmark", exact: true }).click();
  await expect(marked).toBeVisible();
  await page.getByRole("link", { name: "Start reading", exact: true }).click();
  await goToReaderPage(page, 2);
  await expectReaderPage(page, 2);
  await page.getByRole("link", { name: "Back to manga details", exact: true }).click();
  await expect(row).toContainText("Page 2 of 2");
  await expect(marked).toBeVisible();
  await page.reload();
  await expect(marked).toBeVisible();
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: /Remove bookmark|Unbookmark/i }).click();
  await expect(marked).toHaveCount(0);
  await expect(row).toContainText("Page 2 of 2");
  await page.goto("/history");
  const history = page.locator(".yomi-history-row").filter({ hasText: "The Paper Garden" });
  await expect(history).toContainText("Page 2 of 2");
  await expect(history).not.toContainText("100% read");
  await history.locator(".yomi-history-title").click();
  await page.getByRole("link", { name: "Resume", exact: true }).click();
  await expectReaderPage(page, 2);
});

test("Book Details returns to the originating Updates list", async ({ page }) => {
  await page.goto("/updates");
  const status = page.getByLabel("Reading status", { exact: true });
  await chooseOption(status, "unread");
  const book = page.locator(".yomi-update-book").filter({ hasText: "The Paper Garden" });
  await book.getByRole("heading").getByRole("link").click();
  await page.getByRole("link", { name: "Back to updates", exact: true }).click();
  await expect(page).toHaveURL(/\/updates$/);
  await expect(status).toHaveAttribute("data-value", "unread");
  await expect(book).toBeVisible();
});

test("demo bookmark membership survives reload and a completed chapter stays complete", async ({ page }) => {
  await page.goto("/manga/10001");
  const row = page.locator(".yomi-chapter-row");
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Mark read", exact: true }).click();
  const reread = page.getByRole("link", { name: "Read again", exact: true });
  await expect(reread).toBeVisible();
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Bookmark", exact: true }).click();
  await expect(row.getByLabel("Bookmarked", { exact: true })).toBeVisible();
  await page.reload();
  await expect(reread).toBeVisible();
  await page.goto("/library");
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByRole("button", { name: "Bookmarked: Yes", exact: true }).click();
  await expect(page.locator(".yomi-book")).toHaveCount(1);
  await expect(page.locator(".yomi-book")).toContainText("The Paper Garden");
  await expect(page.locator(".yomi-book")).not.toHaveAttribute("aria-describedby", "unread-10001");
});

test("compact navigation keeps Downloads on one line at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const label = page.getByRole("navigation", { name: "Mobile navigation" }).getByText("Downloads", { exact: true });
  await expect(label).toBeVisible();
  expect(await label.evaluate((el) => el.clientHeight <= Math.ceil(parseFloat(getComputedStyle(el).lineHeight)))).toBe(true);
});
