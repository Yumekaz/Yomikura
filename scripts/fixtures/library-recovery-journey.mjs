import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { createServer } from 'node:net';
import path from 'node:path';
import { expect } from '@playwright/test';
import { sha256, startSuwayomi, stopSuwayomi, waitForFixture } from './hosted-suwayomi.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';
import { savedChapter } from './download-repair-journey.mjs';

export async function fixtureLocalBooks({ backend, rootDir, source }, titles) {
  const artwork = ['paper-garden-page.webp', 'moonlit-courier-page.webp', 'paper-garden-page.webp'];
  for (const [title, chapters] of Object.entries(titles)) {
    for (const name of chapters) {
      const folder = path.join(rootDir, 'local', title, name);
      await mkdir(folder, { recursive: true });
      for (const [index, image] of artwork.entries()) await copyFile(path.join(source, 'public/demo', image), path.join(folder, `00${index + 1}.webp`));
    }
  }
  const books = new Map();
  for (const title of Object.keys(titles)) {
    const { fetchSourceManga } = await fixtureGraphql(backend,
      'mutation($title:String!){fetchSourceManga(input:{source:"0",page:1,type:SEARCH,query:$title}){mangas{id title}}}', { title });
    const book = fetchSourceManga.mangas.find((entry) => entry.title === title);
    assert.ok(book, 'Fixture title must be discovered by the real Local source');
    const { fetchChapters } = await fixtureGraphql(backend,
      'mutation($id:Int!){fetchChapters(input:{mangaId:$id}){chapters{id name chapterNumber}}}', { id: book.id });
    books.set(title, { ...book, chapters: fetchChapters.chapters });
  }
  return books;
}

export async function addFixtureBooks(backend, ids) {
  const { updateMangas } = await fixtureGraphql(backend,
    'mutation($ids:[Int!]!){updateMangas(input:{ids:$ids,patch:{inLibrary:true}}){mangas{id inLibrary}}}', { ids });
  assert.deepEqual(updateMangas.mangas.filter((book) => book.inLibrary).map(({ id }) => id).sort(), [...ids].sort());
}

export async function fixtureChapter(backend, id) {
  return (await fixtureGraphql(backend, 'query($id:Int!){chapter(id:$id){id lastPageRead isBookmarked isRead isDownloaded}}', { id })).chapter;
}

async function restoreCheckpoint(page, backend) {
  return page.evaluate((address) => JSON.parse(localStorage.getItem('yomikura-library-restores-v1') ?? '{}')[address], backend);
}

async function setupSafetyDownloadCapture(page) {
  await page.evaluate(() => {
    window.fixtureSafetyCopy = undefined;
    const makeUrl = URL.createObjectURL.bind(URL), click = HTMLAnchorElement.prototype.click;
    const blobs = new Map();
    URL.createObjectURL = (blob) => {
      const url = makeUrl(blob);
      if (blob.type === 'application/gzip') blobs.set(url, blob);
      return url;
    };
    HTMLAnchorElement.prototype.click = function () {
      if (this.download.endsWith('.tachibk')) window.fixtureSafetyCopy = blobs.get(this.getAttribute('href'));
      else click.call(this);
    };
  });
}

async function safetyDump(page) {
  const row = page.getByRole('region', { name: 'Saved backups', exact: true }).getByRole('listitem').filter({ hasText: 'Safety copy' });
  await expect(row).toHaveCount(1);
  await setupSafetyDownloadCapture(page);
  await row.getByRole('button', { name: 'Export', exact: true }).click();
  const bytes = await waitForFixture('export of the retained safety copy', () => page.evaluate(async () =>
    window.fixtureSafetyCopy && Array.from(new Uint8Array(await window.fixtureSafetyCopy.arrayBuffer()))));
  assert.deepEqual(bytes.slice(0, 2), [0x1f, 0x8b]);
  return sha256(Buffer.from(bytes));
}

