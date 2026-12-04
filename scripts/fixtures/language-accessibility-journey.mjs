import assert from 'node:assert/strict';
import AxeBuilder from '@axe-core/playwright';
import { expect } from '@playwright/test';
import { addFixtureBooks, fixtureChapter, fixtureLocalBooks } from './library-recovery-journey.mjs';
import { waitForFixture } from './hosted-suwayomi.mjs';
import { selectReaderSetting } from './reader-benchmark.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';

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

const locales = [
  ['es', 'Español', 'No se encontraron libros', 'Búsqueda global', 'Probar conexión'],
  ['fr', 'Français', 'Aucun livre trouvé', 'Recherche globale', 'Tester la connexion'],
  ['de', 'Deutsch', 'Keine Bücher gefunden', 'Quellenübergreifende Suche', 'Verbindung testen'],
  ['pt', 'Português', 'Nenhum livro encontrado', 'Pesquisa global', 'Testar conexão'],
  ['zh', '中文', '未找到书籍', '全局搜索', '测试连接'],
  ['ru', 'Русский', 'Книги не найдены', 'Поиск по всем источникам', 'Проверить подключение'],
  ['it', 'Italiano', 'Nessun libro trovato', 'Ricerca globale', 'Verifica connessione'],
  ['ko', '한국어', '작품을 찾을 수 없습니다', '통합 검색', '연결 테스트'],
  ['ja', '日本語', '作品が見つかりません', '横断検索', '接続をテスト'],
];

