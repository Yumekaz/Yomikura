import { openReaderPagePreviews } from "./reader-controls.mjs";
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { expect } from '@playwright/test';
import { stopFixtureServer, waitForFixture } from './hosted-suwayomi.mjs';
import { addFixtureBooks, fixtureChapter, fixtureLocalBooks } from './library-recovery-journey.mjs';
import { readerPageButton, selectReaderSetting } from './reader-benchmark.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';

const img = (page, number) => page.getByRole('region', { name: 'Reading surface', exact: true })
  .getByRole('img', { name: 'Page ' + number, exact: true });
async function position(page, number) {
  await openReaderPagePreviews(page);
  await expect(readerPageButton(page, number)).toHaveAttribute('aria-current', 'page');
}

async function showPage(page, number) {
  await openReaderPagePreviews(page);
  await readerPageButton(page, number).click();
  await position(page, number);
}

async function readEnding(page) {
  const ending = page.getByRole('region', { name: 'Chapter end', exact: true });
  await expect(page.getByRole('region', { name: 'Reading surface', exact: true })).toHaveAttribute('aria-busy', 'false');
  await ending.scrollIntoViewIfNeeded();
  await page.mouse.move(480, 305);
  await page.mouse.wheel(0, 100000);
  return ending;
}

async function verifyTrackedRetry({ page, appOrigin, backend }, book, failedPage) {
  const chapter = book.chapters[0];
  const { chapter: { sourceOrder } } = await fixtureGraphql(backend, 'query($id:Int!){chapter(id:$id){sourceOrder}}', { id: chapter.id });
  const middle = failedPage === 2;
  const suffix = '/api/v1/manga/' + book.id + '/chapter/' + sourceOrder + '/page/' + (failedPage - 1);
  const imageRequest = (url) => url.pathname === new URL(backend + suffix).pathname;
  const endpoint = backend + '/api/graphql';
  let drop = true, observedImageFailures = 0, progressCalls = 0, confirmedCalls = 0;
  let highestRead = 0;
  const release = Promise.withResolvers();
  const tracker = { id: 1, name: 'Reading fixture', isLoggedIn: true, isTokenExpired: false, scores: [], statuses: [] };
  const record = { id: 1000 + book.id, trackerId: tracker.id, mangaId: book.id, remoteId: '2000', title: book.title,
    lastChapterRead: 0, totalChapters: 10, score: 0, displayScore: '0', status: 1, remoteUrl: '', private: false };

  const interceptTracker = async (route) => {
    const { operationName, query = '', variables = {} } = route.request().postDataJSON() ?? {};
    const operation = operationName || /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1];
    let data;
    if (operation === 'GetMangaTrackers' && variables.mangaId === book.id) {
      highestRead = (await fixtureChapter(backend, chapter.id)).isRead ? chapter.chapterNumber : 0;
      data = { trackers: { nodes: [tracker] }, manga: { id: book.id, title: book.title, trackRecords: { nodes: [record] } },
        chapters: { nodes: highestRead ? [{ chapterNumber: highestRead }] : [] } };
    } else if (operation === 'TrackProgress' && variables.input?.mangaId === book.id) {
      progressCalls++;
      assert.ok((await fixtureChapter(backend, chapter.id)).isRead, 'The real library must acknowledge completion before tracking');
      await release.promise;
      record.lastChapterRead = chapter.chapterNumber;
      data = { trackProgress: { trackRecords: [record] } };
    } else if (operation === 'RefreshTrackerRecord' && variables.input?.recordId === record.id) {
      confirmedCalls++;
      data = { fetchTrack: { trackRecord: record } };
    } else return route.continue();
    await route.fulfill({ json: { data }, headers: { 'access-control-allow-origin': new URL(appOrigin).origin } });
  };
  await page.route(endpoint, interceptTracker);
  await page.route(imageRequest, (route) => {
    if (!drop) return route.continue();
    observedImageFailures++;
    return route.abort('failed');
  });
  try {
    await page.goto(appOrigin + '/settings/reader');
    await selectReaderSetting(page, 'Reading mode', middle ? 'Long strip' : 'Left to right');
    await page.goto(appOrigin + '/reader/' + chapter.id);
    await expect(img(page, 1)).toHaveCSS('opacity', '1', { timeout: 30000 });
    if (!middle) {
      await showPage(page, 2);
      await expect(img(page, 2)).toHaveCSS('opacity', '1');
      await expect.poll(async () => (await fixtureChapter(backend, chapter.id)).lastPageRead).toBe(1);
    }
    await showPage(page, failedPage);
    const missing = page.getByText('Failed to load page ' + failedPage, { exact: true });
    await expect(missing).toBeVisible({ timeout: 20000 });
    if (middle) {
      await showPage(page, 3);
      await expect((await readEnding(page)).getByText('Some pages couldn’t be loaded.', { exact: true })).toBeVisible();
    }
    await expect.poll(() => fixtureChapter(backend, chapter.id)).toMatchObject({ lastPageRead: middle ? 2 : 1, isRead: false });
    assert.ok(observedImageFailures > 0);
    assert.equal(progressCalls, 0, 'A failed page must not update the tracker');

    if (middle) await showPage(page, failedPage);
    await expect(missing).toBeVisible({ timeout: 20000 });
    drop = false;
    await missing.locator('..').getByRole('button', { name: 'Retry', exact: true }).click();
    await expect(img(page, failedPage)).toHaveCSS('opacity', '1');
    if (middle) {
      await showPage(page, 3);
      await expect((await readEnding(page)).getByText('Finished', { exact: true })).toBeInViewport();
    }
    await waitForFixture('one pending tracker write', () => progressCalls === 1);
    await showPage(page, 2);
    await showPage(page, 3);
    if (middle) await readEnding(page);
    release.resolve();
    await waitForFixture('confirmation from the tracker fixture', () => confirmedCalls > 0);
    await page.reload();
    await expect(img(page, 3)).toHaveCSS('opacity', '1', { timeout: 30000 });
    await position(page, 3);
    assert.equal(progressCalls, 1, 'Revisiting the last page must not repeat the tracker write');
    assert.equal(record.lastChapterRead, chapter.chapterNumber);
    assert.equal((await fixtureChapter(backend, chapter.id)).isRead, true);
    return { failedPage, savedBeforeRetry: middle ? 3 : 2, completedAfterRetry: true, progressCalls, trackerConfirmed: true };
  } finally {
    release.resolve();
    await page.unroute(endpoint, interceptTracker);
    await page.unroute(imageRequest);
  }
}

