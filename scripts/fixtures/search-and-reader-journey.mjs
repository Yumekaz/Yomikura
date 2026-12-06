import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect } from '@playwright/test';
import { addFixtureBooks, fixtureChapter, fixtureLocalBooks } from './library-recovery-journey.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';

async function selectOption(page, control, option) {
  await page.getByRole('combobox', { name: control, exact: true }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

export async function verifyLibraryMetadata({ page, appOrigin, backend, rootDir }) {
  const catalog = path.join(rootDir, 'local');
  const jpeg = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 48; canvas.height = 64;
    const drawing = canvas.getContext('2d');
    drawing.fillStyle = '#384969'; drawing.fillRect(0, 0, 48, 64);
    return canvas.toDataURL('image/jpeg').split(',')[1];
  }), 'base64');
  const addBook = async (title, meta = '') => {
    const book = path.join(catalog, title);
    const chapter = path.join(book, 'Chapter 1');
    await mkdir(chapter, { recursive: true });
    await writeFile(path.join(chapter, '001.jpg'), jpeg);
    await writeFile(path.join(book, 'cover.jpg'), jpeg);
    if (meta) await writeFile(path.join(book, 'ComicInfo.xml'), `<ComicInfo><Series>${title}</Series>${meta}</ComicInfo>`);
  };
  const find = async (queryText) => (await fixtureGraphql(backend,
    'mutation($q:String!){fetchSourceManga(input:{source:"0",page:1,type:SEARCH,query:$q}){mangas{id title}}}', { q: queryText }, 60000)).fetchSourceManga.mangas;
  for (let index = 1; index <= 251; index += 1) await addBook('Search Index Fixture ' + String(index).padStart(3, '0'));
  const fillers = await find('Search Index Fixture');
  assert.equal(fillers.length, 251);
  const title = 'Library Metadata Fixture';
  await addBook(title, '<Writer>Mira &amp; Co.</Writer><Penciller>Aki</Penciller><Genre>Adventure, Drama</Genre>');
  const [book] = await find(title);
  assert.equal(book.title, title);
  const selected = (await fixtureGraphql(backend,
    'mutation($id:Int!){fetchManga(input:{id:$id}){manga{id title author artist genre sourceId source{name} trackRecords{totalCount}}}}', { id: book.id })).fetchManga.manga;
  assert.equal(selected.author, 'Mira & Co.');
  assert.ok(selected.genre.includes('Adventure'));
  assert.equal(selected.trackRecords.totalCount, 0);
  await addFixtureBooks(backend, [...fillers.map(({ id }) => id), book.id]);
  const first = (await fixtureGraphql(backend, '{mangas(filter:{inLibrary:{equalTo:true}},first:250,order:[{by:ID,byType:ASC}]){nodes{id} totalCount pageInfo{hasNextPage}}}')).mangas;
  assert.ok(first.pageInfo.hasNextPage && first.nodes.every(({ id }) => id !== book.id));

  const params = new URLSearchParams({ creator: 'mira & co.', genre: 'Adventure', source: String(selected.sourceId), tracking: 'untracked' });
  const results = appOrigin + '/library?' + params;
  const item = page.getByRole('link', { name: title, exact: true });
  await page.goto(results);
  await expect(item).toBeVisible({ timeout: 60000 });
  await expect(page.getByText('1 book shown', { exact: true })).toBeVisible();
  await item.click();
  await expect(page.getByRole('link', { name: 'Mira & Co.', exact: true })).toHaveAttribute('href', '/library?creator=Mira+%26+Co.');
  await expect(page.getByRole('link', { name: selected.source.name, exact: true })).toHaveAttribute('href', '/library?source=' + selected.sourceId);
  await page.getByRole('link', { name: 'Adventure', exact: true }).click();
  await expect(page).toHaveURL(/\/library\?genre=Adventure$/);
  await expect(item).toBeVisible();
  const api = backend + '/api/graphql';
  const offline = (route) => route.abort('connectionrefused');
  await page.route(api, offline);
  try {
    await page.goto(results);
    await expect(page.getByText(/Filtering the book details saved on this device/)).toBeVisible({ timeout: 30000 });
    await expect(item).toBeVisible();
    await expect(page.getByText('1 book shown', { exact: true })).toBeVisible();
  } finally { await page.unroute(api, offline); }
  return { libraryTitles: first.totalCount, foundBeyondPageOne: true, authorGenreSourceAndUntracked: true,
    linksFromBookDetails: true, savedMetadataWorksOffline: true };
}

