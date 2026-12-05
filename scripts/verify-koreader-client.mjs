import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { chromium, expect } from '@playwright/test';
import { downloadSuwayomi, sha256, stopFixtureServer, stopSuwayomi, waitForFixture } from './fixtures/hosted-suwayomi.mjs';
import { fixtureChapter } from './fixtures/library-recovery-journey.mjs';
import { readerPageButton, selectReaderSetting } from './fixtures/reader-benchmark.mjs';
import { fixtureGraphql } from './fixtures/runtime-compatibility.mjs';
import { prepareExtensionBook } from './fixtures/runtime-extension-library.mjs';
import { startLibrary } from './fixtures/shared-library-journey.mjs';

assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.RUNNER_OS, 'Linux');
const evidence = await mkdtemp(path.join(process.env.RUNNER_TEMP, 'koreader-client-'));
const build = JSON.parse(await readFile('.cache/candidate-web/build.json', 'utf8'));
assert.equal(build.commit, 'faf2861803eb8304457c9b205ccc6761c755194f');
assert.equal(build.sha256, '4c2e6f5931c61759adcc5f62185b76d9af81de7463cacf5bd6c3532f48e1b65c');
const report = { status: 'FAIL', KOReader: 'v2026.07.1', platform: 'Official Linux AppImage on a virtual display',
  webZipSha256: build.sha256, suwayomi: '2.4.2373' };
