import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { savedChapter, seedBrowserDownloads } from './download-repair-journey.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';

export async function verifyDownloadRetention({ page, appOrigin, backend, book, chapters, desktop }) {
  const query = (document, variables) => fixtureGraphql(backend, document, variables);
  const categoryName = 'Keep these fixture downloads';
  const { createCategory: { category } } = await query('mutation($name:String!){createCategory(input:{name:$name}){category{id}}}', { name: categoryName });
  const patchCategory = (patch) => query('mutation($id:Int!,$patch:UpdateMangaCategoriesPatchInput!){updateMangaCategories(input:{id:$id,patch:$patch}){manga{id}}}',
    { id: book.id, patch });
  const getChapter = async ({ id }) => (await query(
    'query($id:Int!){chapter(id:$id){id url name mangaId chapterNumber sourceOrder isDownloaded isRead isBookmarked lastPageRead manga{title}}}', { id })).chapter;
  const [bookmarked, excluded, ordinary] = await Promise.all(chapters.slice(0, 3).map(getChapter));
  const candidates = [bookmarked, excluded, ordinary];
  const bookUrl = appOrigin + '/manga/' + book.id;
  await page.goto(bookUrl);
  if (desktop) {
    for (const chapter of candidates) {
      await page.getByRole('button', { name: 'Save ' + chapter.name + ' for offline reading', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Remove offline download of ' + chapter.name, exact: true })).toBeVisible({ timeout: 60000 });
    }
  } else await seedBrowserDownloads(page, backend, candidates);
  const before = await Promise.all(candidates.map((chapter) => savedChapter(page, { backend, id: chapter.id })));
  assert.ok(before.every(({ hashes }) => hashes.length > 0 && hashes.every(Boolean)));

  await page.goto(appOrigin + '/settings/offline');
  await page.getByRole('checkbox', { name: 'Also remove downloads after marking chapters read', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Keep bookmarked chapters', exact: true }).check();
  await page.getByRole('checkbox', { name: categoryName, exact: true }).check();

  const pending = () => page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('yomikura-download-cleanup');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const request = db.transaction('jobs').objectStore('jobs').count();
      request.onerror = () => { db.close(); reject(request.error); };
      request.onsuccess = () => { db.close(); resolve(request.result); };
    };
  }));
  const markRead = async ({ name, id }) => {
    await page.goto(bookUrl);
    const checking = page.waitForResponse((response) => {
      if (response.url() !== backend + '/api/graphql' || response.request().method() !== 'POST') return false;
      const request = response.request().postDataJSON();
      return request.operationName === 'GetCleanupChapterContext' && request.variables.id === id;
    }, { timeout: 30000 });
    await page.getByRole('button', { name: 'Actions for ' + name, exact: true }).click();
    await page.getByRole('menuitem', { name: 'Mark read', exact: true }).click();
    assert.ok((await checking).ok(), 'Cleanup must check the actual server chapter');
    await expect.poll(pending, { timeout: 30000 }).toBe(0);
    assert.equal((await getChapter({ id })).isRead, true);
  };

  // The bookmark is added by the other client after the device copy is saved.
  await query('mutation($id:Int!){updateChapter(input:{id:$id,patch:{isBookmarked:true}}){chapter{id}}}', { id: bookmarked.id });
  await markRead(bookmarked);
  await patchCategory({ addToCategories: [category.id] });
  await markRead(excluded);
  await patchCategory({ removeFromCategories: [category.id] });
  await markRead(ordinary);
  const after = await Promise.all(candidates.map(getChapter));
  assert.deepEqual(after.map(({ isDownloaded }) => isDownloaded), [true, true, false]);
  const copies = await Promise.all(candidates.map((chapter) => savedChapter(page, { backend, id: chapter.id })));
  assert.deepEqual(copies.slice(0, 2).map(({ hashes }) => hashes), before.slice(0, 2).map(({ hashes }) => hashes));
  assert.equal(copies[2], null);
  return { serverRetention: ['bookmark', 'collection'], deviceBytesKept: 2, unprotectedDownloadsRemoved: 1,
    webDeviceCopies: desktop ? undefined : 'seeded from the exact server pages as existing device copies' };
}
