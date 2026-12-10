import { goToReaderPage } from "./fixtures/reader-controls.mjs";
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { chromium, expect } from '@playwright/test';
import { exerciseStagedFeed, installStagedUpdate, startStagingFeed } from './fixtures/staging-updater.mjs';
import { mihonFixture, seedMihonLocalPages, verifyMihonRestore } from './fixtures/mihon-migration.mjs';
import { verifyWindowsSettingsRecovery } from './fixtures/windows-settings-recovery.mjs';
import { verifyLocalImport } from './fixtures/local-import-journey.mjs';
import { verifyLocalChapterMetadata, verifyPortableCbz } from './fixtures/comic-info-journey.mjs';
import { verifyDeviceSchedule, verifyServerSchedule } from './fixtures/scheduled-backup-journey.mjs';
import { managedJarName, patchedSuwayomi } from './fixtures/patched-suwayomi.mjs';

assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.RUNNER_OS, 'Windows');
assert.ok(process.env.RUNNER_TEMP && process.env.SystemRoot && process.env.LOCALAPPDATA && process.env.APPDATA);
const exec = promisify(execFile);
const root = path.resolve('.cache/clean-windows');
await mkdir(root, { recursive: true });
const data = path.join(process.env.LOCALAPPDATA, 'app.yomikura');
let serverData = path.join(data, 'server-data');
const report = { commit: process.env.YOMIKURA_TESTED_COMMIT || process.env.GITHUB_SHA, verificationCommit: process.env.GITHUB_SHA, checks: [] };
const bootstrap = process.env.YOMIKURA_STAGING_INSTALLER;
const candidate = process.env.YOMIKURA_CANDIDATE_INSTALLER;
const stagingWork = process.env.YOMIKURA_STAGING_WORK;
const trayJourney = process.env.YOMIKURA_WINDOWS_RECOVERY === 'tray';
const libraryJourney = process.env.YOMIKURA_LIBRARY_JOURNEY;
if (bootstrap) assert.ok(candidate && path.isAbsolute(bootstrap) && path.isAbsolute(candidate));
const env = { ...process.env };
for (const name of Object.keys(env)) if (/^(?:path|java_home|jdk_home|jre_home|java_tool_options|_java_options)$/i.test(name)) delete env[name];
env.PATH = [path.join(process.env.SystemRoot, 'System32'), process.env.SystemRoot].join(';');
let app, browser, page, executable, feed, occupiedPort;

async function ps(script, variables = {}, timeout = 120000) {
  return (await exec('pwsh', ['-NoProfile', '-NonInteractive', '-Command', script], {
    env: { ...process.env, ...variables }, windowsHide: true, timeout,
  })).stdout.trim();
}

async function waitFor(description, work, duration = 60000) {
  const deadline = Date.now() + duration;
  let last;
  do {
    try { const value = await work(); if (value) return value; } catch (error) { last = error; }
    await delay(300);
  } while (Date.now() < deadline);
  throw new Error(`Timed out: ${description}`, { cause: last });
}

async function launch(environment = {}, args = []) {
  app = spawn(executable, args, { cwd: root, env: { ...env, ...environment }, stdio: 'ignore', windowsHide: true });
  let failed;
  app.once('error', (error) => { failed = error; });
  await attach(() => {
    if (failed || app.exitCode !== null) throw failed ?? new Error(`Yomikura exited with ${app.exitCode}`);
  });
}

async function attach(check = () => {}) {
  browser = await waitFor('installed app WebView', () => {
    check();
    return chromium.connectOverCDP('http://127.0.0.1:9237', { timeout: 3000 });
  });
  page = await waitFor('Yomikura window', () => browser.contexts().flatMap((context) => context.pages()).find((entry) => /^https?:\/\/tauri\.localhost/.test(entry.url())));
}

async function currentServer() {
  return page.evaluate(() => JSON.parse(localStorage.getItem('yomikura-settings') ?? '{}').state?.serverBaseUrl);
}

async function graphql(origin, document, variables) {
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  const response = await fetch(`${origin}/api/graphql`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: document, variables }), signal: AbortSignal.timeout(5000),
  });
  const body = await response.json();
  assert.ok(response.ok && body.data && !body.errors, JSON.stringify(body.errors));
  return body.data;
}

async function savedPageHashes() {
  return page.evaluate(async () => {
    const cache = await caches.open('yomikura-page-cache');
    const hashes = [];
    for (const key of await cache.keys()) {
      const response = await cache.match(key);
      const digest = await crypto.subtle.digest('SHA-256', await response.arrayBuffer());
      hashes.push(Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join(''));
    }
    return hashes.sort();
  });
}

async function downloadRecords() {
  return page.evaluate(async () => {
    const read = (request) => new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const db = await read(indexedDB.open('yomikura-offline'));
    try {
      const tx = db.transaction(['download-jobs', 'chapters'], 'readonly');
      const [jobs, chapters] = await Promise.all([
        read(tx.objectStore('download-jobs').getAll()),
        read(tx.objectStore('chapters').getAll()),
      ]);
      return { jobs, chapters };
    } finally { db.close(); }
  });
}

async function holdSecondPageWrite() {
  await page.evaluate(() => {
    const put = Cache.prototype.put;
    Cache.prototype.put = function (key, value) {
      const address = new URL(key instanceof Request ? key.url : key);
      if (address.searchParams.has('__yomi_cache_attempt') && address.searchParams.get('__yomi_cache_page') === '1') {
        window.fixturePageWritePending = true;
        return new Promise(() => {});
      }
      return put.call(this, key, value);
    };
  });
}

async function verifiedDownloadPage() {
  await waitFor('second page write to pause', () => page.evaluate(() => window.fixturePageWritePending));
  const { jobs, chapters } = await downloadRecords();
  assert.equal(jobs.length, 1);
  const [job] = jobs;
  assert.equal(job.status, 'downloading');
  assert.ok(job.libraryId, 'The device download should belong to the verified library');
  assert.deepEqual(Object.keys(job.checkpoint.pages), ['0']);
  assert.ok(!chapters.some((chapter) => chapter.id === job.chapterId), 'A partial chapter must not be available offline');
  return { ...job.checkpoint.pages[0], chapterId: job.chapterId };
}

async function checkResumedDownload(verifiedPage) {
  await waitFor('the previously interrupted chapter to finish', async () => {
    const { jobs, chapters } = await downloadRecords();
    return jobs.length === 0 && chapters.some((chapter) => chapter.id === verifiedPage.chapterId && chapter.cachedUrls.length === 4);
  });
  const { chapters } = await downloadRecords();
  const saved = chapters.find((item) => item.id === verifiedPage.chapterId);
  assert.equal(saved.cachedUrls[0], verifiedPage.url, 'Restart should reuse the original verified page');
  const bytes = await page.evaluate(async (url) => {
    const response = await (await caches.open('yomikura-page-cache')).match(url);
    const digest = await crypto.subtle.digest('SHA-256', await response.arrayBuffer());
    return btoa(String.fromCharCode(...new Uint8Array(digest)));
  }, verifiedPage.url);
  assert.equal(bytes, verifiedPage.checksum);
}

async function resizeInstalledReader(width) {
  const initialWidth = await page.evaluate(() => innerWidth);
  await ps(String.raw`
    $process = Get-Process -Id ([int]$env:YOMIKURA_TEST_PID)
    if ($process.MainWindowHandle -eq [IntPtr]::Zero) { throw 'Test window handle was unavailable' }
    Add-Type -Namespace YomikuraTest -Name Window -MemberDefinition @'
      [DllImport("user32.dll", SetLastError = true)]
      public static extern bool SetWindowPos(IntPtr window, IntPtr insertAfter, int x, int y, int width, int height, uint flags);
'@
    if (![YomikuraTest.Window]::SetWindowPos($process.MainWindowHandle, [IntPtr]::Zero, 0, 0, [int]$env:YOMIKURA_TEST_WIDTH, 760, 0x16)) {
      throw 'Could not resize the installed test window'
    }
  `, { YOMIKURA_TEST_PID: String(app.pid), YOMIKURA_TEST_WIDTH: String(width ?? (initialWidth > 960 ? 880 : 1100)) });
  await expect.poll(async () => Math.abs(await page.evaluate(() => innerWidth) - initialWidth)).toBeGreaterThan(50);
}

