import { goToReaderPage } from "./reader-controls.mjs";
import assert from 'node:assert/strict';
import { copyFile, link, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { expect } from '@playwright/test';
import { fixtureGraphql } from './runtime-compatibility.mjs';

export async function verifyHistorySearch({ page, appOrigin, backend, rootDir, source }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  const title = 'History Fixture Distant Title';
  const shared = path.join(rootDir, 'local', '.history-fixture');
  await mkdir(shared, { recursive: true });
  const original = path.join(shared, 'art.webp');
  await copyFile(path.join(source, 'public/demo/paper-garden-page.webp'), original);
  const query = (document, variables) => fixtureGraphql(backend, document, variables);
  async function seedBook(name, chapters) {
    for (const chapter of chapters) {
      const dir = path.join(rootDir, 'local', name, chapter);
      await mkdir(dir, { recursive: true });
      for (const n of [1, 2, 3]) await link(original, path.join(dir, '00' + n + '.webp'));
    }
  }
  const catalog = async (term) => (await query('mutation($term:String!){fetchSourceManga(input:{source:"0",page:1,type:SEARCH,query:$term}){mangas{id title}}}', { term })).fetchSourceManga.mangas;
  const fetchChapters = async (mangaId) => (await query('mutation($mangaId:Int!){fetchChapters(input:{mangaId:$mangaId}){chapters{id name}}}', { mangaId })).fetchChapters.chapters;
  const read = async (ids) => query('mutation($ids:[Int!]!){updateChapters(input:{ids:$ids,patch:{lastPageRead:1,isBookmarked:true}}){chapters{id lastPageRead}}}', { ids });

  await seedBook(title, ['Chapter 1 Ancient Path', 'Chapter 2 Ocean Steps']);
  const [older] = await catalog(title);
  assert.equal(older.title, title);
  const distant = await fetchChapters(older.id);
  for (const { id } of distant) {
    const { fetchChapterPages } = await query('mutation($id:Int!){fetchChapterPages(input:{chapterId:$id}){pages}}', { id });
    assert.equal(fetchChapterPages.pages.length, 3);
  }
  await read(distant.map(({ id }) => id));
  for (let index = 1; index <= 22; index++) {
    await seedBook('Fixture Recent Book ' + String(index).padStart(2, '0'), ['Chapter 1', 'Chapter 2', 'Chapter 3', 'Chapter 4']);
  }
  const distractors = await catalog('Fixture Recent Book');
  assert.equal(distractors.length, 22);
  const ids = [];
  for (const { id } of distractors) ids.push(...(await fetchChapters(id)).map((chapter) => chapter.id));
  await read(ids);
  const recent = await query('query{chapters(first:80,filter:{lastReadAt:{greaterThan:"0"}},order:[{by:LAST_READ_AT,byType:DESC},{by:ID,byType:DESC}]){nodes{mangaId}}}');
  assert.equal(recent.chapters.nodes.length, 80);
  assert.ok(recent.chapters.nodes.every((row) => row.mangaId !== older.id), 'The matching title must be beyond the first two ordinary pages');

  await page.goto(appOrigin + '/history');
  const search = page.getByRole('searchbox', { name: 'Search reading history' });
  await expect(page.getByRole('link', { name: /Fixture Recent Book/ }).first()).toBeVisible({ timeout: 30000 });
  const result = page.getByRole('link', { name: title, exact: true });
  await expect(result).toHaveCount(0);
  await search.fill('distant title');
  await expect(result).toHaveCount(1, { timeout: 30000 });
  await search.fill('ocean steps');
  await expect(result).toHaveCount(1, { timeout: 30000 });
  await expect(result.locator('..')).toContainText('Ocean Steps');

  const ocean = distant.find((item) => item.name.includes('Ocean Steps'));
  const position = async () => (await query('query($id:Int!){chapter(id:$id){lastPageRead isRead isBookmarked lastReadAt}}', { id: ocean.id })).chapter;
  const before = await position();
  assert.equal(before.lastPageRead, 1, 'Seed real page-two progress before checking removal');
  await page.getByRole('button', { name: 'Remove ' + title + ' from history', exact: true }).click();
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(result).toHaveCount(0);
  assert.deepEqual(await position(), before);
  await search.fill('distant title');
  await expect(page.getByText('No comics match your search', { exact: true })).toBeVisible();
  assert.deepEqual(await position(), before);

  await page.goto(appOrigin + '/reader/' + ocean.id);
  const pageTwo = page.locator('[id^="reader-page-"]').getByRole('img', { name: 'Page 2', exact: true });
  await expect(pageTwo).toHaveCSS('opacity', '1', { timeout: 30000 });
  await goToReaderPage(page, 1);
  await expect.poll(async () => (await position()).lastPageRead, { timeout: 20000 }).toBe(0);
  await page.goto(appOrigin + '/settings/connection');
  const breakConnection = (route) => route.abort('connectionrefused');
  await page.route(backend + '/api/graphql', breakConnection);
  try {
    await page.getByRole('button', { name: 'Test Connection', exact: true }).click();
    await expect(page.getByText('Connection Failed', { exact: true })).toBeVisible({ timeout: 30000 });
    const history = page.getByRole('link', { name: 'History', exact: true }).first();
    await history.click();
    await expect(page.getByText('Searching history saved on this device.', { exact: true })).toBeVisible({ timeout: 30000 });
    await search.fill('distant title');
    await expect(result).toHaveCount(1);
    await search.fill('recent book');
    await expect(page.getByText('No comics match your search', { exact: true })).toBeVisible();
  } finally {
    await page.unroute(backend + '/api/graphql', breakConnection);
  }
  const evidence = { earlierRowsExcludedByOrdinaryPage: ids.length, titleMatch: true, chapterMatch: true, oneEntryPerBook: true,
    removalKeptServerProgress: true, rereadReappeared: true, offlineSearchUsesDeviceActivity: true };
  console.log('History search journey ' + JSON.stringify(evidence));
  return evidence;
}
