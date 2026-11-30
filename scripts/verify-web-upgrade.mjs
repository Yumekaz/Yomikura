import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { chromium, expect } from '@playwright/test';
import { copyReleasedWebReader } from '../website/scripts/package-web-reader.mjs';
import { downloadSuwayomi, sha256, startSuwayomi, stopSuwayomi, waitForFixture } from './fixtures/hosted-suwayomi.mjs';

assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.RUNNER_OS, 'Linux');
const repository = 'https://github.com/Yumekaz/Yomikura';
const candidateCommit = process.env.YOMIKURA_HOSTED_COMMIT;
assert.match(candidateCommit, /^[a-f0-9]{40}$/);
const run = promisify(execFile);
const output = path.resolve('.cache/web-upgrade-verification');
await mkdir(output, { recursive: true });
const library = await mkdtemp(path.join(output, 'library-'));
const webUI = path.join(library, 'webUI');
const port = 4599;
const origin = `http://127.0.0.1:${port}`;
const title = 'Web Upgrade Story';
const originalNote = 'A draft written before the web update.';
const newerNote = 'A newer draft written before rolling back.';
const updateReady = (page) => page.getByRole('status').filter({ hasText: /An app update is ready/ });
const pageImage = (page, number) => page.locator('[id^="reader-page-"]').getByRole('img', { name: `Page ${number}`, exact: true });
const report = { candidateCommit, checks: [] };
let server, browser, context, diagnosticPage;

async function describePackage(folder) {
  const index = await readFile(path.join(folder, 'index.html'), 'utf8');
  const worker = await readFile(path.join(folder, 'sw.js'), 'utf8');
  const entry = index.match(/<script[^>]*type="module"[^>]*src="([^"]+)"/)?.[1];
  const id = worker.match(/\bBUILD_ID\s*=\s*"([a-f0-9]{20})"/)?.[1];
  assert.ok(entry && id, 'The package needs a module entry and a versioned offline shell');
  return { folder, entry: new URL(entry, origin + '/').pathname, worker: sha256(worker), cache: `yomikura-shell-${id}` };
}

async function releasePackage() {
  const name = 'Yomikura-web-1.0.26.zip';
  const base = repository + '/releases/download/v1.0.26/';
  const folder = path.join(output, 'released');
  const commit = 'f1a9cfccadbc12aa42bd89aca7cb1757af9e6fd7';
  const result = await copyReleasedWebReader({
    webPackage: {
      zip: { name, url: base + name, bytes: 2390624, sha256: 'd659cb4c2f0ed5a041c47d459f7509ce494cd2ed360feca28524f74caac73452' },
      checksum: { name: name + '.sha256', url: base + name + '.sha256', bytes: 90, sha256: 'b3e2185113c95114771ef2b655474c651317176df1f198404001ace5c4ca7643' },
    },
    webRoot: folder, destination: path.join(output, name), reader: { commit },
  });
  report.released = { tag: 'v1.0.26', commit, ...result };
  return describePackage(folder);
}

async function candidatePackage() {
  const input = process.env.YOMIKURA_HOSTED_ARTIFACT;
  const names = (await readdir(input)).filter((name) => /^Yomikura-web-[\w.-]+\.zip$/.test(name));
  assert.equal(names.length, 1, 'Expected exactly one GitHub-built web ZIP');
  const archive = path.join(input, names[0]);
  const build = JSON.parse(await readFile(path.join(input, 'build.json'), 'utf8'));
  assert.equal(build.commit, candidateCommit);
  assert.equal(sha256(await readFile(archive)), build.sha256);
  assert.equal((await readFile(archive + '.sha256', 'utf8')).trim(), `${build.sha256}  ${names[0]}`);
  const folder = path.join(output, 'candidate');
  await run('python3', ['-m', 'zipfile', '-e', archive, folder]);
  const source = JSON.parse(await readFile(path.join(folder, 'source.json'), 'utf8'));
  assert.deepEqual(source, { repository, commit: candidateCommit });
  report.candidate = { commit: source.commit, sha256: build.sha256 };
  return describePackage(folder);
}

