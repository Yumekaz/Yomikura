import { goToReaderPage } from "./reader-controls.mjs";
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect } from '@playwright/test';
import { hashDisplayedPage, openLocalTitle } from './local-import-journey.mjs';
import { sha256, waitForFixture } from './hosted-suwayomi.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';
import { digestFile } from './patched-suwayomi.mjs';
import { prepareRuntimeExtensionLibrary } from './runtime-extension-library.mjs';

const title = 'Local Metadata Story';
const oldName = 'Chapter 02.5';
const newName = 'Embedded subtitle';
const draft = 'Device note retained through the Suwayomi runtime transition.';

function pageImage(page, number) {
  return page.locator('[id^="reader-page-"]').getByRole('img', { name: `Page ${number}`, exact: true });
}

async function readJournal(page, id, backend) {
  return page.evaluate(async ({ id, backend }) => {
    const read = (request) => new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const db = await read(indexedDB.open('yomikura-progress'));
    try {
      const tx = db.transaction(['heads', 'operations']);
      const [heads, operations] = await Promise.all([read(tx.objectStore('heads').getAll()), read(tx.objectStore('operations').getAll())]);
      const belongs = (record) => record.chapter.chapterId === id && record.backend.serverBaseUrl === backend;
      return { head: heads.find(belongs), operations: operations.filter(belongs) };
    } finally { db.close(); }
  }, { id, backend });
}

async function useLegacyChapterIdentity(page, id, backend, unknownPageCount = false) {
  await page.evaluate(async ({ id, backend, unknownPageCount }) => {
    const read = (request) => new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const db = await read(indexedDB.open('yomikura-progress'));
    try {
      const tx = db.transaction(['heads', 'operations'], 'readwrite');
      const done = new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
      for (const name of ['heads', 'operations']) {
        const store = tx.objectStore(name);
        for (const record of await read(store.getAll())) {
          if (record.chapter.chapterId === id && record.backend.serverBaseUrl === backend) {
            delete record.chapter.localPath;
            if (unknownPageCount) record.chapter.pageCount = 0;
            store.put(record);
          }
        }
      }
      await done;
    } finally { db.close(); }
  }, { id, backend, unknownPageCount });
}

async function seedBrowserCopy(page, chapter, backend, expected) {
  // This is the device record shape produced by a local copy. The web
  // download action itself writes to Suwayomi, so seed the browser fixture.
  await page.evaluate(async ({ chapter, backend, expected }) => {
    const libraryId = JSON.parse(localStorage.getItem('yomikura-library-sessions-v1'))[backend]?.marker;
    if (!libraryId) throw new Error('A verified browser library is required');
    const cache = await caches.open('yomikura-page-cache');
    const pages = [];
    let totalSizeBytes = 0;
    for (const [index, expectedHash] of expected.entries()) {
      const url = `${backend}/api/v1/manga/${chapter.mangaId}/chapter/${chapter.sourceOrder}/page/${index}`;
      const response = await fetch(url);
      const bytes = await response.clone().arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
      if (!response.ok || hash !== expectedHash) throw new Error('Mismatched fixture page');
      await cache.put(url, response);
      totalSizeBytes += bytes.byteLength;
      pages.push(url);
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
        tx.onabort = tx.onerror = () => reject(tx.error);
        tx.objectStore('chapters').put({
          id: chapter.id, name: chapter.name, chapterNumber: chapter.chapterNumber, mangaId: chapter.mangaId,
          mangaTitle: chapter.manga.title, localPath: chapter.url, sourceOrder: chapter.sourceOrder, pageCount: pages.length,
          lastPageRead: chapter.lastPageRead, isRead: chapter.isRead, isBookmarked: chapter.isBookmarked, libraryId, isDemo: false,
          cacheKey: `${backend}::${chapter.id}::library:${libraryId}`, serverBaseUrl: backend, pages, cachedUrls: pages, networkUrls: pages,
          totalSizeBytes, cachedAt: Date.now(),
        });
      });
    } finally { db.close(); }
  }, { chapter, backend, expected });
}

async function savedHashes(page, id, marker) {
  return page.evaluate(async ({ id, marker }) => {
    const read = (request) => new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const db = await read(indexedDB.open('yomikura-offline'));
    try {
      const rows = await read(db.transaction('chapters').objectStore('chapters').getAll());
      const record = rows.find((chapter) => chapter.id === id && chapter.libraryId === marker);
      if (!record) return null;
      const cache = await caches.open('yomikura-page-cache');
      return Promise.all(record.cachedUrls.map(async (url) => {
        const bytes = await (await cache.match(url))?.arrayBuffer();
        if (!bytes) return null;
        return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
      }));
    } finally { db.close(); }
  }, { id, marker });
}

