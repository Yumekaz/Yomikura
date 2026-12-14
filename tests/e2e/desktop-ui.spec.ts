import { goToReaderPage } from "../../scripts/fixtures/reader-controls.mjs";
import { chooseOption } from "./fixtures/themedSelect";
import { expect, test } from "@playwright/test";

const tinyImage = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="480"><rect width="320" height="480" fill="#242831"/><path d="M70 100h180v280H70z" fill="#e9e3da"/><path d="M100 145h120v18H100zm0 46h120v18H100zm0 46h120v18H100z" fill="#e5483f"/></svg>'
);

async function enterDemo(page: import("@playwright/test").Page) {
  // Keep UI journeys deterministic when a developer has a local Suwayomi
  // engine running. These tests exercise the sandbox, not a personal library.
  await page.route("**/api/graphql", (route) => route.abort());
  await page.route("https://images.unsplash.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "image/svg+xml", body: tinyImage })
  );
  await page.goto("/library");
  const demoButton = page.getByRole("button", { name: "Explore Demo Library" });
  await expect(demoButton).toBeVisible({ timeout: 15_000 });
  await demoButton.click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "[Demo] Moonlit Courier", exact: true })).toBeVisible();
}

test("default onboarding uses the Ink and Ember identity", async ({ page }) => {
  // A real local engine may be running on a developer machine. This test is
  // specifically about the clean first-run surface, not that machine's state.
  await page.route("**/api/graphql", (route) => route.abort());
  await page.goto("/library");
  const demoButton = page.getByRole("button", { name: "Explore Demo Library" });
  await expect(demoButton).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Skip to library setup" }).click();
  await expect(page.getByRole("link", { name: "Download Yomikura Desktop" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Connect to library", exact: true })).toHaveCSS("background-color", "rgb(173, 57, 43)");
  await expect(demoButton).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  const brandAccent = await page.locator(".yomi-onboarding").evaluate((element) => getComputedStyle(element).getPropertyValue("--yomi-signature").trim());
  expect(brandAccent).toBe("145, 60, 44");
});

test("System Light uses the day painting with the saved Pure Black preference", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await enterDemo(page);
  await page.goto("/settings/appearance");
  await page.getByRole("button", { name: "System", exact: true }).click();
  await page.getByRole("checkbox", { name: "Pure black in dark mode" }).check();
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Connect your library" }).click();

  const artwork = page.locator(".yomi-sanctuary-art img");
  await expect.poll(() => artwork.evaluate((img: HTMLImageElement) => img.currentSrc)).toContain("/identity/sanctuary-ember-day.webp");
  await expect(artwork).toHaveCSS("filter", "none");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => artwork.evaluate((img: HTMLImageElement) => img.currentSrc)).toContain("/identity/sanctuary-ember.webp");
  await expect(artwork).toHaveCSS("filter", "brightness(0.72)");
});

test("desktop shell keeps one clear navigation hierarchy", async ({ page }) => {
  await enterDemo(page);
  await expect(page.getByRole("link", { name: "Library", exact: true })).toHaveCount(1);
  await expect(page.getByRole("link", { name: "History", exact: true })).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Discover", exact: true })).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Extensions", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Settings", exact: true })).toHaveCount(1);

  const layout = await page.evaluate(() => {
    const sidebar = document.querySelector<HTMLElement>(".yomi-sidebar");
    return {
      sidebarWidth: sidebar?.getBoundingClientRect().width,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      bodyBackground: getComputedStyle(document.body).backgroundColor,
    };
  });
  expect(layout.sidebarWidth).toBe(240);
  expect(layout.overflow).toBeLessThanOrEqual(0);
  expect(layout.bodyBackground).toBe("rgb(17, 15, 13)");
});

test("demo mode explains its boundary and exits directly into server setup", async ({ page }) => {
  await enterDemo(page);
  await expect(page.locator(".yomi-demo-notice")).toBeVisible();
  await page.getByRole("button", { name: "Connect your library" }).click();
  await expect(page).toHaveURL(/\/library$/);
  await expect(page.getByRole("heading", { name: "Make yourself at home.", exact: true })).toBeVisible();
  await expect(page.locator(".yomi-demo-notice")).toHaveCount(0);
});

test("keyboard users can skip directly to the main content", async ({ page }) => {
  await enterDemo(page);
  const skipLink = page.getByRole("link", { name: "Skip to content" });
  await page.keyboard.press("Tab");
  await expect(skipLink).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main-content")).toBeFocused();
});

test("history and settings remain usable through real navigation", async ({ page }) => {
  await enterDemo(page);
  await page.getByRole("link", { name: "History", exact: true }).click();
  await expect(page.getByRole("heading", { name: "History", exact: true })).toBeVisible();
  await expect(page.locator("article.yomi-history-row").first()).toBeVisible();

  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Advanced", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Developer and recovery tools", exact: true })).toBeVisible();
});