async function graphql(query, variables = {}) {
  const response = await fetch(origin + '/api/graphql', {
    method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(4000),
    body: JSON.stringify({ query, variables }),
  });
  const body = await response.json();
  assert.ok(response.ok && body.data && !body.errors, JSON.stringify(body.errors ?? response.status));
  return body.data;
}

async function serve(jar, version, phase) {
  report.phase = phase;
  if (server) {
    await stopSuwayomi(server);
    assert.notEqual(server.signalCode, 'SIGKILL', 'Suwayomi did not stop gracefully');
    await rename(webUI, path.join(library, `webUI-before-${phase}`));
  }
  await cp(version.folder, webUI, { recursive: true });
  server = startSuwayomi(jar, { rootDir: library, port, webUIFlavor: 'CUSTOM' });
  await waitForFixture('the same Suwayomi library and new WebUI worker', async () => {
    const { aboutServer } = await graphql('{ aboutServer { version } }');
    assert.equal(aboutServer.version.replace(/^v/, ''), '2.4.2373');
    const response = await fetch(origin + '/sw.js', { signal: AbortSignal.timeout(3000) });
    return response.ok && sha256(await response.text()) === version.worker;
  });
}

async function expectEntry(page, version) {
  await expect.poll(() => page.locator('script[type="module"][src]').evaluate((tag) => new URL(tag.src).pathname)).toBe(version.entry);
}

async function expectShell(page, version) {
  await expectEntry(page, version);
  await expect.poll(() => page.evaluate(async (cache) =>
    !!navigator.serviceWorker.controller && (await caches.keys()).includes(cache), version.cache)).toBe(true);
}

async function openNote(page, bookPath) {
  await page.goto(origin + bookPath);
  await page.locator('summary').filter({ hasText: 'My notes' }).click();
  const note = page.getByRole('textbox', { name: `A note for ${title}`, exact: true });
  await expect(note).toBeEnabled();
  return note;
}

async function writeDraft(page, bookPath, value) {
  await (await openNote(page, bookPath)).fill(value);
  await expect(page.getByRole('status').filter({ hasText: 'Saved on this device' })).toBeVisible();
}

// Live WebUI normally downloads to Suwayomi. Seed one existing portable
// device copy with real page bytes to test browser storage and offline reading.
async function seedDeviceCopy(page, chapter, hashes) {
  return page.evaluate(async ({ chapter, hashes, title }) => {
    const marker = JSON.parse(localStorage.getItem('yomikura-library-sessions-v1'))[location.origin]?.marker;
    if (!marker) throw new Error('The fixture needs a verified library identity');
    const cache = await caches.open('yomikura-page-cache');
    const pages = [];
    let totalSizeBytes = 0;
    for (const [index, expected] of hashes.entries()) {
      const url = `${location.origin}/api/v1/manga/${chapter.mangaId}/chapter/${chapter.sourceOrder}/page/${index}`;
      const response = await fetch(url);
      const bytes = await response.clone().arrayBuffer();
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
        (byte) => byte.toString(16).padStart(2, '0')).join('');
      if (!response.ok || hash !== expected) throw new Error(`Fixture page ${index + 1} differs from its source`);
      await cache.put(url, response);
      totalSizeBytes += bytes.byteLength;
      pages.push(url);
    }
    await (await caches.open('unrelated-web-upgrade-fixture')).put('/fixture', new Response('preserve'));
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('yomikura-offline');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction('chapters', 'readwrite');
        tx.oncomplete = resolve;
        tx.onabort = tx.onerror = () => reject(tx.error);
        tx.objectStore('chapters').put({
          ...chapter, serverBaseUrl: location.origin, libraryId: marker, isDemo: false,
          cacheKey: `${location.origin}::${chapter.id}::library:${marker}`, mangaTitle: title,
          pages, cachedUrls: pages, pageCount: pages.length, totalSizeBytes, cachedAt: Date.now(),
        });
      });
    } finally { db.close(); }
    return pages;
  }, { chapter, hashes, title });
}

