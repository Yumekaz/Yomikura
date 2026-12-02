import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createWriteStream } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createServer as reservePort } from 'node:net';
import path from 'node:path';
import { expect } from '@playwright/test';
import { sha256, stopFixtureServer, stopSuwayomi, waitForFixture } from './hosted-suwayomi.mjs';
import { digestFile, patchedSuwayomi } from './patched-suwayomi.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';

async function connectToQueue(page, appOrigin, backend, desktop) {
  if (!desktop) {
    await page.goto(backend + '/setup');
    await page.getByLabel('Your Suwayomi address', { exact: true }).fill(backend);
    await page.getByRole('button', { name: 'Connect my library', exact: true }).click();
    await expect(page.getByText('Your library is connected. Next, choose your sources below.', { exact: true })).toBeVisible();
    return;
  }
  await page.goto(appOrigin + '/settings/connection');
  await page.getByRole('button', { name: 'Add Server Profile', exact: true }).click();
  await page.getByLabel('Profile Name', { exact: true }).fill('Disposable queue fixture');
  await page.getByLabel('Server URL', { exact: true }).fill(backend);
  await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Delete Disposable queue fixture profile', exact: true })).toBeVisible();
}

export async function verifyServerQueue({ page, appOrigin, source, java, desktop, webRoot, evidenceDir, stockJar }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  const runtime = await patchedSuwayomi();
  const fixture = path.join(process.env.RUNNER_TEMP, 'local-queue-fixture');
  const sourceJar = path.join(fixture, 'queue-fixture.jar');
  assert.equal(await digestFile(sourceJar), (await readFile(path.join(fixture, 'queue-fixture.sha256'), 'utf8')).trim());
  const pending = new Map(), completed = new Set();
  let holdImages = true, sourceUnavailable = false;
  const artwork = await readFile(path.join(source, 'public/demo/paper-garden-page.webp'));
  const imageServer = createServer((request, response) => {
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
    const reserved = reservePort().listen(0, '127.0.0.1');
    await once(reserved, 'listening');
    const port = reserved.address().port;
    await new Promise((resolve, reject) => reserved.close((error) => error ? reject(error) : resolve()));
    const backend = 'http://127.0.0.1:' + port;
    const url = (desktop ? appOrigin : backend) + '/downloads';
    if (desktop) {
      await mkdir(path.join(root, 'settings'));
      await writeFile(path.join(root, 'settings', 'migrations.xml'), '<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE properties SYSTEM "http://java.sun.com/dtd/properties.dtd"><properties><entry key="version">3</entry></properties>');
    }
    if (webRoot) await cp(webRoot, path.join(root, 'webUI'), { recursive: true });
    const log = createWriteStream(path.join(evidenceDir, 'queue-patched.log'));
    let worker, spawnError;
    const start = async (jar = runtime.jar) => {
      spawnError = undefined;
      const config = { rootDir: root, port, ip: '127.0.0.1', initialOpenInBrowserEnabled: false,
        webUIEnabled: !!webRoot, webUIFlavor: 'CUSTOM', kcefEnabled: false, systemTrayEnabled: false };
      worker = spawn(java, ['-Xmx512m', '-XX:ActiveProcessorCount=2',
        ...Object.entries(config).map(([key, value]) => '-Dsuwayomi.tachidesk.config.server.' + key + '=' + value),
        '-Dyomikura.queue.fixture.origin=' + imageOrigin, '-cp', [jar, sourceJar].join(path.delimiter),
        'suwayomi.tachidesk.queuefixture.QueueFixtureMainKt'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      worker.stdout.pipe(log, { end: false });
      worker.stderr.pipe(log, { end: false });
      worker.once('error', (error) => { spawnError = error; });
      await waitForFixture('the disposable queue server', async () => {
        if (spawnError || worker.exitCode !== null) throw spawnError ?? new Error('The queue server exited');
        return (await fixtureGraphql(backend, '{ aboutServer { version } }')).aboutServer.version;
      }, 90000);
    };
    const query = (document, variables) => fixtureGraphql(backend, document, variables);
    const readQueue = async () => (await query('{downloadStatus{queue{position state chapter{id name chapterNumber}}}}')).downloadStatus.queue;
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
        await stopSuwayomi(worker);
        // Let the official runtime drain the persisted jobs. A snapshot taken
        // after downloads start can legitimately have fewer than 24 rows.
        holdImages = false;
        await start(stockJar);
        const downloaded = async () => (await query(
          'query($id:Int!){chapters(first:30,condition:{mangaId:$id}){nodes{id isDownloaded}}}', { id: book.id })).chapters.nodes;
        const stock = await waitForFixture('all prior jobs to finish under stock Suwayomi', async () => {
          const rows = await downloaded();
          return rows.length === before.length && rows.every(({ isDownloaded }) => isDownloaded) && rows;
        }, 90000);
        assert.deepEqual(stock.map(({ id }) => id).sort((a, b) => a - b), before.slice().sort((a, b) => a - b));
        await waitForFixture('the stock download queue to clear', async () => (await readQueue()).length === 0);
        console.log('Stock queue marked ' + stock.length + ' downloads complete. Origin served new pages for ' + completed.size + ' jobs.');
        // Suwayomi can reuse a page already present when it resumes. Verify
        // every downloaded page against the original bytes with the source down.
        sourceUnavailable = true;
        let verifiedPages = 0;
        const originalPageHash = sha256(artwork);
        try {
          for (const { id } of stock) {
            const { fetchChapterPages: { pages } } = await query(
              'mutation($id:Int!){fetchChapterPages(input:{chapterId:$id}){pages}}', { id });
            assert.equal(pages.length, 2, 'Both pages must be present after restoring chapter ' + id);
            for (const pagePath of pages) {
              const url = new URL(pagePath, backend);
              assert.equal(url.origin, backend);
              const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
              assert.ok(response.ok, 'Saved page could not be served from disk: ' + url.pathname);
              assert.equal(sha256(Buffer.from(await response.arrayBuffer())), originalPageHash, 'Saved page bytes changed: ' + url.pathname);
              verifiedPages++;
            }
          }
        } finally { sourceUnavailable = false; }
        result.stockQueue = { restoredAndCompleted: stock.length, verifiedPages, originTransfers: completed.size,
          customOrderVerifiedOnPatchedRuntime: true };
        console.log('Stock queue journey ' + JSON.stringify(result.stockQueue));

        const origin = desktop ? appOrigin : backend;
        const { verifyDownloadRetention } = await import('./download-retention-journey.mjs');
        result.retention = await verifyDownloadRetention({ page, appOrigin: origin, backend, book, chapters: activeQueue.map(({ chapter }) => chapter), desktop });
        console.log('Retention journey ' + JSON.stringify(result.retention));
        const { verifyCrossDeviceProgress } = await import('./cross-device-progress-journey.mjs');
        const progress = { page, appOrigin: origin, backend, rootDir: root, source, connectWeb: (tab) => connectToQueue(tab, backend, backend, false) };
        result.stockProgress = await verifyCrossDeviceProgress({ ...progress, conditional: false });
        console.log('Stock progress journey ' + JSON.stringify(result.stockProgress));
        await stopSuwayomi(worker);
        await start();
        result.patchedProgress = await verifyCrossDeviceProgress({ ...progress, conditional: true });
        console.log('Patched progress journey ' + JSON.stringify(result.patchedProgress));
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
