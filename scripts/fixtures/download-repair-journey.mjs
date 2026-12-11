import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { fixtureGraphql } from './runtime-compatibility.mjs';
import { waitForFixture } from './hosted-suwayomi.mjs';

export async function saveChapterOnDevice(page, { name, desktop }) {
  if (desktop) {
    await page.getByRole("button", { name: "Save " + name + " for offline reading", exact: true }).click();
  } else {
    const label = "Actions for " + name;
    await page.getByRole("button", { name: label, exact: true }).click();
    await page.getByRole("menu", { name: label }).getByRole("menuitem", { name: "Save on this device", exact: true }).click();
  }
}

export async function savedChapter(page, { id, backend }) {
  return page.evaluate(async ({ id, backend }) => {
    const read = (request) => new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const db = await read(indexedDB.open('yomikura-offline'));
    try {
      const marker = JSON.parse(localStorage.getItem('yomikura-library-sessions-v1'))[backend].marker;
      const rows = await read(db.transaction('chapters').objectStore('chapters').getAll());
      const row = rows.find((chapter) => chapter.serverBaseUrl === backend && chapter.id === id && chapter.libraryId === marker && !chapter.isDemo);
      if (!row) return null;
      const cache = await caches.open('yomikura-page-cache');
      const hashes = await Promise.all(row.cachedUrls.map(async (url) => {
        const response = await cache.match(url);
        if (!response) return null;
        const hash = await crypto.subtle.digest('SHA-256', await response.arrayBuffer());
        return Array.from(new Uint8Array(hash), (value) => value.toString(16).padStart(2, '0')).join('');
      }));
      return { ...row, hashes };
    } finally { db.close(); }
  }, { id, backend });
}

export async function seedBrowserDownloads(page, backend, chapters) {
  // Normal browser downloads are server-owned. Model an older device copy
  // restored to this profile using the exact chapter and page bytes on Suwayomi.
  const copies = [];
  for (const chapter of chapters) {
    const { fetchChapterPages } = await fixtureGraphql(backend, 'mutation($id:Int!){fetchChapterPages(input:{chapterId:$id}){pages}}', { id: chapter.id });
    copies.push({ ...chapter, pages: fetchChapterPages.pages });
  }
  await page.evaluate(async ({ backend, copies }) => {
    const marker = JSON.parse(localStorage.getItem('yomikura-library-sessions-v1'))[backend].marker;
    const cache = await caches.open('yomikura-page-cache');
    const records = [];
    for (const chapter of copies) {
      const urls = chapter.pages.map((_, index) => backend + '/api/v1/manga/' + chapter.mangaId + '/chapter/' + chapter.sourceOrder + '/page/' + index);
      let totalSizeBytes = 0;
      for (const url of urls) {
        const response = await fetch(url);
        if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) throw new Error('The fixture page must be an image');
        totalSizeBytes += (await response.clone().blob()).size;
        await cache.put(url, response);
      }
      records.push({ ...chapter, mangaTitle: chapter.manga.title, localPath: chapter.url, libraryId: marker, serverBaseUrl: backend,
        cacheKey: backend + '::' + chapter.id + '::library:' + marker, isDemo: false,
        networkUrls: urls, cachedUrls: urls, cachedAt: Date.now(), totalSizeBytes, pageCount: urls.length });
    }
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('yomikura-offline');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction('chapters', 'readwrite');
        tx.oncomplete = resolve;
        tx.onerror = tx.onabort = () => reject(tx.error);
        for (const record of records) tx.objectStore('chapters').put(record);
      });
    } finally { db.close(); }
  }, { backend, copies });
}