export async function verifyRuntimeTransition(fixture) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  const extensionLibrary = fixture.stockJar ? await prepareRuntimeExtensionLibrary(fixture) : undefined;
  try {
    return await verifyLocalRuntimeTransition({ ...fixture, extensionLibrary });
  } finally {
    await extensionLibrary?.close();
  }
}

async function verifyLocalRuntimeTransition({ page, appOrigin, backend, rootDir, source, desktop, switchRuntime, prepareLegacy = true, extensionLibrary }) {
  const demo = path.join(source, 'public', 'demo');
  const original = ['paper-garden-page.webp', 'moonlit-courier-page.webp', 'paper-garden-page.webp'];
  const expected = await Promise.all(original.map((name) => digestFile(path.join(demo, name))));
  await promisify(execFile)(desktop ? 'python' : 'python3', [
    path.join(source, 'scripts', 'fixtures', 'comic-info-fixture.py'), path.join(rootDir, 'local', title), demo, '--transition',
  ], { windowsHide: true, timeout: 20000 });
  const book = new URL(await openLocalTitle(page, appOrigin, title));
  const mangaId = Number(book.pathname.split('/').at(-1));
  const query = (str, vars) => fixtureGraphql(backend, str, vars);
  const readChapter = async (id) => (await query('query($id:Int!) { chapter(id:$id) { id url name chapterNumber mangaId sourceOrder pageCount isRead isBookmarked lastPageRead manga { title inLibrary } } }', { id })).chapter;
  const marker = async () => {
    const { metas } = await query('{ metas(condition:{key:"yomikura.library.identity.v1"},first:2){nodes{value}} }');
    assert.equal(metas.nodes.length, 1);
    return metas.nodes[0].value;
  };
  const openNote = async () => {
    const toggle = page.locator('summary').filter({ hasText: 'My notes' });
    await toggle.click();
    return page.getByRole('textbox', { name: `A note for ${title}`, exact: true });
  };
  async function verifyBook() {
    await page.goto(book.toString());
    await expect(page.getByRole('button', { name: 'In Library', exact: true })).toBeVisible();
    await expect(await openNote()).toHaveValue(draft);
  }
  await page.getByRole('button', { name: 'Add to Library', exact: true }).click();
  await page.getByRole('button', { name: 'Save to library', exact: true }).click();
  await expect(page.getByRole('button', { name: 'In Library', exact: true })).toBeVisible();
  await (await openNote()).fill(draft);
  await expect(page.getByRole('status').filter({ hasText: 'Saved on this device. Sync' })).toBeVisible();
  const { manga } = await query('query($id:Int!){manga(id:$id){chapters{nodes{id name}}}}', { id: mangaId });
  const id = manga.chapters.nodes.find(({ name }) => name === oldName)?.id;
  const legacyId = manga.chapters.nodes.find(({ name }) => name === 'Chapter 10')?.id;
  assert.ok(id && legacyId);
  await page.getByRole('button', { name: `Actions for ${oldName}`, exact: true }).click();
  await page.getByRole('menuitem', { name: 'Bookmark', exact: true }).click();
  await waitForFixture('bookmark acknowledged by stock Suwayomi', async () => (await readChapter(id)).isBookmarked);
  const reader = `${appOrigin}/reader/${id}`;
  await page.goto(reader);
  assert.equal(await hashDisplayedPage(page, backend, 1), expected[0]);
  const initial = await readChapter(id);
  assert.equal(initial.chapterNumber, 2.5);
  assert.equal(initial.pageCount, 3);
  if (desktop) {
    await page.goto(book.toString());
    await page.getByRole('button', { name: `Save ${oldName} for offline reading`, exact: true }).click();
    await expect(page.getByRole('button', { name: `Remove offline download of ${oldName}`, exact: true })).toBeVisible({ timeout: 60000 });
  }
  const libraryMarker = await marker();
  if (!desktop) await seedBrowserCopy(page, initial, backend, expected);
  else await page.goto(reader);
  assert.deepEqual(await savedHashes(page, id, libraryMarker), expected);

  const endpoint = backend + '/api/graphql';
  let paused = false;
  const hold = (route) => {
    const body = route.request().method() === 'POST' ? route.request().postDataJSON() : undefined;
    return paused && /mutation UpdateChapterProgress\b/.test(body?.query ?? '') && [id, legacyId].includes(body?.variables?.input?.id)
      ? route.abort('failed') : route.continue();
  };
  await page.route(endpoint, hold);
  const choosePage = (number) => goToReaderPage(page, number);
  const pending = (number, chapterId = id) => waitForFixture('pending progress kept in the device journal', async () => {
    const { head, operations } = await readJournal(page, chapterId, backend);
    return head?.patch.lastPageRead === number - 1 && head.sequence > head.acknowledgedSequence &&
      operations.some((item) => item.sequence === head.sequence) && head;
  }, 25000);
  async function readSaved(number) {
    const image = pageImage(page, number);
    await expect(image).toHaveAttribute('src', /^blob:/, { timeout: 30000 });
    await expect(image).toHaveCSS('opacity', '1');
    await expect(page.getByText(`${number} of 3 pages`, { exact: true })).toBeVisible();
    assert.deepEqual(await savedHashes(page, id, libraryMarker), expected);
  }

  // A legacy record without a proven page count must wait if its title changes.
  paused = true;
  await page.goto(`${appOrigin}/reader/${legacyId}`);
  await expect(pageImage(page, 1)).toHaveCSS('opacity', '1', { timeout: 30000 });
  await choosePage(2);
  const legacy = await pending(2, legacyId);
  await useLegacyChapterIdentity(page, legacyId, backend, true);
  assert.equal((await readJournal(page, legacyId, backend)).head.chapter.localPath, undefined);
  assert.equal((await readChapter(legacyId)).lastPageRead, 0);
  if (!prepareLegacy) {
    await page.goto(`${appOrigin}/settings/connection`);
    await expect(page.getByRole('heading', { name: 'Keep saved reading data together' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Prepare Local progress' })).toHaveCount(0);
  }
  await page.goto(reader);
  const results = [];
  for (const transition of [
    { runtime: 'patched', oldPage: 1, nextPage: 2, name: newName, number: 12.25 },
    { runtime: 'stock', oldPage: 2, nextPage: 1, name: oldName, number: 2.5 },
  ]) {
    const before = await readChapter(id);
    assert.equal(before.lastPageRead, transition.oldPage - 1);
    paused = true;
    await choosePage(transition.nextPage);
    const queued = await pending(transition.nextPage);
    assert.equal(queued.chapter.localPath, before.url, 'The edit must retain the verified Local file path');
    assert.equal((await readChapter(id)).lastPageRead, transition.oldPage - 1, 'Do not let the write reach Suwayomi before the switch');
    if (transition.runtime === 'patched' && prepareLegacy) {
      await useLegacyChapterIdentity(page, id, backend);
      const oldJournal = await readJournal(page, id, backend);
      assert.equal(oldJournal.head.chapter.localPath, undefined);
      assert.ok(oldJournal.operations.every(({ chapter }) => chapter.localPath === undefined));
      await page.goto(`${appOrigin}/settings/connection`);
      const prepare = page.getByRole('button', { name: 'Prepare Local progress', exact: true });
      const message = page.getByRole('status').filter({ hasText: /Prepared \d+ Local chapter/ });
      // A background retry can briefly hold a pending operation open. Wait for
      // it to settle and retry through the same control a reader can use.
      await waitForFixture('stock Suwayomi proves the original Local chapter', async () => {
        await prepare.click({ timeout: 5000 });
        await expect(message).toBeVisible({ timeout: 10000 });
        return (await message.textContent()) === 'Prepared 1 Local chapter. 1 chapter still needs review.';
      }, 30000);
      const ready = await readJournal(page, id, backend);
      assert.equal(ready.head.chapter.localPath, before.url);
      assert.deepEqual({ ...ready.head, chapter: { ...ready.head.chapter, localPath: undefined } },
        { ...oldJournal.head, chapter: { ...oldJournal.head.chapter, localPath: undefined } });
      assert.ok(ready.operations.some((operation) => operation.sequence === queued.sequence && operation.chapter.localPath === before.url));
      const retained = await readJournal(page, legacyId, backend);
      assert.equal(retained.head.chapter.localPath, undefined);
      assert.equal(retained.head.sequence, legacy.sequence);
      assert.equal((await readChapter(id)).lastPageRead, transition.oldPage - 1, 'Preparation should never send the edit');
    }
    const replacement = await switchRuntime(transition.runtime, hold);
    page = replacement.page;
    assert.equal(replacement.backend, backend, 'Keep the installed library address and browser storage origin');
    const extension = await extensionLibrary?.verify();
    await verifyBook();
    await page.getByRole('button', { name: 'Refresh book and chapters', exact: true }).click();
    await expect(page.getByText('Book details and chapters refreshed.', { exact: true })).toBeVisible();
    await expect(page.locator('a.yomi-chapter-content').getByText(transition.name, { exact: true })).toBeVisible();
    const refreshed = await readChapter(id);
    assert.deepEqual([refreshed.url, refreshed.sourceOrder, refreshed.pageCount, refreshed.isBookmarked, refreshed.manga.inLibrary],
      [before.url, before.sourceOrder, 3, true, true]);
    assert.equal(refreshed.chapterNumber, transition.number);
    assert.equal(refreshed.lastPageRead, transition.oldPage - 1);
    assert.equal(await marker(), libraryMarker);
    assert.equal((await pending(transition.nextPage)).sequence, queued.sequence);
    // Verify the network address still names this chapter, not its neighbor.
    // The reader loads the page list first to populate Suwayomi's archive streams after restart.
    const { fetchChapterPages } = await query('mutation($id:Int!){ fetchChapterPages(input:{chapterId:$id}) { pages } }', { id });
    assert.equal(fetchChapterPages.pages.length, expected.length);
    for (const [index, hash] of expected.entries()) {
      const response = await fetch(`${backend}/api/v1/manga/${mangaId}/chapter/${refreshed.sourceOrder}/page/${index}`, { signal: AbortSignal.timeout(10000) });
      assert.ok(response.ok, `${transition.runtime} chapter page ${index + 1} returned HTTP ${response.status}`);
      assert.equal(sha256(Buffer.from(await response.arrayBuffer())), hash);
    }
    const cachedOnly = (route) => route.abort('failed');
    const isPage = (url) => url.origin === backend && url.pathname.startsWith('/api/v1/manga/');
    const noPageList = (route) => /mutation FetchChapterPages\b/.test(route.request().postData() ?? '') ? route.abort('failed') : route.fallback();
    await page.route(isPage, cachedOnly);
    await page.route(endpoint, noPageList);
    try {
      await page.goto(reader);
      await readSaved(transition.nextPage);
    } finally {
      await page.unroute(isPage, cachedOnly);
      await page.unroute(endpoint, noPageList);
    }
    paused = false;
    await page.getByRole('button', { name: 'Retry sync', exact: true }).click();
    await waitForFixture('the queued progress is acknowledged on the same file', async () => {
      const { head, operations } = await readJournal(page, id, backend);
      return !operations.length && head?.acknowledgedSequence >= queued.sequence &&
        (await readChapter(id)).lastPageRead === transition.nextPage - 1;
    }, 30000);
    if (transition.runtime === 'patched') {
      await waitForFixture('legacy progress remains available for review', async () =>
        (await readJournal(page, legacyId, backend)).operations.some((operation) => operation.sequence === legacy.sequence && operation.status === 'blocked'), 30000);
      assert.equal((await readChapter(legacyId)).lastPageRead, 0, 'An unverified legacy edition must not receive a pending write');
    } else {
      await waitForFixture('restored stock metadata matches and replays the legacy edit', async () => {
        const { head, operations } = await readJournal(page, legacyId, backend);
        return !operations.length && head?.acknowledgedSequence >= legacy.sequence && (await readChapter(legacyId)).lastPageRead === 1;
      }, 30000);
    }
    results.push({ runtime: transition.runtime, title: refreshed.name, number: refreshed.chapterNumber,
      sameChapterId: id, sourceOrder: refreshed.sourceOrder, bookmark: true, note: true, devicePageHashes: expected, acknowledgedPage: transition.nextPage, extension });
  }
  return { before: { chapterId: id, number: initial.chapterNumber, sourceOrder: initial.sourceOrder, extension: extensionLibrary?.baseline }, transitions: results,
    legacyProgress: { matchedOriginalFileOnStock: prepareLegacy, preparedEditSyncedAfterUpgrade: prepareLegacy,
      pathAwareEditSyncedAfterUpgrade: true, ambiguousPausedAfterRename: true,
      ambiguousReplayedOnRollback: true } };
}
