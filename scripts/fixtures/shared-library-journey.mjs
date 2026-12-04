import assert from 'node:assert/strict';
import { once } from 'node:events';
import { copyFile, cp, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';
import { chromium, expect } from '@playwright/test';
import { savedChapter } from './download-repair-journey.mjs';
import { sha256, startSuwayomi, stopSuwayomi, waitForFixture } from './hosted-suwayomi.mjs';
import { addFixtureBooks, fixtureChapter, fixtureLocalBooks } from './library-recovery-journey.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';
import { prepareExtensionBook } from './runtime-extension-library.mjs';

async function startLibrary({ evidenceDir, stockJar, java, webRoot }) {
  const rootDir = await mkdtemp(path.join(evidenceDir, 'independent-library-'));
  const temp = path.join(rootDir, 'java-temp');
  const settings = path.join(rootDir, 'settings');
  await mkdir(temp);
  await mkdir(settings);
  if (process.platform === 'win32') await writeFile(path.join(settings, 'migrations.xml'),
    '<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE properties SYSTEM "http://java.sun.com/dtd/properties.dtd"><properties><entry key="version">3</entry></properties>');
  if (webRoot) await cp(webRoot, path.join(rootDir, 'webUI'), { recursive: true });
  const holder = createServer().listen(0, '127.0.0.1');
  await once(holder, 'listening');
  const { port } = holder.address();
  await new Promise((resolve, reject) => holder.close(error => error ? reject(error) : resolve()));
  const backend = `http://127.0.0.1:${port}`;
  const child = startSuwayomi(stockJar, { rootDir, port, java, webUIEnabled: !!webRoot,
    webUIFlavor: 'CUSTOM', systemTrayEnabled: false }, [`-Djava.io.tmpdir=${temp}`]);
  try {
    await waitForFixture('the disposable Suwayomi library', async () => (await fixtureGraphql(backend, '{aboutServer{version}}')).aboutServer.version, 90000);
    return { backend, rootDir, stop: () => stopSuwayomi(child) };
  } catch (error) {
    await stopSuwayomi(child);
    throw error;
  }
}

async function addProfile(page, appOrigin, name, backend) {
  await page.goto(appOrigin + '/settings/connection');
  await page.getByRole('button', { name: 'Add Server Profile', exact: true }).click();
  await page.getByLabel('Profile Name', { exact: true }).fill(name);
  await page.getByLabel('Server URL', { exact: true }).fill(backend);
  await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
  await expect(page.getByText('Connected Successfully', { exact: true })).toBeVisible({ timeout: 30000 });
}

const libraryMarker = (page, backend) => page.evaluate(address =>
  JSON.parse(localStorage.getItem('yomikura-library-sessions-v1') ?? '{}')[address]?.marker, backend);

const chapterRow = (page, route) => page.locator('.yomi-chapter-row').filter({ has: page.locator(`a.yomi-chapter-content[href$="${route}"]`) });
const deviceList = page => page.getByRole('region', { name: 'Saved chapters', exact: true });

async function displayedPageHash(page, readerUrl, backend) {
  const images = new Map();
  const observe = response => {
    if (response.request().resourceType() === 'image' && response.ok()) images.set(response.url(), response);
  };
  page.on('response', observe);
  try {
    await page.goto(readerUrl);
    const image = page.getByRole('region', { name: 'Reading surface', exact: true }).getByRole('img', { name: 'Page 1', exact: true });
    await expect(image).toHaveCSS('opacity', '1', { timeout: 30000 });
    const displayed = await image.evaluate(element => element.currentSrc);
    if (displayed.startsWith('blob:')) return image.evaluate(async element => {
      const bytes = await (await fetch(element.currentSrc)).arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    });
    assert.equal(new URL(displayed).origin, new URL(backend).origin, 'The displayed image must come from the selected server');
    const response = images.get(displayed);
    assert.ok(response, 'The image displayed on the reader must have a recorded network response');
    // Use the displayed image response so reading across servers does not require a second CORS fetch.
    return sha256(await response.body());
  } finally { page.off('response', observe); }
}

async function connectCompanion(page, backend) {
  await page.addInitScript(address => {
    if (location.origin !== address || localStorage.getItem('yomikura-settings')) return;
    localStorage.setItem('yomikura-settings', JSON.stringify({ version: 0, state: {
      serverBaseUrl: address, activeProfileId: 'default', profiles: [{ id: 'default', name: 'Shared library', url: address }],
    } }));
  }, backend);
  await page.goto(backend + '/setup');
  const status = page.getByText('Your current library is connected.', { exact: true });
  await expect(status).toBeVisible({ timeout: 30000 });
  await expect.poll(() => libraryMarker(page, backend)).toBeTruthy();
}

export async function verifySharedLibrary(fixture) {
  const { page, appOrigin, backend, source, desktop } = fixture;
  const extension = await prepareExtensionBook(fixture);
  let browser, secondary, context;
  try {
    const { book } = extension, bookRoute = `/manga/${book.id}`;
    const [shared, privateChapter] = [...extension.chapters].sort((a, b) => a.chapterNumber - b.chapterNumber);
    assert.ok(shared.id && privateChapter.id && shared.id !== privateChapter.id);
    const sharedReader = `/reader/${shared.id}`;
    const deviceReader = `/reader/${privateChapter.id}`;
    const hashes = extension.originals.map(sha256);
    browser = await chromium.launch({ executablePath: fixture.browserExecutable });
    context = await browser.newContext({ serviceWorkers: 'block' });
    const other = await context.newPage();
    await connectCompanion(other, backend);
    const primaryMarker = await libraryMarker(other, backend);
    await expect.poll(() => libraryMarker(page, backend)).toBe(primaryMarker);

    await other.goto(backend + bookRoute);
    const otherShared = chapterRow(other, sharedReader);
    await expect(otherShared).toBeVisible({ timeout: 30000 });
    await expect(otherShared.locator('[aria-label="Bookmarked"], [title="Downloaded on server"]')).toHaveCount(0);
    await context.setOffline(true);
    await expect.poll(() => other.evaluate(() => navigator.onLine)).toBe(false);

    await page.goto(appOrigin + bookRoute);
    const row = chapterRow(page, deviceReader);
    await row.getByRole('button', { name: /^Save .* (?:for offline reading|on this device)$/ }).click();
    await expect(row.getByRole('button', { name: /^Remove offline download of / })).toBeVisible({ timeout: 60000 });
    const deviceCopy = await savedChapter(page, { id: privateChapter.id, backend });
    assert.deepEqual(deviceCopy.hashes, hashes);
    assert.equal((await fixtureChapter(backend, privateChapter.id)).isDownloaded, false, 'A device-only copy must not enqueue a server download');

    await chapterRow(page, sharedReader).getByRole('button', { name: /^Actions for / }).click();
    await page.getByRole('menuitem', { name: 'Bookmark', exact: true }).click();
    if (desktop) await extension.query('mutation($ids:[Int!]!){enqueueChapterDownloads(input:{ids:$ids}){downloadStatus{state}}}', { ids: [shared.id] });
    else {
      const [submitted] = await Promise.all([
        page.waitForResponse(response => response.url() === backend + '/api/graphql'
          && response.request().method() === 'POST' && response.request().postDataJSON()?.operationName === 'EnqueueChapterDownload'),
        chapterRow(page, sharedReader).getByRole('button', { name: /Download .* through Suwayomi/ }).click(),
      ]);
      const response = await submitted.json();
      assert.ok(response.data?.enqueueChapterDownload && !response.errors?.length, JSON.stringify(response.errors));
    }
    await expect.poll(async () => (await fixtureChapter(backend, shared.id)), { timeout: 60000 })
      .toMatchObject({ isBookmarked: true, isDownloaded: true });

    extension.stopSource();
    const sourceRequests = extension.requests();
    await context.setOffline(false);
    await expect.poll(() => other.evaluate(() => navigator.onLine)).toBe(true);
    await other.reload();
    await expect(otherShared.locator('[aria-label="Bookmarked"]')).toBeVisible({ timeout: 30000 });
    await expect(otherShared.locator('[title="Downloaded on server"]')).toBeVisible();
    await expect(chapterRow(other, deviceReader).getByRole('button', { name: /^Remove offline download of / })).toHaveCount(0);
    await other.goto(backend + '/downloads');
    await expect(deviceList(other).getByText('No saved chapters yet', { exact: true })).toBeVisible();
    assert.equal(await displayedPageHash(other, backend + sharedReader, backend), hashes[0]);
    const { chapter: { sourceOrder } } = await extension.query('query($id:Int!){chapter(id:$id){sourceOrder}}', { id: shared.id });
    for (const [index, hash] of hashes.entries()) {
      const response = await fetch(`${backend}/api/v1/manga/${book.id}/chapter/${sourceOrder}/page/${index}`, { signal: AbortSignal.timeout(10000) });
      assert.ok(response.ok);
      assert.equal(sha256(Buffer.from(await response.arrayBuffer())), hash);
    }
    assert.equal(extension.requests(), sourceRequests, 'Reading the shared download should need no source images');
    const bookmark = other.getByRole('button', { name: 'Bookmark chapter', exact: true });
    await expect(bookmark).toHaveAttribute('aria-pressed', 'true');
    await bookmark.click();
    await expect.poll(async () => (await fixtureChapter(backend, shared.id)).isBookmarked).toBe(false);

    // The same numeric IDs in another library must never resolve to a device copy from this one.
    secondary = await startLibrary(fixture);
    const differentTitle = 'Unrelated Library Fixture';
    const different = (await fixtureLocalBooks({ ...secondary, source }, { [differentTitle]: ['Chapter 1', 'Chapter 2'] })).get(differentTitle);
    const sameId = different.chapters.find(chapter => chapter.id === privateChapter.id);
    assert.ok(sameId && different.id === book.id, 'The alternate library must reuse the book and chapter IDs');
    assert.ok(['Chapter 1', 'Chapter 2'].includes(sameId.name));
    await copyFile(path.join(source, 'public/demo/moonlit-courier-page.webp'),
      path.join(secondary.rootDir, 'local', differentTitle, sameId.name, '001.webp'));
    await addFixtureBooks(secondary.backend, [different.id]);
    const originalName = await page.evaluate(() => {
      const state = JSON.parse(localStorage.getItem('yomikura-settings')).state;
      return state.profiles.find(profile => profile.id === state.activeProfileId).name;
    });
    await addProfile(page, appOrigin, 'Unrelated library fixture', secondary.backend);
    await expect.poll(() => libraryMarker(page, secondary.backend)).toBeTruthy();
    assert.notEqual(await libraryMarker(page, secondary.backend), primaryMarker);
    await page.goto(appOrigin + bookRoute);
    await expect(page.getByRole('heading', { name: differentTitle, exact: true })).toBeVisible();
    const foreignRow = chapterRow(page, deviceReader);
    await expect(foreignRow).toBeVisible();
    await expect(foreignRow.getByRole('button', { name: /^Remove offline download of / })).toHaveCount(0);
    assert.notEqual(hashes[0], hashes[1]);
    assert.equal(await displayedPageHash(page, appOrigin + deviceReader, secondary.backend), hashes[1], 'The unrelated library must display its own chapter bytes');
    await page.goto(appOrigin + '/downloads');
    await expect(deviceList(page).getByText('No saved chapters yet', { exact: true })).toBeVisible();

    await page.goto(appOrigin + '/settings/connection');
    await page.getByRole('button', { name: `Delete ${originalName} profile`, exact: true }).locator('../..')
      .getByRole('button', { name: 'Switch Server', exact: true }).click();
    await expect(page.getByText('Connected Successfully', { exact: true })).toBeVisible({ timeout: 30000 });
    await page.goto(appOrigin + '/downloads');
    await expect(deviceList(page).getByRole('link', { name: book.title, exact: true })).toBeVisible({ timeout: 30000 });
    assert.deepEqual((await savedChapter(page, { id: privateChapter.id, backend })).hashes, hashes);
    assert.equal(await displayedPageHash(page, appOrigin + deviceReader, backend), hashes[0], 'The original device chapter must decode with its source stopped');
    await page.goto(appOrigin + bookRoute);
    await expect(chapterRow(page, sharedReader).locator('[title="Downloaded on server"]')).toBeVisible();
    await expect(chapterRow(page, sharedReader).locator('[aria-label="Bookmarked"]')).toHaveCount(0);
    return { sharedBookmarkAfterReconnect: true, bookmarkRemovalVisibleOnFirstClient: true, serverDownloadPageHashes: hashes,
      serverDownloadReadableWithoutSource: true, deviceCopyKeptOutOfOtherClient: true,
      deviceCopyKeptOutOfOtherLibraryWithSameIds: true, originalDeviceCopyRestoredOnReturn: true };
  } finally {
    await context?.close();
    await browser?.close();
    await secondary?.stop();
    await extension.close();
  }
}

export async function verifyInstalledSharedLibrary(fixture) {
  assert.ok(path.isAbsolute(fixture.webRoot || ''), 'The matching self-hosted ZIP must be extracted');
  const library = await startLibrary(fixture);
  try {
    await addProfile(fixture.page, fixture.appOrigin, 'Shared library fixture', library.backend);
    return await verifySharedLibrary({ ...fixture, ...library });
  } finally { await library.stop(); }
}
