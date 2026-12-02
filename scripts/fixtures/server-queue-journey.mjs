import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createWriteStream } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createServer as reservePort } from 'node:net';
import path from 'node:path';
import { expect } from '@playwright/test';
import { stopFixtureServer, stopSuwayomi, waitForFixture } from './hosted-suwayomi.mjs';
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
  const pending = new Map();
  const artwork = await readFile(path.join(source, 'public/demo/paper-garden-page.webp'));
  const imageServer = createServer((request, response) => {
    const chapter = /^\/chapter\/(\d+)\/page\/[01]$/.exec(request.url)?.[1];
    if (!chapter) { response.writeHead(404).end(); return; }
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
  async function run(jar, expectOrder, useUi) {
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
    } else if (webRoot) await cp(webRoot, path.join(root, 'webUI'), { recursive: true });
    const log = createWriteStream(path.join(evidenceDir, expectOrder ? 'queue-patched.log' : 'queue-stock.log'));
    let worker, spawnError;
    const start = async () => {
      spawnError = undefined;
      const config = { rootDir: root, port, ip: '127.0.0.1', initialOpenInBrowserEnabled: false,
        webUIEnabled: !desktop, webUIFlavor: 'CUSTOM', kcefEnabled: false, systemTrayEnabled: false };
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
      let hadFocus;
      if (useUi) {
        await connectToQueue(page, appOrigin, backend, desktop);
        await page.goto(url);
        const move = page.getByRole('button', { name: 'Move up ' + promoted.name, exact: true });
        await expect(move).toBeEnabled({ timeout: 30000 });
        await expect(page.getByRole('button', { name: 'Move up ' + activeQueue[1].chapter.name, exact: true })).toHaveAttribute('aria-disabled', 'true');
        await move.focus();
        await page.keyboard.press('Enter');
        await expect(page.getByText('Download moved up.', { exact: true })).toBeVisible();
        await expect(move).toBeFocused();
        hadFocus = true;
      } else {
        await query('mutation($id:Int!){reorderChapterDownload(input:{chapterId:$id,to:22}){downloadStatus{state}}}', { id: promoted.id });
      }
      const moved = await readQueue();
      assert.deepEqual(moved.map(({ chapter }) => chapter.id), reordered);
      assert.deepEqual([moved[0].state, moved[0].chapter.id], ['DOWNLOADING', active]);
      assert.ok(activeTransfers.length > 0 && activeTransfers.every((request) => pending.get(request) === moved[0].chapter.chapterNumber),
        'The original HTTP transfer must remain open while pending items move');

      // The queue save is asynchronous. Check the persisted membership/order
      // before ending the exact server process holding the fixture transfer.
      const prefs = path.join(root, 'settings', 'suwayomi.tachidesk.manga.impl.download.DownloadManager.xml');
      if (expectOrder) await waitForFixture('persisted download ordering', async () => (await readFile(prefs, 'utf8')).includes(reordered.join(',')));
      await stopSuwayomi(worker);
      await start();
      const restored = await waitForFixture('restored download queue', async () => {
        const rows = await readQueue();
        return rows.length === 24 && rows;
      }, 45000);
      assert.deepEqual(restored.map(({ chapter }) => chapter.id), expectOrder ? reordered : before);
      if (useUi) {
        await page.reload();
        const names = page.getByRole('region', { name: 'Server queue' }).getByRole('button', { name: /^Move up Queue Chapter/ });
        await expect(names.nth(22)).toHaveAttribute('aria-label', 'Move up ' + promoted.name, { timeout: 30000 });
      }
      return { length: before.length, before, reordered, restored: restored.map(({ chapter }) => chapter.id),
        activeDownloadPreserved: true, keyboardFocusRetained: hadFocus };
    } finally {
      try { await stopSuwayomi(worker); } finally { log.end(); }
    }
  }
  try {
    const patched = await run(runtime.jar, true, true);
    const stock = await run(stockJar, false, false);
    const result = { patched, stock, runtimeSha256: runtime.sha256, fixtureSha256: await digestFile(sourceJar) };
    console.log('Server queue journey ' + JSON.stringify(result));
    return result;
  } finally { await stopFixtureServer(imageServer); }
}
