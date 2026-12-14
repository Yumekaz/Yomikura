import { goToReaderPage } from "./reader-controls.mjs";
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer, request } from 'node:http';
import { createServer } from 'node:net';
import path from 'node:path';
import { expect } from '@playwright/test';
import { sha256, startSuwayomi, stopFixtureServer, stopSuwayomi, waitForFixture } from './hosted-suwayomi.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';

const markerKey = 'yomikura.library.identity.v1';

async function availablePort() {
  const holder = createServer().listen(0, '127.0.0.1');
  await once(holder, 'listening');
  const { port } = holder.address();
  await new Promise((resolve, reject) => holder.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function exposeLibrary(backend) {
  const server = createHttpServer((incoming, outgoing) => {
    const upstream = request(backend + incoming.url, { method: incoming.method, headers: incoming.headers }, (reply) => {
      outgoing.writeHead(reply.statusCode, reply.headers);
      reply.pipe(outgoing);
    });
    upstream.on('error', () => {
      if (outgoing.headersSent) outgoing.destroy();
      else outgoing.writeHead(502).end();
    });
    outgoing.on('close', () => upstream.destroy());
    incoming.pipe(upstream);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, address: 'http://127.0.0.1:' + server.address().port };
}

async function addRemoteProfile(page, appOrigin, name, address) {
  await page.goto(appOrigin + '/settings/connection');
  await page.getByRole('button', { name: 'Add Server Profile', exact: true }).click();
  await page.getByLabel('Profile Name', { exact: true }).fill(name);
  await page.getByLabel('Server URL', { exact: true }).fill(address);
  await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
  await expect(page.getByText('Connected Successfully', { exact: true })).toBeVisible({ timeout: 30000 });
  await expect.poll(() => page.evaluate(() =>
    JSON.parse(localStorage.getItem('yomikura-settings') ?? '{}').state?.serverBaseUrl)).toBe(address);
}

async function seedBook(server, source, root, title) {
  const pictures = ['moonlit-courier-page.webp', 'paper-garden-page.webp', 'moonlit-courier-page.webp'];
  for (const number of ['1', '2.5', '4']) {
    const chapter = path.join(root, 'local', title, 'Chapter ' + number);
    await mkdir(chapter, { recursive: true });
    for (const [index, picture] of pictures.entries()) {
      await copyFile(path.join(source, 'public/demo', picture), path.join(chapter, '00' + (index + 1) + '.webp'));
    }
  }
  const catalog = await fixtureGraphql(server,
    'mutation($title:String!){fetchSourceManga(input:{source:"0",page:1,type:SEARCH,query:$title}){mangas{id title}}}', { title });
  const book = catalog.fetchSourceManga.mangas.find((entry) => entry.title === title);
  assert.ok(book, 'The real server discovers the fixture book');
  const { fetchChapters } = await fixtureGraphql(server,
    'mutation($id:Int!){fetchChapters(input:{mangaId:$id}){chapters{id name chapterNumber sourceOrder}}}', { id: book.id });
  const chapters = fetchChapters.chapters.sort((a, b) => a.sourceOrder - b.sourceOrder);
  assert.deepEqual(chapters.map(({ chapterNumber }) => chapterNumber), [1, 2.5, 4]);
  return { book, chapters };
}

async function serverMarker(server) {
  const { metas } = await fixtureGraphql(server, '{metas{nodes{key value}}}');
  return metas.nodes.find(({ key }) => key === markerKey)?.value;
}

async function pageRows(page, database, store) {
  return page.evaluate(async ({ database, store }) => {
    const request = (value) => new Promise((resolve, reject) => {
      value.onsuccess = () => resolve(value.result);
      value.onerror = () => reject(value.error);
    });
    const db = await request(indexedDB.open(database));
    try { return await request(db.transaction(store).objectStore(store).getAll()); }
    finally { db.close(); }
  }, { database, store });
}

async function savedRecord(page, address, id) {
  return (await pageRows(page, 'yomikura-offline', 'chapters')).find((item) => item.serverBaseUrl === address && item.id === id);
}

async function offlineHashes(page, record) {
  return page.evaluate(async (urls) => {
    const cache = await caches.open('yomikura-page-cache');
    return Promise.all(urls.map(async (url) => {
      const response = await cache.match(url);
      if (!response) throw new Error('Fixture page is no longer saved');
      return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await response.arrayBuffer())),
        (byte) => byte.toString(16).padStart(2, '0')).join('');
    }));
  }, record.cachedUrls);
}

