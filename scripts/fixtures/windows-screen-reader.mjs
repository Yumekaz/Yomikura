import { openReaderPagePreviews } from "./reader-controls.mjs";
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { createServer } from 'node:net';
import path from 'node:path';
import { promisify } from 'node:util';
import { chromium, expect } from '@playwright/test';
import { startSuwayomi, stopSuwayomi, waitForFixture } from './hosted-suwayomi.mjs';
import { selectReaderSetting } from './reader-benchmark.mjs';
import { prepareAccessBook } from './language-accessibility-journey.mjs';

const version = '2026.1';
const nvdaDownload = `https://download.nvaccess.org/releases/${version}/nvda_${version}.exe`;
const nvdaSha256 = '8ddb7dabce62640b465ed2b7bfa63d9ac21f9901ec816bbc1a1f3678bf92be28';
const exec = promisify(execFile);

export async function startTestScreenReader() {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.equal(process.env.RUNNER_OS, 'Windows');
  assert.ok(process.env.RUNNER_TEMP);
  const folder = await mkdtemp(path.join(process.env.RUNNER_TEMP, 'yomikura-nvda-'));
  const installer = path.join(folder, 'nvda-setup.exe');
  const portable = path.join(folder, 'portable');
  const config = path.join(folder, 'config');
  const logfile = path.join(folder, 'speech.log');
  await mkdir(portable);
  await mkdir(config);
  // Keep the pinned screen reader in the test flow without an update prompt stealing focus.
  await writeFile(path.join(config, 'nvda.ini'), '[update]\r\nautoCheck = False\r\nstartupNotification = False\r\n', { flag: 'wx' });
  const response = await fetch(nvdaDownload, { signal: AbortSignal.timeout(120000) });
  assert.ok(response.ok, `NV Access returned HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(createHash('sha256').update(bytes).digest('hex'), nvdaSha256);
  await writeFile(installer, bytes, { flag: 'wx' });
  await exec(installer, ['--create-portable-silent', `--portable-path=${portable}`], { windowsHide: true, timeout: 90000 });
  const executable = path.join(portable, 'nvda.exe');
  await waitForFixture('portable NVDA is extracted', () => access(executable).then(() => true), 45000);
  await assert.rejects(exec(executable, ['--check-running'], { windowsHide: true, timeout: 5000 }), { code: 1 });
  const child = spawn(executable, ['--minimal', '--disable-addons', '--lang=en', `--config-path=${config}`, `--log-file=${logfile}`, '--log-level=12'],
    { windowsHide: true, stdio: 'ignore' });
  const readLog = () => readFile(logfile, 'utf8');
  const stop = async () => {
    if (child.exitCode !== null) return;
    await exec(executable, ['--quit'], { windowsHide: true, timeout: 10000 }).catch(() => child.kill());
  };
  try {
    await waitForFixture('NVDA starts in the isolated Windows session', async () => {
      return /NVDA initialized/i.test(await readLog());
    }, 45000);
  } catch (failure) {
    const log = (await readLog().catch(() => '')).split('\n').filter(line => /NVDA|error|exception/i.test(line)).slice(-15);
    await stop();
    throw new Error(`NVDA could not start. ${log.join('\n')}`, { cause: failure });
  }
  const cursor = async () => (await readLog()).length;
  const spoken = async (after, pattern, label) => {
    const lines = async () => (await readLog()).slice(after).split('\n').filter(line => /\bSpeaking \[/.test(line));
    try {
      const matched = await waitForFixture(`NVDA announces ${label}`, async () => (await lines()).find(line => pattern.test(line)), 20000);
      return matched.trim();
    } catch (error) {
      throw new Error(`NVDA did not announce ${label}. Utterances from this test step: ${(await lines()).slice(-8).join(' | ')}`, { cause: error });
    }
  };
  return { version, cursor, spoken, stop };
}

export async function verifySpokenReader({ page, appOrigin, backend, book, screenReader, raise }) {
  await page.goto(appOrigin + '/library');
  await raise();
  const item = page.getByRole('link', { name: book.title, exact: true }).first();
  await expect(item).toBeVisible();
  const libraryStart = await screenReader.cursor();
  await item.focus();
  const librarySpoken = await screenReader.spoken(libraryStart, /The Accessible Reading Room/i, 'the focused Library book');

  await page.goto(appOrigin + '/settings/appearance');
  await raise();
  const language = page.getByRole('combobox', { name: 'Language', exact: true });
  await expect(language).toBeVisible();
  const settingsStart = await screenReader.cursor();
  await language.focus();
  const settingsSpoken = await screenReader.spoken(settingsStart, /Language.*combo box|combo box.*Language/i, 'the Settings language control');

  await page.goto(appOrigin + '/browse/search');
  await raise();
  const query = page.getByRole('textbox', { name: 'Search manga title globally', exact: true });
  await query.fill(book.title);
  const resultsStart = await screenReader.cursor();
  await query.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: /^Searched \d+ sources? for/ })).toBeVisible({ timeout: 30000 });
  const searchSpoken = await screenReader.spoken(resultsStart, /Searched.*source.*for/i, 'search completion');

  await page.goto(appOrigin + '/settings/reader');
  await selectReaderSetting(page, 'Reading mode', 'Left to right');
  const reader = appOrigin + '/reader/' + book.chapters[0].id;
  const secondPage = url => url.origin === new URL(backend).origin && /\/page\/1$/.test(url.pathname);
  const fail = route => route.abort('failed');
  let dialogSpoken, failedPageSpoken;
  await page.route(secondPage, fail);
  try {
    await page.goto(reader);
    await raise();
    const help = page.getByRole('button', { name: 'Reader shortcuts', exact: true });
    await expect(help).toBeVisible();
    const helpStart = await screenReader.cursor();
    await help.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Reader shortcuts', exact: true })).toBeVisible();
    dialogSpoken = await screenReader.spoken(helpStart, /Reader shortcuts.*dialog|dialog.*Reader shortcuts/i, 'the shortcut dialog');
    await page.keyboard.press('Escape');
    await expect(help).toBeFocused();

    const failureStart = await screenReader.cursor();
    await openReaderPagePreviews(page);
    await page.getByRole('button', { name: 'Go to page 2', exact: true }).press('Enter');
    const surface = page.getByRole('region', { name: 'Reading surface', exact: true });
    await expect(surface.getByRole('alert')).toHaveText('Failed to load page 2', { timeout: 30000 });
    failedPageSpoken = await screenReader.spoken(failureStart, /Failed to load page 2/i, 'the failed page');
    await page.unroute(secondPage, fail);
    await surface.getByRole('button', { name: 'Retry', exact: true }).press('Enter');
    await expect(surface).toBeFocused();
    await expect(surface.getByRole('img', { name: 'Page 2', exact: true })).toHaveCSS('opacity', '1', { timeout: 30000 });
  } finally { await page.unroute(secondPage, fail); }
  return { screenReader: 'NVDA', version: screenReader.version, searchCompletionSpoken: true,
    readerDialogSpoken: true, failedPageSpoken: true, retryKeptFocus: true,
    utterances: { library: librarySpoken, settings: settingsSpoken, search: searchSpoken, dialog: dialogSpoken, failedPage: failedPageSpoken } };
}

export async function verifySpokenWebPackage({ ps, screenReader, source, java, jar, testedCommit }) {
  const evidence = path.join(process.env.RUNNER_TEMP, 'speech-web-artifact', 'candidate-web');
  const provenance = JSON.parse(await readFile(path.join(evidence, 'build.json'), 'utf8'));
  assert.equal(provenance.commit, testedCommit);
  assert.match(provenance.version, /^\d+\.\d+\.\d+(?:-[a-z.0-9]+)?$/i);
  const zip = path.join(evidence, `Yomikura-web-${provenance.version}.zip`);
  const digest = createHash('sha256').update(await readFile(zip)).digest('hex');
  assert.equal(digest, provenance.sha256);
  const fixture = await mkdtemp(path.join(process.env.RUNNER_TEMP, 'yomikura-spoken-web-'));
  const rootDir = path.join(fixture, 'library');
  const webUI = path.join(rootDir, 'webUI');
  await mkdir(webUI, { recursive: true });
  await ps('Expand-Archive -LiteralPath $env:YOMIKURA_WEB_ZIP -DestinationPath $env:YOMIKURA_WEB_ROOT -ErrorAction Stop',
    { YOMIKURA_WEB_ZIP: zip, YOMIKURA_WEB_ROOT: webUI });
  const reservation = createServer().listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const { port } = reservation.address();
  await new Promise((resolve, reject) => reservation.close(error => error ? reject(error) : resolve()));
  const origin = `http://127.0.0.1:${port}`;
  const child = startSuwayomi(jar, { rootDir, port, java, webUIFlavor: 'CUSTOM', systemTrayEnabled: false });
  let context;
  try {
    await waitForFixture('Suwayomi serves the verified web ZIP', async () => (await fetch(origin, { signal: AbortSignal.timeout(2000) })).ok);
    context = await chromium.launchPersistentContext(path.join(fixture, 'browser'),
      { channel: 'msedge', headless: false, chromiumSandbox: true, viewport: null });
    const page = context.pages()[0] ?? await context.newPage();
    await page.addInitScript(address => {
      if (location.origin !== address || localStorage.getItem('yomikura-settings')) return;
      localStorage.setItem('yomikura-settings', JSON.stringify({ version: 0, state: {
        serverBaseUrl: address, activeProfileId: 'default', profiles: [{ id: 'default', name: 'Speech test library', url: address }],
      } }));
    }, origin);
    await page.goto(origin + '/setup');
    await expect(page.getByText('Your current library is connected.', { exact: true })).toBeVisible({ timeout: 30000 });
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('yomikura-settings')).state.serverBaseUrl), origin);
    const book = await prepareAccessBook({ backend: origin, rootDir, source });
    const spoken = await verifySpokenReader({ page, appOrigin: origin, backend: origin, book, screenReader,
      raise: async () => { await page.bringToFront(); await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true); } });
    return { ...spoken, webZipSha256: digest };
  } finally {
    await context?.close();
    await stopSuwayomi(child);
  }
}
