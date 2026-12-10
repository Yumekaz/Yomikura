import { goToReaderPage } from "./fixtures/reader-controls.mjs";
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { chromium, expect } from '@playwright/test';
import {
  downloadSuwayomi, makeFixtureCertificate, sha256, startFixtureProxy, startSuwayomi,
  stopFixtureServer, stopSuwayomi, updateWindowsFixtureTrust, waitForFixture,
} from './fixtures/hosted-suwayomi.mjs';

assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.RUNNER_OS, 'Windows');
assert.match(process.env.YOMIKURA_TESTED_COMMIT, /^[a-f0-9]{40}$/);
const exec = promisify(execFile);
const output = path.resolve('.cache/remote-windows-verification');
const library = path.join(output, 'library');
const secondLibrary = path.join(output, 'second-library');
const username = 'fixture-reader', password = randomUUID(), secondPassword = randomUUID();

const originalPages = ['paper-garden-page', 'moonlit-courier-page', 'paper-garden-page', 'moonlit-courier-page'];
const upstream = new URL('http://127.0.0.1:4599');
const secondUpstream = new URL('http://127.0.0.1:4600');
const report = { commit: process.env.YOMIKURA_TESTED_COMMIT, verificationCommit: process.env.GITHUB_SHA, cases: {} };
let backend, alternateBackend, proxy, alternateProxy, edge, webview, app, page, trustedCa;

async function installCandidate() {
  const directory = path.join(process.env.RUNNER_TEMP, 'yomikura-clean-installer');
  const installers = (await readdir(directory)).filter((name) => name.endsWith('-setup.exe'));
  assert.equal(installers.length, 1);
  const installer = path.join(directory, installers[0]);
  report.installerSha256 = sha256(await readFile(installer));
  const command = String.raw`
    $ErrorActionPreference = 'Stop'
    $installed = Start-Process -FilePath $env:YOMIKURA_TEST_INSTALLER -ArgumentList '/S' -WindowStyle Hidden -Wait -PassThru
    if ($installed.ExitCode) { throw 'Candidate installation failed' }
    $entry = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' | Where-Object DisplayName -eq 'Yomikura' | Select-Object -First 1
    if (!$entry) { throw 'Missing installation record' }
    ($entry.DisplayIcon -replace ',\d+$', '').Trim([char]34)`;
  const { stdout } = await exec('pwsh', ['-NoProfile', '-NonInteractive', '-Command', command], {
    env: { ...process.env, YOMIKURA_TEST_INSTALLER: installer }, windowsHide: true, timeout: 120000,
  });
  const executable = stdout.trim();
  assert.ok(path.isAbsolute(executable));
  return executable;
}

async function launchCandidate(executable) {
  app = spawn(executable, [], { cwd: output, windowsHide: true, stdio: 'ignore' });
  webview = await waitForFixture('the installed Windows WebView', () => chromium.connectOverCDP('http://127.0.0.1:9237', { timeout: 1500 }));
  const window = await waitForFixture('the Yomikura window', () =>
    webview.contexts().flatMap((context) => context.pages()).find((page) => /^https?:\/\/tauri\.localhost/.test(page.url())));
  window.setDefaultTimeout(18000);
  return window;
}

async function closeCandidate() {
  const command = String.raw`
    $ErrorActionPreference = 'Stop'
    $candidate = Get-Process -Id $env:YOMIKURA_FIXTURE_APP_PID
    if (!$candidate.CloseMainWindow() -or !$candidate.WaitForExit(15000)) { throw 'The installed app did not exit normally' }`;
  await exec('pwsh', ['-NoProfile', '-NonInteractive', '-Command', command], {
    env: { ...process.env, YOMIKURA_FIXTURE_APP_PID: String(app.pid) },
    windowsHide: true, timeout: 18000,
  });
  await webview.close().catch(() => {});
}

async function libraryOperation(page, origin, query, variables = {}) {
  return page.evaluate(async ({ url, query, variables }) => {
    const response = await fetch(url, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(10000),
    });
    const result = await response.json();
    return response.ok && !result.errors?.length ? result.data : null;
  }, { url: origin + '/api/graphql', query, variables });
}

async function libraryRequest(page, origin) {
  const data = await libraryOperation(page, origin, '{ categories(first:10) { nodes { id } } }');
  return Array.isArray(data?.categories?.nodes);
}

function passwords() {
  const label = page.getByLabel('Server password', { exact: true });
  const disclosure = page.locator('details').filter({ has: page.getByText('Sign in to a protected library', { exact: true }) });
  return { label, disclosure };
}

