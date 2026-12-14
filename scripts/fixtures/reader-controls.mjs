import { expect } from "@playwright/test";

export async function openReaderPagePreviews(page, timeout) {
  const trigger = page.locator("[data-reader-page-previews]");
  // Upgrade rehearsals run against released builds with an always-visible strip.
  await trigger.or(page.getByRole("button", { name: /^Go to page \d+$/ }).first()).first().waitFor({ state: "visible", timeout });
  if (await trigger.isVisible() && await trigger.getAttribute("aria-expanded") !== "true") await trigger.click({ timeout });
}

export async function goToReaderPage(page, number, options = {}) {
  await openReaderPagePreviews(page, options.timeout);
  await page.getByRole("button", { name: `Go to page ${number}`, exact: true }).click(options);
}

export async function expectReaderPage(page, number, options) {
  const count = page.locator(`[data-reader-page-previews="${number}"]`);
  const thumbnail = page.getByRole("button", { name: `Go to page ${number}`, exact: true }).and(page.locator('[aria-current="page"]'));
  await expect(count.or(thumbnail).first()).toBeAttached(options);
}