async function verifyReaderLayout(chapterId) {
  const layout = page.getByRole('button', { name: 'Layout', exact: true });
  const surface = page.getByRole('region', { name: 'Reading surface', exact: true });
  const position = page.getByText('3 of 4 pages', { exact: true });
  const art = (number) => page.locator('[id^="reader-page-"]').getByRole('img', { name: `Page ${number}`, exact: true });
  const chooseMode = async (mode) => {
    await page.getByRole('combobox', { name: 'Reading mode', exact: true }).click();
    await page.getByRole('option', { name: mode, exact: true }).click();
  };

  await layout.click();
  await chooseMode('Left to right');
  await page.getByRole('button', { name: 'Double', exact: true }).click();
  await expect(art(4)).toHaveCSS('opacity', '1');
  await expect(position).toBeVisible();

  await resizeInstalledReader();
  await expect(position).toBeVisible();

  await chooseMode('Long strip');
  const spacing = page.getByRole('slider', { name: 'Gap between long-strip pages' });
  await spacing.fill('24');
  await layout.click();
  await expect(position).toBeVisible();
  await expect(surface).toHaveAttribute('aria-busy', 'false');
  const third = page.locator(`[data-reader-chapter="${chapterId}"][data-reader-page="2"]`);
  await expect.poll(() => third.evaluate((node) => Math.round(node.getBoundingClientRect().top - node.previousElementSibling.getBoundingClientRect().bottom))).toBe(24);
  await expect(art(3)).toBeInViewport({ ratio: 0.15 });
  const progress = (await graphql(await currentServer(), 'query($id:Int!){chapter(id:$id){lastPageRead isRead}}', { id: chapterId })).chapter;
  assert.deepEqual(progress, { lastPageRead: 2, isRead: false });

  await layout.click();
  await chooseMode('Vertical pages');
  await page.getByRole('button', { name: 'Single', exact: true }).click();
  await layout.click();
  await surface.press('ArrowUp');
  await expect(art(2)).toHaveCSS('opacity', '1');
  await surface.press('ArrowDown');
  await expect(art(3)).toHaveCSS('opacity', '1');
  await expect(position).toBeVisible();
  report.checks.push('Changing spreads, resizing the native window and adding long-strip gaps retained page 3 without marking the chapter read. Vertical page turns worked with the arrow keys.');

  await layout.click();
  await page.getByRole('button', { name: 'Width', exact: true }).click();
  await layout.click();
  await expect.poll(() => art(3).evaluate((image) => image.getBoundingClientRect().top)).toBeGreaterThan(55);
  await expect.poll(() => surface.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeGreaterThan(200);
  await surface.evaluate((node) => { node.scrollTop = 200; });
  await expect.poll(() => surface.evaluate((node) => node.scrollTop)).toBeGreaterThan(180);
  await goToReaderPage(page, 2);
  await expect(art(2)).toHaveCSS('opacity', '1');
  await expect.poll(() => surface.evaluate((node) => node.scrollTop)).toBe(0);
  report.checks.push('Fit Width displayed the top of the tall page and reset the reader scroll after choosing a different page.');
}

async function verifyProgressiveSearch(desktopOrigin) {
  // A document navigation restarts the managed-connection check. Enter search
  // through the app once that check has completed.
  await page.goto(`${desktopOrigin}/library`);
  await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible();
  await waitFor('desktop library connection', () => page.evaluate(() =>
    JSON.parse(localStorage.getItem('yomikura-settings') ?? '{}').state?.connectionStatus === 'connected'));
  const endpoint = `${await currentServer()}/api/graphql`;
  const sources = [
    { id: '1', name: 'Fast fixture source', lang: 'en' },
    { id: '2', name: 'Slow fixture source', lang: 'fr' },
  ].map((source) => ({ ...source, supportsLatest: true, isNsfw: false, extension: { isInstalled: true } }));
  let release, slowStarted = false;
  const slow = new Promise((resolve) => { release = resolve; });
  const routeSearch = async (route) => {
    const request = route.request();
    if (request.method() !== 'POST') return route.continue();
    const body = request.postDataJSON();
    const headers = { 'access-control-allow-origin': desktopOrigin };
    if (body?.operationName === 'GetSources') {
      return route.fulfill({ headers, json: { data: { sources: { totalCount: sources.length, nodes: sources, pageInfo: { hasNextPage: false } } } } });
    }
    if (body?.operationName !== 'FetchSourceManga') return route.continue();
    const { query, source } = body.variables.input;
    if (query === 'first' && source === '2') { slowStarted = true; await slow; }
    const title = `${query} fixture result ${source}`;
    return route.fulfill({ headers, json: { data: { fetchSourceManga: { hasNextPage: false, mangas: [{ id: Number(source) + 100, title }] } } } })
      .catch((error) => { if (query !== 'first' || source !== '2') throw error; });
  };
  await page.route(endpoint, routeSearch);
  try {
    await page.getByRole('link', { name: 'Discover', exact: true }).click();
    await page.getByRole('link', { name: 'Search all', exact: true }).click();
    const input = page.getByRole('textbox', { name: 'Search manga title globally' });
    const search = page.getByRole('button', { name: 'Search', exact: true });
    await input.fill('first');
    await search.click();
    await waitFor('slow search in flight', () => slowStarted, 10000);
    await expect(page.getByRole('link', { name: /first fixture result 1/ })).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('status').filter({ hasText: '1 of 2 sources finished' })).toBeVisible();
    const aborted = page.waitForEvent('requestfailed', {
      predicate: (request) => request.url() === endpoint && request.postDataJSON()?.variables?.input?.query === 'first'
        && request.postDataJSON()?.variables?.input?.source === '2',
      timeout: 10000,
    });
    await Promise.all([aborted, (async () => {
      await input.fill('second');
      await search.click();
    })()]);
    release();
    await expect(page.getByRole('link', { name: /second fixture result 1/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /second fixture result 2/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /first fixture result/ })).toHaveCount(0);
    report.checks.push('The installed app showed a fast source while another was pending, cancelled the obsolete request, and displayed only the new search results.');
  } finally {
    release();
    await page.unroute(endpoint, routeSearch);
  }
}

async function closeWindow(pid = app.pid, { detachBeforeClosing = true } = {}) {
  if (detachBeforeClosing) await browser.close().catch(() => {});
  await ps(String.raw`$p=Get-Process -Id $env:YOMIKURA_PID; if (!$p.CloseMainWindow()) { throw 'The app window could not be closed' }; if (!$p.WaitForExit(15000)) { throw 'The app did not exit' }`, { YOMIKURA_PID: String(pid) });
  if (!detachBeforeClosing) await browser.close().catch(() => {});
  await waitFor('backend shutdown recorded', async () => !(await stat(path.join(data, 'backend.pid')).catch(() => null)));
}

const pidFile = path.join(data, 'backend.pid');
const backendPid = async () => Number(await readFile(pidFile, 'utf8'));
const backendJava = () => ps(String.raw`$id = [int](Get-Content -LiteralPath $env:YOMIKURA_PID_FILE); (Get-Process -Id $id).Path`, { YOMIKURA_PID_FILE: pidFile });
const isRunning = (pid) => ps(`if (Get-Process -Id ${pid} -ErrorAction SilentlyContinue) { 'yes' }`).then((value) => value === 'yes');

async function setCloseToTray(desktopOrigin, enabled) {
  await page.goto(`${desktopOrigin}/settings/privacy`);
  const toggle = page.getByRole('checkbox', { name: 'Keep the library running when closing', exact: true });
  if (await toggle.isChecked() !== enabled) await toggle.click();
  await expect(toggle).toBeChecked({ checked: enabled });
  await expect(toggle).toBeEnabled();
}

async function runTrayFixture(restore, { hiddenWindowHandle, hideOnly = false, showOnly = false, checkMenuAndQuit = false, lockedStartup = false, destination } = {}) {
  const managedPid = checkMenuAndQuit || lockedStartup ? 0 : await backendPid();
  assert.ok(checkMenuAndQuit || lockedStartup || Number.isSafeInteger(managedPid) && managedPid > 0);
  const windowsPowerShell = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const args = [
    '-NoProfile', '-NonInteractive', '-File', path.resolve('scripts/fixtures/windows-tray-quit.ps1'),
    '-AppPid', String(app.pid), '-Executable', executable, '-BackendPid', String(managedPid),
  ];
  if (restore) args.push('-RestoreOrigin', restore.origin, '-RestoreId', restore.id);
  if (hiddenWindowHandle) args.push('-HiddenWindowHandle', hiddenWindowHandle);
  if (hideOnly) args.push('-HideOnly');
  if (showOnly) args.push('-ShowOnly');
  if (checkMenuAndQuit) args.push('-CheckMenuAndQuit');
  if (lockedStartup) args.push('-LockedStartup');
  if (destination) args.push('-Destination', destination);
  const result = await exec(windowsPowerShell, args, { timeout: 45000, windowsHide: true }).catch((error) => {
    throw new Error([String(error), error.stdout, error.stderr].filter(Boolean).join('\n'));
  });
  (report.trayInput ??= []).push(result.stdout.trim());
  return { managedPid, hiddenWindowHandle: result.stdout.match(/Hidden window handle (\d+)/)?.[1] };
}

async function hideReaderForTray() {
  const { hiddenWindowHandle } = await runTrayFixture(undefined, { hideOnly: true });
  assert.ok(hiddenWindowHandle);
  return hiddenWindowHandle;
}

function showReaderFromTray(hiddenWindowHandle) {
  return runTrayFixture(undefined, { hiddenWindowHandle, showOnly: true });
}

async function nativeReadingWake() {
  const requests = await ps(String.raw`$output = & powercfg.exe /requests
    if ($LASTEXITCODE) { throw 'Could not read the runner power requests' }
    $output`);
  const display = /^DISPLAY:[^\S\r\n]*\r?\n([\s\S]*?)^SYSTEM:/m.exec(requests)?.[1];
  assert.ok(display !== undefined, 'Windows reports display power requests');
  return display.split(/\r?\n/).some((line) => line.trim().toLowerCase().endsWith('\\' + path.basename(executable).toLowerCase()));
}

async function quitFromTray(restore, hiddenWindowHandle) {
  const { managedPid } = await runTrayFixture(restore, { hiddenWindowHandle });
  await waitFor('tray Quit exited the app and stopped its managed Suwayomi process', async () =>
    app.exitCode !== null && !await isRunning(managedPid) && !await stat(pidFile).catch(() => null), 12000);
  assert.equal(app.exitCode, 0);
  await browser.close().catch(() => {});
}

async function startFixtureRestore(desktopOrigin) {
  const origin = await currentServer();
  const archive = path.join(process.env.RUNNER_TEMP, 'yomikura-lifecycle-restore.tachibk');
  // Use the repository's existing fixture encoder. Distinct Local entries and
  // chapters keep the real backend busy long enough to sample a running job.
  await exec('python', ['-c', String.raw`
from pathlib import Path
import gzip, runpy, sys
field = runpy.run_path(sys.argv[1])["field"]
def book(i):
    title = f"Restore Test Book {i:04}"
    manga = field(1, 0) + field(2, title) + field(3, title)
    for j in range(1, 17):
        chapter = field(1, f"{title}/Chapter {j}") + field(2, f"Chapter {j}") + field(9, float(j)) + field(10, j)
        manga += field(16, chapter)
    return field(1, manga)
Path(sys.argv[2]).write_bytes(gzip.compress(b"".join(book(i) for i in range(2200)), mtime=0))
  `, path.resolve('scripts/fixtures/export-mihon-backup.py'), archive], { timeout: 20000, windowsHide: true });
  await page.goto(`${desktopOrigin}/settings/backup`);
  const picker = page.locator('input[type="file"][accept=".tachibk"]');
  await expect(picker).toBeEnabled();
  await picker.setInputFiles(archive);
  await page.getByRole('button', { name: 'Review restore', exact: true }).click();
  await page.getByRole('alertdialog', { name: 'Restore this backup?', exact: true }).getByRole('button', { name: 'Back up and restore', exact: true }).click();
  const pending = () => page.evaluate((server) => JSON.parse(localStorage.getItem('yomikura-library-restores-v1') ?? '{}')[server], origin);
  const restore = await waitFor('installed app recorded the real restore ID', async () => {
    const state = await pending();
    return state?.id && !state.completedMarker && state;
  }, 30000);
  const backupFolder = path.join(data, 'library-backups');
  const files = (await readdir(backupFolder)).filter((name) => name.endsWith('.tachibk'));
  assert.equal(files.length, 1, 'There must be one safety copy before the first restore');
  const safetyCopy = path.join(backupFolder, files[0]);
  const savedBackup = await readFile(safetyCopy);
  assert.ok(gunzipSync(savedBackup).includes(Buffer.from('First Reading')));
  const status = () => graphql(origin, 'query($id:String!){restoreStatus(id:$id){state mangaProgress totalManga}}', { id: restore.id });
  await waitFor('Suwayomi started restoring titles', async () => (await status()).restoreStatus?.state === 'RESTORING_MANGA', 8000);
  return { origin, restore, pending, status, safetyCopy, savedBackup };
}