export async function verifyCoreLocaleCoverage({ page, appOrigin, backend, book, restart }) {
  const appearance = appOrigin + '/settings/appearance';
  for (const [locale, language, noBooks, globalSearch, testConnection] of locales) {
    await page.goto(appearance);
    await page.locator('#appearance-language').click();
    await page.getByRole('option', { name: language, exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', locale);

    await page.goto(appOrigin + '/library');
    await page.locator('.yomi-library-header input[type="search"]').fill('No such book in this fixture');
    await expect(page.getByRole('heading', { name: noBooks, exact: true })).toBeVisible();

    await page.goto(appOrigin + '/browse/search');
    await expect(page.getByRole('heading', { name: globalSearch, exact: true })).toBeVisible();

    await page.goto(appOrigin + '/settings/connection');
    await expect(page.locator('#connection-test')).toHaveAccessibleName(testConnection);
  }

  const reader = appOrigin + '/reader/' + book.chapters[0].id;
  await page.goto(reader);
  await page.getByRole('button', { name: '3 ページに移動', exact: true }).click();
  await expect(page.getByRole('region', { name: 'チャプターの最後', exact: true }))
    .toContainText('次のチャプターはありません。', { timeout: 30000 });

  await page.goto(appOrigin + '/setup');
  await expect(page.getByRole('heading', { name: 'ブラウザーで読書を始めよう', exact: true })).toBeVisible();
  const other = page.getByRole('button', { name: '別のライブラリに接続', exact: true });
  if (await other.isVisible()) await other.click();
  const field = page.getByLabel('Suwayomi サーバーのアドレス', { exact: true });
  const submit = page.getByRole('button', { name: 'ライブラリに接続', exact: true });
  await field.fill(backend);
  const graphql = `${backend}/api/graphql`;
  const fail = route => route.abort('failed');
  await page.route(graphql, fail);
  try {
    await submit.click();
    await expect(page.locator('.yomi-guide-feedback[role="alert"]')).toContainText('接続できませんでした。', { timeout: 30000 });
  } finally { await page.unroute(graphql, fail); }
  const readyAddress = await waitForFixture('the same fixture library answers after reconnect', async () => {
    const address = await page.evaluate(() => JSON.parse(localStorage.getItem('yomikura-settings')).state.serverBaseUrl);
    const { manga } = await fixtureGraphql(address, 'query($id:Int!){manga(id:$id){title inLibrary}}', { id: book.id });
    return manga?.inLibrary && manga.title === book.title ? address : undefined;
  });
  const connected = page.getByText('現在のライブラリに接続しています。', { exact: true });
  if (!await connected.isVisible()) {
    await field.fill(readyAddress);
    await submit.click();
  }
  await expect(connected).toBeVisible({ timeout: 30000 });
  await expect(page.locator('.yomi-guide-feedback[role="alert"]')).toHaveCount(0);
  page = await restart(page);
  await page.goto(appearance);
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
  await expect(page.locator('#appearance-language')).toHaveAttribute('data-value', 'ja');
  await page.locator('#appearance-language').click();
  await page.getByRole('option', { name: 'English', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Language', exact: true })).toBeVisible();
  return { switchedLocales: locales.map(([locale]) => locale).concat('en'), librarySearchLocalized: true,
    connectionControlsLocalized: true, japaneseChapterEnd: true, japaneseSetupRecovery: true, japaneseRestart: true };
}

export async function verifySetupAndReaderCopy({ page, appOrigin, book }) {
  const viewport = page.viewportSize() ?? await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  const entries = [
    { code: 'es', language: 'Español', guide: 'Pasos de configuración en el navegador', download: 'Descargar Suwayomi',
      connect: 'Ya tengo Suwayomi', address: 'Dirección de Suwayomi', submit: 'Conectar mi biblioteca',
      invalid: 'Introduce una dirección completa de Suwayomi', layout: 'Diseño', mode: 'Modo de lectura', zoom: 'Ampliar' },
    { code: 'ja', language: '日本語', guide: 'ブラウザー版のセットアップ手順', download: 'Suwayomi をダウンロード',
      connect: 'Suwayomi は設定済み', address: 'Suwayomi サーバーのアドレス', submit: 'ライブラリに接続',
      invalid: 'Suwayomi の完全なアドレスを入力してください', layout: 'レイアウト', mode: '閲覧モード', zoom: '拡大' },
  ];
  try {
    await page.setViewportSize({ width: 390, height: 880 });
    for (const item of entries) {
      await page.goto(appOrigin + '/settings/appearance');
      await page.locator('#appearance-language').click();
      await page.getByRole('option', { name: item.language, exact: true }).click();
      await expect(page.locator('html')).toHaveAttribute('lang', item.code);
      await page.goto(appOrigin + '/setup');
      await expect(page.getByRole('navigation', { name: item.guide }).getByRole('link')).toHaveCount(4);
      await expect(page.getByRole('link', { name: item.download, exact: true })).toHaveAttribute('href', 'https://github.com/Suwayomi/Suwayomi-Server/releases/latest');
      await page.getByRole('link', { name: item.connect, exact: true }).click();
      const form = page.locator('.yomi-guide-connect-form');
      if (await form.count() === 0) await page.locator('.yomi-guide-connected button').click();
      await form.getByRole('textbox', { name: item.address, exact: true }).fill('incomplete-address');
      await form.getByRole('button', { name: item.submit, exact: true }).click();
      await expect(page.locator('.yomi-guide-feedback[role="alert"]')).toContainText(item.invalid);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

      await page.goto(`${appOrigin}/reader/${book.chapters[0].id}`);
      await page.getByRole('button', { name: item.layout, exact: true }).click();
      await expect(page.getByRole('combobox', { name: item.mode, exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: item.zoom, exact: true })).toBeVisible();
      const panel = page.locator('.yomi-reader-panel');
      assert.ok(await panel.evaluate(element => element.scrollWidth <= element.clientWidth + 1));
    }
  } finally {
    await page.setViewportSize(viewport);
    await page.goto(appOrigin + '/settings/appearance');
    await page.locator('#appearance-language').click();
    await page.getByRole('option', { name: 'English', exact: true }).click();
  }
  return { locales: entries.map(item => item.code), viewport: 390, guideLinks: true, localizedAddressValidation: true, localizedReaderNames: true };
}