test("downloads combines offline files and server activity", async ({ page }) => {
  await enterDemo(page);
  await page.getByRole("link", { name: "Downloads", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Downloads", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Saved chapters", exact: true })).toBeVisible();
  await expect(page.getByText(/Server queue is clear|Downloader is (working|paused)/i)).toBeVisible();
});

test("dangerous settings actions use an accessible, cancellable dialog", async ({ page }) => {
  await enterDemo(page);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Advanced", exact: true }).click();
  await page.getByRole("button", { name: "Reset settings", exact: true }).click();
  const dialog = page.getByRole("alertdialog", { name: "Reset all settings?" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("extension setup explains the first source step", async ({ page }) => {
  await enterDemo(page);
  await page.goto("/extensions/repos");
  await expect(page.getByRole("heading", { name: "Stores", exact: true })).toBeVisible();
  await expect(page.getByText("Choose who distributes your sources", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Use this store", exact: true })).toBeVisible();
  await expect(page.getByLabel("Extension Store descriptor URL")).toBeVisible();
});

test("reader opens a demo chapter and exposes a usable page", async ({ page }) => {
  await enterDemo(page);
  await page.goto("/reader/20002");
  await expect(page.locator(".yomi-reader-top").getByText("Chapter 1: The Journey Begins", { exact: true })).toBeVisible({ timeout: 15_000 });
  const firstPage = page.locator('[id^="reader-page-"]').getByRole("img", { name: "Page 1", exact: true }).first();
  await expect(firstPage).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => firstPage.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await expect(firstPage).toHaveCSS("opacity", "1");
  const zoomIn = page.getByRole("button", { name: "Zoom in", exact: true });
  const reset = page.getByRole("button", { name: "Reset reader zoom", exact: true });
  await zoomIn.hover();
  const hint = page.getByRole("tooltip");
  await expect(hint).toHaveText("Zoom in");
  const [hintBox, resetBox] = await Promise.all([hint.boundingBox(), reset.boundingBox()]);
  expect(hintBox!.x + hintBox!.width <= resetBox!.x || hintBox!.x >= resetBox!.x + resetBox!.width).toBe(true);
  await zoomIn.click();
  await expect(reset).toHaveText("120%");
  await page.screenshot({ path: ".cache/reader-release-review/reader-demo-zoom.png" });
  await page.getByRole("button", { name: "Reset reader zoom", exact: true }).click();
  await goToReaderPage(page, 2);
  await expect(page.getByRole("region", { name: "Reading surface", exact: true })).toHaveAttribute("aria-busy", "false");
  await page.mouse.move(640, 350); await page.mouse.wheel(0, 100000);
  const ending = page.getByRole("region", { name: "Chapter end", exact: true });
  await expect(ending.getByText("There’s no next chapter.", { exact: true })).toBeInViewport();
  await page.screenshot({ path: ".cache/reader-release-review/reader-demo-end.png" });
});

test("manga details renders valid dates without horizontal overflow", async ({ page }) => {
  await enterDemo(page);
  await page.goto("/manga/10002");
  await expect(page.getByRole("heading", { name: "[Demo] Moonlit Courier", exact: true })).toBeVisible();
  await expect(page.getByText("1/1/1970", { exact: true })).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("updates accepts ISO chapter dates without showing 1970", async ({ page }) => {
  await enterDemo(page);
  await page.goto("/updates");
  await expect(page.getByRole("heading", { name: "Updates" })).toBeVisible();
  await expect(page.getByText("1/1/1970")).toHaveCount(0);
  await page.getByRole("button", { name: "Show chapters for The Paper Garden" }).click();
  const chapter = page.getByRole("article", { name: "The Paper Garden", exact: true })
    .getByRole("group", { name: "Chapter 1: The Journey Begins", exact: true });
  await expect(chapter.getByRole("link", { name: "Read Chapter 1: The Journey Begins", exact: true })).toBeVisible();
  await chapter.getByRole("button", { name: "Download Chapter 1: The Journey Begins", exact: true }).click();
  await expect(chapter.getByRole("img", { name: "Saved on this device", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "On device", exact: true }).click();
  await expect(page.locator(".yomi-update-book")).toHaveCount(1);
  const saved = page.locator(".yomi-update-book-actions a");
  await expect(saved).toHaveAttribute("href", "/reader/20001");
  await saved.click();
  await expect(page).toHaveURL(/\/reader\/20001$/);
  await goToReaderPage(page, 2);
  await page.getByRole("link", { name: "Back to manga details", exact: true }).click();
  await expect(page.locator(".yomi-chapter-row")).toContainText("Page 2 of 2");
  await page.goto("/history");
  await expect(page.locator(".yomi-history-row").filter({ hasText: "The Paper Garden" })).toContainText("Page 2 of 2");
  await page.getByRole("button", { name: "On device", exact: true }).click();
  await expect(page.locator(".yomi-history-row")).toHaveCount(1);
  await expect(page.locator(".journal-resume")).toHaveAttribute("href", "/reader/20001");
  await expect(page.getByRole("button", { name: /Open next chapter/ })).toHaveCount(0);
});

test("settings search opens an addressable section", async ({ page }) => {
  await enterDemo(page);
  await page.goto("/settings");
  await page.getByLabel("Search settings").fill("backup");
  await page.getByRole("option", { name: /Backup and restore/ }).click();
  await expect(page).toHaveURL(/\/settings\/backup$/);
  await expect(page.getByRole("heading", { name: "Backup & Restore" })).toBeVisible();
});

test("history search and removal persist without resetting progress", async ({ page }) => {
  await enterDemo(page);
  await page.goto("/reader/20002");
  const firstPage = page.locator('[id^="reader-page-"]').getByRole("img", { name: "Page 1", exact: true }).first();
  await expect.poll(() => firstPage.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await page.goto("/history");
  await page.getByPlaceholder("Search history…").fill("Moonlit");
  const historyTitle = page.getByText("[Demo] Moonlit Courier", { exact: true }).first();
  await expect(historyTitle).toBeVisible();
  await page.getByRole("button", { name: /Remove .* from history/ }).click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(historyTitle).toBeHidden();
});

test("an interrupted local download resumes after reload", async ({ page }) => {
  await enterDemo(page);
  await page.unroute("https://images.unsplash.com/**");
  await page.route("**/demo/*.webp", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 350));
    await route.fulfill({ status: 200, contentType: "image/svg+xml", body: tinyImage });
  });
  await page.goto("/manga/10002");
  await page.getByRole("button", { name: "Save Chapter 1: The Journey Begins for offline reading" }).click();
  await expect(page.getByRole("button", { name: "Cancel download of Chapter 1: The Journey Begins" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Remove offline download of Chapter 1: The Journey Begins" })).toBeVisible({ timeout: 15_000 });
});

test("library view and sort preferences survive reload", async ({ page }) => {
  await enterDemo(page);
  await page.getByRole("button", { name: "Display", exact: true }).click();
  await page.getByRole("button", { name: "List view" }).click();
  await page.keyboard.press("Escape");
  await chooseOption(page.getByLabel("Sort library"), "unread");
  await page.reload();
  await page.getByRole("button", { name: "Display", exact: true }).click();
  await expect(page.getByRole("button", { name: "List view" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Sort library")).toHaveAttribute("data-value", "unread");
  await expect(page.getByText("[Demo] Moonlit Courier", { exact: true })).toBeVisible();
});

test("the automatic device backup schedule persists", async ({ page }) => {
  await enterDemo(page);
  await page.goto("/settings/backup");
  await chooseOption(page.getByLabel("Device backup schedule"), "24");
  await page.reload();
  await expect(page.getByLabel("Device backup schedule")).toHaveAttribute("data-value", "24");
});

test("chapter filtering and bulk actions are discoverable", async ({ page }) => {
  await enterDemo(page);
  await page.goto("/manga/10002");
  await page.getByRole("button", { name: "Chapter search and filters" }).click();
  await expect(page.getByLabel("Filter chapter status")).toBeVisible();
  await expect(page.getByLabel("Filter scanlator")).toBeVisible();
  await page.getByRole("button", { name: "Select chapters", exact: true }).click();
  await page.getByRole("button", { name: "Select visible" }).click();
  await expect(page.getByText("1 selected", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark read" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Bookmark", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Download", exact: true })).toBeVisible();
});

test("extension repositories require a safe URL and explicit trust", async ({ page }) => {
  await enterDemo(page);
  await page.goto("/extensions/repos");
  const input = page.getByLabel("Extension Store descriptor URL");
  await input.fill("http://example.com/index.json");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("must use HTTPS");
  await input.fill("https://example.com/index.json");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("alertdialog", { name: "Trust example.com?" })).toBeVisible();
});
