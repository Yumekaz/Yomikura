import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem("yomikura-settings")) localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: { mockMode: true, serverBaseUrl: "http://127.0.0.1:4567", readerMode: "LTR", pageSpread: "SINGLE", autoDownloadCount: 0 } }));
  });
  await page.route("https://images.unsplash.com/**", (route) => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="600" height="900" fill="#31574e"/></svg>' }));
});
test("category focus wraps, nested confirmation closes first, and Escape returns focus", async ({ page }) => {
  await page.goto("/library"); const manager = page.getByRole("button", { name: "Library actions", exact: true }); await manager.click(); await page.getByRole("button", { name: "Manage collections", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Manage Categories", exact: true }); const close = dialog.getByRole("button", { name: "Close category manager", exact: true });
  await expect(close).toBeFocused(); await page.keyboard.press("Shift+Tab"); await expect(dialog.getByRole("textbox", { name: "New category name", exact: true })).toBeFocused();
  await page.keyboard.press("Tab"); await expect(close).toBeFocused();
  await dialog.getByRole("button", { name: "Delete category Favorites", exact: true }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible(); await page.keyboard.press("Escape");
  await expect(page.getByRole("alertdialog")).toHaveCount(0); await expect(dialog).toBeVisible();
  const violations = (await new AxeBuilder({ page }).include('[role="dialog"]').analyze()).violations.filter((violation) => violation.impact === "serious" || violation.impact === "critical"); expect(violations).toEqual([]);
  await page.keyboard.press("Escape"); await expect(dialog).toHaveCount(0); await expect(manager).toBeFocused();
});
test("reader shortcuts leave controls and editable content alone; crop has a truthful label", async ({ page }) => {
  await page.goto("/reader/20002"); await expect(page.getByRole("button", { name: "Layout", exact: true })).toBeVisible();
  const layout = page.getByRole("button", { name: "Layout", exact: true }); await layout.focus();
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem("yomikura-settings")!).state.fitMode);
  await page.keyboard.press("f"); expect(await page.evaluate(() => JSON.parse(localStorage.getItem("yomikura-settings")!).state.fitMode)).toBe(before);
  await page.evaluate(() => { const editor = document.createElement("div"); editor.contentEditable = "plaintext-only"; editor.id = "editable-fixture"; document.body.append(editor); editor.focus(); });
  await page.keyboard.press("ArrowRight"); await expect(page.locator('[id^="reader-page-"]').getByRole("img", { name: "Page 1", exact: true })).toBeVisible();
  await page.evaluate(() => document.getElementById("editable-fixture")?.remove());
  await layout.focus(); const surface = page.getByRole("region", { name: "Reading surface", exact: true });
  for (let step = 0; step < 10 && !await surface.evaluate((element) => document.activeElement === element); step += 1) await page.keyboard.press("Tab");
  await expect(surface).toBeFocused(); await page.keyboard.press("ArrowRight"); await expect(page.locator('[id^="reader-page-"]').getByRole("img", { name: "Page 2", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await expect(page.getByRole("button", { name: "Crop blank borders", exact: true })).toBeVisible(); await expect(page.getByText("Removes detected blank edges. Pages that cannot be checked stay intact.", { exact: true })).toBeVisible();
  const violations = (await new AxeBuilder({ page }).analyze()).violations.filter((violation) => violation.impact === "serious" || violation.impact === "critical"); expect(violations).toEqual([]);
});

test("reader help shows recorded keys, traps focus, and leaves conflicting assignments intact", async ({ page }) => {
  await page.goto("/settings/reader");
  const record = page.getByRole("button", { name: "Record for Next page", exact: true });
  await record.click();
  await record.press("ArrowLeft");
  await expect(page.getByText("Left arrow is already assigned to Previous page.", { exact: true })).toBeVisible();
  await record.press("0");
  await expect(page.getByText("0 is reserved. Choose another key.", { exact: true })).toBeVisible();
  await record.press("Escape");
  await expect(record).toHaveAttribute("aria-pressed", "false");
  await record.click();
  await record.press("q");
  await expect(page.getByText("Q assigned to Next page.", { exact: true })).toBeVisible();

  await page.goto("/reader/20002");
  const trigger = page.getByRole("button", { name: "Reader shortcuts", exact: true });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Reader shortcuts", exact: true });
  await expect(dialog.getByText("Next page", { exact: true }).locator("..")).toContainText("Q");
  await expect(dialog.getByText("Previous page", { exact: true }).locator("..")).toContainText("Left arrow");
  const close = dialog.getByRole("button", { name: "Close", exact: true });
  await expect(close).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("q");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(page).toHaveURL(/\/reader\/20002$/);

  const surface = page.getByRole("region", { name: "Reading surface", exact: true });
  await surface.focus();
  await page.keyboard.press("?");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(surface).toBeFocused();
  await expect(surface.getByRole("img", { name: "Page 1", exact: true })).toBeVisible();
  await page.keyboard.press("=");
  const zoom = page.getByRole("button", { name: "Reset reader zoom", exact: true });
  await expect(zoom).toHaveText("120%");
  await page.keyboard.press("Control+0");
  await expect(zoom).toHaveText("120%");
  await page.keyboard.press("q");
  await expect(surface.getByRole("img", { name: "Page 2", exact: true })).toBeVisible();
});