async function initialSafetyHash(page, backend, desktop) {
  if (desktop) {
    const folder = path.join(process.env.LOCALAPPDATA, 'app.yomikura', 'library-backups');
    for (const file of await readdir(folder)) {
      if (!/^backup-[a-f0-9-]+\.json$/.test(file)) continue;
      const manifest = JSON.parse(await readFile(path.join(folder, file), 'utf8'));
      if (manifest.purpose === 'safety' && manifest.serverBaseUrl === backend) {
        const hash = sha256(await readFile(path.join(folder, file.replace(/\.json$/, '.tachibk'))));
        assert.equal(hash, manifest.sha256);
        return hash;
      }
    }
    throw new Error('The native safety archive was not retained.');
  }
  const records = await page.evaluate(async (address) => {
    const read = (request) => new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const db = await read(indexedDB.open('yomikura-library-backups'));
    try {
      const copies = await read(db.transaction('backups').objectStore('backups').index('serverBaseUrl').getAll(address));
      const safety = copies.find((entry) => entry.verified && entry.purpose === 'safety');
      return safety && { bytes: Array.from(new Uint8Array(await safety.blob.arrayBuffer())), expected: safety.sha256 };
    } finally { db.close(); }
  }, backend);
  assert.ok(records, 'The browser safety archive must already be verified');
  const hash = sha256(Buffer.from(records.bytes));
  assert.equal(hash, records.expected);
  return hash;
}