async function expectOffline(page, readerPath, number, deviceCopy) {
  await context.setOffline(true);
  try {
    await page.goto(origin + readerPath);
    await expect(page.getByText(`${number} of 4 pages`, { exact: true })).toBeVisible();
    const image = pageImage(page, number);
    await expect(image).toHaveAttribute('src', /^blob:/);
    await expect.poll(() => image.evaluate((element) => element.naturalWidth)).toBeGreaterThan(0);
    const hash = await image.evaluate(async (element) => {
      const bytes = await (await fetch(element.src)).arrayBuffer();
      return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
        (value) => value.toString(16).padStart(2, '0')).join('');
    });
    assert.equal(hash, deviceCopy.hashes[number - 1], 'The offline reader must show the original saved bytes');
    const savedHashes = await page.evaluate(async (urls) => {
      const cache = await caches.open('yomikura-page-cache');
      return Promise.all(urls.map(async (url) => {
        const file = await cache.match(url);
        if (!file) return null;
        const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
        return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('');
      }));
    }, deviceCopy.pages);
    assert.deepEqual(savedHashes, deviceCopy.hashes, 'All saved page bytes must survive');
    assert.equal(await page.evaluate(async () =>
      (await (await caches.open('unrelated-web-upgrade-fixture')).match('/fixture'))?.text()), 'preserve');
  } finally { await context.setOffline(false); }
}

async function replaceOpenTabs(jar, from, to, [libraryTab, readerTab], readerPath, pageNumber, phase) {
  const retainedDocument = await readerTab.evaluate(() => (window.retainedReader = crypto.randomUUID()));
  await serve(jar, to, phase);
  // A browser navigation checks the deployed worker while the reading tab is open.
  await libraryTab.reload();
  await expect(updateReady(libraryTab)).toBeVisible({ timeout: 30000 });
  await expectEntry(libraryTab, from);
  await expectEntry(readerTab, from);
  assert.equal(await readerTab.evaluate(() => window.retainedReader), retainedDocument, 'The open reader must not reload');
  await expect(readerTab.getByText(`${pageNumber} of 4 pages`, { exact: true })).toBeVisible();
  await libraryTab.close();
  assert.equal(await readerTab.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.waiting?.state), 'installed');
  await readerTab.close();

  const replacements = [await context.newPage(), await context.newPage()];
  diagnosticPage = replacements[0];
  await Promise.all([replacements[0].goto(origin + '/library'), replacements[1].goto(origin + readerPath)]);
  for (const replacement of replacements) await expectShell(replacement, to);
  await expect(updateReady(replacements[0])).toHaveCount(0);
  assert.ok(!(await replacements[0].evaluate(() => caches.keys())).includes(from.cache), 'Only the current owned shell should remain active');
  return replacements;
}

