import assert from 'node:assert/strict';
import AxeBuilder from '@axe-core/playwright';
import { expect } from '@playwright/test';
import { addFixtureBooks, fixtureChapter, fixtureLocalBooks } from './library-recovery-journey.mjs';
import { selectReaderSetting } from './reader-benchmark.mjs';

export const accessFixtureTitle = 'The Accessible Reading Room';

export async function prepareAccessBook(fixture) {
  const book = (await fixtureLocalBooks(fixture, { [accessFixtureTitle]: ['Chapter 1'] })).get(accessFixtureTitle);
  await addFixtureBooks(fixture.backend, [book.id]);
  return book;
}

async function verifySearch(page, appOrigin) {
  await page.goto(appOrigin + '/browse/search');
  const skip = page.getByRole('link', { name: 'Skip to content', exact: true });
  const field = page.getByRole('textbox', { name: 'Search manga title globally', exact: true });
  await skip.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  for (let step = 0; step < 12 && !await field.evaluate(input => input === document.activeElement); step++) {
    await page.keyboard.press('Tab');
  }
  await expect(field).toBeFocused();
  await page.keyboard.type(accessFixtureTitle);

  let localSearches = 0;
  const observe = (request) => {
    if (!request.url().includes('/api/graphql') || request.method() !== 'POST') return;
    const input = request.postDataJSON()?.variables?.input;
    if (input?.type === 'SEARCH' && input.source === '0' && input.query === accessFixtureTitle) localSearches++;
  };
  page.on('request', observe);
  try {
    await page.keyboard.press('Enter');
    await expect(page.getByRole('link', { name: new RegExp(accessFixtureTitle) }).first()).toBeVisible({ timeout: 30000 });
    await expect(page.getByRole('status').filter({ hasText: /^Searched \d+ sources? for/ })).toBeVisible();
    await expect(page).toHaveURL(/\/browse\/search\?q=/);
    await expect(field).toBeFocused();
    assert.equal(localSearches, 1);
  } finally { page.off('request', observe); }
}

export async function verifyLanguageAccessibility({ page, appOrigin, backend, book, restart }) {
  await verifySearch(page, appOrigin);
  await page.goto(appOrigin + '/settings/reader');
  await selectReaderSetting(page, 'Reading mode', 'Right to left');
  const appearance = appOrigin + '/settings/appearance';
  await page.goto(appearance);
  await page.getByRole('button', { name: 'Light', exact: true }).click();
  await page.getByRole('combobox', { name: 'Language', exact: true }).click();
  await expect(page.getByRole('option', { name: 'Español', exact: true }).locator('[lang="es"]')).toBeVisible();
  await page.getByRole('option', { name: 'Español', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(page.getByRole('heading', { name: 'Ajustes', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Apariencia', exact: true })).toHaveAttribute('aria-current', 'page');

  await page.goto(appOrigin + '/library');
  await expect(page.getByRole('heading', { name: 'Biblioteca', exact: true })).toBeVisible();
  const librarySearch = page.getByRole('searchbox', { name: 'Buscar en la biblioteca', exact: true });
  await expect(librarySearch).toBeVisible();
  await page.emulateMedia({ forcedColors: 'active' });
  await librarySearch.focus();
  await expect(librarySearch.locator('..')).toHaveCSS('outline-style', 'solid');
  await page.emulateMedia({ forcedColors: 'none' });

  await page.goto(appOrigin + '/reader/not-a-chapter');
  await expect(page.getByRole('heading', { name: 'Enlace de capítulo no válido', exact: true })).toBeVisible();
  const back = page.getByRole('link', { name: 'Abrir la biblioteca', exact: true });
  await back.press('Enter');
  await expect(page.getByRole('heading', { name: 'Biblioteca', exact: true })).toBeVisible();

  const reader = appOrigin + '/reader/' + book.chapters[0].id;
  const firstPage = url => url.origin === new URL(backend).origin && /\/page\/0$/.test(url.pathname);
  const fail = route => route.abort('failed');
  await page.route(firstPage, fail);
  const surface = page.getByRole('region', { name: 'Área de lectura', exact: true });
  try {
    await page.goto(reader);
    await expect(surface.getByRole('alert')).toHaveText('No se pudo cargar la página 1', { timeout: 30000 });
    const contrast = await new AxeBuilder({ page }).setLegacyMode()
      .include('.yomi-reader-page-error').withRules(['color-contrast']).analyze();
    assert.deepEqual(contrast.violations.map(({ id, nodes }) => [id, nodes.map(({ target }) => target)]), []);
  } finally { await page.unroute(firstPage, fail); }

  const retry = surface.getByRole('button', { name: 'Reintentar', exact: true });
  await retry.press('Enter');
  await expect(surface).toBeFocused();
  await expect(surface.getByRole('img', { name: 'Página 1', exact: true })).toHaveCSS('opacity', '1', { timeout: 30000 });
  const help = page.getByRole('button', { name: 'Atajos del lector', exact: true });
  await help.press('Enter');
  const close = page.getByRole('dialog', { name: 'Atajos del lector', exact: true }).getByRole('button', { name: 'Cerrar', exact: true });
  await expect(close).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(close).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(help).toBeFocused();
  await surface.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(surface.getByRole('img', { name: 'Página 2', exact: true })).toHaveCSS('opacity', '1');
  await expect.poll(async () => (await fixtureChapter(backend, book.chapters[0].id)).lastPageRead).toBe(1);

  await page.goto(appOrigin + '/history');
  await expect(page.getByRole('heading', { name: 'Historial', exact: true })).toBeVisible();
  await expect(page.getByText('Hoy', { exact: true })).toBeVisible();
  const historyTime = page.locator('.yomi-history-meta time').first();
  const expectedTime = await historyTime.evaluate((time) => new Date(time.dateTime).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' }));
  await expect(historyTime).toHaveText(expectedTime);

  page = await restart(page);
  await page.goto(appearance);
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(page.getByRole('combobox', { name: 'Idioma', exact: true })).toHaveAttribute('data-value', 'es');
  await page.goto(reader);
  await expect(page.getByRole('region', { name: 'Área de lectura', exact: true }).getByRole('img', { name: 'Página 2', exact: true })).toHaveCSS('opacity', '1', { timeout: 30000 });
  return { language: 'es', documentLanguage: true, localizedDateAndTime: true, rtlPreserved: true,
    languageAndPageSurvivedRestart: true, keyboardSearchSubmissions: 1, forcedColorsSearchOutline: true,
    keyboardModalFocus: true, pageErrorExposed: true, lightThemeErrorContrast: true, retryKeptFocus: true };
}