const md5 = (value) => createHash('md5').update(value).digest('hex');

async function startKoReaderPeer() {
  const username = 'reader-fixture';
  const fixtureSecret = randomBytes(32).toString('hex');
  // KOReader's protocol requires an MD5 wire key. This is a random, disposable
  // credential for the loopback fixture and is never stored as a password hash.
  const expectedWireKey = md5(fixtureSecret);
  const documents = new Map(), received = [];
  const server = createServer(async (incoming, outgoing) => {
    const respond = (code, body) => outgoing.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    if (incoming.headers['x-auth-user'] !== username || incoming.headers['x-auth-key'] !== expectedWireKey) return respond(401, {});
    if (incoming.method === 'GET' && incoming.url === '/users/auth') return respond(200, { authorized: 'OK' });
    if (incoming.method === 'PUT' && incoming.url === '/syncs/progress') {
      try {
        const chunks = [];
        for await (const data of incoming) chunks.push(data);
        const progress = JSON.parse(Buffer.concat(chunks));
        const entry = { ...progress, updated_at: Math.floor(Date.now() / 1000) };
        received.push(entry);
        documents.set(progress.document, entry);
        return respond(200, entry);
      } catch { return respond(400, {}); }
    }
    if (incoming.method === 'GET' && incoming.url.startsWith('/syncs/progress/')) {
      return respond(200, documents.get(incoming.url.split('/').at(-1)) ?? {});
    }
    return respond(404, {});
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, username, fixtureSecret, documents, received, address: 'http://127.0.0.1:' + server.address().port };
}

export async function verifyKoReader({ page, appOrigin, backend }, book, binaryHash) {
  const chapter = book.chapters[0];
  const readerUrl = appOrigin + '/reader/' + chapter.id;
  const filename = book.title + ' - ' + chapter.name;
  const dot = filename.lastIndexOf('.');
  assert.ok(binaryHash || dot > 0, 'Use a named document or provide an archive fingerprint');
  const document = binaryHash ?? md5(filename.slice(0, dot));
  const peer = await startKoReaderPeer();
  const setPolicy = (forward, backward) => fixtureGraphql(backend, 'mutation($policy:PartialSettingsTypeInput!){setSettings(input:{settings:$policy}){settings{koreaderSyncStrategyForward}}}', {
    policy: { koreaderSyncChecksumMethod: binaryHash ? 'BINARY' : 'FILENAME', koreaderSyncStrategyForward: forward, koreaderSyncStrategyBackward: backward },
  });
  const peerPage = (number, updated_at) => peer.documents.set(document, {
    document, progress: String(number), percentage: number / 3, updated_at, device: 'Second reader', device_id: 'fixture-peer',
  });
  try {
    await setPolicy('PROMPT', 'PROMPT');
    const { connectKoSyncAccount } = await fixtureGraphql(backend,
      'mutation($input:ConnectKoSyncAccountInput!){connectKoSyncAccount(input:$input){status{isLoggedIn}}}',
      { input: { serverAddress: peer.address, username: peer.username, password: peer.fixtureSecret } });
    assert.equal(connectKoSyncAccount.status.isLoggedIn, true);
    await page.goto(readerUrl);
    await expect(img(page, 1)).toHaveCSS('opacity', '1');
    await showPage(page, 2);
    await expect(img(page, 2)).toHaveCSS('opacity', '1');
    await waitForFixture('the KOReader peer to receive page 2 from Suwayomi', () =>
      peer.received.some((item) => item.document === document && item.progress === '2'));

    peerPage(3, Math.floor(Date.now() / 1000) + 30);
    await page.goto(readerUrl);
    const choice = page.getByRole('region', { name: 'KOReader', exact: true });
    await expect(choice).toContainText('KOReader has page 3 saved on Second reader.');
    await choice.getByRole('button', { name: 'Stay here', exact: true }).click();
    await expect(choice).toHaveCount(0);
    await position(page, 2);
    assert.equal((await fixtureChapter(backend, chapter.id)).lastPageRead, 1);

    await page.reload();
    await choice.getByRole('button', { name: 'Resume at page 3', exact: true }).click();
    await position(page, 3);
    await expect(img(page, 3)).toHaveCSS('opacity', '1');
    await expect.poll(() => fixtureChapter(backend, chapter.id)).toMatchObject({ lastPageRead: 2, isRead: false });

    await waitForFixture('the accepted page to reach the KOReader peer', () =>
      peer.received.some((item) => item.document === document && item.progress === '3'));
    await expect.poll(() => page.evaluate(async (id) => {
      const request = indexedDB.open('yomikura-progress');
      const db = await new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        const read = db.transaction('heads', 'readonly').objectStore('heads').getAll();
        const heads = await new Promise((resolve, reject) => {
          read.onsuccess = () => resolve(read.result);
          read.onerror = () => reject(read.error);
        });
        return heads.some((head) => head.chapter.chapterId === id && head.patch.lastPageRead === 2
          && head.sequence === head.acknowledgedSequence);
      } finally { db.close(); }
    }, chapter.id)).toBe(true);
    await setPolicy('KEEP_LOCAL', 'KEEP_REMOTE');
    peerPage(1, Math.floor(Date.now() / 1000) - 30);
    await page.reload();
    await expect(img(page, 1)).toHaveCSS('opacity', '1');
    await position(page, 1);
    await expect(choice).toHaveCount(0);
    await expect.poll(() => fixtureChapter(backend, chapter.id)).toMatchObject({ lastPageRead: 0, isRead: false });
    return { outgoingPage: 2, conflictKeptPage: 2, conflictResumedPage: 3, automaticResumePage: 1, remainedUnread: true };
  } finally {
    await fixtureGraphql(backend, 'mutation{logoutKoSyncAccount(input:{}){status{isLoggedIn}}}').catch(() => {});
    await stopFixtureServer(peer.server);
  }
}

export async function verifyReaderSync(fixture) {
  const books = await fixtureLocalBooks(fixture, {
    'Tracker Middle Page': ['Chapter 1'], 'Tracker Final Page': ['Chapter 1'], 'KOReader Sync.Book': ['Chapter 1'],
  });
  await addFixtureBooks(fixture.backend, Array.from(books.values(), ({ id }) => id));
  const middle = await verifyTrackedRetry(fixture, books.get('Tracker Middle Page'), 2);
  const final = await verifyTrackedRetry(fixture, books.get('Tracker Final Page'), 3);
  const koReader = await verifyKoReader(fixture, books.get('KOReader Sync.Book'));
  return { middle, final, koReader };
}
