import { goToReaderPage } from "./reader-controls.mjs";
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { copyFile, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { expect } from '@playwright/test';
import { openLocalTitle } from './local-import-journey.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';
import { stopFixtureServer, waitForFixture } from './hosted-suwayomi.mjs';

export async function verifyReaderChapterActions({ page, appOrigin, backend, rootDir, source, desktop }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  const title = 'Reader Chapter Actions Fixture';
  const artwork = path.join(source, 'public', 'demo', 'paper-garden-page.webp');
  for (const number of [1, 2]) {
    const chapter = path.join(rootDir, 'local', title, 'Chapter ' + number);
    await mkdir(chapter, { recursive: true });
    for (const index of [1, 2]) await copyFile(artwork, path.join(chapter, '00' + index + '.webp'));
  }
  await openLocalTitle(page, appOrigin, title);
  const [first, second] = await Promise.all([1, 2].map(async (number) => {
    const link = page.locator('a.yomi-chapter-content').filter({ has: page.getByText('Chapter ' + number, { exact: true }) });
    await expect(link).toHaveAttribute('href', /\/reader\/\d+$/, { timeout: 30000 });
    return Number((await link.getAttribute('href')).split('/').at(-1));
  }));
  const chapterStatus = async (id) => (await fixtureGraphql(backend, 'query($id:Int!) { chapter(id:$id) { isBookmarked lastPageRead } }', { id })).chapter;
  const visited = [];
  const web = createServer((request, response) => {
    visited.push(request.url);
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end('<!doctype html><title>Fixture source chapter</title>');
  });
  web.listen(0, '127.0.0.1');
  await once(web, 'listening');
  const url = (number) => 'http://127.0.0.1:' + web.address().port + '/source-chapter/' + number;
  const graphqlUrl = backend + '/api/graphql';
  let holdBookmark = false;
  let hideSourceLink = false;
  const bookmarkWrites = [];
  const route = async (requestRoute) => {
    const request = requestRoute.request().postDataJSON();
    if (/\bmutation UpdateChapterProgress\b/.test(request?.query ?? '') && 'isBookmarked' in (request.variables?.input?.patch ?? {})) {
      const input = request.variables.input;
      bookmarkWrites.push({ id: input.id, bookmarked: input.patch.isBookmarked, held: holdBookmark });
      if (holdBookmark) return requestRoute.abort('failed');
    }
    if (!/\bquery GetChapter\b/.test(request?.query ?? '')) return requestRoute.continue();
    const response = await requestRoute.fetch();
    const json = await response.json();
    if ([first, second].includes(json.data?.chapter?.id)) {
      json.data.chapter.realUrl = hideSourceLink ? null : url(json.data.chapter.id === first ? 1 : 2);
    }
    await requestRoute.fulfill({ response, json });
  };
  await page.route(graphqlUrl, route);
  const bookmark = page.getByRole('button', { name: 'Bookmark chapter', exact: true });
  const sourceChapter = page.getByRole('link', { name: 'Open source chapter', exact: true });
  const currentChapter = (number) => page.locator('.yomi-reader-top').getByText('Chapter ' + number, { exact: true });
  const read = (chapterId) => page.goto(appOrigin + '/reader/' + chapterId);
  try {
    await read(first);
    await page.getByRole('button', { name: 'Layout', exact: true }).click();
    await page.getByRole('combobox', { name: 'Reading mode', exact: true }).click();
    await page.getByRole('option', { name: 'Long strip', exact: true }).click();
    await page.getByRole('button', { name: 'Layout', exact: true }).click();
    await expect(currentChapter(1)).toBeVisible();
    await expect(sourceChapter).toHaveAttribute('href', url(1));
    await expect(bookmark).toHaveAttribute('aria-pressed', 'false');
    await goToReaderPage(page, 2);
    const reader = page.getByRole('region', { name: 'Reading surface', exact: true });
    await expect(reader).toHaveAttribute('aria-busy', 'false', { timeout: 30000 });
    await expect(page.getByText('2 of 2 pages', { exact: true })).toBeVisible();
    const firstEnd = page.locator('[data-reader-chapter="' + first + '"][data-reader-page="1"]');
    const nextStart = page.locator('[data-reader-chapter="' + second + '"][data-reader-page="0"]');
    // Scroll far enough for the tail observer even when the WebView is short
    // and the final image is taller than the observer's preload margin.
    await firstEnd.evaluate((element) => {
      window.scrollBy({ top: element.getBoundingClientRect().bottom - window.innerHeight / 2, behavior: 'instant' });
    });
    await nextStart.waitFor({ state: 'attached', timeout: 30000 });
    await nextStart.evaluate((element) => {
      const header = document.querySelector('.yomi-reader-top');
      window.scrollBy({ top: element.getBoundingClientRect().top - (header.getBoundingClientRect().bottom + 12), behavior: 'instant' });
    });
    await expect(nextStart.getByRole('img', { name: 'Page 1', exact: true })).toHaveCSS('opacity', '1', { timeout: 30000 });
    await expect(page).toHaveURL(new RegExp('/reader/' + second + '$'));
    await expect(currentChapter(2)).toBeVisible();
    await expect(sourceChapter).toHaveAttribute('href', url(2));
    assert.ok(await page.locator('[data-reader-chapter="' + first + '"]').count() > 0, 'The transition should retain the previous chapter in the strip');
    const position = await waitForFixture('the newly visible page is saved before bookmarking', async () => {
      const label = await page.getByText(/^[12] of 2 pages$/, { exact: false }).textContent({ timeout: 2500 });
      const status = await chapterStatus(second);
      return status.lastPageRead === Number(label?.[0]) - 1 ? status : undefined;
    });
    await bookmark.focus();
    await page.keyboard.press('Enter');
    await expect(bookmark).toHaveAttribute('aria-pressed', 'true');
    await waitForFixture('the active chapter bookmark reached Suwayomi', async () => (await chapterStatus(second)).isBookmarked);
    assert.equal((await chapterStatus(first)).isBookmarked, false);
    assert.equal((await chapterStatus(second)).lastPageRead, position.lastPageRead);

    await sourceChapter.click();
    await waitForFixture('the browser followed the active chapter source link', () => visited.includes('/source-chapter/2'), 30000);
    assert.ok(!visited.includes('/source-chapter/1'));
    await expect(page).toHaveURL(new RegExp('/reader/' + second + '$'));
    await expect(bookmark).toHaveAttribute('aria-pressed', 'true');

    holdBookmark = true;
    await bookmark.click();
    await expect(bookmark).toHaveAttribute('aria-pressed', 'false');
    await waitForFixture('the removal attempted synchronization and stayed queued', () => bookmarkWrites.some((write) => write.id === second && !write.bookmarked && write.held));
    assert.equal((await chapterStatus(second)).isBookmarked, true);
    holdBookmark = false;
    await waitForFixture('the retained removal synchronized on retry', async () => !(await chapterStatus(second)).isBookmarked, 35000);
    assert.ok(bookmarkWrites.every((write) => write.id === second));
    hideSourceLink = true;
    await read(first);
    await expect(currentChapter(1)).toBeVisible();
    await expect(bookmark).toHaveAttribute('aria-pressed', 'false');
    await expect(sourceChapter).toHaveCount(0);
    const result = { activeChapter: second, sourceOpened: true, bookmarkAcknowledged: true, queuedRemovalRetried: true,
      previousChapterUnchanged: true, sourceMissingHidden: true, client: desktop ? 'Installed Windows WebView' : 'Self-hosted web ZIP' };
    console.log('Chapter action journey ' + JSON.stringify(result));
    return result;
  } finally {
    await page.unroute(graphqlUrl, route);
    await stopFixtureServer(web);
  }
}
