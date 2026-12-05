import assert from 'node:assert/strict';
import { expect } from '@playwright/test';

const languages = [
  ['en', 'English', 'Search chapters', 'Open source chapter', 'Retry chapter list', 'Page actions', 'Open image'],
  ['es', 'Español', 'Buscar capítulos', 'Abrir capítulo en la fuente', 'Reintentar lista de capítulos', 'Acciones de página', 'Abrir imagen'],
  ['fr', 'Français', 'Rechercher des chapitres', 'Ouvrir le chapitre sur la source', 'Recharger la liste des chapitres', 'Actions de la page', 'Ouvrir l’image'],
  ['de', 'Deutsch', 'Kapitel suchen', 'Kapitel auf der Quellwebsite öffnen', 'Kapitelliste erneut laden', 'Seitenaktionen', 'Bild öffnen'],
  ['pt', 'Português', 'Buscar capítulos', 'Abrir capítulo na fonte', 'Tentar carregar a lista de capítulos novamente', 'Ações da página', 'Abrir imagem'],
  ['it', 'Italiano', 'Cerca capitoli', 'Apri il capitolo sul sito della fonte', 'Ricarica l’elenco dei capitoli', 'Azioni della pagina', 'Apri immagine'],
  ['ja', '日本語', '話を検索', 'ソースのサイトで話を開く', '話の一覧を再取得', 'ページの操作', '画像を開く'],
  ['ru', 'Русский', 'Поиск по главам', 'Открыть главу на сайте источника', 'Повторить загрузку списка глав', 'Действия со страницей', 'Открыть изображение'],
  ['zh', '中文', '搜索章节', '在来源网站打开章节', '重试章节列表', '页面操作', '打开图片'],
  ['ko', '한국어', '회차 검색', '소스에서 회차 열기', '회차 목록 다시 불러오기', '페이지 작업', '이미지 열기'],
];

export async function verifyReaderLocales({ page, origin, backend, book }) {
  const settings = origin + '/settings/appearance', reader = origin + '/reader/' + book.chapters[0].id;
  const fixtureSource = 'https://example.invalid/reader-chapter';
  const viewport = page.viewportSize() ?? await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  let failContinuation = false;
  const endpoint = backend + '/api/graphql';
  const operation = async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const body = route.request().postDataJSON();
    if (body.operationName === 'GetReadingChapters' && failContinuation) {
      return route.fulfill({ json: { errors: [{ message: 'Fixture chapter list is temporarily unavailable' }] },
        headers: { 'access-control-allow-origin': new URL(origin).origin } });
    }
    if (body.operationName !== 'GetChapter') return route.fallback();
    const response = await route.fetch();
    const result = await response.json();
    if (result.data?.chapter) result.data.chapter.realUrl = fixtureSource;
    await route.fulfill({ response, json: result });
  };
  const choose = async (code, name) => {
    await page.goto(settings);
    await page.locator('#appearance-language').click();
    await page.getByRole('option', { name, exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', code);
  };
  await page.setViewportSize({ width: 390, height: 880 });
  await page.route(endpoint, operation);
  try {
    for (const [code, language, search, source, retry, pageActions, openImage] of languages) {
      await choose(code, language);
      await page.goto(origin + '/manga/' + book.id);
      const filter = page.getByRole('searchbox', { name: search, exact: true });
      await expect(filter).toHaveAttribute('placeholder', search + '…');
      await filter.fill('Chapter 2');
      const controls = page.locator('.yomi-chapter-controls');
      assert.ok(await controls.evaluate(element => element.scrollWidth <= element.clientWidth + 1));
      const rows = page.locator('.yomi-chapter-row');
      await expect(rows).toHaveCount(1);
      await expect(rows.first()).toContainText('Chapter 2');

      failContinuation = true;
      await page.goto(reader);
      const openSource = page.getByRole('link', { name: source, exact: true });
      await expect(openSource).toHaveAttribute('href', fixtureSource, { timeout: 30000 });
      await expect(openSource).toHaveAttribute('title', source);
      const recovery = page.getByRole('button', { name: retry, exact: true });
      await expect(recovery).toBeVisible({ timeout: 25000 });
      const alert = recovery.locator('..');
      await expect(alert).toHaveAttribute('role', 'alert');
      if (code !== 'en') await expect(alert).not.toContainText('Chapter continuation could not be confirmed');
      failContinuation = false;
      await recovery.click();
      await expect(recovery).toHaveCount(0);
      await expect(openSource).toBeVisible();
      await page.getByRole('button', { name: pageActions, exact: true }).click();
      const image = page.getByRole('menuitem', { name: openImage, exact: true });
      await expect(image).toBeVisible();
      const menu = image.locator('..');
      assert.ok(await menu.evaluate(element => element.scrollWidth <= element.clientWidth + 1));
      await image.press('Escape');
      await expect(page.getByRole('button', { name: pageActions, exact: true })).toBeFocused();
    }
  } finally {
    await page.unroute(endpoint, operation);
    await page.setViewportSize(viewport);
    await choose('en', 'English');
  }
  return { testedLocales: languages.map(([code]) => code), viewport: 390, chapterFilterWorks: true,
    sourceLinkAndAccessibleName: true, pageActionsAndKeyboardFocus: true, injectedContinuationFailureAndRecovery: true };
}
