import { expect, test } from "@playwright/test";

test("keyboard Settings search opens and focuses exact controls in both languages", async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem("yomikura-settings")) localStorage.setItem("yomikura-settings", JSON.stringify({ state: { mockMode: true }, version: 0 }));
  });
  await page.goto("/settings/appearance");
  const search = page.getByRole("combobox", { name: "Search settings", exact: true });
  await search.fill("smart fit");
  await search.press("ArrowDown");
  await expect(page.getByRole("option", { name: /Page scaling/ })).toHaveAttribute("aria-selected", "true");
  await search.press("Enter");
  await expect(page).toHaveURL(/\/settings\/reader#reader-page-scaling$/);
  const scaling = page.getByRole("combobox", { name: "Page scaling", exact: true });
  await expect(scaling).toBeFocused();
  await expect(scaling).toBeInViewport();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("combobox", { name: "Navigation zones", exact: true })).toBeFocused();

  await search.fill("language");
  await search.press("Enter");
  const language = page.getByRole("combobox", { name: "Language", exact: true });
  await expect(language).toBeFocused();
  await language.click();
  await page.getByRole("option", { name: "Español", exact: true }).click();
  const spanish = page.getByRole("combobox", { name: "Buscar ajustes", exact: true });
  await spanish.fill("capitulos leidos");
  await spanish.press("ArrowUp");
  await spanish.press("Enter");
  await expect(page).toHaveURL(/\/settings\/reader#reader-auto-delete$/);
  const target = page.getByRole("checkbox", { name: "Auto-eliminar capítulos leídos", exact: true });
  await expect(target).toBeFocused();
  await expect(target).toBeInViewport();
  await spanish.fill("espacio-prueba");
  await expect(page.getByText("No hay ajustes que coincidan.")).toBeVisible();
  await spanish.press("Escape");
  await expect(spanish).toHaveAttribute("aria-expanded", "false");
  await expect(spanish).toBeFocused();
});

test("Discover and direct settings share one frame and preserve the source shortcut", async ({page}) => {
  await page.addInitScript(() => localStorage.setItem("yomikura-settings", JSON.stringify({state:{mockMode:true},version:0})));
  await page.goto("/browse/sources");
  const launch = page.locator('a[href="/settings/browse"]').first();
  await launch.click();
  const frame = page.locator(".yomi-settings-window");
  await expect(frame).toHaveCount(1);
  await expect(frame).toHaveAttribute("role","dialog");
  await expect(frame.locator('[aria-current="page"]#settings-tab-browse')).toBeVisible();
  await frame.locator("#settings-tab-reader").click();
  await expect(frame.locator(".yomi-settings-content")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/browse\/sources$/);
  await expect(launch).toBeFocused();
  await page.goto("/settings/reader#reader-page-scaling");
  await expect(frame).toHaveCount(1);
  await expect(page.locator("#reader-page-scaling")).toBeFocused();
  await expect(frame.locator(".prefs-side")).toBeVisible();
  await frame.locator(".prefs-head button:visible").last().click();
  await expect(page).toHaveURL(/\/library$/);
});

test("compact search returns to the selected panel without creating another settings root", async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.addInitScript(() => localStorage.setItem("yomikura-settings", JSON.stringify({state:{mockMode:true},version:0})));
  await page.goto("/settings");
  await page.getByRole("button",{name:"Find a setting"}).click();
  const input = page.getByRole("combobox",{name:"Search settings"});
  await input.fill("smart fit");
  await input.press("Enter");
  await expect(page.locator(".yomi-settings")).toHaveCount(1);
  await expect(page.locator("#reader-page-scaling")).toBeFocused();
  await expect(page.locator(".prefs-side")).toBeHidden();
});