async function showSignIn() {
  const { label, disclosure } = passwords();
  if (!await label.isVisible()) await disclosure.locator('summary').click();
  await expect(label).toBeVisible();
}

async function signIn(secret) {
  await showSignIn();
  await page.getByLabel('Server username', { exact: true }).fill(username);
  await page.getByLabel('Server password', { exact: true }).fill(secret);
  await page.getByRole('button', { name: 'Sign in to Suwayomi', exact: true }).click();
}

async function checkConnectionFailure() {
  await page.getByRole('button', { name: 'Test Connection', exact: true }).click();
  await expect(page.getByText('Connection Failed', { exact: true })).toBeVisible({ timeout: 15000 });
}

async function cachedPageHashes(chapterId) {
  return page.evaluate(async (id) => {
    const read = (request) => new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const db = await read(indexedDB.open('yomikura-offline'));
    let chapter;
    try {
      const chapters = await read(db.transaction('chapters', 'readonly').objectStore('chapters').getAll());
      chapter = chapters.find((item) => item.id === id);
    } finally { db.close(); }
    if (!chapter) return null;
    const cache = await caches.open('yomikura-page-cache');
    const hashes = await Promise.all(chapter.cachedUrls.map(async (url) => {
      const response = await cache.match(url);
      const digest = await crypto.subtle.digest('SHA-256', await response.arrayBuffer());
      return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    }));
    return { library: chapter.serverBaseUrl, hashes };
  }, chapterId);
}

