import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createWriteStream } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createServer as reservePort } from 'node:net';
import path from 'node:path';
import { expect } from '@playwright/test';
import { sha256, stopFixtureServer, stopSuwayomi, waitForFixture } from './hosted-suwayomi.mjs';
import { digestFile, patchedSuwayomi } from './patched-suwayomi.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';

async function connectToQueue(page, appOrigin, backend, desktop, name = 'Disposable queue fixture') {
  if (!desktop) {
    await page.goto(backend + '/setup');
    const settings = () => page.evaluate(() => JSON.parse(localStorage.getItem('yomikura-settings') ?? '{}').state);
    await expect.poll(async () => (await settings())?.connectionStatus, { timeout: 20000 }).toMatch(/^(connected|error)$/);
    const current = await settings();
    if (current.connectionStatus === 'connected') {
      if (current.serverBaseUrl === backend) return;
      // On Windows the fixture's default address can reach the managed
      // app library. Select the disposable shared library explicitly.
      await page.getByRole('button', { name: 'Connect another library', exact: true }).click();
    }
    await page.getByLabel('Your Suwayomi address', { exact: true }).fill(backend);
    await page.getByRole('button', { name: 'Connect my library', exact: true }).click();
    await expect(page.getByText('Your library is connected. Next, choose your sources below.', { exact: true })).toBeVisible();
    assert.equal((await settings()).serverBaseUrl, backend);
    return;
  }
  await page.goto(appOrigin + '/settings/connection');
  await page.getByRole('button', { name: 'Add Server Profile', exact: true }).click();
  await page.getByLabel('Profile Name', { exact: true }).fill(name);
  await page.getByLabel('Server URL', { exact: true }).fill(backend);
  await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Delete ' + name + ' profile', exact: true })).toBeVisible();
}

async function loopbackPort() {
  const reserved = reservePort().listen(0, '127.0.0.1');
  await once(reserved, 'listening');
  const port = reserved.address().port;
  await new Promise((resolve, reject) => reserved.close((error) => error ? reject(error) : resolve()));
  return port;
}