export async function verifyExpiredRestore({ page, backend, appOrigin, closeClient, openClient, rootDir, source, desktop }) {
  const books = await fixtureLocalBooks({ backend, rootDir, source }, { 'Restore Receipt Fixture': ['Chapter 1'] });
  const book = books.get('Restore Receipt Fixture');
  const chapter = book.chapters[0];
  await addFixtureBooks(backend, [book.id]);
  const collection = 'Collection from the restore';
  const { createCategory } = await fixtureGraphql(backend,
    'mutation($name:String!){createCategory(input:{name:$name}){category{id}}}', { name: collection });
  const { createBackup } = await fixtureGraphql(backend, 'mutation{createBackup(input:{}){url}}');
  const downloaded = await fetch(new URL(createBackup.url, backend), { signal: AbortSignal.timeout(15000) });
  assert.ok(downloaded.ok);
  const bytes = Buffer.from(await downloaded.arrayBuffer());
  assert.deepEqual([...bytes.subarray(0, 2)], [0x1f, 0x8b]);
  await fixtureGraphql(backend, 'mutation($id:Int!){deleteCategory(input:{categoryId:$id}){clientMutationId}}', { id: createCategory.category.id });
  const containsCollection = async () => (await fixtureGraphql(backend, '{categories{nodes{name}}}')).categories.nodes.some(({ name }) => name === collection);
  assert.equal(await containsCollection(), false);

  const api = backend + '/api/graphql';
  const failWrites = (route) => route.request().headers()['content-type']?.includes('application/json') &&
    route.request().postDataJSON()?.operationName === 'UpdateChapterProgress' ? route.abort('connectionrefused') : route.fallback();
  await page.route(api, failWrites);
  await page.goto(appOrigin + '/manga/' + book.id);
  const actions = page.getByRole('button', { name: `Actions for ${chapter.name}`, exact: true });
  await actions.click();
  await page.getByRole('menuitem', { name: 'Bookmark', exact: true }).click();
  await expect(page.getByLabel('Bookmarked', { exact: true })).toBeVisible();
  assert.equal((await fixtureChapter(backend, chapter.id)).isBookmarked, false);
  await page.goto(appOrigin + '/settings/backup');

  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const holdStatus = async (route) => {
    if (route.request().headers()['content-type']?.includes('application/json') && route.request().postDataJSON()?.operationName === 'GetRestoreStatus') {
      // The browser loses its original receipt when it closes. The backend
      // receives no mocked response and still completes and expires the job.
      await gate;
      await route.abort('aborted').catch(() => undefined);
    } else await route.fallback();
  };
  await page.route(api, holdStatus);
  const statusFor = async (id) => (await fixtureGraphql(backend, 'query($id:String!){restoreStatus(id:$id){state}}', { id })).restoreStatus;
  let checkpoint, safetyHash;
  try {
    await page.locator('input[type="file"][accept=".tachibk"]').setInputFiles({
      name: 'restore-receipt-fixture.tachibk', mimeType: 'application/gzip', buffer: bytes,
    });
    const dialog = page.getByRole('dialog', { name: 'Choose what to restore', exact: true });
    await dialog.getByRole('checkbox', { name: 'Books', exact: true }).uncheck();
    await dialog.getByRole('checkbox', { name: 'Client metadata', exact: true }).uncheck();
    await expect(dialog.getByRole('checkbox', { name: 'Collections', exact: true })).toBeChecked();
    await dialog.getByRole('button', { name: 'Review restore', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Back up and restore', exact: true }).click();
    checkpoint = await waitForFixture('a genuine restore ID in the client journal', async () => {
      const saved = await restoreCheckpoint(page, backend);
      return saved?.id && saved;
    });
    assert.ok(checkpoint.retainedMarker);
    safetyHash = await initialSafetyHash(page, backend, desktop);
    await expect.poll(async () => (await statusFor(checkpoint.id))?.state).toBe('SUCCESS');
    assert.equal(await containsCollection(), true);
    // The Export controls are disabled while the upload is waiting. Read the
    // verified stored bytes on the reopened client via its normal Export action.
    await closeClient();
  } finally {
    release();
    await page.unroute(api, holdStatus).catch(() => undefined);
    await page.unroute(api, failWrites).catch(() => undefined);
  }
  await waitForFixture('Suwayomi actually expiring the restore result', async () => (await statusFor(checkpoint.id)) === null, 80000);
  page = await openClient();
  await page.goto(appOrigin + '/settings/backup');
  assert.deepEqual(await restoreCheckpoint(page, backend), checkpoint, 'The unapplied receipt must survive client shutdown.');
  const recovery = page.getByRole('region', { name: 'Restore recovery', exact: true }).first();
  await expect(recovery).toContainText('Suwayomi no longer has a result for this restore.', { timeout: 30000 });
  assert.equal(await safetyDump(page), safetyHash);
  const resume = recovery.getByRole('button', { name: 'Keep current library and resume', exact: true });
  await resume.click();
  const review = page.getByRole('alertdialog', { name: 'Keep the current library?', exact: true });
  await review.getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.equal((await fixtureChapter(backend, chapter.id)).isBookmarked, false);
  assert.deepEqual(await restoreCheckpoint(page, backend), checkpoint);
  await resume.click();
  await review.getByRole('button', { name: 'Keep current library', exact: true }).click();
  await expect(recovery).toHaveCount(0);
  await expect.poll(async () => (await fixtureChapter(backend, chapter.id)).isBookmarked, { timeout: 30000 }).toBe(true);
  const completed = await restoreCheckpoint(page, backend);
  assert.equal(completed.completedMarker, checkpoint.retainedMarker);
  assert.equal(await safetyDump(page), safetyHash);
  assert.equal(await containsCollection(), true);
  return { page, evidence: { completedAndExpiredOnRealServer: true, reviewAfterRestart: true, cancellationKeptWritesPaused: true,
    pendingBookmarkSyncedAfterConfirmation: true, verifiedSameLibrary: true, safetyBackupSha256: safetyHash } };
}

export async function verifyDeviceSaveAfterRestart({ page, backend, appOrigin, closeClient, openClient, stopBackend, rootDir, source, desktop }) {
  const title = 'Offline Browser Fixture';
  const books = await fixtureLocalBooks({ backend, rootDir, source }, { [title]: ['Chapter 1'] });
  const book = books.get(title), chapter = book.chapters[0];
  await addFixtureBooks(backend, [book.id]);
  const query = (document, variables) => fixtureGraphql(backend, document, variables);
  await query('mutation($id:Int!){fetchChapterPages(input:{chapterId:$id}){pages}}', { id: chapter.id });
  await query('mutation($id:Int!){updateChapter(input:{id:$id,patch:{lastPageRead:1}}){chapter{id}}}', { id: chapter.id });
  await page.goto(appOrigin + '/manga/' + book.id);
  if (!desktop) {
    await expect(page.getByRole('button', { name: `Download ${chapter.name} through Suwayomi`, exact: true })).toBeEnabled();
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  }
  const save = page.getByRole('button', { name: desktop ? `Save ${chapter.name} for offline reading` : `Save ${chapter.name} on this device`, exact: true });
  await save.click();
  await expect(page.getByRole('button', { name: `Remove offline download of ${chapter.name}`, exact: true })).toBeVisible({ timeout: 60000 });
  const record = await savedChapter(page, { id: chapter.id, backend });
  assert.equal(record.lastPageRead, 1);
  const [first, second] = await Promise.all(['paper-garden-page.webp', 'moonlit-courier-page.webp'].map(async (image) => sha256(await readFile(path.join(source, 'public/demo', image)))));
  if (record.hashes.some((hash) => !hash)) {
    const cacheEvidence = await page.evaluate(async (urls) => {
      const cache = await caches.open('yomikura-page-cache');
      const keys = await cache.keys();
      const pages = await Promise.all(urls.map(async (url) => {
        const response = await cache.match(url, { ignoreVary: true });
        return { keyPresent: keys.some((request) => request.url === url), foundIgnoringVary: !!response, vary: response?.headers.get('vary') };
      }));
      return { storedKeys: keys.length, pages };
    }, record.cachedUrls);
    console.log('Device page cache evidence ' + JSON.stringify(cacheEvidence));
  }
  assert.deepEqual(record.hashes, [first, second, first]);
  assert.equal((await fixtureChapter(backend, chapter.id)).isDownloaded, false, 'Saving on a device must not mark the server copy downloaded');
  await closeClient();
  await stopBackend();
  page = await openClient();
  await page.goto(appOrigin + '/downloads');
  await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible({ timeout: 45000 });
  assert.deepEqual((await savedChapter(page, { id: chapter.id, backend })).hashes, record.hashes);
  await page.getByRole('link', { name: 'Read', exact: true }).click();
  const image = page.locator('[id^="reader-page-"]').getByRole('img', { name: 'Page 2', exact: true });
  await expect(image).toHaveAttribute('src', /^blob:/, { timeout: 45000 });
  await expect(image).toHaveCSS('opacity', '1');
  assert.ok(await image.evaluate((element) => element.naturalWidth > 0));
  return { page, evidence: { originalPageHashes: record.hashes, resumedPage: 2, readWithoutBackendAfterRestart: true, serverCopyUnaffected: true } };
}

export async function verifyLibraryReliability(fixture) {
  const restore = await verifyExpiredRestore(fixture);
  console.log('Expired restore verification ' + JSON.stringify(restore.evidence));
  const { verifyBatchMigration } = await import('./batch-migration-journey.mjs');
  const migration = await verifyBatchMigration({ ...fixture, page: restore.page });
  console.log('Batch migration verification ' + JSON.stringify(migration));
  const offline = await verifyDeviceSaveAfterRestart({ ...fixture, page: restore.page });
  return { page: offline.page, evidence: { restore: restore.evidence, migration, offlineSave: offline.evidence } };
}

export async function verifyInstalledLibraryReliability({ page, appOrigin, java, jar, evidenceDir, ...fixture }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.equal(process.env.RUNNER_OS, 'Windows');
  const rootDir = await mkdtemp(path.join(evidenceDir, 'library-recovery-'));
  const settings = path.join(rootDir, 'settings'), javaTemp = path.join(rootDir, 'java-temp');
  await mkdir(settings);
  await mkdir(javaTemp);
  await writeFile(path.join(settings, 'migrations.xml'), '<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE properties SYSTEM "http://java.sun.com/dtd/properties.dtd"><properties><entry key="version">3</entry></properties>');
  const holder = createServer().listen(0, '127.0.0.1');
  await once(holder, 'listening');
  const { port } = holder.address();
  await new Promise((resolve, reject) => holder.close((error) => error ? reject(error) : resolve()));
  const backend = 'http://127.0.0.1:' + port;
  const server = startSuwayomi(jar, { rootDir, port, java, webUIEnabled: false, systemTrayEnabled: false },
    ['-Djava.io.tmpdir=' + javaTemp, '-Dyomikura.fixture.origin=' + backend]);
  try {
    await waitForFixture('the isolated Suwayomi library', async () => (await fixtureGraphql(backend, '{aboutServer{version}}')).aboutServer.version);
    await page.goto(appOrigin + '/settings/connection');
    await page.getByRole('button', { name: 'Add Server Profile', exact: true }).click();
    await page.getByLabel('Profile Name', { exact: true }).fill('Disposable migration and recovery');
    await page.getByLabel('Server URL', { exact: true }).fill(backend);
    await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
    await expect(page.getByText('Connected Successfully', { exact: true })).toBeVisible({ timeout: 30000 });
    const stopBackend = () => stopSuwayomi(server);
    return (await verifyLibraryReliability({ ...fixture, page, appOrigin, backend, rootDir, jar, evidenceDir, desktop: true, stopBackend })).evidence;
  } finally { await stopSuwayomi(server); }
}