async function verifyAuthenticatedReading(browserControl, origin, originalHashes, title) {
  await page.getByRole('link', { name: 'Library', exact: true }).click();
  await page.getByRole('link', { name: 'Add books', exact: true }).click();
  await page.getByRole('link', { name: 'Browse Local source', exact: true }).first().click();
  const book = page.getByRole('link', { name: title, exact: true });
  await book.click({ timeout: 30000 });
  const cover = page.getByRole('img', { name: title, exact: true }).first();
  await expect(cover).toHaveAttribute('src', /^blob:/);
  await expect.poll(() => cover.evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Add to Library', exact: true }).click();
  await page.getByRole('button', { name: 'Save to library', exact: true }).click();
  await expect(page.getByRole('button', { name: 'In Library', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Resume', exact: true }).first().click();
  const chapterId = Number(new URL(page.url()).pathname.split('/').at(-1));
  assert.ok(Number.isSafeInteger(chapterId) && chapterId > 0);
  await goToReaderPage(page, 3);
  const pageThree = page.locator('[id^="reader-page-"]').getByRole('img', { name: 'Page 3', exact: true });
  await expect(pageThree).toHaveCSS('opacity', '1');
  await expect(pageThree).toHaveAttribute('src', /^blob:/);
  const original = (await readFile(`public/demo/${originalPages[2]}.webp`)).toString('base64');
  const matchesImage = await pageThree.evaluate(async (image, encoded) => {
    // The app permits blob-backed images in img-src while limiting connect-src.
    // Compare the actual decoded image with the original art through a canvas.
    const expected = new Image();
    expected.src = 'data:image/webp;base64,' + encoded;
    await Promise.all([image.decode(), expected.decode()]);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const context = canvas.getContext('2d');
    const pixels = (source) => {
      context.clearRect(0, 0, 64, 64);
      context.drawImage(source, 0, 0, 64, 64);
      return context.getImageData(0, 0, 64, 64).data;
    };
    const actual = pixels(image), reference = pixels(expected);
    return image.naturalWidth === expected.naturalWidth && image.naturalHeight === expected.naturalHeight
      && actual.every((channel, index) => channel === reference[index]);
  }, original);
  assert.ok(matchesImage, 'The installed reader must show the original protected page');
  await waitForFixture('progress acknowledged by the protected library', async () => {
    const data = await libraryOperation(browserControl, origin, 'query($id:Int!){chapter(id:$id){lastPageRead}}', { id: chapterId });
    return data?.chapter?.lastPageRead === 2;
  }, 20000);
  await page.getByRole('link', { name: 'Back to manga details', exact: true }).click();
  const saved = page.getByRole('button', { name: /^Remove offline download of / });
  await page.getByRole('button', { name: /^Save .* for offline reading$/ }).click();
  await expect(saved).toBeVisible({ timeout: 60000 });
  assert.deepEqual(await cachedPageHashes(chapterId), { library: origin, hashes: originalHashes });
  return chapterId;
}

try {
  for (const root of [library, secondLibrary]) {
    await mkdir(path.join(root, 'webUI'), { recursive: true });
    await writeFile(path.join(root, 'webUI', 'index.html'), '<!doctype html><html lang="en"><head><title>Authentication fixture</title></head><body></body></html>');
  }
  const originalHashes = await Promise.all(originalPages.map(async (source) => sha256(await readFile(`public/demo/${source}.webp`))));
  for (const mode of ['SIMPLE_LOGIN', 'BASIC_AUTH']) {
    const chapter = path.join(library, 'local', `Protected Reading ${mode}`, 'Chapter 1');
    await mkdir(chapter, { recursive: true });
    await copyFile('public/demo/paper-garden.webp', path.join(chapter, '..', 'cover.webp'));
    for (const [index, source] of originalPages.entries()) {
      await copyFile(`public/demo/${source}.webp`, path.join(chapter, `00${index + 1}.webp`));
    }
  }
  const jar = await downloadSuwayomi(output);
  function boot({ authMode, rootDir = library, address = upstream, secret = password }) {
    return startSuwayomi(jar, {
      rootDir, port: address.port, authMode, authUsername: username,
      authPassword: secret, webUIFlavor: 'CUSTOM',
    });
  }
  async function ready(authMode, address = upstream) {
    await waitForFixture(`Suwayomi in ${authMode} mode`, async () => {
      const response = await fetch(address, { redirect: 'manual', signal: AbortSignal.timeout(1500) });
      if (authMode === 'BASIC_AUTH') return response.status === 401;
      if (authMode === 'SIMPLE_LOGIN') return response.status === 303 && response.headers.get('location')?.includes('login');
      return response.ok;
    }, 120000);
  }
  backend = boot({ authMode: 'NONE' });
  await ready('NONE');
  console.log('The HTTPS control server is ready.');
  const cert = await makeFixtureCertificate(output, 'localhost');
  await updateWindowsFixtureTrust(cert.ca, 'add');
  trustedCa = cert.ca;
  console.log('Windows trusts the disposable HTTPS certificate.');
  proxy = await startFixtureProxy(cert, upstream);
  const origin = `https://localhost:${proxy.address().port}`;
  const executable = await installCandidate();
  page = await launchCandidate(executable);
  const desktopOrigin = new URL(page.url()).origin;
  await page.getByRole("button", { name: "Skip to library setup" }).click();
  await page.getByText('Connect an existing library', { exact: true }).click();
  await page.getByLabel('Library address', { exact: true }).fill(origin);
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await page.getByRole('button', { name: 'Found', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Use this library', exact: true }).click();
  await page.getByRole('button', { name: 'Open my reading room' }).click();
  await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible();
  assert.ok(await libraryRequest(page, origin), 'The same certificate and CORS policy must allow a library request when authentication is off');
  report.cases.httpsControl = 'PASS';
  console.log('The installed app connected to the HTTPS control.');
  await page.goto(desktopOrigin + '/settings/connection');
  await expect(page.getByText('Connected Successfully', { exact: true })).toBeVisible();

  edge = await chromium.launch({ channel: 'msedge' });
  for (const mode of ['SIMPLE_LOGIN', 'BASIC_AUTH']) {
    await stopSuwayomi(backend);
    backend = boot({ authMode: mode });
    await ready(mode);
    console.log(`The server is ready with ${mode}.`);
    const web = await edge.newPage(mode === 'BASIC_AUTH' ? { httpCredentials: { username, password, origin } } : {});
    web.setDefaultTimeout(18000);
    try {
      await web.goto(origin);
      if (mode === 'SIMPLE_LOGIN') {
        await web.locator('form input[name="user"]').fill(username);
        await web.locator('form input[name="pass"]').fill(password);
        await web.locator('form button[type="submit"]').click();
        await web.waitForURL(origin + '/');
      }
      assert.ok(await libraryRequest(web, origin), `A browser must authenticate successfully with ${mode}`);
      await checkConnectionFailure();
      const verified = report.cases[mode] = { browserSignIn: 'PASS' };
      await signIn(password + '-wrong');
      await expect(passwords().disclosure.getByRole('alert')).toContainText('Suwayomi rejected the username or password.');
      await expect(page.getByText('Connected Successfully', { exact: true })).toHaveCount(0);
      verified.wrongPassword = 'REJECTED';
      await signIn(password);
      await expect(page.getByText('Connected Successfully', { exact: true })).toBeVisible({ timeout: 15000 });
      verified.desktopSignIn = 'PASS';
      const chapterId = await verifyAuthenticatedReading(web, origin, originalHashes, `Protected Reading ${mode}`);
      verified.reading = { protectedCover: true, originalPage: true, serverProgress: true, downloadedPages: originalHashes.length };

      const settings = page.getByRole('link', { name: 'Settings', exact: true });
      if (!await settings.isVisible()) await page.getByRole('button', { name: 'More', exact: true }).click();
      await settings.click();
      await page.getByRole('button', { name: 'Connection', exact: true }).click();
      const primaryProfile = await page.evaluate(() => {
        const { activeProfileId, profiles } = JSON.parse(localStorage.getItem('yomikura-settings')).state;
        return profiles.find((profile) => profile.id === activeProfileId).name;
      });
      if (mode === 'SIMPLE_LOGIN') {
        await stopSuwayomi(backend);
        backend = boot({ authMode: mode });
        await ready(mode);
        await checkConnectionFailure();
        await expect(page.getByText(/sign in again in Connection settings/i)).toBeVisible();
        await signIn(password);
        await expect(page.getByText('Connected Successfully', { exact: true })).toBeVisible();
        assert.deepEqual(await cachedPageHashes(chapterId), { library: origin, hashes: originalHashes });
        verified.sessionRenewal = 'PASS';
      }
      await stopFixtureServer(alternateProxy);
      await stopSuwayomi(alternateBackend);
      alternateBackend = boot({ authMode: mode, rootDir: secondLibrary, address: secondUpstream, secret: secondPassword });
      await ready(mode, secondUpstream);
      let alternateRequests = 0, sentCredential = false;
      alternateProxy = await startFixtureProxy(cert, secondUpstream, (incoming) => {
        alternateRequests++;
        sentCredential ||= Boolean(incoming.headers.authorization || incoming.headers.cookie);
      });
      const alternateAddress = `https://localhost:${alternateProxy.address().port}`;
      await page.getByRole('button', { name: 'Add Server Profile', exact: true }).click();
      await page.getByLabel('Profile Name', { exact: true }).fill(`Second protected server (${mode})`);
      await page.getByLabel('Server URL', { exact: true }).fill(alternateAddress);
      await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
      await checkConnectionFailure();
      assert.ok(alternateRequests > 0 && !sentCredential, 'The second server must receive a connection attempt without the first server credentials');
      await signIn(secondPassword);
      await expect(page.getByText('Connected Successfully', { exact: true })).toBeVisible();
      const firstProfileButtons = page.getByRole('button', { name: `Delete ${primaryProfile} profile`, exact: true }).locator('..');
      await firstProfileButtons.getByRole('button', { name: 'Switch Server', exact: true }).click();
      await checkConnectionFailure();
      verified.profileIsolation = 'PASS';
      await signIn(password);
      await expect(page.getByText('Connected Successfully', { exact: true })).toBeVisible({ timeout: 15000 });
      const storedPassword = await page.evaluate((secret) => Object.values(localStorage).some((entry) => entry.includes(secret)), password);
      assert.equal(storedPassword, false, 'The server password must stay out of browser storage');
      await closeCandidate();
      page = await launchCandidate(executable);
      await page.goto(desktopOrigin + '/settings/connection');
      await checkConnectionFailure();
      await showSignIn();
      await expect(passwords().label).toHaveValue('');
      assert.deepEqual(await cachedPageHashes(chapterId), { library: origin, hashes: originalHashes });
      verified.relaunch = { promptsAgain: true, originalSavedPagesRetained: true };
    } finally { await web.context().close(); }
  }
  report.result = 'PASS';
} catch (error) {
  report.result = 'FAIL';
  report.failure = String(error).replaceAll(password, '[fixture password]').replaceAll(secondPassword, '[fixture password]');
  if (page && !page.isClosed()) report.appView = (await page.locator('body').innerText({ timeout: 2500 }).catch(() => '')).replaceAll(password, '[fixture password]').replaceAll(secondPassword, '[fixture password]').slice(0, 1000);
  process.exitCode = 1;
} finally {
  await writeFile(path.join(output, 'result.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (app?.exitCode === null && app.signalCode === null) app.kill();
  await webview?.close().catch(() => {});
  await edge?.close();
  await stopFixtureServer(alternateProxy);
  await stopFixtureServer(proxy);
  await stopSuwayomi(backend);
  await stopSuwayomi(alternateBackend);
  if (trustedCa) await updateWindowsFixtureTrust(trustedCa, 'remove');
}
