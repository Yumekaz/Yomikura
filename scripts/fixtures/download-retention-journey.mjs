import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { expect } from '@playwright/test';
import { savedChapter, seedBrowserDownloads } from './download-repair-journey.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';

export async function verifyDownloadRetention({ page, appOrigin, backend, rootDir, book, chapters, desktop, reloadDuringCleanup = false }) {
  const query = (document, variables) => fixtureGraphql(backend, document, variables);
  const categoryName = 'Keep these fixture downloads';
  const { createCategory: { category } } = await query('mutation($name:String!){createCategory(input:{name:$name}){category{id}}}', { name: categoryName });
  const patchCategory = (patch) => query('mutation($id:Int!,$patch:UpdateMangaCategoriesPatchInput!){updateMangaCategories(input:{id:$id,patch:$patch}){manga{id}}}',
    { id: book.id, patch });
  const getChapter = async ({ id }) => (await query(
    'query RetentionFixtureChapter($id:Int!){chapter(id:$id){id url name mangaId chapterNumber sourceOrder isDownloaded isRead isBookmarked lastPageRead manga{title}}}', { id })).chapter;
  const serverFlags = async (id) => {
    const { chapter, chapters } = await query(
      'query RetentionFixtureFlags($id:Int!,$book:Int!){chapter(id:$id){id isDownloaded}chapters(first:30,condition:{mangaId:$book}){nodes{id isDownloaded}}}',
      { id, book: book.id });
    assert.equal(chapter.id, id);
    return { chapter: chapter.isDownloaded, list: chapters.nodes.find((row) => row.id === id)?.isDownloaded };
  };
  const [bookmarked, excluded, ordinary] = await Promise.all(chapters.slice(0, 3).map(getChapter));
  const candidates = [bookmarked, excluded, ordinary];
  const onDisk = async ({ name }) => (await readdir(path.join(rootDir, 'downloads', 'mangas'), { recursive: true }))
    .some((entry) => [name, name + '.cbz'].includes(path.basename(entry)));
  assert.ok((await Promise.all(candidates.map(onDisk))).every(Boolean), 'Each retention control needs a server copy');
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
      const request = db.transaction('jobs').objectStore('jobs').getAll();
      request.onerror = () => { db.close(); reject(request.error); };
      request.onsuccess = () => { db.close(); resolve(request.result); };
    };
  }));
  const markRead = async ({ name, id }) => {
    await page.goto(bookUrl);
    const requests = [], replies = [];
    const endpoint = backend + '/api/graphql';
    const reloadHere = reloadDuringCleanup && id === bookmarked.id;
    let sourceRefreshes = 0;
    let interrupted = false, stopHolding;
    const hold = new Promise((resolve) => { stopHolding = resolve; });
    const interrupt = async (route) => {
      const request = route.request();
      const payload = request.method() === 'POST' ? request.postDataJSON() : undefined;
      if (interrupted || payload?.operationName !== 'GetCleanupChapterContext' || Number(payload.variables?.id) !== id) {
        return route.continue();
      }
      interrupted = true;
      await hold;
      await route.abort().catch(() => {});
    };
    const observe = (response) => {
      if (response.url() !== endpoint || response.request().method() !== 'POST') return;
      const { operationName, variables, query } = response.request().postDataJSON();
      const name = operationName ?? /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1];
      if (name === 'FetchChapters' || name === 'RefreshMigrationTarget') sourceRefreshes++;
      const chapterId = variables?.id ?? variables?.input?.id;
      if (Number(chapterId) !== Number(id)) return;
      requests.push({ name, status: response.status() });
      if (name === 'GetCleanupChapterContext' || name === 'DeleteDownloadedChapter') {
        replies.push(response.json().then(({ data, errors }) => ({
          name, downloaded: data?.chapter?.isDownloaded, removedChapter: data?.deleteDownloadedChapter?.chapters,
          errors: errors?.map(({ message }) => message),
        })).catch(() => ({ name, responseUnavailable: true })));
      }
    };
    if (reloadHere) await page.route(endpoint, interrupt);
    page.on('response', observe);
    try {
      await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('yomikura-settings')).state.experience.downloads.removeAfterMarkedRead)).toBe(true);
      await page.getByRole('button', { name: 'Actions for ' + name, exact: true }).click();
      await page.getByRole('menuitem', { name: 'Mark read', exact: true }).click();
      await expect.poll(async () => (await getChapter({ id })).isRead, { timeout: 20000 }).toBe(true);
      if (reloadHere) {
        await expect.poll(() => interrupted, { timeout: 30000 }).toBe(true);
        assert.equal((await pending()).some(({ chapter }) => chapter.chapterId === id), true);
        await page.reload({ waitUntil: 'domcontentloaded' });
        stopHolding();
      }
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect.poll(() => requests.some(({ name, status }) => name === 'GetCleanupChapterContext' && status === 200), {
        timeout: 38000, message: 'Cleanup must check ' + name + ' on the real server',
      }).toBe(true);
      await expect.poll(async () => (await pending()).length, { timeout: 30000 }).toBe(0);
      assert.equal(sourceRefreshes, 0, 'Marking a chapter read must only reload stored chapter data');
      console.log('Cleanup check ' + JSON.stringify({
        chapter: id, requests, replies: await Promise.all(replies), onDisk: await onDisk({ name }),
        stillDownloaded: (await getChapter({ id })).isDownloaded,
      }));
    } catch (error) {
      console.error('Cleanup diagnostics ' + JSON.stringify({
        chapter: id, requests, replies: await Promise.all(replies),
        jobs: await pending().then((jobs) => jobs.map(({ kind, chapter }) => ({ kind, id: chapter.chapterId }))).catch(() => null),
        serverRead: await getChapter({ id }).then(({ isRead }) => isRead).catch(() => null),
      }));
      throw error;
    } finally {
      stopHolding();
      if (reloadHere) await page.unroute(endpoint, interrupt);
      page.off('response', observe);
    }
  };

  // The bookmark is added by the other client after the device copy is saved.
  await query('mutation($id:Int!){updateChapter(input:{id:$id,patch:{isBookmarked:true}}){chapter{id}}}', { id: bookmarked.id });
  await markRead(bookmarked);
  await patchCategory({ addToCategories: [category.id] });
  await markRead(excluded);
  await patchCategory({ removeFromCategories: [category.id] });
  await markRead(ordinary);
  await expect.poll(() => onDisk(ordinary), { timeout: 10000 }).toBe(false);
  const after = await Promise.all(candidates.map(getChapter));
  assert.deepEqual(after.slice(0, 2).map(({ isDownloaded }) => isDownloaded), [true, true]);
  assert.deepEqual(await Promise.all(candidates.map(onDisk)), [true, true, false]);
  const flags = await serverFlags(ordinary.id);
  const copies = await Promise.all(candidates.map((chapter) => savedChapter(page, { backend, id: chapter.id })));
  assert.deepEqual(copies.slice(0, 2).map(({ hashes }) => hashes), before.slice(0, 2).map(({ hashes }) => hashes));
  console.log('Removal status ' + JSON.stringify({ chapter: ordinary.id, initial: after[2].isDownloaded, ...flags }));
  assert.deepEqual(flags, { chapter: false, list: false });
  assert.equal(copies[2], null);
  // Leave the book open. Its badge must update after cleanup finishes.
  const serverBadge = ({ name }) => page.locator('.yomi-chapter-row')
    .filter({ has: page.locator('.yomi-chapter-content').getByText(name, { exact: true }) })
    .getByTitle('Downloaded on server', { exact: true });
  await expect(serverBadge(ordinary)).toHaveCount(0);
  await expect(serverBadge(bookmarked)).toBeVisible();
  await expect(serverBadge(excluded)).toBeVisible();
  return { serverRetention: ['bookmark', 'collection'], protectedDeviceCopies: 2, unprotectedServerFileRemoved: true,
    recoveredCleanupOnReload: reloadDuringCleanup, serverDownloadFlagCleared: true, openChapterListUpdated: true,
    removedChapterId: ordinary.id, keptChapterIds: [bookmarked.id, excluded.id],
    webDeviceCopies: desktop ? undefined : 'seeded from the exact server pages as existing device copies' };
}