export async function verifyDownloadRepair({ page, appOrigin, backend, book, first, second, desktop }) {
  const getChapter = async (id) => (await fixtureGraphql(backend,
    'query($id:Int!){chapter(id:$id){id url name mangaId chapterNumber sourceOrder isRead isBookmarked lastPageRead manga{title}}}', { id })).chapter;
  const firstBefore = (await fixtureGraphql(backend, 'mutation($id:Int!){updateChapter(input:{id:$id, patch:{isBookmarked:true,lastPageRead:1}}){chapter{id lastPageRead isRead isBookmarked}}}', { id: first })).updateChapter.chapter;
  assert.equal(firstBefore.lastPageRead, 1);
  assert.equal(firstBefore.isBookmarked, true);
  const chapters = await Promise.all([getChapter(first), getChapter(second)]);
  if (desktop) {
    await page.goto(book);
    for (const { name } of chapters) {
      await page.getByRole('button', { name: 'Save ' + name + ' for offline reading', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Remove offline download of ' + name, exact: true })).toBeVisible({ timeout: 60000 });
    }
  } else await seedBrowserDownloads(page, backend, chapters);

  const before = await savedChapter(page, { id: first, backend });
  const sibling = await savedChapter(page, { id: second, backend });
  assert.equal(before.lastPageRead, 1);
  assert.equal(before.isBookmarked, true);
  assert.ok(before.hashes.every(Boolean) && sibling.hashes.every(Boolean));
  assert.equal(await page.evaluate(async (url) => (await caches.open('yomikura-page-cache')).delete(url), before.cachedUrls[1]), true);
  const damaged = await savedChapter(page, { id: first, backend });
  assert.equal(damaged.hashes[1], null);

  await page.goto(appOrigin + '/downloads');
  const repair = page.getByRole('button', { name: 'Repair download of ' + chapters[0].name, exact: true });
  await expect(repair).toBeEnabled({ timeout: 30000 });
  const cdp = await page.context().newCDPSession(page);
  const origin = new URL(appOrigin).origin;
  let forcedQuota;
  try {
    const initial = await cdp.send('Storage.getUsageAndQuota', { origin });
    // Leave room for the queue journal while the actual Cache Storage write
    // for our 269 KB page must fail in the browser's quota manager.
    forcedQuota = Math.ceil(initial.usage) + 64 * 1024;
    await cdp.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: forcedQuota });
    assert.equal((await cdp.send('Storage.getUsageAndQuota', { origin })).overrideActive, true);
    await repair.click();
    await expect(page.getByText(/Device storage is full/)).toBeVisible({ timeout: 60000 });
    assert.deepEqual(await savedChapter(page, { id: first, backend }), damaged);
    assert.deepEqual(await savedChapter(page, { id: second, backend }), sibling);
  } finally {
    await cdp.send('Storage.overrideQuotaForOrigin', { origin });
    await cdp.detach();
  }
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  const repaired = await waitForFixture('all original page hashes are restored', async () => {
    const copy = await savedChapter(page, { id: first, backend });
    return copy?.hashes.every((hash, index) => hash === before.hashes[index]) && copy;
  });
  assert.equal(repaired.lastPageRead, before.lastPageRead);
  assert.equal(repaired.isBookmarked, before.isBookmarked);
  assert.equal(repaired.isRead, before.isRead);
  if (desktop) assert.deepEqual(repaired.cachedUrls.filter((_, index) => index !== 1), before.cachedUrls.filter((_, index) => index !== 1));
  assert.deepEqual(await savedChapter(page, { id: second, backend }), sibling);
  const after = await getChapter(first);
  assert.deepEqual([after.lastPageRead, after.isRead, after.isBookmarked], [firstBefore.lastPageRead, firstBefore.isRead, firstBefore.isBookmarked]);

  const offline = (url) => url.href.startsWith(backend + '/api/');
  const disconnect = (route) => route.abort('connectionrefused');
  await page.route(offline, disconnect);
  try {
    for (const [chapterId, number] of [[first, 2], [second, 1]]) {
      await page.locator('a[href$="/reader/' + chapterId + '"]').first().click();
      const artwork = page.locator('[id^="reader-page-"]').getByRole('img', { name: 'Page ' + number, exact: true });
      await expect(artwork).toHaveAttribute('src', /^blob:/, { timeout: 30000 });
      await expect(artwork).toHaveCSS('opacity', '1');
      await page.goBack();
    }
  } finally { await page.unroute(offline, disconnect); }
  const result = { affectedPages: [2], hashes: repaired.hashes, cachedProgress: repaired.lastPageRead, siblingPreserved: true,
    imagesDecodedOffline: true, reusedVerifiedPages: desktop, forcedQuota, storageFailure: 'Chromium quota manager rejected the write' };
  console.log('Download repair journey ' + JSON.stringify(result));
  return result;
}
