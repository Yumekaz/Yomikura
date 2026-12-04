import assert from 'node:assert/strict';
import { expect } from '@playwright/test';

const readingTime = page => page.locator('[data-reading-seconds]');
const elapsed = page => readingTime(page).getAttribute('data-reading-seconds').then(Number);
const setting = page => page.getByRole('checkbox', { name: 'Record reading time on this device', exact: true });

export async function verifyReadingStatistics({ page, origin, book }) {
  const reader = `${origin}/reader/${book.chapters[0].id}`;
  const stats = origin + '/statistics';
  const library = origin + '/library';
  const read = async () => {
    await page.goto(reader);
    await page.bringToFront();
    await expect.poll(() => page.evaluate(() => document.hasFocus() && !document.hidden)).toBe(true);
    await expect(page.getByRole('region', { name: 'Reading surface', exact: true }).locator('img').first()).toHaveCSS('opacity', '1', { timeout: 25000 });
    await page.waitForTimeout(5200);
  };
  await page.goto(library);
  await expect(page.getByRole('link', { name: book.title, exact: true }).first()).toBeVisible({ timeout: 25000 });
  const count = /\d+/.exec(await page.getByText(/^[1-9]\d* books? in your collection$/).first().innerText())[0];
  await page.goto(stats);
  await expect(page.getByText('Books in your library', { exact: true }).locator('..').locator('dd')).toHaveText(count);
  await expect(setting(page)).not.toBeChecked();

  await read();
  await page.goto(stats);
  assert.equal(await elapsed(page), 0);
  await setting(page).check();
  await read();
  await page.goto(stats);
  await expect.poll(() => elapsed(page)).toBeGreaterThanOrEqual(4);
  const recorded = await elapsed(page);
  await page.reload();
  await expect(setting(page)).toBeChecked();
  await expect.poll(() => elapsed(page)).toBe(recorded);

  await page.goto(origin + '/settings/privacy');
  await page.getByRole('checkbox', { name: 'Incognito reading', exact: true }).check();
  await read();
  await page.goto(stats);
  await expect(readingTime(page)).toContainText('Less than a minute');
  assert.equal(await elapsed(page), recorded);
  await setting(page).uncheck();
  await page.goto(origin + '/settings/privacy');
  await page.getByRole('checkbox', { name: 'Incognito reading', exact: true }).uncheck();
  return { matchedLibraryCount: Number(count), optInRequired: true, recordedSeconds: recorded,
    survivesReload: true, incognitoExcluded: true };
}
