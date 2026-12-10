import { openReaderPagePreviews } from "./reader-controls.mjs";
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';
import { expect } from '@playwright/test';
import { savedChapter } from './download-repair-journey.mjs';
import { sha256, startSuwayomi, stopSuwayomi, waitForFixture } from './hosted-suwayomi.mjs';
import { addFixtureBooks, fixtureChapter, fixtureLocalBooks } from './library-recovery-journey.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';

async function choose(page, select, option) {
  await page.getByRole('combobox', { name: select, exact: true }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

async function switchLibrary(page, appOrigin, name) {
  await page.goto(appOrigin + '/settings/connection');
  await page.locator('div.rounded-xl').filter({ has: page.getByText(name, { exact: true }) })
    .getByRole('button', { name: 'Switch Server', exact: true }).click();
  await expect(page.getByText('Connected Successfully', { exact: true })).toBeVisible({ timeout: 45000 });
  await page.goto(appOrigin + '/browse');
}

async function pinLocalSearch(page, appOrigin, name) {
  await page.goto(appOrigin + '/browse/0?query=Audit%20story');
  await expect(page.getByRole('link', { name: 'Audit story', exact: true })).toBeVisible({ timeout: 30000 });
  await page.getByRole('button', { name: 'Pin Search', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Save this search', exact: true });
  await dialog.getByRole('textbox').fill(name);
  await dialog.getByRole('button', { name: 'Save search', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pinned', exact: true })).toBeDisabled();
  await page.getByRole('link', { name: 'Back to sources', exact: true }).click();
}

async function markProgress(backend, id, patch) {
  await fixtureGraphql(backend, 'mutation($id:Int!,$patch:UpdateChapterPatchInput!){updateChapter(input:{id:$id,patch:$patch}){chapter{id}}}', { id, patch });
}

async function verifyUpdates({ page, appOrigin, backend }, book) {
  const first = book.chapters.find(({ name }) => name === 'Chapter 1');
  const second = book.chapters.find(({ name }) => name === 'Chapter 2');
  await addFixtureBooks(backend, [book.id]);
  await fixtureGraphql(backend, 'mutation($id:Int!){fetchChapterPages(input:{chapterId:$id}){pages}}', { id: first.id });
  await markProgress(backend, first.id, { lastPageRead: 1 });
  await markProgress(backend, second.id, { lastPageRead: 1, isRead: true });
  await page.goto(appOrigin + '/updates');
  await choose(page, 'Update date', 'Publication date');
  const firstRow = page.getByRole('group', { name: 'Audit story · Chapter 1', exact: true });
  const secondRow = page.getByRole('group', { name: 'Audit story · Chapter 2', exact: true });
  await expect(firstRow).toContainText('Page 2 of 3', { timeout: 30000 });
  await expect(secondRow).toBeVisible();
  await page.getByRole('button', { name: 'Select chapters', exact: true }).click();
  await page.getByRole('button', { name: 'Select visible', exact: true }).click();
  await choose(page, 'Reading status', 'Read');
  await expect(page.getByText('1 visible selected · 1 hidden by filters', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Mark unread', exact: true }).click();
  await expect.poll(() => fixtureChapter(backend, second.id)).toMatchObject({ isRead: false, lastPageRead: 0 });
  assert.equal((await fixtureChapter(backend, first.id)).lastPageRead, 1);
  await choose(page, 'Reading status', 'Any reading status');
  await expect(firstRow.getByRole('checkbox')).toBeChecked();
  await expect(secondRow.getByRole('checkbox')).not.toBeChecked();
  await page.getByRole('button', { name: 'Save on this device', exact: true }).click();
  await expect(firstRow.getByText('On this device', { exact: true })).toBeVisible({ timeout: 60000 });
  assert.equal(await savedChapter(page, { id: second.id, backend }), null);
  await choose(page, 'Download status', 'On this device');
  await expect(secondRow).toHaveCount(0);
  await firstRow.getByRole('link', { name: 'Audit story', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Audit story', exact: true })).toBeVisible();
  await expect(page.getByText('Page 2 of 3', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove offline download of Chapter 1', exact: true })).toBeVisible();

  await page.goto(appOrigin + '/updates');
  const updatePolicy = (excludeUnreadChapters) => fixtureGraphql(backend,
    'mutation($input:SetSettingsInput!){setSettings(input:$input){settings{excludeUnreadChapters}}}',
    { input: { settings: { excludeUnreadChapters, excludeNotStarted: false, excludeCompleted: false } } });
  const checkLibrary = async () => {
    const [response] = await Promise.all([
      page.waitForResponse((reply) => reply.url() === backend + '/api/graphql' && reply.request().method() === 'POST' &&
        reply.request().postDataJSON()?.operationName === 'UpdateLibrary'),
      page.getByRole('button', { name: 'Check for updates', exact: true }).click(),
    ]);
    assert.ok((await response.json()).data?.updateLibrary?.updateStatus);
  };
  await updatePolicy(true);
  await checkLibrary();
  await page.getByText('Library check results', { exact: true }).click();
  await expect(page.getByText('1 book skipped by library rules.', { exact: true })).toBeVisible({ timeout: 20000 });
  await updatePolicy(false);
  await checkLibrary();
  const result = await waitForFixture('real Suwayomi result for the test book', async () => {
    const { libraryUpdateStatus } = await fixtureGraphql(backend, '{libraryUpdateStatus{jobsInfo{isRunning} mangaUpdates{status manga{id}}}}');
    return !libraryUpdateStatus.jobsInfo.isRunning && libraryUpdateStatus.mangaUpdates.find(({ manga }) => manga.id === book.id)?.status;
  }, 30000);
  const label = { COMPLETE: 'Checked', FAILED: 'Failed', SKIPPED: 'Skipped' }[result];
  assert.ok(label, 'The server must return a final result');
  await expect(page.getByRole('list', { name: 'Results by book', exact: true }).getByRole('listitem').filter({ hasText: 'Audit story' })).toContainText(label, { timeout: 20000 });
  return { hiddenProgressPreserved: true, selectedProgressMatchedBook: true, onlySelectedChapterSaved: true, skippedByPolicyVisible: true, suwayomiTitleResult: result };
}

async function fileExport(page, action, name, { desktop, exportDirectory }) {
  await page.getByRole('button', { name: 'Page actions', exact: true }).click();
  const command = page.getByRole('menuitem', { name: action, exact: true });
  if (!desktop) {
    const [download] = await Promise.all([page.waitForEvent('download'), command.click()]);
    assert.equal(download.suggestedFilename(), name);
    return readFile(await download.path());
  }
  await command.click();
  await expect(page.getByText('Export saved and verified in your chosen folder.', { exact: true }).last()).toBeVisible();
  return waitForFixture('the exported file', async () => {
    const entries = await readdir(exportDirectory, { recursive: true });
    const file = entries.find((entry) => path.basename(entry) === name);
    return file && await readFile(path.join(exportDirectory, file));
  });
}

function cbzPageHashes(bytes) {
  const hashes = [];
  let offset = 0;
  while (bytes.readUInt32LE(offset) === 0x04034b50) {
    assert.equal(bytes.readUInt16LE(offset + 8), 0, 'Reader archives store original image bytes');
    const length = bytes.readUInt32LE(offset + 18), nameLength = bytes.readUInt16LE(offset + 26);
    const start = offset + 30 + nameLength + bytes.readUInt16LE(offset + 28);
    assert.equal(bytes.subarray(offset + 30, offset + 30 + nameLength).toString(), String(hashes.length + 1).padStart(4, '0') + '.webp');
    hashes.push(sha256(bytes.subarray(start, start + length)));
    offset = start + length;
  }
  assert.equal(bytes.readUInt32LE(offset), 0x02014b50);
  return hashes;
}

async function verifyOfflineTools(fixture, book, stop) {
  const { page, backend, appOrigin, desktop } = fixture;
  const chapter = book.chapters.find(({ name }) => name === 'Chapter 1');
  await page.goto(appOrigin + '/manga/' + book.id);
  const save = page.getByRole('button', { name: desktop ? 'Save Chapter 1 for offline reading' : 'Save Chapter 1 on this device', exact: true });
  await save.click();
  await expect(page.getByRole('button', { name: 'Remove offline download of Chapter 1', exact: true })).toBeVisible({ timeout: 60000 });
  const record = await savedChapter(page, { id: chapter.id, backend });
  const [first, second] = await Promise.all(['paper-garden-page.webp', 'moonlit-courier-page.webp'].map(async (name) => sha256(await readFile(path.join(fixture.source, 'public/demo', name)))));
  assert.deepEqual(record.hashes, [first, second, first]);
  await stop();
  if (!desktop) await page.context().setOffline(true);
  try {
    await page.goto(appOrigin + '/reader/' + chapter.id);
    return await verifySavedPageExports(fixture, record, first);
  } finally {
    if (!desktop) await page.context().setOffline(false);
  }
}

async function verifySavedPageExports(fixture, record, first) {
  const { page, backend, desktop } = fixture;
  await openReaderPagePreviews(page);
  const oldPosition = page.getByRole('button', { name: 'Go to page 1', exact: true });
  await expect(oldPosition).toHaveAttribute('aria-current', 'page');
  const actions = page.getByRole('button', { name: 'Page actions', exact: true });
  // WebView2 can display these URLs under img-src, while connect-src blocks
  // fetching them in script. Observe the Blob given to the real image URL.
  await page.evaluate(() => {
    const blobs = new Map(), revoked = new Set();
    const create = URL.createObjectURL, revoke = URL.revokeObjectURL;
    URL.createObjectURL = (blob) => {
      const url = create.call(URL, blob);
      blobs.set(url, blob);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      if (blobs.delete(url)) revoked.add(url);
      revoke.call(URL, url);
    };
    window.fixturePreview = { blobs, revoked, restore() {
      URL.createObjectURL = create;
      URL.revokeObjectURL = revoke;
      delete window.fixturePreview;
    } };
  });
  await actions.click();
  await page.getByRole('menuitem', { name: 'Open image', exact: true }).click();
  const preview = page.getByRole('dialog', { name: 'Page 1 image', exact: true });
  const image = preview.getByRole('img', { name: 'Original page 1', exact: true });
  await expect(image).toHaveAttribute('src', /^blob:/);
  await expect.poll(() => image.evaluate((node) => node.naturalWidth)).toBeGreaterThan(0);
  const url = await image.getAttribute('src');
  const displayed = await page.evaluate(async (source) => Array.from(new Uint8Array(await window.fixturePreview.blobs.get(source).arrayBuffer())), url);
  assert.equal(sha256(Buffer.from(displayed)), first);
  await page.keyboard.press('Escape');
  await expect(preview).toHaveCount(0);
  await expect(actions).toBeFocused();
  await expect.poll(() => page.evaluate((address) => window.fixturePreview.revoked.has(address), url)).toBe(true);
  await page.evaluate(() => window.fixturePreview.restore());
  const placed = await fileExport(page, 'Save page', (desktop ? 'Chapter 1' : 'Audit story') + ' - Page 1.webp', fixture);
  const archive = await fileExport(page, 'Export chapter as CBZ', 'Audit story - Chapter 1.cbz', fixture);
  assert.equal(sha256(placed), first);
  assert.deepEqual(cbzPageHashes(archive), record.hashes);
  await expect(oldPosition).toHaveAttribute('aria-current', 'page');
  const after = await savedChapter(page, { id: record.id, backend });
  assert.deepEqual([after.lastPageRead, after.isBookmarked, after.isRead], [record.lastPageRead, record.isBookmarked, record.isRead]);
  return { savedImageSha256: first, archivedPageHashes: record.hashes, openedWithServerStopped: true, browserNetworkDisabled: !desktop, objectUrlReleased: true, positionPreserved: true };
}

export async function verifyUpdatesPinsPageTools(fixture) {
  const { backend, appOrigin, source, evidenceDir, java, jar, restart } = fixture;
  let { page } = fixture;
  const [primary] = (await fixtureLocalBooks(fixture, { 'Audit story': ['Chapter 1', 'Chapter 2'] })).values();
  const settings = () => page.evaluate(() => JSON.parse(localStorage.getItem('yomikura-settings')).state);
  const selected = await settings();
  const profile = selected.profiles.find(({ id }) => selected.activeProfileId === id).name;
  await pinLocalSearch(page, appOrigin, 'First library pin');
  const pins = () => page.getByRole('region', { name: 'Pinned searches', exact: true });
  await expect(pins().getByRole('link', { name: /First library pin/ })).toBeVisible();
  const updates = await verifyUpdates(fixture, primary);
  console.log('Updates checks ' + JSON.stringify(updates));

  const rootDir = await mkdtemp(path.join(evidenceDir, 'other-library-'));
  const config = path.join(rootDir, 'settings'), javaTemp = path.join(rootDir, 'java-temp');
  await mkdir(config);
  await mkdir(javaTemp);
  await writeFile(path.join(config, 'migrations.xml'), '<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE properties SYSTEM "http://java.sun.com/dtd/properties.dtd"><properties><entry key="version">3</entry></properties>');
  const holder = createServer().listen(0, '127.0.0.1');
  await once(holder, 'listening');
  const { port } = holder.address();
  await new Promise((resolve, reject) => holder.close((error) => error ? reject(error) : resolve()));
  const address = 'http://127.0.0.1:' + port;
  const server = startSuwayomi(jar, { rootDir, port, java, webUIEnabled: false, systemTrayEnabled: false }, ['-Djava.io.tmpdir=' + javaTemp]);
  try {
    await waitForFixture('second disposable Suwayomi library', async () => (await fixtureGraphql(address, '{aboutServer{version}}')).aboutServer.version);
    const second = { ...fixture, backend: address, rootDir, source };
    const [other] = (await fixtureLocalBooks(second, { 'Audit story': ['Chapter 1'] })).values();
    await page.goto(appOrigin + '/settings/connection');
    await page.getByRole('button', { name: 'Add Server Profile', exact: true }).click();
    await page.getByLabel('Profile Name', { exact: true }).fill('Other audit library');
    await page.getByLabel('Server URL', { exact: true }).fill(address);
    await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
    await expect(page.getByText('Connected Successfully', { exact: true })).toBeVisible({ timeout: 30000 });
    await expect.poll(async () => (await settings()).serverBaseUrl).toBe(address);
    await pinLocalSearch(page, appOrigin, 'Second library pin');
    await expect(pins().getByRole('link', { name: /First library pin/ })).toHaveCount(0);
    if (restart) {
      page = await restart();
      await page.goto(appOrigin + '/browse');
    } else await page.reload();
    await expect(pins().getByRole('link', { name: /Second library pin/ })).toBeVisible({ timeout: 30000 });
    await expect(pins().getByRole('link', { name: /First library pin/ })).toHaveCount(0);
    await switchLibrary(page, appOrigin, profile);
    await expect(pins().getByRole('link', { name: /First library pin/ })).toBeVisible({ timeout: 60000 });
    await expect(pins().getByRole('link', { name: /Second library pin/ })).toHaveCount(0);
    await switchLibrary(page, appOrigin, 'Other audit library');
    await expect(pins().getByRole('link', { name: /Second library pin/ })).toBeVisible();
    const scopes = (await settings()).savedSearches.map(({ libraryKey }) => libraryKey);
    assert.ok(scopes.every((owner) => owner?.startsWith('library:')) && new Set(scopes).size === 2);
    console.log('Saved searches passed with a shared Local source ID and two real libraries.');
    const pageTools = await verifyOfflineTools({ ...second, page }, other, () => stopSuwayomi(server));
    return { updates, searchPins: { separateLibraryMarkers: true, sameSource: '0', profileSwitch: true, clientRestart: !!restart }, pageTools };
  } finally { await stopSuwayomi(server); }
}