export async function verifyServerQueue({ page, appOrigin, source, java, desktop, webRoot, evidenceDir, stockJar }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  const runtime = await patchedSuwayomi();
  const fixture = path.join(process.env.RUNNER_TEMP, 'local-queue-fixture');
  const sourceJar = path.join(fixture, 'queue-fixture.jar');
  assert.equal(await digestFile(sourceJar), (await readFile(path.join(fixture, 'queue-fixture.sha256'), 'utf8')).trim());
  const pending = new Map(), completed = new Set();
  let holdImages = true, sourceUnavailable = false;
  let heldRefresh, waitingRefresh = false;
  const artwork = await readFile(path.join(source, 'public/demo/paper-garden-page.webp'));
  const imageServer = createServer((request, response) => {
    if (request.url === '/refresh-checkpoint') {
      if (waitingRefresh) {
        waitingRefresh = false;
        heldRefresh = response;
      } else response.writeHead(200).end('continue');
      return;
    }
    const chapter = /^\/chapter\/(\d+)\/page\/[01]$/.exec(request.url)?.[1];
    if (!chapter) { response.writeHead(404).end(); return; }
    if (sourceUnavailable) { response.writeHead(503).end(); return; }
    if (!holdImages) {
      completed.add(Number(chapter));
      response.writeHead(200, { 'content-type': 'image/webp', 'content-length': artwork.length }).end(artwork);
      return;
    }
    // A real downloader will keep this chapter open while the queue changes.
    pending.set(request, Number(chapter));
    response.once('close', () => pending.delete(request));
    response.writeHead(200, { 'content-type': 'image/webp', 'content-length': artwork.length });
    response.write(artwork.subarray(0, 2048));
  });
  const listening = once(imageServer, 'listening');
  imageServer.listen(0, '127.0.0.1');
  await listening;
  const imageOrigin = 'http://127.0.0.1:' + imageServer.address().port;
  async function run() {
    const root = await mkdtemp(path.join(process.env.RUNNER_TEMP, 'server-queue-'));
    const port = await loopbackPort();
    const backend = 'http://127.0.0.1:' + port;
    const url = (desktop ? appOrigin : backend) + '/downloads';
    if (desktop) {
      await mkdir(path.join(root, 'settings'));
      await writeFile(path.join(root, 'settings', 'migrations.xml'), '<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE properties SYSTEM "http://java.sun.com/dtd/properties.dtd"><properties><entry key="version">3</entry></properties>');
    }
    if (webRoot) await cp(webRoot, path.join(root, 'webUI'), { recursive: true });
    const log = createWriteStream(path.join(evidenceDir, 'queue-patched.log'));
    let worker, spawnError;
    const start = async (jar = runtime.jar, dataRoot = root, selectedPort = port) => {
      spawnError = undefined;
      const javaTmp = path.join(dataRoot, 'java-temp');
      await mkdir(javaTmp, { recursive: true });
      const config = { rootDir: dataRoot, port: selectedPort, ip: '127.0.0.1', initialOpenInBrowserEnabled: false,
        webUIEnabled: !!webRoot, webUIFlavor: 'CUSTOM', kcefEnabled: false, systemTrayEnabled: false };
      worker = spawn(java, ['-Xmx512m', '-XX:ActiveProcessorCount=2', '-Djava.io.tmpdir=' + javaTmp,
        ...Object.entries(config).map(([key, value]) => '-Dsuwayomi.tachidesk.config.server.' + key + '=' + value),
        '-Dyomikura.queue.fixture.origin=' + imageOrigin, '-cp', [jar, sourceJar].join(path.delimiter),
        'suwayomi.tachidesk.queuefixture.QueueFixtureMainKt'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      worker.stdout.pipe(log, { end: false });
      worker.stderr.pipe(log, { end: false });
      worker.once('error', (error) => { spawnError = error; });
      await waitForFixture('the disposable queue server', async () => {
        if (spawnError || worker.exitCode !== null) throw spawnError ?? new Error('The queue server exited');
        return (await fixtureGraphql('http://127.0.0.1:' + selectedPort, '{ aboutServer { version } }')).aboutServer.version;
      }, 90000);
    };
    const query = (document, variables) => fixtureGraphql(backend, document, variables);
    const readQueue = async () => (await query('{downloadStatus{queue{position state chapter{id name chapterNumber}}}}')).downloadStatus.queue;

    const readDownloadState = async (address, id) => (await fixtureGraphql(address,
      'query($id:Int!){chapter(id:$id){isDownloaded isRead lastPageRead}}', { id })).chapter;

    async function checkConcurrentRefresh(address, bookId, chapterId, expectStaleFlag) {
      const before = await readDownloadState(address, chapterId);
      assert.equal(before.isDownloaded, true);
      waitingRefresh = true;
      const refresh = fixtureGraphql(address, 'mutation($id:Int!){fetchChapters(input:{mangaId:$id}){chapters{id}}}', { id: bookId });
      refresh.catch(() => {});
      try {
        // The source callback is after the refresh took its database snapshot.
        await waitForFixture('source refresh captured its chapter snapshot', () => heldRefresh, 7500);
        const deletion = await fixtureGraphql(address, 'mutation($id:Int!){deleteDownloadedChapter(input:{id:$id}){chapters{id isDownloaded}}}', { id: chapterId });
        assert.deepEqual(deletion.deleteDownloadedChapter.chapters, { id: chapterId, isDownloaded: false });
        assert.equal((await readDownloadState(address, chapterId)).isDownloaded, false);
      } finally {
        waitingRefresh = false;
        heldRefresh?.writeHead(200).end('continue');
        heldRefresh = undefined;
        await refresh;
      }
      const after = await readDownloadState(address, chapterId);
      assert.deepEqual(after, { ...before, isDownloaded: expectStaleFlag });
      return { chapterId, statusAfterRefresh: after.isDownloaded };
    }

    async function verifyCompletedFiles(address, book, originalIds) {
      const request = (document, variables) => fixtureGraphql(address, document, variables);
      const rows = await waitForFixture('the restored jobs to finish and clear the queue', async () => {
        const { chapters, downloadStatus } = await request(
          'query($id:Int!){chapters(first:30,condition:{mangaId:$id}){nodes{id isDownloaded}}downloadStatus{queue{position}}}', { id: book.id });
        return downloadStatus.queue.length === 0 && chapters.nodes.length === originalIds.length
          && chapters.nodes.every(({ isDownloaded }) => isDownloaded) && chapters.nodes;
      }, 90000);
      assert.deepEqual(rows.map(({ id }) => id).sort((a, b) => a - b), originalIds.slice().sort((a, b) => a - b));
      // A real source failure prevents bytes from being silently fetched
      // from the origin while checking what was actually saved to disk.
      sourceUnavailable = true;
      const damagedPages = [], originalPageHash = sha256(artwork);
      let verifiedPages = 0;
      try {
        for (const { id } of rows) {
          const { fetchChapterPages: { pages } } = await request(
            'mutation($id:Int!){fetchChapterPages(input:{chapterId:$id}){pages}}', { id });
          assert.equal(pages.length, 2, 'Both saved page locations must be present for chapter ' + id);
          for (const pagePath of pages) {
            const url = new URL(pagePath, address);
            assert.equal(url.origin, address);
            const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
            const bytes = Buffer.from(await response.arrayBuffer());
            const hash = sha256(bytes);
            if (response.ok && hash === originalPageHash) verifiedPages++;
            else damagedPages.push({ chapter: id, status: response.status, bytes: bytes.length, hash });
          }
        }
      } finally { sourceUnavailable = false; }
      return { restoredAndCompleted: rows.length, verifiedPages, damagedPages, originTransfers: completed.size };
    }
    try {
      await start();
      const { fetchSourceManga } = await query('mutation{fetchSourceManga(input:{source:"4000987",page:1,type:POPULAR}){mangas{id title}}}');
      const book = fetchSourceManga.mangas.find((row) => row.title === 'Held Queue Fixture');
      assert.ok(book, 'The loopback source must exist');
      const { fetchChapters } = await query('mutation($id:Int!){fetchChapters(input:{mangaId:$id}){chapters{id}}}', { id: book.id });
      assert.equal(fetchChapters.chapters.length, 24);
      await query('mutation($ids:[Int!]!){enqueueChapterDownloads(input:{ids:$ids}){downloadStatus{state}}}', { ids: fetchChapters.chapters.map(({ id }) => id) });
      const activeQueue = await waitForFixture('the first real chapter starts its HTTP transfer', async () => {
        const rows = await readQueue();
        return rows.length === 24 && rows[0].state === 'DOWNLOADING' &&
          [...pending.values()].includes(rows[0].chapter.chapterNumber) && rows;
      }, 25000);
      const active = activeQueue[0].chapter.id;
      const activeTransfers = [...pending.keys()];
      const earlier = activeQueue.at(-2).chapter.id;
      const promoted = activeQueue.at(-1).chapter;
      const before = activeQueue.map(({ chapter }) => chapter.id);
      const reordered = before.slice();
      reordered.splice(-2, 2, promoted.id, earlier);
      await connectToQueue(page, appOrigin, backend, desktop);
      await page.goto(url);
      const move = page.getByRole('button', { name: 'Move up ' + promoted.name, exact: true });
      await expect(move).toBeEnabled({ timeout: 30000 });
      await expect(page.getByRole('button', { name: 'Move up ' + activeQueue[1].chapter.name, exact: true })).toHaveAttribute('aria-disabled', 'true');
      await move.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByText('Download moved up.', { exact: true })).toBeVisible();
      await expect(move).toBeFocused();
      const moved = await readQueue();
      assert.deepEqual(moved.map(({ chapter }) => chapter.id), reordered);
      assert.deepEqual([moved[0].state, moved[0].chapter.id], ['DOWNLOADING', active]);
      assert.ok(activeTransfers.length > 0 && activeTransfers.every((request) => pending.get(request) === moved[0].chapter.chapterNumber),
        'The original HTTP transfer must remain open while pending items move');

      // The queue save is asynchronous. Check the persisted membership/order
      // before ending the exact server process holding the fixture transfer.
      const prefs = path.join(root, 'settings', 'suwayomi.tachidesk.manga.impl.download.DownloadManager.xml');
      await waitForFixture('persisted download ordering', async () => (await readFile(prefs, 'utf8')).includes(reordered.join(',')));
      const restoredIds = async () => (await waitForFixture('restored download queue', async () => {
        const rows = await readQueue();
        return rows.length === 24 && rows;
      }, 45000)).map(({ chapter }) => chapter.id);
      await stopSuwayomi(worker);
      await start();
      const restored = await restoredIds();
      assert.deepEqual(restored, reordered);
      await page.reload();
      const names = page.getByRole('region', { name: 'Server queue' }).getByRole('button', { name: /^Move up Queue Chapter/ });
      await expect(names.nth(reordered.indexOf(promoted.id))).toHaveAttribute('aria-label', 'Move up ' + promoted.name, { timeout: 30000 });

      const result = { length: before.length, before, reordered, restored,
        activeDownloadPreserved: true, keyboardFocusRetained: true };
      if (stockJar) {
        await waitForFixture('the resumed first chapter has an unfinished file on disk', async () => {
          const cache = path.join(root, 'java-temp', 'Tachidesk', 'manga-cache');
          const entries = await readdir(cache, { recursive: true });
          for (const file of entries.filter((name) => name.endsWith('.tmp'))) {
            if ((await stat(path.join(cache, file))).size === 2048) return true;
          }
          return false;
        });
        await stopSuwayomi(worker);
        // Both runtimes start from the same stopped queue and partial file.
        // The copy gets its own local endpoint and Java temporary directory.
        const patchedRoot = await mkdtemp(path.join(process.env.RUNNER_TEMP, 'patched-page-resume-'));
        await cp(root, patchedRoot, { recursive: true });
        const patchedPort = await loopbackPort(), patchedBackend = 'http://127.0.0.1:' + patchedPort;
        holdImages = false;
        await start(stockJar);
        result.stockQueue = await verifyCompletedFiles(backend, book, before);
        console.log('Stock queue control ' + JSON.stringify(result.stockQueue));
        const interruptedHash = sha256(artwork.subarray(0, 2048));
        assert.ok(result.stockQueue.damagedPages.some(({ hash }) => hash === interruptedHash), 'Stock must reproduce the known truncated-page control');

        const failures = [];
        const check = async (name, task) => {
          try {
            result[name] = await task();
            console.log(name + ' ' + JSON.stringify(result[name]));
          } catch (error) {
            failures.push(error);
            console.error(name + ' failed:', error);
          }
        };
        const stockOrigin = desktop ? appOrigin : backend;
        const progressFixture = (address, dataRoot) => ({
          page, appOrigin: desktop ? appOrigin : address, backend: address, rootDir: dataRoot, source,
          connectWeb: (tab) => connectToQueue(tab, address, address, false),
        });
        const { verifyDownloadRetention } = await import('./download-retention-journey.mjs');
        const damaged = new Set(result.stockQueue.damagedPages.map(({ chapter }) => chapter));
        await check('stockRetention', () => verifyDownloadRetention({
          page, appOrigin: stockOrigin, backend, rootDir: root, book,
          chapters: activeQueue.map(({ chapter }) => chapter).filter(({ id }) => !damaged.has(id)), desktop,
        }));
        await check('stockConcurrentRefresh', () => checkConcurrentRefresh(backend, book.id, before.at(-1), true));
        const { verifyCrossDeviceProgress } = await import('./cross-device-progress-journey.mjs');
        await check('stockProgress', () => verifyCrossDeviceProgress({ ...progressFixture(backend, root), conditional: false }));
        await stopSuwayomi(worker);
        completed.clear();
        await start(runtime.jar, patchedRoot, patchedPort);
        await check('patchedPageRecovery', async () => {
          const recovered = await verifyCompletedFiles(patchedBackend, book, before);
          assert.deepEqual(recovered.damagedPages, []);
          assert.equal(recovered.verifiedPages, 48);
          return recovered;
        });
        await connectToQueue(page, appOrigin, patchedBackend, desktop, 'Patched queue fixture');
        await check('patchedRetention', () => verifyDownloadRetention({
          page, appOrigin: desktop ? appOrigin : patchedBackend, backend: patchedBackend, rootDir: patchedRoot,
          book, chapters: activeQueue.map(({ chapter }) => chapter), desktop, reloadDuringCleanup: true,
        }));
        await check('patchedConcurrentRefresh', () => checkConcurrentRefresh(patchedBackend, book.id, before.at(-1), false));
        // Windows can terminate its owned Java child without a shutdown hook.
        // Exercise the same immediate stop on both runners after confirmation.
        const stopped = once(worker, 'exit');
        assert.ok(worker.kill('SIGKILL'), 'Failed to stop the disposable server');
        await stopped;
        await start(runtime.jar, patchedRoot, patchedPort);
        await check('patchedAfterRestart', async () => {
          assert.equal((await readDownloadState(patchedBackend, before.at(-1))).isDownloaded, false);
          if (!result.patchedRetention) return { concurrentRemoval: true };
          const { keptChapterIds, removedChapterId } = result.patchedRetention;
          const downloadEntries = await readdir(path.join(patchedRoot, 'downloads', 'mangas'), { recursive: true });
          const { manga } = await fixtureGraphql(patchedBackend,
            'query($id:Int!){manga(id:$id){chapters{nodes{id name isDownloaded}}}}', { id: book.id });
          for (const [target, keep] of [...keptChapterIds.map((id) => [id, true]), [removedChapterId, false]]) {
            const chapter = manga.chapters.nodes.find(({ id }) => id === target);
            assert.equal(chapter.isDownloaded, keep);
            assert.equal((await readDownloadState(patchedBackend, target)).isDownloaded, keep);
            assert.equal(downloadEntries.some((entry) => [chapter.name, chapter.name + '.cbz'].includes(path.basename(entry))), keep);
          }
          return { concurrentRemoval: true, retentionAndDisk: true };
        });
        await check('patchedProgress', () => verifyCrossDeviceProgress({ ...progressFixture(patchedBackend, patchedRoot), conditional: true }));
        if (failures.length) throw new AggregateError(failures, 'One or more isolated library checks failed');
      }
      return result;
    } finally {
      try { await stopSuwayomi(worker); } finally { log.end(); }
    }
  }
  try {
    const result = { ...await run(), runtimeSha256: runtime.sha256, fixtureSha256: await digestFile(sourceJar) };
    console.log('Server queue journey ' + JSON.stringify(result));
    return result;
  } finally { await stopFixtureServer(imageServer); }
}