async function verifyRestoreQuit(desktopOrigin, bookPath, chapterId, originalHashes) {
  await setCloseToTray(desktopOrigin, true);
  const server = await currentServer();
  const libraryState = () => graphql(server, 'query($manga:Int!,$chapter:Int!){manga(id:$manga){title inLibrary} chapter(id:$chapter){lastPageRead isRead}}', {
    manga: Number(bookPath.split('/').at(-1)), chapter: chapterId,
  });
  const before = await libraryState();
  assert.equal(before.manga.inLibrary, true);
  const { origin, restore, pending, status, safetyCopy, savedBackup } = await startFixtureRestore(desktopOrigin);
  await quitFromTray({ origin, id: restore.id });
  assert.ok(!(await readFile(path.join(serverData, 'suwayomi.log'), 'utf8')).includes(`restore(${restore.id}): finished with state SUCCESS`));

  await launch();
  await page.goto(`${desktopOrigin}/settings/backup`);
  const recovery = page.getByRole('region', { name: 'Restore recovery' });
  await expect(recovery.getByRole('status')).toContainText('Suwayomi no longer has a result for this restore. Device updates remain paused', { timeout: 60000 });
  await expect(page.getByRole('region', { name: 'Saved backups' }).getByText(/Safety copy/)).toBeVisible();
  assert.deepEqual(await pending(), restore, 'The interrupted restore must remain pending review after restart');
  assert.equal((await status()).restoreStatus, null);
  assert.deepEqual(await libraryState(), before, 'Previously committed reading progress and library membership must survive');
  assert.deepEqual(await readFile(safetyCopy), savedBackup, 'The safety backup must remain byte-identical');
  assert.deepEqual(await savedPageHashes(), originalHashes);
  await setCloseToTray(desktopOrigin, false);
  report.checks.push('Quit interrupted a confirmed active Suwayomi restore. The installed app reopened with updates paused for review, the original book and reading position, an unchanged safety backup and all previously downloaded pages.');
}

async function verifyUpdateWaitsForRestore(desktopOrigin, unchanged) {
  const fixture = await startFixtureRestore(desktopOrigin);
  const block = /Finish or review the library restore before updating/;
  const attempts = [];
  const confirmActive = async (surface) => {
    const active = (await fixture.status()).restoreStatus;
    assert.equal(active?.state, 'RESTORING_MANGA', `${surface} must be tested during a real restore`);
    assert.ok(active.mangaProgress < active.totalManga);
    attempts.push({ surface, ...active });
  };
  const notice = page.getByRole('button', { name: 'Update', exact: true });
  await expect(notice).toBeVisible();
  await confirmActive('banner');
  await notice.click();
  await expect(page.getByText(block)).toHaveCount(1);
  await unchanged();

  await page.getByRole('button', { name: 'About', exact: true }).click();
  await page.getByRole('button', { name: 'Check for Updates', exact: true }).click();
  await expect(page.getByText(`Update Available: v${feed.version}`, { exact: true })).toBeVisible();
  const install = page.getByRole('button', { name: 'Download & Relaunch Update', exact: true });
  await confirmActive('Settings');
  await install.click();
  await expect(page.getByText(block)).toHaveCount(2);
  await unchanged();
  assert.equal(feed.payloadRequests(), 0, 'Neither update button should fetch an installer during restore');
  report.restoreBlockedAttempts = attempts;
  report.checks.push('The update banner and Settings both deferred installation during the same real Suwayomi restore. The installer was never requested and the running executable and server stayed in place.');

  await waitFor('the real restore completed successfully', async () => (await fixture.status()).restoreStatus?.state === 'SUCCESS', 120000);
  await waitFor('Yomikura confirmed the restored library', async () => (await fixture.pending())?.completedMarker, 30000);
  // A restored library gets a fresh identity and remounts its Settings view.
  await page.goto(`${desktopOrigin}/settings/about`);
  await page.getByRole('button', { name: 'Check for Updates', exact: true }).click();
  await expect(page.getByText(`Update Available: v${feed.version}`, { exact: true })).toBeVisible();
  feed.serveSignedBytes();
  await install.click({ timeout: 5000 }).catch((error) => { if (!page.isClosed()) throw error; });
  return fixture;
}

function installCandidate(installer) {
  return ps(String.raw`$ErrorActionPreference='Stop'; $p=Start-Process -FilePath $env:YOMIKURA_TEST_INSTALLER -ArgumentList '/S' -Wait -PassThru -WindowStyle Hidden; if ($p.ExitCode) { throw "Installer exited $($p.ExitCode)" }; $entry=Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' | Where-Object DisplayName -eq 'Yomikura' | Select-Object -First 1; if (!$entry) { throw 'Missing installation record' }; ($entry.DisplayIcon -replace ',\d+$', '').Trim([char]34)`, { YOMIKURA_TEST_INSTALLER: installer });
}