const password = randomBytes(12).toString('hex');
const username = 'koreader-fixture';
const userkey = createHash('md5').update(password).digest('hex');
const peerName = 'KOReader Linux verification';
const peerId = 'yomikura-koreader-linux-fixture';
const events = [];
let expectedDocument, position, library, extension, browser, app, sync;
let appLog = '', marks;
const writeResult = () => writeFile('.cache/koreader-client-result.json', JSON.stringify({ ...report, events }, null, 2));
async function checkpoint(stage) {
  report.stage = stage;
  await writeResult();
  console.log(stage);
}
async function stopClient() {
  if (!app?.pid) return;
  try { process.kill(-app.pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
  app.stdout?.destroy();
  app.stderr?.destroy();
  app.unref();
}

try {
  await checkpoint('Downloading pinned Suwayomi');
  const stockJar = await downloadSuwayomi(evidence);
  library = await startLibrary({ evidenceDir: evidence, stockJar, webRoot: build.webRoot });
  const { backend, rootDir } = library;
  await checkpoint('Downloading and exporting the chapter in Suwayomi');
  await fixtureGraphql(backend, 'mutation{setSettings(input:{settings:{downloadAsCbz:true,koreaderSyncChecksumMethod:BINARY,koreaderSyncStrategyForward:PROMPT,koreaderSyncStrategyBackward:PROMPT}}){settings{downloadAsCbz}}}');
  extension = await prepareExtensionBook({ backend, rootDir, source: process.cwd(), stockJar });
  const chapter = extension.chapters.find(({ chapterNumber }) => chapterNumber === 1);
  assert.ok(chapter);
  await fixtureGraphql(backend, 'mutation($id:Int!){enqueueChapterDownloads(input:{ids:[$id]}){downloadStatus{state}}}', { id: chapter.id });
  await waitForFixture('the actual chapter download', async () => (await fixtureChapter(backend, chapter.id)).isDownloaded);
  extension.stopSource();
  const sourceRequests = extension.requests();
  const exportResponse = await fetch(backend + '/api/v1/chapter/' + chapter.id + '/download?markAsRead=false', { signal: AbortSignal.timeout(20000) });
  assert.ok(exportResponse.ok);
  const bytes = Buffer.from(await exportResponse.arrayBuffer());
  assert.deepEqual([...bytes.subarray(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
  report.cbzSha256 = sha256(bytes);
  const digest = createHash('md5').update(bytes.subarray(0, 1024));
  for (let offset = 1024; offset < bytes.length && offset <= 1024 * 4 ** 10; offset *= 4) digest.update(bytes.subarray(offset, offset + 1024));
  expectedDocument = digest.digest('hex');
  const archive = path.join(evidence, 'Migration Story.cbz');
  await writeFile(archive, bytes);

  sync = createServer(async (request, response) => {
    const respond = (status, body) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    if (request.headers['x-auth-user'] !== username || request.headers['x-auth-key'] !== userkey) return respond(401, {});
    if (request.method === 'GET' && request.url === '/users/auth') return respond(200, { authorized: 'OK' });
    if (request.method === 'PUT' && request.url === '/syncs/progress') {
      try {
        const chunks = [];
        let length = 0;
        for await (const chunk of request) {
          length += chunk.length;
          if (length > 8192) return respond(413, {});
          chunks.push(chunk);
        }
        const body = JSON.parse(Buffer.concat(chunks));
        if (body.document !== expectedDocument || !/^[1-3]$/.test(String(body.progress))) return respond(400, {});
        const timestamp = Math.floor(Date.now() / 1000);
        position = { document: body.document, progress: String(body.progress), percentage: body.percentage,
          device: body.device, device_id: body.device_id, timestamp, updated_at: timestamp };
        events.push({ method: 'PUT', client: body.device_id === peerId ? 'KOReader' : 'Suwayomi', page: Number(body.progress) });
        return respond(200, position);
      } catch { return respond(400, {}); }
    }
    if (request.method === 'GET' && request.url.startsWith('/syncs/progress/')) {
      const matched = request.url === '/syncs/progress/' + expectedDocument;
      events.push({ method: 'GET', matched });
      return respond(200, matched ? position ?? {} : {});
    }
    return respond(404, {});
  }).listen(0, '127.0.0.1');
  await once(sync, 'listening');
  const syncAddress = 'http://127.0.0.1:' + sync.address().port;
  const { connectKoSyncAccount } = await fixtureGraphql(backend,
    'mutation($input:ConnectKoSyncAccountInput!){connectKoSyncAccount(input:$input){status{isLoggedIn}}}',
    { input: { serverAddress: syncAddress, username, password } });
  assert.ok(connectKoSyncAccount.status.isLoggedIn);

  await checkpoint('Reading page 2 in the web candidate');
  browser = await chromium.launch({ channel: 'chromium' });
  const page = await browser.newPage();
  await page.goto(backend + '/setup');
  const connected = page.getByText(/Your (?:current )?library is connected\./).first();
  const address = page.getByLabel('Your Suwayomi address', { exact: true });
  await expect(connected.or(address)).toBeVisible();
  if (!await connected.isVisible()) {
    await address.fill(backend);
    await page.getByRole('button', { name: 'Connect my library', exact: true }).click();
  }
  await expect(connected).toBeVisible();
  await page.goto(backend + '/settings/reader');
  await selectReaderSetting(page, 'Reading mode', 'Left to right');
  const readerUrl = backend + '/reader/' + chapter.id;
  const visiblePage = (n) => page.getByRole('region', { name: 'Reading surface', exact: true }).getByRole('img', { name: 'Page ' + n, exact: true });
  await page.goto(readerUrl);
  await expect(visiblePage(1)).toHaveCSS('opacity', '1');
  await readerPageButton(page, 2).click();
  await expect(visiblePage(2)).toHaveCSS('opacity', '1');
  await waitForFixture('Suwayomi to push page 2 for the downloaded CBZ', () =>
    events.some((event) => event.client === 'Suwayomi' && event.page === 2));
  report.yomikuraPushed = 2;

  await checkpoint('Launching the official KOReader release');
  const koHome = path.join(evidence, 'ko-home');
  const plugin = path.join(koHome, 'plugins', 'yomikuraverify.koplugin');
  const marker = path.join(evidence, 'koreader-positions.txt');
  await mkdir(plugin, { recursive: true });
  await mkdir(path.join(koHome, 'settings'));
  await copyFile('scripts/fixtures/koreader-observer.lua', path.join(plugin, 'main.lua'));
  await writeFile(path.join(koHome, 'settings.reader.lua'), 'return { color_rendering = true, device_id = ' + JSON.stringify(peerId) + ' }\n');
  await writeFile(path.join(koHome, 'settings', 'kosync.lua'),
    'return { settings = { custom_server = ' + JSON.stringify(syncAddress) + ', username = ' + JSON.stringify(username) +
    ', userkey = ' + JSON.stringify(userkey) + ', kosync_hostname = ' + JSON.stringify(peerName) +
    ', checksum_method = 0, auto_sync = false, sync_forward = 2, sync_backward = 2, send_metadata = false } }\n');
  app = spawn(process.env.KOREADER_FIXTURE_EXECUTABLE, [archive], { cwd: evidence,
    env: { ...process.env, KO_HOME: koHome, YOMIKURA_KOREADER_POSITIONS: marker }, detached: true,
    stdio: ['ignore', 'pipe', 'pipe'] });
  const appendLog = (chunk) => { appLog = (appLog + chunk).slice(-6000); };
  app.on('error', (error) => appendLog(error.message));
  app.stdout.on('data', appendLog);
  app.stderr.on('data', appendLog);
  marks = async () => (await readFile(marker, 'utf8').catch(() => '')).trim().split('\n');
  await once(app, 'spawn');
  await waitForFixture('the stock KOReader to open and pull page 2', async () => {
    if (app.exitCode !== null) throw new Error('KOReader exited before confirming the pulled position');
    const current = await marks();
    return current.includes('opened 1') && current.includes('pulled 2');
  }, 50000);
  report.koReaderPulled = 2;
  await waitForFixture('KOReader to push page 3 with its own binary fingerprint', () =>
    events.some((event) => event.client === 'KOReader' && event.page === 3), 20000);
  assert.equal(position.device, peerName);
  assert.ok((await marks()).includes('turned 3'));
  report.koReaderPushed = 3;

  await checkpoint('Reading KOReader’s update in the web candidate');
  await page.goto(readerUrl);
  const choice = page.getByRole('region', { name: 'KOReader', exact: true });
  await expect(choice).toContainText('KOReader has page 3 saved on ' + peerName + '.');
  await choice.getByRole('button', { name: 'Resume at page 3', exact: true }).click();
  await expect(readerPageButton(page, 3)).toHaveAttribute('aria-current', 'page');
  await expect(visiblePage(3)).toHaveCSS('opacity', '1');
  await expect.poll(() => fixtureChapter(backend, chapter.id)).toMatchObject({ lastPageRead: 2, isRead: false });
  assert.equal(extension.requests(), sourceRequests);
  report.yomikuraPulled = 3;
  report.remainedUnread = true;
  report.sourceUnavailable = true;
  report.stage = 'Complete';
  report.status = 'PASS';
} catch (error) {
  const sanitize = (value) => value.replaceAll(password, '[fixture password]').replaceAll(userkey, '[fixture key]');
  report.error = sanitize(String(error.message ?? error)).slice(0, 1024);
  if (marks) report.koReaderMarkers = await marks();
  if (appLog) report.koReaderLog = sanitize(appLog).slice(-2000);
  process.exitCode = 1;
} finally {
  await writeResult();
  console.log(JSON.stringify({ ...report, events }));
  await Promise.all([browser?.close(), stopClient(), extension?.close(), library?.stop(), stopFixtureServer(sync)]);
}
