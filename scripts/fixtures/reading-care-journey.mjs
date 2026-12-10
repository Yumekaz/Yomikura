import { goToReaderPage } from "./reader-controls.mjs";
import assert from 'node:assert/strict';
import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { expect } from '@playwright/test';
import { openLocalTitle } from './local-import-journey.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';
import { verifyDownloadRepair } from './download-repair-journey.mjs';

async function verifySettingsSearch(page, appOrigin) {
  await page.goto(appOrigin + '/settings/appearance');
  const search = page.getByRole('combobox', { name: 'Search settings', exact: true });
  await search.fill('smart fit');
  await search.press('ArrowDown');
  await expect(page.getByRole('option', { name: /Page scaling/ })).toHaveAttribute('aria-selected', 'true');
  await search.press('Enter');
  await expect(page).toHaveURL(/\/settings\/reader#reader-page-scaling$/);
  await expect(page.getByRole('combobox', { name: 'Page scaling', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('combobox', { name: 'Navigation zones', exact: true })).toBeFocused();

  await search.fill('language');
  await search.press('Enter');
  const language = page.getByRole('combobox', { name: 'Language', exact: true });
  await expect(language).toBeFocused();
  await language.click();
  await page.getByRole('option', { name: 'Español', exact: true }).click();
  const spanish = page.getByRole('combobox', { name: 'Buscar ajustes', exact: true });
  await spanish.fill('capitulos leidos');
  await spanish.press('ArrowDown');
  await spanish.press('Enter');
  await expect(page.getByRole('checkbox', { name: 'Auto-eliminar capítulos leídos', exact: true })).toBeFocused();
  await expect(page).toHaveURL(/\/settings\/reader#reader-auto-delete$/);
  await spanish.fill('alto contraste');
  await spanish.press('Enter');
  await expect(page.getByRole('checkbox', { name: 'Modo de alto contraste', exact: true })).toBeFocused();
  await expect(page.getByRole('checkbox', { name: 'Modo de alto contraste', exact: true })).toBeInViewport();

  await page.getByRole('combobox', { name: 'Idioma', exact: true }).click();
  await page.getByRole('option', { name: 'English', exact: true }).click();
  await expect(search).toBeVisible();
  return { keyboardJump: true, focusContinues: true, translatedLabels: ['es'], localeReset: true };
}

async function verifyReaderSizing({ page, appOrigin, backend, first, resize }) {
  await page.goto(appOrigin + '/reader/' + first);
  const layout = page.getByRole('button', { name: 'Layout', exact: true });
  const position = page.getByText('2 of 4 pages', { exact: true });
  const pageTwo = page.locator('[id^="reader-page-"]').getByRole('img', { name: 'Page 2', exact: true });
  const group = page.getByRole('group', { name: 'Page Scaling', exact: true });
  await layout.click();
  await page.getByRole('combobox', { name: 'Reading mode', exact: true }).click();
  await page.getByRole('option', { name: 'Left to right', exact: true }).click();
  await group.getByRole('button', { name: 'Screen', exact: true }).click();
  await layout.click();
  await goToReaderPage(page, 2);
  await expect(position).toBeVisible();
  await expect(pageTwo).toHaveCSS('opacity', '1');
  const chapter = async () => (await fixtureGraphql(backend, 'query($id:Int!){chapter(id:$id){lastPageRead isRead}}', { id: first })).chapter;
  await expect.poll(chapter, { timeout: 15000 }).toEqual({ lastPageRead: 1, isRead: false });
  await layout.click();
  await group.getByRole('button', { name: 'Original Size', exact: true }).click();
  await expect(pageTwo).toHaveCSS('width', '768px');
  await expect(pageTwo).toHaveCSS('height', '1152px');
  await group.getByRole('button', { name: 'Smart Fit', exact: true }).click();
  const width = () => pageTwo.evaluate((art) => Math.round(parseFloat(art.style.width)));
  await expect.poll(width).toBeGreaterThan(0);
  const before = await width();
  await resize();
  await expect.poll(width).not.toBe(before);
  await expect(position).toBeVisible();
  const spread = page.getByRole('group', { name: 'Page Spread', exact: true });
  await spread.getByRole('button', { name: 'Double', exact: true }).click();
  await expect(pageTwo).toHaveCSS('opacity', '1');
  await spread.getByRole('button', { name: 'Single', exact: true }).click();
  await expect(position).toBeVisible();
  await expect(pageTwo).toHaveCSS('opacity', '1');
  assert.deepEqual(await chapter(), { lastPageRead: 1, isRead: false });
  await layout.click();
  await page.reload();
  await expect(position).toBeVisible();
  await layout.click();
  await expect(group.getByRole('button', { name: 'Smart Fit', exact: true })).toHaveAttribute('aria-pressed', 'true');
  return { originalPixels: [768, 1152], smartFitResized: true, pageAfterSpread: 2, chapterUnread: true, keptFitAfterReload: true };
}

export async function verifyReadingCare(fixture) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  const { page, appOrigin, rootDir, source } = fixture;
  const title = 'Reading Care Fixture';
  const artwork = path.join(source, 'public', 'demo', 'paper-garden-page.webp');
  for (const number of [1, 2]) {
    const dir = path.join(rootDir, 'local', title, 'Chapter ' + number);
    await mkdir(dir, { recursive: true });
    for (let index = 1; index <= 4; index++) await copyFile(artwork, path.join(dir, '00' + index + '.webp'));
  }
  const settingsSearch = await verifySettingsSearch(page, appOrigin);
  console.log('Settings search journey ' + JSON.stringify(settingsSearch));
  const book = await openLocalTitle(page, appOrigin, title);
  const [first, second] = await Promise.all([1, 2].map(async (number) => {
    const link = page.locator('a.yomi-chapter-content').filter({ has: page.getByText('Chapter ' + number, { exact: true }) });
    await expect(link).toHaveAttribute('href', /\/reader\/\d+$/, { timeout: 30000 });
    return Number((await link.getAttribute('href')).split('/').at(-1));
  }));
  const sizing = await verifyReaderSizing({ ...fixture, first });
  console.log('Reader sizing journey ' + JSON.stringify(sizing));
  const repair = await verifyDownloadRepair({ ...fixture, book, first, second });
  return { settingsSearch, sizing, repair };
}