try {
  const [released, candidate] = await Promise.all([releasePackage(), candidatePackage()]);
  assert.notEqual(released.entry, candidate.entry);
  assert.notEqual(released.cache, candidate.cache);
  const chapterFolder = path.join(library, 'local', title, 'Chapter 1');
  await mkdir(chapterFolder, { recursive: true });
  const art = ['paper-garden-page.webp', 'moonlit-courier-page.webp', 'paper-garden-page.webp', 'moonlit-courier-page.webp'];
  const hashes = [];
  for (const [index, name] of art.entries()) {
    const bytes = await readFile(path.join('public', 'demo', name));
    hashes.push(sha256(bytes));
    await writeFile(path.join(chapterFolder, `00${index + 1}.webp`), bytes);
  }
  const jar = await downloadSuwayomi(output);
  await serve(jar, released, 'baseline');
  browser = await chromium.launch();
  context = await browser.newContext({ viewport: { width: 1440, height: 980 }, reducedMotion: 'reduce' });
  const first = await context.newPage();
  diagnosticPage = first;
  first.setDefaultTimeout(15000);
  await first.goto(origin + '/setup');
  await first.getByLabel('Your Suwayomi address', { exact: true }).fill(origin);
  await first.getByRole('button', { name: 'Connect my library', exact: true }).click();
  await expect(first.getByText('Your library is connected. Next, choose your sources below.', { exact: true })).toBeVisible();
  await expectShell(first, released);
  await expect(updateReady(first)).toHaveCount(0);
  await first.getByRole('link', { name: 'Library', exact: true }).click();
  await first.getByRole('link', { name: 'Add books', exact: true }).click();
  await first.getByRole('link', { name: 'Browse Local source', exact: true }).click();
  await first.getByRole('link', { name: title, exact: true }).click();
  const bookPath = new URL(first.url()).pathname;
  await first.getByRole('button', { name: 'Add to Library', exact: true }).click();
  await first.getByRole('button', { name: 'Save to library', exact: true }).click();
  await first.getByRole('link', { name: 'Resume', exact: true }).first().click();
  const readerPath = new URL(first.url()).pathname;
  const chapterId = Number(readerPath.split('/').at(-1));
  assert.ok(Number.isSafeInteger(chapterId) && chapterId > 0);
  const chapterState = async () => (await graphql('query($id:Int!){chapter(id:$id){id name mangaId sourceOrder chapterNumber lastPageRead isRead}}', { id: chapterId })).chapter;
  await first.getByRole('button', { name: 'Go to page 3', exact: true }).click();
  await expect.poll(async () => (await chapterState()).lastPageRead).toBe(2);
  const deviceCopy = { pages: await seedDeviceCopy(first, await chapterState(), hashes), hashes };
  await writeDraft(first, bookPath, originalNote);
  await first.goto(origin + '/settings/theme');
  await first.getByRole('button', { name: 'Light', exact: true }).click();
  await expect(first.getByRole('button', { name: 'Light', exact: true })).toHaveAttribute('aria-pressed', 'true');

  const second = await context.newPage();
  await second.goto(origin + readerPath);
  await expect(second.getByText('3 of 4 pages', { exact: true })).toBeVisible();
  await expect(pageImage(second, 3)).toHaveCSS('opacity', '1');
  report.checks.push('The released ZIP created a real Suwayomi library entry, acknowledged page 3, and saved a draft and light theme.');

  const [updated, updatedReader] = await replaceOpenTabs(jar, released, candidate, [first, second], readerPath, 3, 'upgrade');
  await expect(updated.getByRole('link', { name: title, exact: true }).first()).toBeVisible();
  await expect(updated.locator('html')).toHaveClass(/light-theme/);
  await expect(await openNote(updated, bookPath)).toHaveValue(originalNote);
  await expectOffline(updatedReader, readerPath, 3, deviceCopy);
  report.checks.push('Upgrade prompted while both released tabs remained usable. Both reopened on the candidate with the draft, theme and all four original saved page hashes. The offline reader resumed on page 3.');

  await writeDraft(updated, bookPath, newerNote);
  await updatedReader.goto(origin + readerPath);
  await expect(pageImage(updatedReader, 3)).toHaveCSS('opacity', '1');
  await updatedReader.getByRole('button', { name: 'Go to page 2', exact: true }).click();
  await expect.poll(async () => (await chapterState()).lastPageRead).toBe(1);
  const [rolledBack, restoredReader] = await replaceOpenTabs(jar, candidate, released, [updated, updatedReader], readerPath, 2, 'rollback');
  await expect(await openNote(rolledBack, bookPath)).toHaveValue(newerNote);
  await expect(rolledBack.locator('html')).toHaveClass(/light-theme/);
  await expectOffline(restoredReader, readerPath, 2, deviceCopy);
  assert.equal((await chapterState()).lastPageRead, 1);
  report.checks.push('Rollback prompted and returned both tabs to the published ZIP with the newer draft, same theme and byte-identical page 2 available offline.');
  report.result = 'PASS';
} catch (error) {
  report.result = 'FAIL';
  report.error = String(error.stack ?? error);
  await diagnosticPage?.screenshot({ path: path.join(output, 'failure.png') }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser?.close();
  await stopSuwayomi(server);
  await writeFile(path.join(output, 'result.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}