async function verifyAppend({ page, appOrigin, backend, first, next }) {
  const api = backend + '/api/graphql';
  let pending = false, release;
  const gate = new Promise((resolve) => { release = resolve; });
  const failNext = async (route) => {
    const body = route.request().postDataJSON();
    if (!pending && body?.operationName === 'FetchChapterPages' && body.variables?.input?.chapterId === next) {
      pending = true;
      await gate;
      await route.fulfill({ status: 503, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({ errors: [{ message: 'Fixture source temporarily unavailable' }] }) });
    } else await route.fallback();
  };

  await page.goto(appOrigin + '/settings/reader');
  await selectOption(page, 'Reading mode', 'Long strip');
  await page.route(api, failNext);
  const start = page.getByRole('button', { name: 'Start Scroll', exact: true });
  try {
    await page.goto(appOrigin + '/reader/' + first);
    await page.getByRole('button', { name: 'Scroll', exact: true }).click();
    await page.getByRole('slider', { name: 'Scrolling speed', exact: true }).fill('10');
    await start.click();
    await expect(page.getByRole('button', { name: 'Pause Scroll', exact: true })).toBeVisible();
    await expect.poll(() => pending, { timeout: 30000 }).toBe(true);
    release();
    const retry = page.getByRole('button', { name: 'Retry next chapter', exact: true });
    await expect(retry).toBeVisible({ timeout: 30000 });
    await expect(start).toBeVisible();
    await expect(page).toHaveURL(new RegExp('/reader/' + first + '$'));
    assert.equal((await fixtureChapter(backend, next)).isRead, false);
    await retry.click();
    await expect(retry).toHaveCount(0);
    await expect(page.locator(`[data-reader-chapter="${next}"][data-reader-page="0"]`)).toHaveCount(1);
    await expect(page).toHaveURL(new RegExp('/reader/' + first + '$'));
    await start.click();
    await expect(page).toHaveURL(new RegExp('/reader/' + next + '$'), { timeout: 30000 });
    const image = page.locator(`[data-reader-chapter="${next}"][data-reader-page="0"]`).getByRole('img', { name: 'Page 1', exact: true });
    await expect(image).toHaveCSS('opacity', '1');
    await expect.poll(async () => (await fixtureChapter(backend, first)).isRead, { timeout: 30000 }).toBe(true);
    return { pausedOnFailure: true, retainedCurrentChapter: true, retryAndContinuePassed: true };
  } finally {
    release();
    await page.unroute(api, failNext);
  }
}

async function verifySplitSpread({ page, appOrigin, backend, id }) {
  await page.goto(appOrigin + '/settings/reader');
  await selectOption(page, 'Reading mode', 'Left to right');
  await selectOption(page, 'Wide pages in paged reading', 'Read one half at a time');
  await page.goto(appOrigin + '/reader/' + id);
  const firstHalf = page.locator('[data-reader-half="0"]').getByRole('img', { name: 'Page 1', exact: true });
  await expect(firstHalf).toHaveCSS('opacity', '1', { timeout: 30000 });
  assert.equal((await fixtureChapter(backend, id)).isRead, false);
  const readingSurface = page.getByRole('region', { name: 'Reading surface', exact: true });
  await readingSurface.press('ArrowRight');
  await expect(page.locator('[data-reader-half="1"]').getByRole('img', { name: 'Page 1', exact: true })).toHaveCSS('opacity', '1');
  await expect.poll(async () => (await fixtureChapter(backend, id)).isRead, { timeout: 30000 }).toBe(true);
  await readingSurface.press('ArrowLeft');
  await expect(firstHalf).toHaveCSS('opacity', '1');
  assert.equal((await fixtureChapter(backend, id)).isRead, true);
  return { unreadAfterFirstHalf: true, readAfterSecondHalf: true, backwardTurnKeptCompletion: true };
}

export async function verifyReaderRecovery(fixture) {
  const { page, backend, rootDir } = fixture;
  const title = 'Reader Continuity Fixture';
  const books = await fixtureLocalBooks(fixture, { [title]: ['Chapter 1', 'Chapter 2'] });
  // A single landscape image is enough to exercise both halves.
  const wideBook = path.join(rootDir, 'local', 'Landscape Reader Fixture', 'Chapter 1');
  await mkdir(wideBook, { recursive: true });
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200; canvas.height = 640;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#27304f'; ctx.fillRect(0, 0, 600, 640);
    ctx.fillStyle = '#af6339'; ctx.fillRect(600, 0, 600, 640);
    return canvas.toDataURL().split(',')[1];
  });
  await writeFile(path.join(wideBook, '001.png'), Buffer.from(png, 'base64'));
  const { fetchSourceManga } = await fixtureGraphql(backend,
    'mutation{fetchSourceManga(input:{source:"0",page:1,type:SEARCH,query:"Landscape Reader Fixture"}){mangas{id title}}}');
  const landscape = fetchSourceManga.mangas.find(({ title }) => title === 'Landscape Reader Fixture');
  assert.ok(landscape);
  const { fetchChapters } = await fixtureGraphql(backend,
    'mutation($id:Int!){fetchChapters(input:{mangaId:$id}){chapters{id}}}', { id: landscape.id });
  const [wide] = fetchChapters.chapters;
  const [first, next] = [...books.get(title).chapters].sort((a, b) => a.chapterNumber - b.chapterNumber);
  const append = await verifyAppend({ ...fixture, first: first.id, next: next.id });
  const split = await verifySplitSpread({ ...fixture, id: wide.id });
  return { append, split };
}