async function verifyInstalledJourney() {
  assert.ok(!await stat(serverData).catch(() => null), 'A clean runner has no managed library');
  assert.ok(!await stat(path.join(process.env.APPDATA, 'app.yomikura', 'yomikura-settings.json')).catch(() => null), 'A clean runner has no Yomikura settings');
  await assert.rejects(exec('java', ['-version'], { cwd: root, env }), { code: 'ENOENT' });
  let installer = bootstrap;
  if (bootstrap) {
    report.candidateSha256 = createHash('sha256').update(await readFile(candidate)).digest('hex');
    feed = await startStagingFeed(candidate);
  } else {
    const directory = path.join(process.env.RUNNER_TEMP, 'yomikura-clean-installer');
    const installers = (await readdir(directory)).filter((name) => name.endsWith('-setup.exe'));
    assert.equal(installers.length, 1);
    installer = path.join(directory, installers[0]);
  }
  report.installerSha256 = createHash('sha256').update(await readFile(installer)).digest('hex');
  executable = await installCandidate(installer);
  assert.ok(path.isAbsolute(executable));
  if (libraryJourney === 'storage-search-calendar') {
    serverData = path.join(path.dirname(executable), 'YomikuraPortable');
    assert.ok(!await stat(serverData).catch(() => null), 'The custom storage fixture must start empty');
  }
  await launch();
  const desktopOrigin = new URL(page.url()).origin;
  const begin = Date.now();
  await page.getByRole("button", { name: "Skip to library setup" }).click();
  const setup = page.getByRole('button', { name: 'Set up my library', exact: true });
  const interruptedSetup = libraryJourney === 'runtime-interruption';
  const patched = ['patched-chapter-metadata', 'patched-local-covers', 'runtime-interruption'].includes(libraryJourney) ? await patchedSuwayomi() : undefined;
  if (libraryJourney === 'schedule-reader-inventory') {
    const { prepareScheduleServer } = await import('./fixtures/schedule-reader-journey.mjs');
    await expect(setup).toBeVisible();
    await prepareScheduleServer(serverData);
    await writeFile(path.join(serverData, '.yomikura-managed-storage'), 'YOMIKURA_MANAGED_STORAGE_V1', { flag: 'wx' });
  }
  if (patched && !interruptedSetup) {
    await expect(setup).toBeVisible();
    await mkdir(serverData, { recursive: true });
    await writeFile(path.join(serverData, '.yomikura-managed-storage'), 'YOMIKURA_MANAGED_STORAGE_V1', { flag: 'wx' });
    await copyFile(patched.jar, path.join(serverData, managedJarName));
  }
  if (patched) report.patchedRuntime = { upstream: patched.upstream, sha256: patched.sha256, patchSha256: patched.patchSha256,
    opdsPatchSha256: patched.opdsPatchSha256, coversPatchSha256: patched.coversPatchSha256 };
  const startupJourney = process.env.YOMIKURA_WINDOWS_RECOVERY === 'startup';
  if (startupJourney) {
    const { verifyWindowsStartup } = await import('./fixtures/windows-startup-journey.mjs');
    report.startup = await verifyWindowsStartup({ page, appOrigin: desktopOrigin, serverData, pidFile, ps });
  } else if (interruptedSetup) {
    const { verifyInterruptedRuntimeSetup } = await import('./fixtures/interrupted-runtime-setup.mjs');
    report.runtimeInterruption = await verifyInterruptedRuntimeSetup({ page, setup, rootDir: serverData, pidFile, runtime: patched });
  } else {
    if (libraryJourney === 'storage-search-calendar') {
      await page.getByText('Choose where to keep my library', { exact: true }).click();
      await page.getByRole('button', { name: 'Portable mode', exact: true }).click();
    } else await setup.click();
    await page.getByRole("button", { name: "Open my reading room" }).click({ timeout: 480000 });
    await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible({ timeout: 480000 });
  }
  report.setupMs = Date.now() - begin;
  const origin = await currentServer();
  const { aboutServer } = await graphql(origin, '{ aboutServer { version } }');
  if (patched) assert.match(aboutServer.version, /^v?\d+\.\d+\.\d+/);
  else assert.equal(aboutServer.version.replace(/^v/, ''), '2.4.2373');
  const liveJava = await backendJava();
  const javaRelative = path.relative(path.join(serverData, 'jre-21.0.13.1'), liveJava);
  assert.ok(javaRelative && !path.isAbsolute(javaRelative) && !javaRelative.split(path.sep).includes('..'));
  assert.match((await exec(liveJava, ['-version'], { env })).stderr, /(?:java|openjdk) version "21\.0\.13\.1/);
  const jarName = interruptedSetup ? (await import('./fixtures/runtime-download.mjs')).stagedJarName : managedJarName;
  const jar = path.join(serverData, jarName);
  const jarDigest = createHash('sha256');
  for await (const chunk of createReadStream(jar)) jarDigest.update(chunk);
  const installedJarSha256 = jarDigest.digest('hex');
  assert.equal(installedJarSha256, patched?.sha256 ?? 'dd05d523cc785b7acf90c9feac0bc84c53d5fb3af5ab2a33653646e2076e5217');
  report.checks.push(interruptedSetup
    ? 'Java and Suwayomi each recovered from an interrupted transfer and a blocked staging write. The final installed JAR and private Java matched the pins.'
    : patched
    ? 'The installed managed setup verified and started the preseeded patch build using its pinned private Java.'
    : 'The user-facing wizard downloaded and started the pinned Java and Suwayomi on a clean profile without Java in the app environment.');

  if (libraryJourney === 'reader-language-share') {
    const { prepareNavigatorBook } = await import('./fixtures/reader-navigation-journey.mjs');
    const { verifyReaderLocales } = await import('./fixtures/reader-locale-details-journey.mjs');
    const { verifyWindowsSharedTitle } = await import('./fixtures/shared-title-journey.mjs');
    const { verifyWindowsCapture, verifyLockedTrayReturn } = await import('./fixtures/reader-privacy-journey.mjs');
    const { verifyReaderPower } = await import('./fixtures/reader-power-journey.mjs');
    const bookFixture = { backend: origin, rootDir: serverData, source: process.cwd() };
    const book = await prepareNavigatorBook(bookFixture);
    report.readerLocales = await verifyReaderLocales({ page, origin: desktopOrigin, backend: origin, book });
    console.log('Reader locales ' + JSON.stringify(report.readerLocales));

    const tray = options => runTrayFixture(undefined, options);
    await setCloseToTray(desktopOrigin, true);
    report.sharedTitles = await verifyWindowsSharedTitle({ page, origin: desktopOrigin, ps, tray });
    console.log('Shared title ' + JSON.stringify(report.sharedTitles));
    report.readerPower = await verifyReaderPower({ ...bookFixture, page, appOrigin: desktopOrigin, desktop: true,
      hideReader: hideReaderForTray, showReader: showReaderFromTray, nativeWake: nativeReadingWake });
    console.log('Reader power ' + JSON.stringify(report.readerPower));
    report.captureProtection = await verifyWindowsCapture({ page, origin: desktopOrigin, capture: async () => {
      const powerShell = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const result = await exec(powerShell, ['-NoProfile', '-NonInteractive', '-File', path.resolve('scripts/fixtures/windows-reader-capture.ps1'),
        '-AppPid', String(app.pid), '-Executable', executable], { timeout: 20000, windowsHide: true });
      return JSON.parse(result.stdout.trim());
    } });
    console.log('Capture protection ' + JSON.stringify(report.captureProtection));
    await setCloseToTray(desktopOrigin, false);
    await closeWindow();
    report.lockedTray = await verifyLockedTrayReturn({ origin: desktopOrigin, tray, launch: async (args) => {
      await launch({}, args); return page;
    } });
    return;
  }
  if (libraryJourney === 'locale-open-updates') {
    const { prepareExternalOpenFixture, verifyNativeUpdatesAndExternalOpen } = await import('./fixtures/updates-external-open-journey.mjs');
    const { verifyFullSetupLocales } = await import('./fixtures/full-setup-locales-journey.mjs');
    const fixture = await prepareExternalOpenFixture({ backend: origin, rootDir: serverData, source: process.cwd(), evidenceDir: path.join(root, 'external-open') });
    report.localeCoverage = await verifyFullSetupLocales(page, desktopOrigin, fixture);
    console.log('Locale coverage ' + JSON.stringify(report.localeCoverage));
    report.externalOpenAndUpdates = await verifyNativeUpdatesAndExternalOpen({ page, origin: desktopOrigin, backend: origin, fixture, executable, ps,
      launch: async (args) => { await launch({}, args); return page; }, close: closeWindow,
      keepRunning: (enabled) => setCloseToTray(desktopOrigin, enabled), tray: options => runTrayFixture(null, options) });
    return;
  }

  if (libraryJourney === 'reader-launch') {
    const { prepareNavigatorBook, verifyReaderNavigation } = await import('./fixtures/reader-navigation-journey.mjs');
    const { verifyInstalledLaunchShortcuts } = await import('./fixtures/launch-shortcuts.mjs');
    const { verifyReadingStatistics } = await import('./fixtures/reading-statistics-journey.mjs');
    const { verifySetupAndReaderCopy } = await import('./fixtures/language-accessibility-journey.mjs');
    const book = await prepareNavigatorBook({ backend: origin, rootDir: serverData, source: process.cwd() });
    const open = async (args = []) => {
      await launch({}, args);
      return page;
    };
    report.readerNavigation = await verifyReaderNavigation({ page, appOrigin: desktopOrigin, backend: origin, book,
      restart: async () => {
        await closeWindow(); await open();
        await waitFor('the same library answers after restart', async () => (await graphql(await currentServer(), '{aboutServer{version}}')).aboutServer.version);
        return page;
      } });
    console.log('Reader navigation ' + JSON.stringify(report.readerNavigation));
    report.readingStatistics = await verifyReadingStatistics({ page, origin: desktopOrigin, book });
    console.log('Reading statistics ' + JSON.stringify(report.readingStatistics));
    report.setupAndReaderCopy = await verifySetupAndReaderCopy({ page, appOrigin: desktopOrigin, book });
    console.log('Setup and reader copy ' + JSON.stringify(report.setupAndReaderCopy));
    report.launchShortcuts = await verifyInstalledLaunchShortcuts({ page, origin: desktopOrigin, executable, ps, book,
      launch: open, close: closeWindow, keepRunning: (enabled) => setCloseToTray(desktopOrigin, enabled),
      tray: (options) => runTrayFixture(null, options) });
    return;
  }

  if (libraryJourney === 'windows-scale') {
    const { prepareAccessBook } = await import('./fixtures/language-accessibility-journey.mjs');
    const { verifyWindowsDisplayScales } = await import('./fixtures/windows-window-geometry.mjs');
    const book = await prepareAccessBook({ backend: origin, rootDir: serverData, source: process.cwd() });
    report.displayScales = await verifyWindowsDisplayScales({ page, reader: `${desktopOrigin}/reader/${book.chapters[0].id}`,
      pid: () => app.pid, ps, restart: async () => {
        await closeWindow(); await launch();
        await waitFor('the managed library is ready after display scaling', async () => (await graphql(await currentServer(), '{ aboutServer { version } }')).aboutServer.version);
        return page;
      } });
    await closeWindow();
    return;
  }

  if (libraryJourney === 'windows-speech') {
    const { prepareAccessBook } = await import('./fixtures/language-accessibility-journey.mjs');
    const { startTestScreenReader, verifySpokenReader, verifySpokenWebPackage } = await import('./fixtures/windows-screen-reader.mjs');
    const source = process.cwd();
    const book = await prepareAccessBook({ backend: origin, rootDir: serverData, source });
    const screenReader = await startTestScreenReader();
    try {
      report.spokenDesktop = await verifySpokenReader({ page, appOrigin: desktopOrigin, backend: origin, book, screenReader,
        raise: async () => {
          await ps(`$shell = New-Object -ComObject WScript.Shell; $shell.AppActivate([int]$env:YOMIKURA_SPEECH_PID) | Out-Null`, { YOMIKURA_SPEECH_PID: String(app.pid) });
          await page.bringToFront();
          await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true);
        } });
      console.log('Desktop speech ' + JSON.stringify(report.spokenDesktop));
      await closeWindow();
      report.spokenWeb = await verifySpokenWebPackage({ ps, screenReader, source, java: liveJava, jar, testedCommit: report.commit });
    } finally { await screenReader.stop(); }
    return;
  }

  if (libraryJourney === 'window-language') {
    const { prepareAccessBook, verifyCoreLocaleCoverage, verifyLanguageAccessibility } = await import('./fixtures/language-accessibility-journey.mjs');
    const { verifyWindowsWindowGeometry } = await import('./fixtures/windows-window-geometry.mjs');
    const book = await prepareAccessBook({ backend: origin, rootDir: serverData, source: process.cwd() });
    const restart = async () => {
      await closeWindow();
      await launch();
      await waitFor('the restarted library to answer GraphQL', async () => (await graphql(await currentServer(), '{ aboutServer { version } }')).aboutServer.version);
      return page;
    };
    report.windowGeometry = await verifyWindowsWindowGeometry({ page, reader: `${desktopOrigin}/reader/${book.chapters[0].id}`,
      pid: () => app.pid, ps, restart });
    console.log('Installed window geometry ' + JSON.stringify(report.windowGeometry));
    report.languageAccessibility = await verifyLanguageAccessibility({ page, appOrigin: desktopOrigin, backend: await currentServer(), book, restart });
    console.log('Spanish language and accessibility ' + JSON.stringify(report.languageAccessibility));
    report.coreLocales = await verifyCoreLocaleCoverage({ page, appOrigin: desktopOrigin, backend: await currentServer(), book, restart });
    await closeWindow();
    return;
  }

  if (libraryJourney === 'language-accessibility') {
    const { prepareAccessBook, verifyLanguageAccessibility } = await import('./fixtures/language-accessibility-journey.mjs');
    const { verifyWindowsJavaReuse } = await import('./fixtures/windows-java-reuse.mjs');
    const book = await prepareAccessBook({ backend: origin, rootDir: serverData, source: process.cwd() });
    const readyLibrary = () => waitFor('the restarted library to answer GraphQL', async () => {
      const address = await currentServer();
      const { aboutServer } = await graphql(address, '{ aboutServer { version } }');
      return aboutServer.version ? address : undefined;
    }, 120000);
    const open = async (environment) => {
      await launch(environment);
      await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible({ timeout: 120000 });
      return readyLibrary();
    };
    report.javaReuse = await verifyWindowsJavaReuse({ rootDir: serverData, initialJava: liveJava, libraryId: book.id,
      close: closeWindow, open, javaInUse: backendJava, basePath: env.PATH });
    console.log('Windows Java selection ' + JSON.stringify(report.javaReuse));
    report.languageAccessibility = await verifyLanguageAccessibility({ page, appOrigin: desktopOrigin, backend: await currentServer(), book,
      restart: async () => { await closeWindow(); await launch(); await readyLibrary(); return page; } });
    await closeWindow();
    return;
  }

  if (interruptedSetup) {
    await verifyLocalImport({ page, appOrigin: desktopOrigin, backend: origin, rootDir: serverData, source: process.cwd(), desktop: true });
    await closeWindow();
    return;
  }
  if (libraryJourney === 'address-and-support') {
    const { verifyAddressAndSupport } = await import('./fixtures/address-and-support-journey.mjs');
    report.addressAndSupport = await verifyAddressAndSupport({ page, appOrigin: desktopOrigin, backend: origin,
      rootDir: serverData, source: process.cwd(), desktop: true, java: liveJava, jar, evidenceDir: root });
    await closeWindow();
    return;
  }
  if (libraryJourney === 'notes-extensions-channel') {
    const { verifyInstalledNotesExtensionsAndChannel } = await import('./fixtures/notes-release-journey.mjs');
    report.companionWebSha256 = process.env.YOMIKURA_COMPANION_WEB_SHA256;
    report.notesExtensionsAndChannel = await verifyInstalledNotesExtensionsAndChannel({
      page, appOrigin: desktopOrigin, webRoot: process.env.YOMIKURA_COMPANION_WEB_ROOT, java: liveJava,
      javaHome: process.env.JAVA_HOME, jar, source: process.cwd(), evidenceDir: root,
    });
    await closeWindow();
    return;
  }
  if (libraryJourney === 'source-site-session' || libraryJourney === 'cross-server-sync') {
    const evidenceDir = await mkdtemp(path.join(process.env.RUNNER_TEMP, 'yomikura-sync-libraries-'));
    const fixture = { page, appOrigin: desktopOrigin, backend: origin, rootDir: serverData,
      stockJar: jar, java: liveJava, desktop: true, source: process.cwd(), evidenceDir };
    if (libraryJourney === 'source-site-session') {
      const { verifySourceSiteSessions } = await import('./fixtures/source-site-session-journey.mjs');
      report.sourceSiteSession = await verifySourceSiteSessions(fixture);
    } else {
      const { verifyBinaryKoReader } = await import('./fixtures/koreader-binary-journey.mjs');
      const { verifyCrossServerSync } = await import('./fixtures/cross-server-sync-journey.mjs');
      report.koReaderBinary = await verifyBinaryKoReader(fixture);
      report.crossServerSync = await verifyCrossServerSync(fixture);
    }
    await closeWindow();
    return;
  }
  if (libraryJourney === 'tracker-accounts') {
    const { verifyTrackerAccounts } = await import('./fixtures/tracker-accounts-journey.mjs');
    report.trackerAccounts = await verifyTrackerAccounts({
      page, appOrigin: desktopOrigin, backend: origin, rootDir: serverData, desktop: true, source: process.cwd(),
    });
    await closeWindow();
    return;
  }
  if (libraryJourney === 'reader-sync') {
    const { verifyReaderSync } = await import('./fixtures/reader-sync-journey.mjs');
    report.readerSync = await verifyReaderSync({ page, appOrigin: desktopOrigin, backend: origin, rootDir: serverData, source: process.cwd() });
    await closeWindow();
    return;
  }
  if (libraryJourney === 'shared-library') {
    const { verifyInstalledSharedLibrary } = await import('./fixtures/shared-library-journey.mjs');
    report.companionWebSha256 = process.env.YOMIKURA_COMPANION_WEB_SHA256;
    report.sharedLibrary = await verifyInstalledSharedLibrary({
      page, appOrigin: desktopOrigin, webRoot: process.env.YOMIKURA_COMPANION_WEB_ROOT, java: liveJava,
      stockJar: jar, source: process.cwd(), desktop: true, evidenceDir: root,
    });
    await closeWindow();
    return;
  }
  if (libraryJourney === 'offline-migration-restore') {
    const { verifyInstalledLibraryReliability } = await import('./fixtures/library-recovery-journey.mjs');
    report.libraryReliability = await verifyInstalledLibraryReliability({
      page, appOrigin: desktopOrigin, java: liveJava, javaHome: process.env.JAVA_HOME, jar, source: process.cwd(),
      evidenceDir: root,
      // Keep the paused restore-status request intercepted until the native
      // window exits. Detaching CDP first can release it during shutdown.
      closeClient: () => closeWindow(app.pid, { detachBeforeClosing: false }),
      openClient: async () => { await launch(); return page; },
    });
    await closeWindow();
    return;
  }
  if (libraryJourney === 'storage-search-calendar') {
    const { verifyInstalledLibraryFolders } = await import('./fixtures/windows-library-folders.mjs');
    const { verifySearchLibraryActions, verifyUpcomingCalendar } = await import('./fixtures/search-calendar-journey.mjs');
    const source = process.cwd();
    const storage = await verifyInstalledLibraryFolders({ page, appOrigin: desktopOrigin, backend: origin, serverData, source, ps,
      hashes: savedPageHashes, restart: async (whileClosed) => {
        await closeWindow();
        await whileClosed();
        await launch();
        return page;
      } });
    report.libraryFolders = storage.evidence;
    console.log('Library folders ' + JSON.stringify(report.libraryFolders));
    const fixture = { page, appOrigin: desktopOrigin, backend: storage.backend, rootDir: serverData,
      source, jar, javaHome: process.env.JAVA_HOME, evidenceDir: root };
    report.searchLibraryActions = await verifySearchLibraryActions(fixture);
    console.log('Search actions ' + JSON.stringify(report.searchLibraryActions));
    report.upcomingCalendar = await verifyUpcomingCalendar(fixture);
    await closeWindow();
    return;
  }
  if (libraryJourney === 'copy-shortcut-recovery') {
    const { verifyWindowsCopyRecovery } = await import('./fixtures/windows-copy-recovery.mjs');
    const { verifyShortcutScope } = await import('./fixtures/shortcut-scope-journey.mjs');
    const fixture = { page, appOrigin: desktopOrigin, backend: origin, rootDir: serverData, source: process.cwd(), ps };
    report.shortcutScope = await verifyShortcutScope(fixture);
    console.log('Reader shortcut scope ' + JSON.stringify(report.shortcutScope));
    report.copyRecovery = await verifyWindowsCopyRecovery(fixture);
    await closeWindow();
    return;
  }
  if (libraryJourney === 'local-power-notices') {
    const { verifyReaderPower } = await import('./fixtures/reader-power-journey.mjs');
    const { verifyNewChapterNotices } = await import('./fixtures/new-chapter-notices-journey.mjs');
    const fixture = { page, appOrigin: desktopOrigin, backend: origin, rootDir: serverData, source: process.cwd(), desktop: true };
    report.localFolder = await verifyLocalImport({ ...fixture, imageFolders: true });
    console.log('Local folder ' + JSON.stringify(report.localFolder.chapterFolder));
    await setCloseToTray(desktopOrigin, true);
    report.readerPower = await verifyReaderPower({ ...fixture, hideReader: hideReaderForTray, showReader: showReaderFromTray, nativeWake: nativeReadingWake });
    console.log('Reader power ' + JSON.stringify(report.readerPower));
    report.chapterNotices = (await verifyNewChapterNotices({ ...fixture, away: async (reader, work) => {
      const handle = await hideReaderForTray();
      try { await work(); }
      finally { await showReaderFromTray(handle); }
      return reader;
    } })).evidence;
    await setCloseToTray(desktopOrigin, false);
    await closeWindow();
    return;
  }
  if (libraryJourney === 'reader-performance-about') {
    const { benchmarkReading, prepareReadingBenchmark } = await import('./fixtures/reader-benchmark.mjs');
    const { verifyReaderDisplay } = await import('./fixtures/reader-display-journey.mjs');
    const { verifyAboutHelp } = await import('./fixtures/about-help-journey.mjs');
    const fixture = { page, appOrigin: desktopOrigin, backend: origin, rootDir: serverData, source: process.cwd(), desktop: true };
    const benchmark = await prepareReadingBenchmark(fixture);
    const reading = await benchmarkReading({ ...fixture, benchmark, prepareStart: async () => {
      await closeWindow();
      const started = performance.now();
      await launch();
      return { page, started };
    }, sampleProcesses: async () => {
      const result = await ps(String.raw`
        $ErrorActionPreference = 'Stop'
        . ./scripts/smoke-process-ownership.ps1
        $reader = Get-Process -Id ([int]$env:YOMIKURA_SAMPLE_APP)
        $serverId = [int]$env:YOMIKURA_SAMPLE_SERVER
        $owned = @(Get-SmokeOwnedProcesses -Root $reader | Where-Object { Test-SmokeProcessIdentity $_ })
        $server = $owned | Where-Object Id -eq $serverId | Select-Object -ExpandProperty Process
        if (!$server) { throw 'Expected the managed Java process in the installed app process tree' }
        $client = @($reader) + @($owned | Where-Object Id -ne $serverId | Select-Object -ExpandProperty Process)
        if ($client.Count -lt 2) { throw 'Expected the installed WebView process tree' }
        @{
          appResidentBytes = ($client | Measure-Object -Property WorkingSet64 -Sum).Sum
          serverResidentBytes = $server.WorkingSet64
          appCpuSeconds = ($client | Measure-Object -Property CPU -Sum).Sum
          serverCpuSeconds = $server.CPU
        } | ConvertTo-Json -Compress`, {
        YOMIKURA_SAMPLE_APP: String(app.pid), YOMIKURA_SAMPLE_SERVER: String(await backendPid()),
      });
      return JSON.parse(result);
    } });
    report.readingPerformance = reading.measurements;
    report.readerDisplay = await verifyReaderDisplay({ ...fixture, page, benchmark });
    console.log('Reader display ' + JSON.stringify(report.readerDisplay));
    report.aboutHelp = await verifyAboutHelp({ ...fixture, page, backend: await currentServer() });
    await closeWindow();
    return;
  }
  if (libraryJourney === 'library-search-reader') {
    const { verifyLibraryMetadata, verifyReaderRecovery } = await import('./fixtures/search-and-reader-journey.mjs');
    const fixture = { page, appOrigin: desktopOrigin, backend: origin, rootDir: serverData, source: process.cwd() };
    report.libraryMetadata = await verifyLibraryMetadata(fixture);
    report.readerRecovery = await verifyReaderRecovery(fixture);
    await closeWindow();
    return;
  }
  if (libraryJourney === 'schedule-reader-inventory') {
    const { verifyServerSchedule, verifyStripPerformance } = await import('./fixtures/schedule-reader-journey.mjs');
    const fixture = { page, appOrigin: desktopOrigin, backend: origin, rootDir: serverData, source: process.cwd(), desktop: true };
    report.librarySchedule = await verifyServerSchedule(fixture);
    console.log('Library schedule ' + JSON.stringify(report.librarySchedule));
    report.stripPerformance = await verifyStripPerformance(fixture);
    await closeWindow();
    return;
  }
  if (libraryJourney === 'reset-navigation') {
    const { connectedFixtureAddress, verifyCompactNavigation, verifyPreservingResets, verifyNativeWipe } = await import('./fixtures/reset-navigation-journey.mjs');
    const fixture = { page, appOrigin: desktopOrigin, backend: origin, rootDir: serverData, source: process.cwd(), desktop: true };
    report.compactNavigation = await verifyCompactNavigation(fixture);
    console.log('Compact navigation ' + JSON.stringify(report.compactNavigation));
    const saved = await verifyPreservingResets({ ...fixture, backend: await connectedFixtureAddress(page) });
    report.preservingResets = saved.evidence;
    console.log('Preserving resets ' + JSON.stringify(report.preservingResets));
    const config = path.join(process.env.APPDATA, 'app.yomikura');
    const backups = path.join(data, 'library-backups');
    const custom = await mkdtemp(path.join(process.env.RUNNER_TEMP, 'retained-library-'));
    const locked = path.join(config, 'reader-export-directory.json');
    await mkdir(backups, { recursive: true });
    const sentinels = {
      deleted: [path.join(serverData, 'owned-library-sentinel.txt'), path.join(backups, 'owned-backup-sentinel.txt')],
      retained: [path.join(custom, 'custom-library-sentinel.txt'), path.join(config, 'unrelated-config.txt'), path.join(data, 'unrelated-data.txt')],
    };
    for (const file of [...sentinels.deleted, ...sentinels.retained]) await writeFile(file, 'reset sentinel', { flag: 'wx' });
    const registrations = path.join(config, 'managed-storage-path.txt');
    await writeFile(registrations, (await readFile(registrations, 'utf8')).trimEnd() + '\n' + custom);
    await writeFile(locked, JSON.stringify(custom), { flag: 'wx' });
    let restartedPid;
    const holdFile = async (work) => {
      const holder = spawn('pwsh', ['-NoProfile', '-NonInteractive', '-Command', String.raw`
        $ErrorActionPreference = 'Stop'
        $handle = [IO.File]::Open($env:YOMIKURA_TEST_FILE, 'Open', 'Read', 'Read')
        try { [Console]::WriteLine('LOCKED'); [void][Console]::ReadLine() }
        finally { $handle.Dispose() }`], {
        windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, YOMIKURA_TEST_FILE: locked },
      });
      let output = '';
      holder.stdout.on('data', (chunk) => { output += chunk; });
      try {
        await waitFor('the disposable native file lock', () => output.includes('LOCKED'), 10000);
        await work();
      } finally {
        holder.stdin.end('\n');
        await waitFor('the disposable file lock to release', () => holder.exitCode !== null, 5000);
      }
    };
    report.nativeWipe = await verifyNativeWipe({ page, appOrigin: desktopOrigin, saved, sentinels, holdFile, restartAfter: async (confirm) => {
      await confirm();
      await waitFor('Yomikura to exit for a reset', () => app.exitCode !== null);
      await browser.close().catch(() => {});
      await attach();
      restartedPid = await waitFor('the restarted fixture executable', async () => {
        const pid = Number(await ps(String.raw`
          $name = [IO.Path]::GetFileNameWithoutExtension($env:YOMIKURA_FIXTURE_EXE)
          $processes = @(Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object {
            $_.Path -eq $env:YOMIKURA_FIXTURE_EXE -and $_.Id -ne [int]$env:YOMIKURA_PRE_WIPE_PID
          })
          if ($processes.Count -eq 1) { $processes[0].Id }`, {
          YOMIKURA_FIXTURE_EXE: executable, YOMIKURA_PRE_WIPE_PID: String(app.pid),
        }));
        return Number.isSafeInteger(pid) && pid > 0 ? pid : false;
      });
      return page;
    } });
    await closeWindow(restartedPid);
    return;
  }
  if (libraryJourney === 'updates-pins-page-tools') {
    const { verifyUpdatesPinsPageTools } = await import('./fixtures/updates-pins-page-tools.mjs');
    const exportDirectory = await mkdtemp(path.join(process.env.RUNNER_TEMP, 'offline-page-exports-'));
    const config = path.join(process.env.APPDATA, 'app.yomikura');
    await mkdir(config, { recursive: true });
    await writeFile(path.join(config, 'reader-export-directory.json'), JSON.stringify(exportDirectory));
    report.updateAndPageTools = await verifyUpdatesPinsPageTools({
      page, appOrigin: desktopOrigin, backend: origin, rootDir: serverData, source: process.cwd(),
      desktop: true, jar, java: liveJava, evidenceDir: root, exportDirectory,
      restart: async () => { await closeWindow(); await launch(); return page; },
    });
    await closeWindow();
    return;
  }
  if (startupJourney) {
    await verifyLocalImport({ page, appOrigin: desktopOrigin, backend: origin, rootDir: serverData, source: process.cwd(), desktop: true });
    await closeWindow();
    return;
  }
  if (process.env.YOMIKURA_WINDOWS_RECOVERY === 'portable') {
    const { verifyPortableStorage } = await import('./fixtures/windows-portable-storage.mjs');
    report.portable = await verifyPortableStorage({ page, appOrigin: desktopOrigin, executable, serverData, source: process.cwd(), hashes: savedPageHashes,
      restart: async () => { await closeWindow(); await launch(); return page; },
      backendArguments: async () => ps('(Get-CimInstance Win32_Process -Filter ("ProcessId = " + $env:FIXTURE_BACKEND_PID)).CommandLine',
        { FIXTURE_BACKEND_PID: String(await backendPid()) }),
    });
    await closeWindow();
    return;
  }
  if (libraryJourney === 'history-and-queue') {
    const { verifyHistorySearch } = await import('./fixtures/history-search-journey.mjs');
    const { verifyServerQueue } = await import('./fixtures/server-queue-journey.mjs');
    const fixture = { page, appOrigin: desktopOrigin, backend: origin, rootDir: serverData, source: process.cwd(), desktop: true };
    report.historySearch = await verifyHistorySearch(fixture);
    report.serverQueue = await verifyServerQueue({ ...fixture, java: liveJava, evidenceDir: root });
    await closeWindow();
    return;
  }
  if (libraryJourney === 'retention-and-progress') {
    const { verifyServerQueue } = await import('./fixtures/server-queue-journey.mjs');
    const webRoot = process.env.YOMIKURA_COMPANION_WEB_ROOT;
    assert.ok(path.isAbsolute(webRoot || ''));
    report.companionWebSha256 = process.env.YOMIKURA_COMPANION_WEB_SHA256;
    report.retentionAndProgress = await verifyServerQueue({
      page, appOrigin: desktopOrigin, source: process.cwd(), desktop: true,
      java: liveJava, evidenceDir: root, webRoot, stockJar: jar,
    });
    await closeWindow();
    return;
  }
  if (['runtime-compatibility', 'runtime-transition', 'runtime-direct'].includes(libraryJourney)) {
    const runtime = await patchedSuwayomi();
    const fixture = { page, appOrigin: desktopOrigin, backend: origin, rootDir: serverData, source: process.cwd(), desktop: true };
    if (libraryJourney === 'runtime-compatibility') {
      const { verifyWindowsCompatibility } = await import('./fixtures/runtime-compatibility.mjs');
      report.compatibility = await verifyWindowsCompatibility({ ...fixture, stockJar: jar, patched: runtime, java: liveJava });
    } else {
      const { verifyRuntimeTransition } = await import('./fixtures/runtime-transition-journey.mjs');
      const { digestFile } = await import('./fixtures/patched-suwayomi.mjs');
      const { startRuntimeDownload, stagedJarName } = await import('./fixtures/runtime-download.mjs');
      const patchedJar = path.join(serverData, stagedJarName);
      const stagedFolder = path.join(process.env.RUNNER_TEMP, 'yomikura-patched-installer');
      const setupNames = (await readdir(stagedFolder)).filter((name) => name.endsWith('-setup.exe'));
      assert.equal(setupNames.length, 1);
      const staged = path.join(stagedFolder, setupNames[0]);
      report.runtimeTransition = { patchedInstallerSha256: await digestFile(staged), patchedJarSha256: runtime.sha256, stockJarSha256: installedJarSha256 };
      const download = await startRuntimeDownload(runtime);
      const noPublishedJar = async () => {
        await assert.rejects(stat(patchedJar), { code: 'ENOENT' });
        await assert.rejects(stat(patchedJar.replace(/\.jar$/, '.part')), { code: 'ENOENT' });
      };
      try {
        await noPublishedJar();
        report.runtimeTransition.library = await verifyRuntimeTransition({ ...fixture, stockJar: libraryJourney === 'runtime-transition' ? jar : undefined, prepareLegacy: libraryJourney !== 'runtime-direct', switchRuntime: async (target, hold) => {
          await closeWindow();
          const usePatch = target === 'patched';
          executable = await installCandidate(usePatch ? staged : installer);
          await launch();
          await page.route(origin + '/api/graphql', hold);
          if (usePatch) {
            const retry = page.getByRole('button', { name: 'Retry connection', exact: true });
            await expect(retry).toBeVisible({ timeout: 60000 });
            assert.deepEqual(download.counts, { redirects: 1, altered: 1, verified: 0 });
            await noPublishedJar();
            await assert.rejects(stat(pidFile), { code: 'ENOENT' });
            assert.equal(await digestFile(jar), installedJarSha256);
            download.serveVerifiedBytes();
            await retry.click();
          }
          await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible({ timeout: 60000 });
          const backend = await waitFor('restarted managed runtime', async () => {
            const selected = await currentServer();
            const { aboutServer } = await graphql(selected, '{ aboutServer { version } }');
            return aboutServer ? selected : undefined;
          }, 120000);
          assert.equal(await digestFile(jar), installedJarSha256);
          assert.equal(await digestFile(patchedJar), runtime.sha256);
          assert.deepEqual(download.counts, { redirects: 2, altered: 1, verified: 1 });
          return { page, backend };
        } });
        report.runtimeTransition.download = { ...download.counts, protocol: 'HTTPS', rejectedInvalidBytes: true, stockJarPreserved: true };
      } finally { await download.close(); }
    }
    await closeWindow();
    return;
  }
  if (libraryJourney === 'large-local' || libraryJourney === 'patched-local-covers') {
    const { benchmarkLargeLocal } = await import('./fixtures/large-local-journey.mjs');
    const fixture = { page, appOrigin: desktopOrigin, backend: origin, rootDir: serverData, source: process.cwd(), desktop: true };
    report.largeLocal = await benchmarkLargeLocal({ ...fixture, onDemand: !!patched });
    if (patched) {
      const { verifyLocalCoverFormats } = await import('./fixtures/local-cover-formats.mjs');
      const { verifyOpdsJourney } = await import('./fixtures/opds-journey.mjs');
      const { verifyCustomCovers } = await import('./fixtures/custom-cover-journey.mjs');
      report.localCoverFormats = await verifyLocalCoverFormats(fixture);
      const exportDirectory = await mkdtemp(path.join(process.env.RUNNER_TEMP, 'local-cover-exports-'));
      const config = path.join(process.env.APPDATA, 'app.yomikura');
      await mkdir(config, { recursive: true });
      await writeFile(path.join(config, 'reader-export-directory.json'), JSON.stringify(exportDirectory));
      report.customCovers = await verifyCustomCovers({ ...fixture, exportDirectory });
      report.opds = await verifyOpdsJourney({ ...fixture, jar, java: liveJava, patched: true, verifyCover: true });
    }
    await closeWindow();
    return;
  }
  if (libraryJourney === 'reading-care') {
    const { verifyReadingCare } = await import('./fixtures/reading-care-journey.mjs');
    report.readingCare = await verifyReadingCare({ page, appOrigin: desktopOrigin, backend: origin, rootDir: serverData, source: process.cwd(), desktop: true,
      resize: () => resizeInstalledReader(700) });
    await closeWindow();
    return;
  }
  if (libraryJourney === 'reader-chapter-actions') {
    const { verifyReaderChapterActions } = await import('./fixtures/reader-chapter-actions-journey.mjs');
    report.readerChapterActions = await verifyReaderChapterActions({ page, appOrigin: desktopOrigin, backend: origin, rootDir: serverData, source: process.cwd(), desktop: true });
    await closeWindow();
    return;
  }
  if (libraryJourney === 'local-import') {
    report.localImport = await verifyLocalImport({ page, appOrigin: desktopOrigin, backend: origin, rootDir: serverData, source: process.cwd(), desktop: true });
    await closeWindow();
    return;
  }
  if (libraryJourney === 'opds') {
    const { verifyOpdsJourney } = await import('./fixtures/opds-journey.mjs');
    report.opds = await verifyOpdsJourney({ page, appOrigin: desktopOrigin, backend: origin, rootDir: serverData, source: process.cwd(), desktop: true, jar, java: liveJava });
    await closeWindow();
    return;
  }
  if (libraryJourney === 'custom-covers') {
    const { verifyCustomCovers } = await import('./fixtures/custom-cover-journey.mjs');
    const exportDirectory = await mkdtemp(path.join(process.env.RUNNER_TEMP, 'book-covers-'));
    const config = path.join(process.env.APPDATA, 'app.yomikura');
    await mkdir(config, { recursive: true });
    await writeFile(path.join(config, 'reader-export-directory.json'), JSON.stringify(exportDirectory));
    report.customCovers = await verifyCustomCovers({ page, appOrigin: desktopOrigin, backend: origin, rootDir: serverData, source: process.cwd(), desktop: true, exportDirectory });
    await closeWindow();
    return;
  }
  if (libraryJourney === 'local-chapter-metadata' || libraryJourney === 'patched-chapter-metadata' || libraryJourney === 'portable-cbz') {
    const fixture = { page, appOrigin: desktopOrigin, backend: origin, rootDir: serverData, source: process.cwd(), desktop: true };
    if (libraryJourney !== 'portable-cbz') {
      report.localMetadata = await verifyLocalChapterMetadata({ ...fixture, patched: !!patched });
      if (patched) {
        console.log(JSON.stringify({ localMetadata: report.localMetadata, patchedRuntime: report.patchedRuntime }));
        const { verifyOpdsJourney } = await import('./fixtures/opds-journey.mjs');
        report.opds = await verifyOpdsJourney({ ...fixture, jar, java: liveJava, patched: true });
      }
    } else {
      const exportDirectory = await mkdtemp(path.join(process.env.RUNNER_TEMP, 'reader-cbz-'));
      // Use the ordinary saved folder preference so the installed writer runs without a modal picker.
      const config = path.join(process.env.APPDATA, 'app.yomikura');
      await mkdir(config, { recursive: true });
      await writeFile(path.join(config, 'reader-export-directory.json'), JSON.stringify(exportDirectory));
      report.portableCbz = await verifyPortableCbz({ ...fixture, exportDirectory });
    }
    await closeWindow();
    return;
  }
  if (libraryJourney === 'scheduled-backups') {
    await setCloseToTray(desktopOrigin, true);
    let hiddenWindowHandle;
    report.serverSchedule = await verifyServerSchedule({
      page, appOrigin: desktopOrigin, rootDir: serverData, source: process.cwd(),
      server: { origin, query: (query, variables) => graphql(origin, query, variables) },
      hideReader: async () => {
        ({ hiddenWindowHandle } = await runTrayFixture(undefined, { hideOnly: true }));
        assert.ok(hiddenWindowHandle, 'Capture the actual hidden reader window');
      },
      stopServer: () => quitFromTray(undefined, hiddenWindowHandle),
      restartServer: async () => {
        await launch();
        await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible({ timeout: 60000 });
        return waitFor('the restarted managed Suwayomi to accept requests', async () => {
          const origin = await currentServer();
          const { aboutServer } = await graphql(origin, '{ aboutServer { version } }');
          return aboutServer?.version ? { origin } : undefined;
        });
      },
    });
    report.deviceSchedule = await verifyDeviceSchedule({ page, appOrigin: desktopOrigin, backend: await currentServer(), twoTabs: false });
    await setCloseToTray(desktopOrigin, false);
    await closeWindow();
    return;
  }

  if (mihonFixture) {
    await seedMihonLocalPages(serverData, process.cwd());
    report.mihonMigration = await verifyMihonRestore(page, desktopOrigin, origin, { java: liveJava, jar });
    await page.goto(desktopOrigin + '/library');
  }

  const chapter = path.join(serverData, 'local', 'First Reading', 'Chapter 1');
  await mkdir(chapter, { recursive: true });
  for (let i = 1; i <= 4; i++) await copyFile(`public/demo/${i % 2 ? 'paper-garden-page' : 'moonlit-courier-page'}.webp`, path.join(chapter, `00${i}.webp`));
  if (stagingWork === 'download') {
    const additional = path.join(serverData, 'local', 'Update Download', 'Chapter 1');
    await mkdir(additional, { recursive: true });
    for (let i = 1; i <= 4; i++) await copyFile(path.join(chapter, `00${i}.webp`), path.join(additional, `00${i}.webp`));
  }
  await page.getByRole('link', { name: 'Add books', exact: true }).click();
  await page.getByRole('link', { name: 'Browse Local source', exact: true }).click();
  const catalogUrl = page.url();
  const book = page.getByRole('link', { name: 'First Reading', exact: true });
  await book.click({ timeout: 45000 });
  if (!bootstrap) {
    await page.getByRole('link', { name: 'Back to source', exact: true }).click();
    await expect(page).toHaveURL(catalogUrl);
    await expect(book).toBeFocused();
    await book.press('Enter');
    report.checks.push('The installed app returned to the source catalog and restored focus to the opened book.');
  }
  await page.getByRole('button', { name: 'Add to Library', exact: true }).click();
  await page.getByRole('button', { name: 'Save to library', exact: true }).click();
  const bookPath = new URL(page.url()).pathname;
  if (trayJourney) {
    const manga = Number(bookPath.split('/').at(-1));
    await waitFor('Suwayomi acknowledged the library save before tray preparation', async () =>
      (await graphql(origin, 'query($id:Int!){manga(id:$id){inLibrary}}', { id: manga })).manga.inLibrary);
    await setCloseToTray(desktopOrigin, true);
    await page.goto(`${desktopOrigin}${bookPath}`);
  }
  const note = 'Keep this draft when the library reopens.';
  await page.getByText('My notes', { exact: false }).click();
  await page.getByRole('textbox', { name: 'A note for First Reading', exact: true }).fill(note);
  await expect(page.getByRole('status').filter({ hasText: 'Saved on this device' })).toBeVisible();
  if (!bootstrap) await holdSecondPageWrite();
  await page.getByRole('button', { name: /^Save .* for offline reading$/ }).click();
  let verifiedPage;
  if (!bootstrap) {
    verifiedPage = await verifiedDownloadPage();
    if (trayJourney) await quitFromTray();
    else await closeWindow();
    await launch();
    await expect(page.getByRole('link', { name: 'First Reading', exact: true }).first()).toBeVisible({ timeout: 60000 });
    await page.getByRole('link', { name: 'First Reading', exact: true }).first().click();
  }
  await expect(page.getByRole('button', { name: /^Remove offline download of / })).toBeVisible({ timeout: 60000 });
  if (verifiedPage) {
    await checkResumedDownload(verifiedPage);
    if (trayJourney) {
      report.checks.push('Close hid the installed app and left the managed server running. Quit from the native tray menu exited both. The download resumed from the identical verified page and completed all four pages after relaunch.');
      await setCloseToTray(desktopOrigin, false);
      await page.goto(`${desktopOrigin}${bookPath}`);
    } else report.checks.push('The installed app closed during a device download, reused the first verified page byte-for-byte, and published the complete four-page chapter on relaunch.');
  }
  const originalHashes = await savedPageHashes();
  assert.ok(originalHashes.length >= 4, 'The release should retain all four fixture pages before restart');
  await page.getByRole('link', { name: 'Resume', exact: true }).first().click();
  await goToReaderPage(page, 3);
  const pageThree = () => page.locator('[id^="reader-page-"]').getByRole('img', { name: 'Page 3', exact: true });
  await expect(pageThree()).toHaveCSS('opacity', '1');
  const readerPath = new URL(page.url()).pathname;
  const chapterId = Number(readerPath.split('/').at(-1));
  assert.ok(chapterId > 0);
  await waitFor('server saved page 3', async () => (await graphql(origin, 'query($id:Int!){chapter(id:$id){lastPageRead}}', { id: chapterId })).chapter.lastPageRead === 2);
  await delay(1500); // Exercise ordinary restart after the just-confirmed database write has settled.
  let updatedAppPid;
  let restoreControl;
  let finishedRestore;
  let updateDownloadPage;
  if (feed) {
    if (stagingWork === 'download') {
      await page.goto(catalogUrl);
      await page.getByRole('link', { name: 'Update Download', exact: true }).click({ timeout: 45000 });
      await holdSecondPageWrite();
      await page.getByRole('button', { name: /^Save .* for offline reading$/ }).click();
      updateDownloadPage = await verifiedDownloadPage();
    }
    assert.equal(await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('plugin:app|version')), '1.0.25');
    const before = createHash('sha256').update(await readFile(executable)).digest('hex');
    const initialPid = await backendPid();
    assert.ok(Number.isSafeInteger(initialPid) && initialPid > 0);
    const initialAppPid = app.pid;
    const unchanged = async () => {
      assert.equal(createHash('sha256').update(await readFile(executable)).digest('hex'), before);
      assert.ok(await isRunning(initialPid), 'The original managed server must remain running until installation begins');
    };
    if (stagingWork === 'restore') {
      finishedRestore = await verifyUpdateWaitsForRestore(desktopOrigin, unchanged);
    } else if (stagingWork === 'feed' || stagingWork === 'feed-control') {
      await exerciseStagedFeed(page, feed, { origin: desktopOrigin, readerPath, unchanged, control: stagingWork === 'feed-control' });
      if (stagingWork === 'feed-control') {
        report.checks.push('Control reproduced both update surfaces offering preview manifests. The unreachable feed was explained in Settings only, and the prior installer offer remained visible after the failed check.');
        await closeWindow();
        return;
      }
      report.checks.push('An unreachable feed produced a retryable failure in both surfaces while the reader still opened page 3. Signed preview manifests with either a version suffix or a numeric version and preview channel never offered installation.');
    } else if (stagingWork === 'control') {
      restoreControl = await startFixtureRestore(desktopOrigin);
      const update = page.getByRole('button', { name: 'Update', exact: true });
      await expect(update).toBeVisible({ timeout: 8000 });
      const active = (await restoreControl.status()).restoreStatus;
      assert.equal(active?.state, 'RESTORING_MANGA');
      assert.ok(active.mangaProgress < active.totalManga);
      report.restoreBeforeInstall = active;
      feed.serveSignedBytes();
      await update.click({ timeout: 5000 }).catch((error) => { if (!page.isClosed()) throw error; });
    } else if (updateDownloadPage) {
      const update = page.getByRole('button', { name: 'Update', exact: true });
      await expect(update).toBeVisible();
      await update.click();
      await expect(page.getByRole('alert').filter({ hasText: /unverified file|could not be verified/i })).toBeVisible({ timeout: 45000 });
      await unchanged();
      assert.deepEqual(await verifiedDownloadPage(), updateDownloadPage);
      feed.serveSignedBytes();
      await update.click({ timeout: 5000 }).catch((error) => { if (!page.isClosed()) throw error; });
    } else {
      await installStagedUpdate(page, feed, unchanged);
    }
    await waitFor('signed installer replaced the running release', async () => {
      return (await ps('(Get-Item -LiteralPath $env:YOMIKURA_EXE).VersionInfo.ProductVersion', { YOMIKURA_EXE: executable })).startsWith(feed.version);
    }, 180000);
    assert.equal(feed.payloadRequests(), restoreControl || finishedRestore || stagingWork === 'feed' ? 1 : 2);
    await browser.close().catch(() => {});
    await attach();
    assert.equal(await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('plugin:app|version')), feed.version);
    // Probe the original PID before accepting the new server. If it is left alive
    // it can hold the same database open while the new app tries to start.
    assert.ok(!await isRunning(initialPid), `The update left its previous managed Suwayomi process alive (PID ${initialPid}).`);
    const newPid = await ps(String.raw`$process=Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq $env:YOMIKURA_EXE -and $_.ProcessId -ne [int]$env:YOMIKURA_OLD_PID } | Select-Object -First 1; $process.ProcessId`, { YOMIKURA_EXE: executable, YOMIKURA_OLD_PID: String(initialAppPid) });
    updatedAppPid = Number(newPid);
    assert.ok(updatedAppPid > 0);
    if (restoreControl) {
      const { restore, pending, status, safetyCopy, savedBackup } = restoreControl;
      await page.goto(`${desktopOrigin}/settings/backup`);
      await expect(page.getByRole('region', { name: 'Restore recovery' })).toContainText('Suwayomi no longer has a result for this restore.', { timeout: 60000 });
      assert.deepEqual(await pending(), restore);
      assert.equal((await status()).restoreStatus, null);
      assert.ok(!(await readFile(path.join(serverData, 'suwayomi.log'), 'utf8')).includes(`restore(${restore.id}): finished with state SUCCESS`));
      assert.deepEqual(await readFile(safetyCopy), savedBackup);
      assert.deepEqual(await savedPageHashes(), originalHashes);
      report.checks.push('Control reproduced that the signed updater replaced the app, stopped the original Suwayomi process during a confirmed active restore, and reopened with the restore pending review. The safety backup and original downloaded page bytes survived.');
      await closeWindow(updatedAppPid);
      return;
    }
    if (finishedRestore) {
      await page.goto(`${desktopOrigin}/settings/backup`);
      await expect(page.getByRole('region', { name: 'Saved backups' }).getByText(/Safety copy/)).toBeVisible({ timeout: 60000 });
      assert.ok((await finishedRestore.pending())?.completedMarker);
      assert.deepEqual(await readFile(finishedRestore.safetyCopy), finishedRestore.savedBackup);
      assert.deepEqual(await savedPageHashes(), originalHashes);
      await page.goto(`${desktopOrigin}${readerPath}`);
      await expect(page.getByText('3 of 4 pages', { exact: true })).toBeVisible({ timeout: 60000 });
      await expect(pageThree()).toHaveCSS('opacity', '1');
      assert.equal((await graphql(await currentServer(), 'query($id:Int!){chapter(id:$id){lastPageRead}}', { id: chapterId })).chapter.lastPageRead, 2);
      report.checks.push('After Suwayomi finished restoring, the exact signed installer applied and relaunched. The completed restore record, safety copy, original reading position and all downloaded page hashes survived.');
      await closeWindow(updatedAppPid);
      return;
    }
    if (updateDownloadPage) {
      await checkResumedDownload(updateDownloadPage);
      report.checks.push('The signed update interrupted an active chapter download. The updated app reused the verified page byte-for-byte and published all four pages on relaunch.');
    }
    report.checks.push(stagingWork === 'feed'
      ? 'A healthy stable feed restored the update offer in both surfaces. The exact signed candidate installed and relaunched.'
      : 'The native updater rejected altered bytes and installed the signed candidate. The previous managed backend exited.');
  } else {
    await closeWindow();
    // Occupy the managed engine's original port with a test-owned listener.
    // The next installer launch must use its normal fallback and retain data.
    occupiedPort = createServer((socket) => socket.destroy());
    await new Promise((resolve, reject) => {
      occupiedPort.once('error', reject);
      occupiedPort.listen(Number(new URL(origin).port), '127.0.0.1', resolve);
    });
    await launch();
    await waitFor('local library answered on a different port', async () => {
      const selected = await currentServer();
      if (!selected || selected === origin) return false;
      return (await graphql(selected, '{ aboutServer { version } }')).aboutServer.version === aboutServer.version;
    });
  }
  await expect(page.getByRole('link', { name: 'First Reading', exact: true }).first()).toBeVisible({ timeout: 60000 });
  await page.goto(`${desktopOrigin}${bookPath}`);
  await page.getByText('My notes', { exact: false }).click();
  await expect(page.getByRole('textbox', { name: 'A note for First Reading', exact: true })).toHaveValue(note);
  await expect(page.getByRole('button', { name: /^Remove offline download of / })).toBeVisible();
  const expectedHashes = updateDownloadPage ? [...originalHashes, ...originalHashes].sort() : originalHashes;
  assert.deepEqual(await savedPageHashes(), expectedHashes, 'Restart must preserve the original offline page bytes');
  if (!feed) report.checks.push('The installed app retained its draft note and identical saved page bytes when an occupied port forced the managed library onto another address.');
  await page.goto(`${desktopOrigin}${readerPath}`);
  await expect(page.getByText('3 of 4 pages', { exact: true })).toBeVisible({ timeout: 60000 });
  await expect(pageThree()).toHaveCSS('opacity', '1');
  assert.equal((await graphql(await currentServer(), 'query($id:Int!){chapter(id:$id){lastPageRead}}', { id: chapterId })).chapter.lastPageRead, 2);
  report.checks.push('The installed app added the original-art book, read page 3, and resumed there after the app and managed server restarted.');
  await page.screenshot({ path: path.join(root, 'resume.png') });
  if (!bootstrap) {
    const shortcuts = page.getByRole('button', { name: 'Reader shortcuts', exact: true });
    await shortcuts.click();
    const help = page.getByRole('dialog', { name: 'Reader shortcuts', exact: true });
    await expect(help.getByText('Right arrow', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(help).toHaveCount(0);
    await expect(shortcuts).toBeFocused();
    await expect(pageThree()).toHaveCSS('opacity', '1');
    report.checks.push('The installed reader displayed its active shortcuts and Escape restored focus without leaving page 3.');
    await verifyReaderLayout(chapterId);
    await verifyProgressiveSearch(desktopOrigin);
    await page.goto(`${desktopOrigin}/retired/reading-page`);
    await expect(page.getByRole('heading', { name: 'Page not found', exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Open library', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible({ timeout: 60000 });
    report.checks.push('An obsolete deep link offered a working return to Library in the installed app.');
  }
  if (process.env.YOMIKURA_WINDOWS_RECOVERY === 'settings') {
    await verifyWindowsSettingsRecovery({ page: () => page, origin: desktopOrigin, closeWindow, launch, waitFor, savedPageHashes, originalHashes, report });
  }
  if (trayJourney) await verifyRestoreQuit(desktopOrigin, bookPath, chapterId, originalHashes);
  await closeWindow(updatedAppPid);
}

try {
  await verifyInstalledJourney();
  report.result = 'PASS';
} catch (error) {
  report.result = 'FAIL';
  report.failure = String(error.stack ?? error);
  if (page && !page.isClosed()) {
    await page.screenshot({ path: path.join(root, 'failed.png') }).catch(() => {});
    await writeFile(path.join(root, 'failed-view.txt'), await page.locator('body').innerText().catch(() => '')).catch(() => {});
    const offline = await downloadRecords().catch(() => null);
    if (offline) report.downloadState = {
      saved: offline.chapters.map(({ id, pageCount }) => ({ id, pageCount })),
      jobs: offline.jobs.map(({ chapterId, status, error, attempts, checkpoint }) => ({
        chapterId, status, error, attempts, verifiedPages: Object.keys(checkpoint?.pages ?? {}).length,
      })),
    };
  }
  await copyFile(path.join(serverData, 'suwayomi.log'), path.join(root, 'suwayomi.log')).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  if (app?.exitCode === null) app.kill();
  feed?.server.closeAllConnections();
  feed?.server.close();
  if (occupiedPort?.listening) await new Promise((resolve) => occupiedPort.close(resolve));
  console.log(JSON.stringify(report));
  await writeFile(path.join(root, 'result.json'), JSON.stringify(report, null, 2));
}