async function importSavedChapter({ page, appOrigin, server, marker, title, book, first }) {
  const { fetchChapterPages } = await fixtureGraphql(server,
    'mutation($id:Int!){fetchChapterPages(input:{chapterId:$id}){pages}}', { id: first.id });
  const pages = await Promise.all(fetchChapterPages.pages.map(async (url) => {
    const response = await fetch(new URL(url, server), { signal: AbortSignal.timeout(10000) });
    assert.ok(response.ok);
    return Buffer.from(await response.arrayBuffer());
  }));
  assert.equal(pages.length, 3);
  const manifest = Buffer.from(JSON.stringify({
    id: randomUUID(), createdAt: new Date().toISOString(), libraryId: marker, preferences: {}, notes: [], progress: [],
    chapters: [{ chapterId: first.id, chapterName: first.name, chapterNumber: first.chapterNumber, sourceOrder: first.sourceOrder,
      mangaId: book.id, mangaTitle: title, pageCount: pages.length, lastPageRead: 0, isRead: false,
      pages: pages.map((bytes) => ({ size: bytes.length, type: 'image/webp', digest: sha256(bytes) })) }],
  }));
  const length = Buffer.alloc(4);
  length.writeUInt32BE(manifest.length);
  const buffer = Buffer.concat([Buffer.from('YOMIKURA-RECOVERY-1\n'), length, createHash('sha256').update(manifest).digest(), manifest, ...pages]);
  await page.goto(appOrigin + '/settings/backup');
  await page.getByLabel('Open recovery file').setInputFiles({ name: 'saved-chapter-fixture.yomirecovery', mimeType: 'application/octet-stream', buffer });
  await page.getByRole('button', { name: 'Restore notes and saved chapters', exact: true }).click({ timeout: 30000 });
  await page.getByRole('alertdialog').getByRole('button', { name: 'Restore device records', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Device records restored', exact: true })).toBeDisabled({ timeout: 30000 });
}

async function verifySupportReport({ page, appOrigin, backend, desktop, rootDir }) {
  const privateFields = ['FixtureName', 'fictional-cookie', 'fictional-token', 'Private Fixture Book', 'private-address.invalid'];
  if (desktop) {
    const ledger = path.join(rootDir, 'suwayomi-startup.json');
    const [ready] = JSON.parse(await readFile(ledger, 'utf8'));
    assert.equal(ready.outcome, 'ready');
    await writeFile(ledger, JSON.stringify([ready, { ...ready, id: privateFields[0], outcome: 'earlyExit',
      runtime: 'C:/Users/FixtureName/private-address.invalid.jar', exitCode: 46291 }]));
  }
  await page.goto(appOrigin + '/settings/about');
  await page.evaluate(() => {
    const blobs = new Map();
    const createUrl = URL.createObjectURL.bind(URL), click = HTMLAnchorElement.prototype.click;
    URL.createObjectURL = (blob) => {
      const url = createUrl(blob);
      if (blob.type === 'application/json') blobs.set(url, blob);
      return url;
    };
    HTMLAnchorElement.prototype.click = function () {
      if (this.download === 'yomikura-support-report.json') window.fixtureReport = blobs.get(this.getAttribute('href'));
      else click.call(this);
    };
  });
  const preview = page.getByLabel('Report contents', { exact: true });
  const exportButton = page.getByRole('button', { name: 'Save support report', exact: true });
  await expect(page.getByText(/^Running: v?2\.4\.2373/)).toBeVisible({ timeout: 30000 });
  await expect(exportButton).toHaveCount(0);
  await page.getByRole('button', { name: 'Preview support report', exact: true }).click();
  await expect(preview).toBeVisible({ timeout: 15000 });
  const text = await preview.textContent();
  const generated = JSON.parse(text);
  assert.equal(generated.app, desktop ? 'Desktop' : 'Web');
  assert.equal(generated.suwayomi, '2.4.2373');
  assert.match(generated.yomikura, /^\d+\.\d+\.\d+/);
  if (desktop) {
    assert.equal(generated.startupAttempts.length, 2);
    assert.equal(generated.startupAttempts[1].outcome, 'Suwayomi exited before the library was ready');
    assert.ok(!generated.startupAttempts[1].suwayomi);
  }
  await exportButton.click();
  assert.equal(await page.evaluate(() => window.fixtureReport?.text()), text, 'The offered file matches the preview byte for byte');
  for (const value of [backend, rootDir, ...privateFields, '46291']) assert.ok(!text.includes(value));

  const fail = (route) => route.fulfill({ status: 200, contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({ errors: [{ message: privateFields.join(' ') }] }) });
  await page.route(backend + '/api/graphql', fail);
  try {
    await page.goto(appOrigin + '/settings/connection');
    await page.getByRole('button', { name: 'Test Connection', exact: true }).click();
    await expect(page.getByText('Connection Failed', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Preview support report', exact: true }).click();
    await expect(preview).toContainText('Connect to Suwayomi');
    const failed = await preview.textContent();
    assert.equal(JSON.parse(failed).connection, 'error');
    for (const value of privateFields) assert.ok(!failed.includes(value));
  } finally {
    await page.unroute(backend + '/api/graphql', fail);
  }
  return { previewBeforeExport: true, offeredFileEqualsPreview: true, connectionFailureStage: true, privateFieldsOmitted: true,
    startupAttemptChain: desktop ? 2 : 0 };
}

export async function verifyAddressAndSupport(fixture) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  const { page, appOrigin, source, java, jar, desktop, evidenceDir } = fixture;
  const support = await verifySupportReport(fixture);
  console.log('Support report checks ' + JSON.stringify(support));
  const originalRoot = await mkdtemp(path.join(evidenceDir, 'moved-library-'));
  const unrelatedRoot = await mkdtemp(path.join(evidenceDir, 'unrelated-library-'));
  let library, original, moved, unrelated;
  const start = async (root, port) => {
    const temp = path.join(root, 'java-temp');
    await mkdir(temp, { recursive: true });
    if (process.platform === 'win32') {
      // A fresh throwaway server should not read any legacy Windows preferences.
      const settings = path.join(root, 'settings');
      await mkdir(settings, { recursive: true });
      const migrations = '<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE properties SYSTEM "http://java.sun.com/dtd/properties.dtd"><properties><entry key="version">3</entry></properties>';
      await writeFile(path.join(settings, 'migrations.xml'), migrations, { flag: 'wx' }).catch((error) => {
        if (error.code !== 'EEXIST') throw error;
      });
    }
    const child = startSuwayomi(jar, { rootDir: root, port, java, webUIEnabled: false, systemTrayEnabled: false },
      ['-Djava.io.tmpdir=' + temp]);
    const address = 'http://127.0.0.1:' + port;
    try {
      await Promise.race([
        waitForFixture('disposable server on its new address', async () =>
          (await fixtureGraphql(address, '{aboutServer{version}}')).aboutServer.version, 90000),
        once(child, 'exit').then(([code]) => { throw new Error(`The disposable server exited during startup (${code}).`); }),
      ]);
      return { child, address };
    } catch (error) { await stopSuwayomi(child); throw error; }
  };
  const title = 'Address Move Fixture';
  const draft = 'Private Fixture Book draft kept on the device';
  const warning = page.getByText('1 possible missing chapter detected', { exact: true });
  const readPosition = async (server, id) => (await fixtureGraphql(server, 'query($id:Int!){chapter(id:$id){lastPageRead}}', { id })).chapter.lastPageRead;
  const blockApi = (route) => route.abort('connectionrefused');
  const holdProgress = (route) => route.request().postDataJSON()?.operationName === 'UpdateChapterProgress' ? blockApi(route) : route.continue();
  try {
    library = await start(originalRoot, await availablePort());
    original = await exposeLibrary(library.address);
    const { book, chapters: [first] } = await seedBook(original.address, source, originalRoot, title);
    await addRemoteProfile(page, appOrigin, 'Original fixture library', original.address);
    const identity = await serverMarker(original.address);
    assert.match(identity, /^[0-9a-f-]{36}$/);
    const detail = appOrigin + '/manga/' + book.id;
    await page.goto(detail);
    await expect(warning).toBeVisible({ timeout: 30000 });
    const search = page.getByRole('searchbox', { name: 'Search chapters', exact: true });
    await search.fill('Chapter 4');
    await expect(page.locator('a.yomi-chapter-content')).toHaveCount(1);
    await expect(warning).toBeVisible();
    await search.fill('');
    if (desktop) {
      await page.getByRole('button', { name: 'Save Chapter 1 for offline reading', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Remove offline download of Chapter 1', exact: true })).toBeVisible({ timeout: 45000 });
    } else {
      await importSavedChapter({ page, appOrigin, server: original.address, marker: identity, title, book, first });
      await page.goto(detail);
    }
    const saved = await savedRecord(page, original.address, first.id);
    assert.equal(saved.libraryId, identity);
    const originalHashes = await offlineHashes(page, saved);
    await page.getByText('My notes', { exact: false }).click();
    const note = page.getByRole('textbox', { name: 'A note for ' + title, exact: true });
    await note.fill(draft);
    await expect(page.getByText('Saved on this device. Sync to keep it with your library.', { exact: true })).toBeVisible();

    const reader = appOrigin + '/reader/' + first.id;
    await page.goto(reader);
    const pageTwo = page.locator('[id^="reader-page-"]').getByRole('img', { name: 'Page 2', exact: true });
    const layout = page.getByRole('button', { name: 'Layout', exact: true });
    await layout.click();
    await page.getByRole('combobox', { name: 'Reading mode', exact: true }).click();
    await page.getByRole('option', { name: 'Left to right', exact: true }).click();
    await layout.click();
    await page.route(original.address + '/api/graphql', holdProgress);
    await goToReaderPage(page, 2);
    await expect.poll(async () => (await pageRows(page, 'yomikura-progress', 'operations')).some((item) =>
      item.backend.serverBaseUrl === original.address && item.chapter.chapterId === first.id && item.patch.lastPageRead === 1)).toBe(true);
    assert.equal(await readPosition(original.address, first.id), 0);

    unrelated = await start(unrelatedRoot, await availablePort());
    const different = await seedBook(unrelated.address, source, unrelatedRoot, 'Unrelated Fixture Book');
    assert.equal(different.book.id, book.id);
    assert.equal(different.chapters[0].id, first.id);
    await addRemoteProfile(page, appOrigin, 'Unrelated fixture library', unrelated.address);
    assert.notEqual(await serverMarker(unrelated.address), identity);
    const move = page.getByRole('button', { name: 'Move saved reading data', exact: true });
    await expect(move).toHaveCount(0);
    assert.equal(await savedRecord(page, unrelated.address, first.id), undefined);
    assert.equal(await readPosition(unrelated.address, first.id), 0);
    await stopSuwayomi(unrelated.child);

    // Two live addresses with the same marker are ambiguous even when the
    // database behind them is healthy. Eliminate that ambiguity before relinking.
    moved = await exposeLibrary(library.address);
    assert.notEqual(moved.address, original.address);
    assert.equal(await serverMarker(moved.address), identity);
    await addRemoteProfile(page, appOrigin, 'Moved fixture library', moved.address);
    await expect(page.getByLabel('Previous server address')).toHaveValue(original.address);
    assert.equal(await savedRecord(page, moved.address, first.id), undefined, 'Connecting alone must not relink data');
    const confirmMove = page.getByRole('alertdialog').getByRole('button', { name: 'Move saved reading data', exact: true });
    await move.click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(await savedRecord(page, moved.address, first.id), undefined, 'Cancelling leaves the old ownership intact');
    await move.click();
    await confirmMove.click();
    await expect(page.getByRole('alert').filter({ hasText: 'same library marker is still served' })).toBeVisible();
    assert.equal(await savedRecord(page, moved.address, first.id), undefined, 'A second live address must not acquire saved data');

    // Change the address other clients can reach without testing forced database
    // shutdown and recovery as part of the address move.
    await stopFixtureServer(original.server);
    await page.unroute(original.address + '/api/graphql', holdProgress);
    await move.click();
    await confirmMove.click();
    await expect(page.getByText('Saved reading data is now linked to the current address.', { exact: true })).toBeVisible({ timeout: 45000 });
    try {
      await expect.poll(() => readPosition(moved.address, first.id), { timeout: 30000 }).toBe(1);
    } catch (error) {
      const operations = (await pageRows(page, 'yomikura-progress', 'operations')).map((operation) => ({
        atPreviousAddress: operation.backend.serverBaseUrl === original.address,
        atNewAddress: operation.backend.serverBaseUrl === moved.address,
        verifiedLibrary: operation.libraryId === identity,
        state: operation.status, error: operation.error, baseline: operation.baseline, patch: operation.patch,
      }));
      const serverChapter = await fixtureGraphql(moved.address,
        'query($id:Int!){chapter(id:$id){name chapterNumber id sourceOrder pageCount lastPageRead isRead}}', { id: first.id });
      console.log('Fixture progress diagnostic ' + JSON.stringify({ operations, serverChapter }));
      throw error;
    }
    const migrated = await savedRecord(page, moved.address, first.id);
    assert.equal(migrated.libraryId, identity);
    assert.deepEqual(await offlineHashes(page, migrated), originalHashes);
    assert.equal(await savedRecord(page, original.address, first.id), undefined);

    await page.goto(detail);
    await expect(warning).toBeVisible();
    await page.getByText('My notes', { exact: false }).click();
    await expect(note).toHaveValue(draft);
    await page.route(moved.address + '/api/**', blockApi);
    try {
      await page.goto(appOrigin + '/settings/connection');
      await expect(page.getByText('Connection Failed', { exact: true })).toBeVisible();
      await page.goto(detail);
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
      await expect(warning).toHaveCount(0);
      await page.goto(reader);
      await expect(pageTwo).toHaveAttribute('src', /^blob:/, { timeout: 30000 });
      await expect(pageTwo).toHaveCSS('opacity', '1');
    } finally { await page.unroute(moved.address + '/api/**', blockApi); }

    return {
      addressChange: { reusedChapterIdKeptSeparate: true, liveMatchingAddressRejected: true, moveRequiredConfirmation: true, syncedPage: 2,
        noteDraftRetained: true, preservedPageHashes: originalHashes, savedChapterOpenedOffline: true },
      missingChapters: { fractionalChapterNumber: 2.5, warnedForOneWholeGap: true, keptWarningDuringSearch: true, offlineWarningSuppressed: true },
      support,
    };
  } finally {
    await Promise.all([original, moved].map((proxy) => stopFixtureServer(proxy?.server)));
    await Promise.all([library, unrelated].map((server) => stopSuwayomi(server?.child)));
  }
}
