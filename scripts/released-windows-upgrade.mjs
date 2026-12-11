import { goToReaderPage, openReaderPagePreviews } from "./fixtures/reader-controls.mjs";
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, expect } from '@playwright/test';

// Official installers share a Windows application identity. Never run this
// harness on a personal workstation, even if a caller supplies another path.
assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.RUNNER_OS, 'Windows');
assert.ok(process.env.RUNNER_TEMP && process.env.JAVA_HOME);
const from = process.env.FROM_RELEASE;
const candidate = process.env.YOMIKURA_CANDIDATE_INSTALLER;
const stableTarget = process.env.YOMIKURA_STABLE_UPDATE_TARGET;
const verifyStaleShell = process.env.YOMIKURA_WINDOWS_STALE_SHELL === '1';
const verifyRollback = process.env.YOMIKURA_WINDOWS_ROLLBACK === '1';
const qualifyReinstall = process.env.YOMIKURA_QUALIFICATION_REINSTALL === '1';
const expectedCandidateHash = process.env.YOMIKURA_EXPECTED_INSTALLER_SHA256;
if (qualifyReinstall) {
  assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
  assert.equal(process.env.GITHUB_EVENT_NAME, 'workflow_dispatch');
  assert.equal(process.env.GITHUB_WORKFLOW, 'Windows lifecycle qualification');
  assert.ok(candidate && !verifyRollback && /^[a-f0-9]{64}$/.test(expectedCandidateHash ?? ''));
}
if (stableTarget) {
  assert.ok(!candidate, 'Use the stable feed or a manual candidate installer in separate runs');
  assert.equal(from, 'v1.0.25');
  const version = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(stableTarget);
  assert.ok(version, 'Provide a stable release tag such as v1.0.27');
  const [major, minor, patch] = version.slice(1).map(Number);
  assert.ok(major > 1 || major === 1 && (minor > 0 || patch > 25), 'The stable target must be newer than v1.0.25');
} else {
  assert.ok(candidate ? from === 'v1.0.25' && path.isAbsolute(candidate) : ['v1.0.24', 'v1.0.25-beta.5'].includes(from));
}
assert.ok(!(verifyStaleShell || verifyRollback) || candidate, 'The Windows upgrade journey requires a candidate installer');
assert.ok(!verifyStaleShell || !verifyRollback, 'Run stale shell and rollback on separate profiles');
const target = candidate ? process.env.YOMIKURA_TESTED_COMMIT || process.env.GITHUB_SHA : stableTarget || 'v1.0.25', run = promisify(execFile);
const testNotes = from !== 'v1.0.24';
const root = path.resolve('.cache/released-upgrade', from); await mkdir(root, { recursive: true });
const report = { from, target, verificationCommit: process.env.GITHUB_SHA, checks: [], failures: [], boundaries: ['fresh GitHub Windows runner', candidate ? 'manual in-place installation of the candidate artifact' : 'official unmodified installers and real updater', 'synthetic Local source and original artwork', 'no third-party tracker authentication', 'WebView automation, not physical input'] };
const backend = 'http://127.0.0.1:4596';
let browser, page, backendProcess, appProcess;
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
async function ps(script, env = {}) {
  const result = await run('pwsh', ['-NoProfile', '-NonInteractive', '-Command', script], { env: { ...process.env, ...env }, windowsHide: true, timeout: 90000, maxBuffer: 1024 * 1024 });
  return result.stdout.trim();
}
async function github(route) {
  const response = await fetch('https://api.github.com/repos/Yumekaz/Yomikura/' + route, { headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${process.env.GITHUB_TOKEN}` } });
  assert.equal(response.status, 200); return response.json();
}
async function graphql(query, variables = {}) {
  const response = await fetch(backend + '/api/graphql', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(5000) });
  const result = await response.json(); assert.ok(response.ok && result.data && !result.errors, JSON.stringify(result.errors)); return result.data;
}
async function until(work, milliseconds = 120000) {
  const deadline = Date.now() + milliseconds; let last;
  while (Date.now() < deadline) { try { const result = await work(); if (result) return result; } catch (error) { last = error; } await delay(500); }
  throw last || new Error('Timed out waiting for installed app');
}
async function attach() {
  browser = await until(() => chromium.connectOverCDP('http://127.0.0.1:9237', { timeout: 3000 }));
  page = await until(() => browser.contexts().flatMap((context) => context.pages()).find((candidate) => /^https?:\/\/tauri\.localhost/.test(candidate.url())));
  await page.waitForLoadState('domcontentloaded'); return page;
}
async function install(filename, legacyUninstaller = '') {
  return ps(String.raw`
    $ErrorActionPreference = 'Stop'
    $recordPath = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Yomikura'
    $lock = $null
    if ($env:UPGRADE_LEGACY_UNINSTALLER) {
      $legacyEntry = Get-ItemProperty -LiteralPath $recordPath
      if ($legacyEntry.UninstallString -ne ('"' + $env:UPGRADE_LEGACY_UNINSTALLER + '"')) {
        throw 'Cannot prove the legacy removal entry for the upgrade fixture.'
      }
      $lock = [IO.File]::Open($env:UPGRADE_LEGACY_UNINSTALLER, 'Open', 'Read', 'None')
    }
    try {
      $p = Start-Process -FilePath $env:UPGRADE_INSTALLER -ArgumentList '/S' -WindowStyle Hidden -Wait -PassThru
      if ($p.ExitCode -ne 0) { throw "Install failed (exit $($p.ExitCode))" }
      $e = Get-ItemProperty -LiteralPath $recordPath
      if ($e.DisplayName -ne 'Yomikura' -or !$e.UninstallString) { throw 'No installation record' }
      $installedExe = ($e.DisplayIcon -replace ',\d+$', '').Trim([char]34)
      if ($lock) {
        $expected = Join-Path (Split-Path -Parent $installedExe) 'yomikura-uninstall.exe'
        . (Join-Path (Get-Location) 'scripts/qualification-uninstall-command.ps1')
        $command = Resolve-QualificationUninstall $e.UninstallString (Split-Path -Parent $installedExe)
        if ($command.worker -ne $expected -or !(Test-Path -LiteralPath $expected -PathType Leaf)) {
          throw 'The verified replacement uninstaller was not registered.'
        }
      }
      $installedExe
    } finally {
      if ($lock) { $lock.Dispose() }
    }
`, { UPGRADE_INSTALLER: filename, UPGRADE_LEGACY_UNINSTALLER: legacyUninstaller });
}
async function openNotes(page) {
  // The public v1.0.25 client uses an expander. The candidate opens a dialog.
  const dialogButton = page.getByRole('button', { name: 'Notes', exact: true });
  if (await dialogButton.isVisible()) await dialogButton.click();
  else await page.locator('summary').filter({ hasText: 'My notes' }).click();
}
async function closeApp() {
  await browser.close().catch(() => {});
  await ps(String.raw`$process = Get-Process -Id $env:UPGRADE_PID; if (!$process.CloseMainWindow()) { throw 'Could not close the installed Yomikura window' }; if (!$process.WaitForExit(15000)) { throw 'The installed app did not exit' }`, { UPGRADE_PID: String(appProcess.pid) });
}
async function records(names = ['yomikura-offline', 'yomikura-book-notes']) {
  return page.evaluate(async (databaseNames) => {
    const result = {};
    for (const name of databaseNames) {
      if (!(await indexedDB.databases()).some((db) => db.name === name)) { result[name] = {}; continue; }
      const db = await new Promise((resolve, reject) => { const request = indexedDB.open(name); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
      result[name] = {};
      for (const store of db.objectStoreNames) result[name][store] = await new Promise((resolve, reject) => { const request = db.transaction(store).objectStore(store).getAll(); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
      db.close();
    }
    return result;
  }, names);
}
async function progressVersion() {
  return page.evaluate(async () => (await indexedDB.databases()).find((db) => db.name === 'yomikura-progress')?.version);
}
async function pendingPage(chapterId) {
  const stored = (await records(['yomikura-progress']))['yomikura-progress'].heads;
  return stored?.find((head) => head.chapter.chapterId === chapterId && head.sequence > head.acknowledgedSequence);
}
const staleMarker = 'yomikura-stale-shell-fixture';
const legacyCache = 'yomikura-v1';
const unrelatedCache = 'upgrade-check-unrelated';
async function prepareStaleShell() {
  const probe = await page.evaluate(async () => {
    const reply = await fetch('/sw.js', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    const buildId = (await reply.text()).match(/const BUILD_ID = "([a-f0-9]+)"/)?.[1];
    const result = { origin: location.origin, secure: isSecureContext, status: reply.status, buildId, registrationError: null };
    try {
      await Promise.race([
        navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Worker script did not register in time')), 8000)),
      ]);
    } catch (error) {
      result.registrationError = String(error);
    }
    return result;
  });
  report.staleShell = probe;
  assert.equal(probe.status, 200);
  assert.ok(probe.buildId, 'The old executable must contain a built service worker');
  assert.equal(probe.registrationError, null, 'The old bundled worker must register');
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated', undefined, { timeout: 12000 });
  probe.cachedShell = `yomikura-shell-${probe.buildId}`;
  await page.evaluate(async ({ shell, legacy, unrelated, marker }) => {
    const markup = `<!doctype html><html lang="en"><head><meta name="${marker}"><script>sessionStorage.setItem(${JSON.stringify(marker)}, "ran");</script></head><body>Previous installed shell fixture</body></html>`;
    for (const key of [shell, legacy, unrelated]) {
      const cache = await caches.open(key);
      await cache.put('/index.html', new Response(markup, { headers: { 'content-type': 'text/html; charset=utf-8' } }));
    }
  }, { shell: probe.cachedShell, legacy: legacyCache, unrelated: unrelatedCache, marker: staleMarker });
  const response = await page.goto('http://tauri.localhost/library');
  probe.controlledOldNavigation = response?.fromServiceWorker() === true && await page.locator(`meta[name="${staleMarker}"]`).count() === 1;
  assert.ok(probe.controlledOldNavigation, 'The worker must serve the seeded older shell during the control navigation');
  assert.equal(await page.evaluate((marker) => sessionStorage.getItem(marker), staleMarker), 'ran');
  await page.evaluate((marker) => sessionStorage.removeItem(marker), staleMarker);
  console.log('Old WebView shell fixture', JSON.stringify(probe));
}
async function checkFirstLaunch() {
  const probe = report.staleShell;
  probe.initialDocument = await page.evaluate((marker) => ({
    route: location.pathname,
    stale: Boolean(document.querySelector(`meta[name="${marker}"]`)),
    controller: navigator.serviceWorker?.controller?.scriptURL ?? null,
    module: document.querySelector('script[type="module"][src]')?.getAttribute('src') ?? null,
  }), staleMarker).catch((error) => ({ transition: String(error) }));
  console.log('First candidate document', JSON.stringify(probe.initialDocument));
  await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible({ timeout: 30000 });
  await expect(page.getByRole('link', { name: 'Upgrade Story', exact: true }).first()).toBeVisible();
  await expect(page.locator(`meta[name="${staleMarker}"]`)).toHaveCount(0);
  const state = () => page.evaluate(async ({ shell, legacy, unrelated, marker }) => {
    const keys = await caches.keys();
    return {
      legacyShells: keys.filter((key) => key === shell || key === legacy),
      unrelated: keys.includes(unrelated) ? await (await (await caches.open(unrelated)).match('/index.html'))?.text() : null,
      registrations: (await navigator.serviceWorker.getRegistrations()).map((entry) => entry.scope),
      controller: navigator.serviceWorker.controller?.scriptURL ?? null,
      oldScriptRan: sessionStorage.getItem(marker) === 'ran',
    };
  }, { shell: probe.cachedShell, legacy: legacyCache, unrelated: unrelatedCache, marker: staleMarker });
  await expect.poll(state).toEqual({ legacyShells: [], unrelated: expect.stringContaining(staleMarker), registrations: [], controller: null, oldScriptRan: false });
  probe.launch = await state();
  report.checks.push('First launch reached the existing library and removed the seeded shell caches while retaining the unrelated cache');
}
try {
  const old = await github('releases/tags/' + from), current = candidate ? undefined : await github('releases/latest');
  assert.equal(old.draft, false);
  let targetInstaller;
  if (current) {
    assert.equal(current.tag_name, target, 'GitHub latest must point at the expected stable release');
    assert.equal(current.prerelease, false);
    assert.equal(current.draft, false);
    const response = await fetch('https://github.com/Yumekaz/Yomikura/releases/latest/download/latest.json', { signal: AbortSignal.timeout(15000) });
    assert.equal(response.status, 200);
    const feed = await response.json();
    assert.equal(feed.version.replace(/^v/, ''), target.slice(1), 'The public feed must offer the expected stable version');
    const windows = feed.platforms?.['windows-x86_64'];
    assert.ok(windows?.signature?.trim(), 'The public feed must offer a signed Windows payload');
    targetInstaller = current.assets.find(asset => asset.name.endsWith('_x64-setup.exe'));
    assert.ok(targetInstaller);
    assert.equal(windows.url, targetInstaller.browser_download_url, 'The feed must point at the published Windows installer');
    assert.match(targetInstaller.digest, /^sha256:[a-f0-9]{64}$/);
  }
  const installer = old.assets.find((asset) => asset.name.endsWith('_x64-setup.exe')); assert.ok(installer);
  assert.match(installer.digest, /^sha256:[a-f0-9]{64}$/);
  assert.ok(installer.browser_download_url.startsWith(`https://github.com/Yumekaz/Yomikura/releases/download/${from}/`));
  const response = await fetch(installer.browser_download_url); assert.equal(response.status, 200);
  const bytes = Buffer.from(await response.arrayBuffer()); assert.equal(hash(bytes), installer.digest.slice(7));
  const installerPath = path.join(root, 'old-setup.exe'); await writeFile(installerPath, bytes);
  const targetArtifact = candidate ? { commit: target, sha256: hash(await readFile(candidate)) } : { tag: target, sha256: targetInstaller.digest.slice(7) };
  report.installer = { fromSha256: installer.digest.slice(7), target: targetArtifact };
  if (candidate && expectedCandidateHash) {
    assert.match(expectedCandidateHash, /^[a-f0-9]{64}$/);
    assert.equal(targetArtifact.sha256, expectedCandidateHash, 'Candidate bytes do not match the requested installer.');
  }
  await writeFile(path.join(root, 'releases.json'), JSON.stringify({ old: { tag: from, digest: installer.digest, bytes: bytes.length }, target: targetArtifact }, null, 2));
  const jarPath = path.join(process.env.RUNNER_TEMP, 'yomikura-reliability-deps/Suwayomi-Server-v2.3.2243.jar'); await mkdir(path.dirname(jarPath), { recursive: true });
  const jarDigest = '821141b32e170d4a02d3cbdfed577ed8f07bd22383ff5f4132ebb5ae40e98dd5';
  let jar = await readFile(jarPath).catch(() => null);
  if (!jar || hash(jar) !== jarDigest) { const response = await fetch('https://github.com/Suwayomi/Suwayomi-Server/releases/download/v2.3.2243/Suwayomi-Server-v2.3.2243.jar'); assert.ok(response.ok); jar = Buffer.from(await response.arrayBuffer()); assert.equal(hash(jar), jarDigest); await writeFile(jarPath, jar); }
  const library = path.join(root, 'library');
  for (const name of ['Chapter 1', 'Chapter 2']) {
    const folder = path.join(library, 'local/Upgrade Story', name); await mkdir(folder, { recursive: true });
    for (let i = 1; i <= (verifyRollback ? 4 : 3); i++) await copyFile(path.resolve(`public/demo/${i % 2 ? 'moonlit-courier-page' : 'paper-garden-page'}.webp`), path.join(folder, `00${i}.webp`));
  }
  const backendLog = createWriteStream(path.join(root, 'backend.log'));
  backendProcess = spawn(path.join(process.env.JAVA_HOME, 'bin/java.exe'), ['-Xmx512m', '-XX:ActiveProcessorCount=2', `-Dsuwayomi.tachidesk.config.server.rootDir=${library}`, '-Dsuwayomi.tachidesk.config.server.port=4596', '-Dsuwayomi.tachidesk.config.server.ip=127.0.0.1', '-Dsuwayomi.tachidesk.config.server.initialOpenInBrowserEnabled=false', '-Dsuwayomi.tachidesk.config.server.webUIEnabled=false', '-Dsuwayomi.tachidesk.config.server.kcefEnabled=false', '-jar', jarPath], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  backendProcess.stdout.pipe(backendLog); backendProcess.stderr.pipe(backendLog);
  await until(async () => (await graphql('{ __typename }')).__typename);
  const catalog = await graphql('mutation { fetchSourceManga(input:{source:"0",type:POPULAR,page:1}) { mangas { id title } } }');
  const book = catalog.fetchSourceManga.mangas.find((book) => book.title === 'Upgrade Story'); assert.ok(book);
  const details = await graphql('mutation($id:Int!){fetchMangaAndChapters(input:{id:$id,fetchManga:true,fetchChapters:true}){chapters{id name sourceOrder}}}', { id: book.id });
  const chapter = details.fetchMangaAndChapters.chapters.find((chapter) => /1/.test(chapter.name)); assert.ok(chapter);
  await graphql('mutation($id:Int!){updateManga(input:{id:$id,patch:{inLibrary:true}}){manga{id}}}', { id: book.id });
  await graphql('mutation($id:Int!){updateChapter(input:{id:$id,patch:{isRead:false,lastPageRead:1,isBookmarked:true}}){chapter{id}}}', { id: chapter.id });
  const configDirectory = path.join(process.env.APPDATA, 'app.yomikura'); await mkdir(configDirectory, { recursive: true });
  assert.equal(await readFile(path.join(configDirectory, 'yomikura-settings.json')).then(() => true, () => false), false, 'CI profile must start empty');
  await writeFile(path.join(configDirectory, 'yomikura-settings.json'), JSON.stringify({ version: 0, state: { serverBaseUrl: backend, serverDataPath: '', mockMode: false, connectionStatus: 'connected', profiles: [{ id: 'upgrade-test', name: 'Upgrade test library', url: backend }], activeProfileId: 'upgrade-test', themeMode: 'light', readerMode: 'LTR', reducedMotion: true, backupIntervalHours: 0, autoDeleteReadChapters: false, autoDownloadCount: 0 } }));
  const installed = await install(installerPath);
  assert.ok(path.isAbsolute(installed));
  const olderExecutable = candidate && hash(await readFile(installed));
  const appLog = createWriteStream(path.join(root, 'app.log'));
  await writeFile(path.join(root, 'installed.json'), JSON.stringify({ path: installed, productVersion: await ps('(Get-Item -LiteralPath $env:UPGRADE_APP).VersionInfo.ProductVersion', { UPGRADE_APP: installed }) }));
  appProcess = spawn(installed, [], { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9237 --remote-debugging-address=127.0.0.1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  appProcess.stdout.pipe(appLog); appProcess.stderr.pipe(appLog);
  await attach();
  await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible({ timeout: 60000 });
  const chapterProgress = () => graphql('query($id:Int!){chapter(id:$id){isRead lastPageRead isBookmarked}}', { id: chapter.id });
  if (verifyStaleShell || verifyRollback) {
    // Save from the old reader itself. A server-side update alone does not
    // establish the position recorded by the old device for offline use.
    await page.goto(`http://tauri.localhost/reader/${chapter.id}`);
    await goToReaderPage(page, 1);
    await until(async () => (await chapterProgress()).chapter.lastPageRead === 0);
    const pageTwo = page.getByRole('button', { name: 'Go to page 2', exact: true });
    await goToReaderPage(page, 2);
    await expect(pageTwo).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('[id^="reader-page-"]').getByRole('img', { name: 'Page 2', exact: true })).toHaveCSS('opacity', '1');
    await until(async () => (await chapterProgress()).chapter.lastPageRead === 1);
  }
  await page.goto(`http://tauri.localhost/manga/${book.id}`);
  await expect(page.getByRole('heading', { name: 'Upgrade Story', exact: true })).toBeVisible({ timeout: 30000 });
  const download = page.getByRole('button', { name: `Download ${chapter.name} for offline reading`, exact: true });
  if (await download.count()) await download.click();
  else await page.getByRole('button', { name: new RegExp(`^(Download|Save).*${chapter.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }).first().click();
  await until(async () => (await records())['yomikura-offline'].chapters?.some((item) => item.id === chapter.id), 120000);
  const before = await records(); await writeFile(path.join(root, 'before.json'), JSON.stringify(before, null, 2));
  // Loading a previously uninitialized Local chapter can set its page count.
  // For the other journeys establish the server baseline after initialization.
  if (!verifyStaleShell && !verifyRollback) await graphql('mutation($id:Int!){updateChapter(input:{id:$id,patch:{isRead:false,lastPageRead:1,isBookmarked:true}}){chapter{id}}}', { id: chapter.id });
  else {
    report.oldOfflinePageIndex = before['yomikura-offline'].chapters.find((item) => item.id === chapter.id).lastPageRead;
    assert.equal(report.oldOfflinePageIndex, 1, 'The earlier app must save page 2 in the device copy before upgrade');
  }
  const progressBefore = await chapterProgress();
  assert.deepEqual(progressBefore.chapter, { isRead: false, lastPageRead: 1, isBookmarked: true });
  await writeFile(path.join(root, 'progress-before.json'), JSON.stringify(progressBefore));
  if (testNotes) {
    await openNotes(page);
    await page.getByLabel('A note for Upgrade Story', { exact: true }).fill('Keep this unsynced upgrade-test note.');
    await expect(page.getByText('Saved on this device. Sync to keep it with your library.', { exact: true })).toBeVisible();
  }
  const cachedDigests = () => page.evaluate(async () => {
    const cache = await caches.open('yomikura-page-cache'), result = [];
    for (const request of await cache.keys()) {
      const response = await cache.match(request), bytes = await response.arrayBuffer();
      const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((value) => value.toString(16).padStart(2, '0')).join('');
      result.push([request.url, bytes.byteLength, digest]);
    }
    return result.sort((a, b) => a[0].localeCompare(b[0]));
  });
  const savedBytes = await cachedDigests(); assert.ok(savedBytes.length >= 3, 'A saved record without page bytes is not a successful download');
  await writeFile(path.join(root, 'download-verified.json'), JSON.stringify({ count: savedBytes.length, pages: savedBytes }, null, 2));
  const settingsBefore = await page.evaluate(() => JSON.parse(localStorage.getItem('yomikura-settings') || 'null'));
  if (verifyRollback) {
    report.rollback = { previousProgressSchema: await progressVersion() };
    assert.equal(report.rollback.previousProgressSchema, 1);
  }
  const fixtureFiles = qualifyReinstall ? {
    importedImage: path.join(library, 'local/Upgrade Story/Chapter 1/001.webp'),
    legacyUninstaller: path.join(path.dirname(installed), 'uninstall.exe'),
    portableLibrary: path.join(path.dirname(installed), 'YomikuraPortable/protected.txt'),
    backup: path.join(process.env.LOCALAPPDATA, 'app.yomikura/library-backups/protected.txt'),
  } : {};
  const snapshot = async (files = fixtureFiles) => Object.fromEntries(await Promise.all(
    Object.entries(files).map(async ([label, file]) => {
      const bytes = await readFile(file).catch((error) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      return [label, bytes === null ? null : hash(bytes)];
    }),
  ));
  for (const name of qualifyReinstall ? ['portableLibrary', 'backup'] : []) {
    await mkdir(path.dirname(fixtureFiles[name]), { recursive: true });
    await writeFile(fixtureFiles[name], 'Qualification sentinel for ' + name, { flag: 'wx' });
  }
  const beforeUpgrade = qualifyReinstall ? await snapshot() : null;
  if (beforeUpgrade) assert.ok(Object.values(beforeUpgrade).every(Boolean), 'A protected upgrade fixture is missing.');
  report.checks.push('Official old installer digest verified, real Local library loaded and chapter saved through UI');
  await page.screenshot({ path: path.join(root, 'before-upgrade.png') });
  if (candidate) {
    if (verifyStaleShell) await prepareStaleShell();
    await closeApp();
    const legacyUninstaller = path.join(path.dirname(installed), 'uninstall.exe');
    const legacyBefore = hash(await readFile(legacyUninstaller));
    assert.equal(await install(candidate, legacyUninstaller), installed, 'The candidate must replace the app in the same install directory');
    const legacyAfter = hash(await readFile(legacyUninstaller));
    assert.equal(legacyAfter, legacyBefore, 'The legacy uninstaller was changed');
    report.legacyUninstaller = { exclusiveLockHeldDuringUpgrade: true, beforeSha256: legacyBefore, afterSha256: legacyAfter };
    if (beforeUpgrade) {
      const afterUpgrade = await snapshot();
      report.protectedUpgrade = { before: beforeUpgrade, after: afterUpgrade };
      assert.deepEqual(afterUpgrade, beforeUpgrade, 'Protected library files changed during the upgrade.');
    }
    report.checks.push('Upgrade succeeded with the legacy uninstaller held unavailable and Windows registered the replacement');
    const afterHash = hash(await readFile(installed));
    assert.notEqual(afterHash, olderExecutable, 'The candidate executable must replace the released executable');
    await writeFile(path.join(root, 'target-file-verified.json'), JSON.stringify({ beforeHash: olderExecutable, afterHash }));
    appProcess = spawn(installed, [], { windowsHide: true, stdio: 'ignore' });
  } else {
    // The original release probe continues to drive the public updater.
    await page.evaluate(() => window.dispatchEvent(new Event('yomikura-check-updates')));
    const notice = page.getByRole('status').filter({ hasText: new RegExp(target.replaceAll('.', '\\.') + '\\b.*available', 'i') });
    await expect(notice).toBeVisible({ timeout: 60000 });
    await notice.getByRole('button', { name: 'Update', exact: true }).click();
    await writeFile(path.join(root, 'update-started.json'), JSON.stringify({ time: new Date().toISOString(), from, target }));
    await until(async () => {
      const failure = page.isClosed() ? '' : await page.getByRole('alert').allTextContents().catch(() => []);
      if (String(failure).includes('Update failed')) throw new Error(String(failure));
      const output = await ps('(Get-Item -LiteralPath $env:UPGRADE_APP).VersionInfo.ProductVersion', { UPGRADE_APP: installed });
      const installedVersion = target.slice(1);
      return output === installedVersion || output === installedVersion + '.0';
    }, 300000);
    await writeFile(path.join(root, 'target-file-verified.json'), JSON.stringify({ productVersion: target }));
    await browser?.close().catch(() => {});
  }
  await attach();
  if (verifyStaleShell) await checkFirstLaunch();
  await page.goto('http://tauri.localhost/library');
  if (candidate) {
    await page.goto('http://tauri.localhost/settings/backup');
    await expect(page.getByRole('button', { name: 'Export device recovery' })).toBeVisible();
    await page.goto('http://tauri.localhost/library');
  } else assert.equal(await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('plugin:app|version')), target.slice(1), 'The running process must be the new version, not merely its on-disk file');
  await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible({ timeout: 60000 });
  await expect(page.getByRole('link', { name: 'Upgrade Story', exact: true }).first()).toBeVisible();
  const after = await records(); await writeFile(path.join(root, 'after.json'), JSON.stringify(after, null, 2));
  assert.ok(after['yomikura-offline'].chapters?.some((item) => item.id === chapter.id), 'Saved chapter record was lost during upgrade');
  assert.deepEqual(await cachedDigests(), savedBytes, 'Saved page bytes changed or disappeared during upgrade');
  const settingsAfter = await page.evaluate(() => JSON.parse(localStorage.getItem('yomikura-settings') || 'null'));
  assert.equal(settingsAfter.state.serverBaseUrl, backend); assert.equal(settingsAfter.state.themeMode, settingsBefore?.state.themeMode || 'light');
  const progress = await chapterProgress();
  assert.deepEqual(progress.chapter, { isRead: false, lastPageRead: 1, isBookmarked: true });
  report.checks.push(`${candidate ? 'Candidate installed in place and launched' : 'Real updater installed target release and relaunched'}; library membership, partial progress, bookmark, saved record, server profile and theme survived`);
  if (testNotes) {
    await page.goto(`http://tauri.localhost/manga/${book.id}`);
    await openNotes(page);
    await expect(page.getByLabel('A note for Upgrade Story', { exact: true })).toHaveValue('Keep this unsynced upgrade-test note.');
    report.checks.push('The unsynced note saved through the earlier installed UI survived the upgrade');
  }
  report.checks.push('Every saved page retained its original SHA-256 and byte length');
  await page.screenshot({ path: path.join(root, 'after-upgrade.png') });
  if (qualifyReinstall) {
    await closeApp();
    fixtureFiles.nativeSettings = path.join(configDirectory, 'yomikura-settings.json');
    const beforeUninstall = await snapshot();
    assert.ok(Object.values(beforeUninstall).every(Boolean), 'A protected uninstall fixture is missing.');
    report.reinstall = { beforeUninstall, status: 'FAIL' };
    const uninstallerSha256 = await ps(String.raw`
      $ErrorActionPreference = 'Stop'
      $key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Yomikura'
      $root = Split-Path -Parent $env:UPGRADE_QUALIFICATION_APP
      $uninstaller = Join-Path $root 'yomikura-uninstall.exe'
      $entry = Get-ItemProperty -LiteralPath $key
      . (Join-Path (Get-Location) 'scripts/qualification-uninstall-command.ps1')
      $command = Resolve-QualificationUninstall $entry.UninstallString $root
      if ($command.worker -ne $uninstaller -or $entry.InstallLocation -ne ('"' + $root + '"')) {
        throw 'Replacement uninstaller registration did not match the fixture.'
      }
      $digest = (Get-FileHash -Algorithm SHA256 -LiteralPath $uninstaller).Hash.ToLowerInvariant()
      $process = Start-Process -FilePath $command.executable -ArgumentList ($command.prefix + '/S') -Wait -PassThru
      if ($process.ExitCode) { throw "Registered uninstall failed with exit code $($process.ExitCode)." }
      try { $remaining = Get-ItemProperty -LiteralPath $key }
      catch [System.Management.Automation.ItemNotFoundException] { $remaining = $null }
      foreach ($field in 'DisplayName','DisplayIcon','InstallLocation','UninstallString') {
        if ($remaining -and $remaining.PSObject.Properties[$field]) { throw "Uninstall left behind $field." }
      }
      if ((Test-Path -LiteralPath $env:UPGRADE_QUALIFICATION_APP) -or (Test-Path -LiteralPath $uninstaller)) {
        throw 'Registered uninstall reported success with binaries still present.'
      }
      $digest
`, { UPGRADE_QUALIFICATION_APP: installed });
    assert.match(uninstallerSha256, /^[a-f0-9]{64}$/);
    const afterUninstall = await snapshot();
    report.reinstall = { uninstallerSha256, beforeUninstall, afterUninstall, status: 'FAIL' };
    assert.deepEqual(afterUninstall, beforeUninstall);
    assert.equal(await install(candidate), installed);
    report.reinstall.afterReinstall = await snapshot();
    assert.deepEqual(report.reinstall.afterReinstall, beforeUninstall);
    appProcess = spawn(installed, [], { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9237 --remote-debugging-address=127.0.0.1' }, stdio: 'ignore' });
    await attach();
    await page.goto('http://tauri.localhost/library');
    await expect(page.getByRole('link', { name: 'Upgrade Story', exact: true }).first()).toBeVisible();
    assert.deepEqual(await cachedDigests(), savedBytes);
    assert.deepEqual(await chapterProgress(), progress);
    await page.goto('http://tauri.localhost/manga/' + book.id);
    await openNotes(page);
    await expect(page.getByLabel('A note for Upgrade Story', { exact: true })).toHaveValue('Keep this unsynced upgrade-test note.');
    report.reinstall.status = 'PASS';
    report.checks.push('Registered command removal and same-folder reinstall preserved the profile, library, note, page hashes and protected sentinels.');
  }
  if (verifyRollback) {
    const reader = `http://tauri.localhost/reader/${chapter.id}`;
    const bookAddress = `http://tauri.localhost/manga/${book.id}`;
    const newerNote = 'This draft was written after the Windows upgrade.';
    const noteField = () => page.getByLabel('A note for Upgrade Story', { exact: true });
    await noteField().fill(newerNote);
    await until(async () => JSON.stringify((await records(['yomikura-book-notes']))['yomikura-book-notes']).includes(newerNote));
    const candidateExecutable = hash(await readFile(installed));

    backendProcess.kill();
    await until(async () => !await fetch(backend + '/api/graphql', { signal: AbortSignal.timeout(1000) }).then(() => true, () => false));
    await page.goto(reader);
    const thirdPage = () => page.getByRole('button', { name: 'Go to page 3', exact: true });
    const thirdImage = () => page.locator('[id^="reader-page-"]').getByRole('img', { name: 'Page 3', exact: true });
    await goToReaderPage(page, 3, { timeout: 30000 });
    await expect(thirdImage()).toHaveAttribute('src', /^blob:/);
    const savedProgress = await until(() => pendingPage(chapter.id));
    assert.equal(savedProgress.patch.lastPageRead, 2);
    assert.equal(savedProgress.patch.isRead, false);
    report.rollback.currentProgressSchema = await progressVersion();
    assert.equal(report.rollback.currentProgressSchema, 2);

    const reinstall = async (filename, expectedExecutable) => {
      await closeApp();
      assert.equal(await install(filename), installed);
      assert.equal(hash(await readFile(installed)), expectedExecutable);
      appProcess = spawn(installed, [], { windowsHide: true, stdio: 'ignore' });
      await attach();
    };
    await reinstall(installerPath, olderExecutable);
    await page.addInitScript(() => {
      const open = IDBFactory.prototype.open;
      window.rollbackProgressErrors = [];
      IDBFactory.prototype.open = function (name, version) {
        const request = open.call(this, name, version);
        if (name === 'yomikura-progress') request.addEventListener('error', () => {
          window.rollbackProgressErrors.push({ version, name: request.error?.name });
        });
        return request;
      };
    });
    await page.goto(reader);
    const rejected = await until(() => page.evaluate(() => window.rollbackProgressErrors.some((error) => error.version === 1 && error.name === 'VersionError')), 30000);
    assert.ok(rejected);
    report.rollback.olderReaderRejectedNewerProgress = true;
    assert.equal(await progressVersion(), 2, 'Downgrade must not replace the newer journal');
    assert.deepEqual(await pendingPage(chapter.id), savedProgress);
    assert.deepEqual(await cachedDigests(), savedBytes);
    report.checks.push('The official older Windows installer could replace the binary. Its reader requested progress schema 1 while schema 2 was present and IndexedDB refused that read. The newer pending progress and saved pages were still intact.');

    await reinstall(candidate, candidateExecutable);
    assert.deepEqual(await pendingPage(chapter.id), savedProgress);
    await page.goto(reader);
    await expect(thirdPage()).toHaveAttribute('aria-current', 'page', { timeout: 30000 });
    await expect(thirdImage()).toHaveAttribute('src', /^blob:/);
    await expect(thirdImage()).toHaveCSS('opacity', '1');
    await page.goto(bookAddress);
    await openNotes(page);
    await expect(noteField()).toHaveValue(newerNote);
    assert.deepEqual(await cachedDigests(), savedBytes);

    const reopenedLog = createWriteStream(path.join(root, 'rollback-reconnect.log'));
    backendProcess = spawn(backendProcess.spawnfile, backendProcess.spawnargs.slice(1), { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    backendProcess.stdout.pipe(reopenedLog); backendProcess.stderr.pipe(reopenedLog);
    await until(async () => (await graphql('{ __typename }')).__typename);
    await page.goto('http://tauri.localhost/library');
    await expect(page.getByRole('link', { name: 'Upgrade Story', exact: true }).first()).toBeVisible();
    await until(async () => (await chapterProgress()).chapter.lastPageRead === 2);
    assert.deepEqual((await chapterProgress()).chapter, { isRead: false, lastPageRead: 2, isBookmarked: true });
    report.checks.push('Reinstalling the exact newer app recovered the post-upgrade note, displayed the original saved page 3 offline, and synchronized its pending position to the same library after reconnecting.');
    report.boundaries.push('Externally started Suwayomi held at the same version while testing the Windows client downgrade');
  } else if (verifyStaleShell) {
    report.candidateOfflinePageIndex = after['yomikura-offline'].chapters.find((item) => item.id === chapter.id).lastPageRead;
    assert.equal(report.candidateOfflinePageIndex, report.oldOfflinePageIndex, 'The saved copy must retain its earlier page index');
    backendProcess.kill();
    await until(async () => !await fetch(backend + '/api/graphql', { signal: AbortSignal.timeout(1000) }).then(() => true, () => false));
    await page.goto(`http://tauri.localhost/reader/${chapter.id}`);
    await openReaderPagePreviews(page);
    await expect(page.getByRole('button', { name: 'Go to page 2', exact: true })).toHaveAttribute('aria-current', 'page', { timeout: 30000 });
    const image = page.locator('[id^="reader-page-"]').getByRole('img', { name: 'Page 2', exact: true });
    await expect(image).toHaveAttribute('src', /^blob:/);
    await expect(image).toHaveCSS('opacity', '1');
    report.checks.push('With Suwayomi stopped, the candidate opened the original saved chapter at page 2');
    report.boundaries.push('Focused first-launch check without the sustained reading loop');
  } else if (testNotes) {
    const started = Date.now(), samples = [];
    const chapters = details.fetchMangaAndChapters.chapters;
    let cycle = 0, decodedPageVisits = 0, chapterVisits = 0;
    while (candidate ? Date.now() - started < 10 * 60 * 1000 : cycle < 8) {
      for (const reading of chapters) {
        await page.goto(`http://tauri.localhost/reader/${reading.id}`);
        chapterVisits++;
        for (const number of [1, 2, 3]) {
          await goToReaderPage(page, number);
          await expect(page.locator('[id^="reader-page-"]').getByRole('img', { name: `Page ${number}`, exact: true })).toHaveCSS('opacity', '1', { timeout: 30000 });
          decodedPageVisits++;
          if (candidate) await delay(4000);
        }
      }
      samples.push({ cycle, elapsedMs: Date.now() - started, heapBytes: await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null) });
      cycle++;
    }
    report.readingStress = { durationMs: Date.now() - started, chapterVisits, decodedPageVisits, samples, interpretation: 'two original chapters repeated, with WebView heap observations' };
    await page.goto(`http://tauri.localhost/manga/${book.id}`);
    const second = chapters.find((item) => item.id !== chapter.id); assert.ok(second);
    const save = page.getByRole('button', { name: `Save ${second.name} for offline reading`, exact: true });
    if (candidate) {
      const retained = await cachedDigests();
      await page.evaluate((chapterOrder) => {
        const start = Cache.prototype.put;
        window.downloadInjection = { mode: 'pause', entered: false };
        Cache.prototype.put = async function (key, value) {
          const address = new URL(key instanceof Request ? key.url : key);
          if (address.pathname.includes(`/chapter/${chapterOrder}/page/`) && address.searchParams.has('__yomi_cache_attempt')) {
            const rehearsal = window.downloadInjection;
            rehearsal.entered = true;
            if (rehearsal.mode === 'pause') await new Promise((resolve) => { rehearsal.release = resolve; });
            if (rehearsal.mode === 'quota') throw new DOMException('Fixture cache is full', 'QuotaExceededError');
          }
          return start.call(this, key, value);
        };
        window.restoreDownloadStorage = () => { Cache.prototype.put = start; };
      }, second.sourceOrder);
      await save.click();
      await until(() => page.evaluate(() => window.downloadInjection.entered));
      await page.getByRole('button', { name: `Cancel download of ${second.name}`, exact: true }).click();
      await page.evaluate(() => window.downloadInjection.release());
      await expect(save).toBeVisible();
      await until(async () => JSON.stringify(await cachedDigests()) === JSON.stringify(retained));
      await page.evaluate(() => { window.downloadInjection.mode = 'quota'; });
      await save.click();
      const retry = page.getByRole('button', { name: `Retry download of ${second.name}`, exact: true });
      await expect(retry).toBeVisible();
      assert.ok(!(await records())['yomikura-offline'].chapters?.some((item) => item.id === second.id));
      await until(async () => JSON.stringify(await cachedDigests()) === JSON.stringify(retained));
      await page.evaluate(() => window.restoreDownloadStorage());
      await retry.click();
      report.checks.push('Cancelled an in-flight device save and simulated a full cache. The earlier download and its page checksums survived; the interrupted chapter could be retried.');
    } else await save.click();
    await until(async () => (await records())['yomikura-offline'].chapters?.some((item) => item.id === second.id));
    backendProcess.kill(); await until(async () => !await fetch(backend + '/api/graphql', { signal: AbortSignal.timeout(1000) }).then(() => true, () => false));
    await page.goto(`http://tauri.localhost/reader/${second.id}`);
    await goToReaderPage(page, 2);
    const offlineImage = page.locator('[id^="reader-page-"]').getByRole('img', { name: 'Page 2', exact: true });
    await expect(offlineImage).toHaveAttribute('src', /^blob:/); await expect(offlineImage).toHaveCSS('opacity', '1');
    await until(() => page.evaluate(async (chapterId) => {
      const db = await new Promise((resolve, reject) => { const request = indexedDB.open('yomikura-progress'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
      try { return await new Promise((resolve, reject) => { const request = db.transaction('heads').objectStore('heads').getAll(); request.onsuccess = () => resolve(request.result.some((head) => head.chapter.chapterId === chapterId && head.patch.lastPageRead === 1 && head.sequence > head.acknowledgedSequence)); request.onerror = () => reject(request.error); }); }
      finally { db.close(); }
    }, second.id));
    await page.screenshot({ path: path.join(root, 'saved-reading-server-unavailable.png') });
    const oldWebView = (await (await fetch('http://127.0.0.1:9237/json/version')).json()).webSocketDebuggerUrl;
    await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('plugin:process|restart')).catch(() => {});
    await browser?.close().catch(() => {});
    await until(async () => { const version = await (await fetch('http://127.0.0.1:9237/json/version', { signal: AbortSignal.timeout(1000) })).json(); return version.webSocketDebuggerUrl !== oldWebView; });
    await attach();
    await page.goto(`http://tauri.localhost/reader/${second.id}`);
    await expect(page.locator('[id^="reader-page-"]').getByRole('img', { name: 'Page 2', exact: true })).toHaveAttribute('src', /^blob:/, { timeout: 30000 });
    const reconnectLog = createWriteStream(path.join(root, 'backend-reconnect.log'));
    backendProcess = spawn(backendProcess.spawnfile, backendProcess.spawnargs.slice(1), { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    backendProcess.stdout.pipe(reconnectLog); backendProcess.stderr.pipe(reconnectLog);
    await until(async () => (await graphql('{ __typename }')).__typename);
    await page.goto('http://tauri.localhost/library');
    await until(async () => {
      const result = await graphql('query($id:Int!){chapter(id:$id){isRead lastPageRead}}', { id: second.id });
      return result.chapter.isRead && result.chapter.lastPageRead === 1;
    });
    report.checks.push(`${decodedPageVisits} decoded page visits across ${chapterVisits} chapter visits, saved-page reading and a fresh app restart during server unavailability, then replay to the real reconnected server with completion retained`);
  }
  report.result = 'PASS';
} catch (error) {
  report.result = 'FAIL'; report.failures.push(String(error));
  await writeFile(path.join(root, 'process-diagnostics.txt'), await ps('Get-CimInstance Win32_Process | Where-Object {$_.Name -match "Yomikura|msedgewebview"} | Select-Object ProcessId,Name,ExecutablePath,CommandLine | Format-List | Out-String').catch(String));
  await writeFile(path.join(root, 'window-diagnostics.txt'), await ps('Get-Process | Where-Object {$_.MainWindowTitle} | Select-Object Id,ProcessName,MainWindowTitle | Format-Table | Out-String').catch(String));
  if (page && !page.isClosed()) { await page.screenshot({ path: path.join(root, 'failure.png') }).catch(() => {}); await writeFile(path.join(root, 'failure-dom.txt'), await page.locator('body').innerText().catch(() => 'unavailable')); }
  process.exitCode = 1;
} finally {
  await writeFile(path.join(root, 'result.json'), JSON.stringify(report, null, 2));
  await browser?.close().catch(() => {});
  // Only this harness's own process handles are stopped; runner-only teardown.
  if (appProcess && appProcess.exitCode === null) appProcess.kill();
  if (backendProcess && backendProcess.exitCode === null) backendProcess.kill();
  console.log(JSON.stringify(report));
}
