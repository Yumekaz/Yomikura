import assert from 'node:assert/strict';
import { copyFile, cp, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { chromium, expect } from '@playwright/test';
import { startSuwayomi, stopSuwayomi, waitForFixture } from './hosted-suwayomi.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';
import { verifyExtensionUpdates } from './extension-update-journey.mjs';

export async function verifyReleaseLabels(page, appOrigin, desktop, channel = 'Preview') {
  await page.goto(appOrigin + '/settings/about');
  await expect(page.getByText(channel + (desktop ? ' desktop build' : ' web build'), { exact: true })).toBeVisible();
  const version = page.getByText(/^Version \d+\.\d+\.\d+$/);
  await expect(version).toBeVisible();
  const preview = page.getByRole('link', { name: 'Download previews manually', exact: true });
  if (desktop && channel === 'Preview') await expect(preview).toHaveAttribute('href', 'https://github.com/Yumekaz/Yomikura/releases');
  else await expect(preview).toHaveCount(0);
  if (desktop) {
    await expect(page.getByText(/Automatic checks follow stable releases/)).toBeVisible();
  } else {
    await expect(page.getByText(/This web app updates when the host deploys a new build/)).toBeVisible();
  }
  return { channel, version: (await version.textContent()).replace('Version ', ''), manualPreviewLink: desktop && channel === 'Preview' };
}

async function noteEditor(device, id, title) {
  await device.page.goto(device.appOrigin + '/manga/' + id);
  await device.page.locator('.yomi-book-notes > summary').click();
  return device.page.getByRole('textbox', { name: 'A note for ' + title, exact: true });
}

async function verifyConcurrentNotes({ first, second, backend, rootDir, source }) {
  const title = 'Concurrent Notes Fixture';
  const chapter = path.join(rootDir, 'local', title, 'Chapter 1');
  await mkdir(chapter, { recursive: true });
  await copyFile(path.join(source, 'public/demo/paper-garden-page.webp'), path.join(chapter, '001.webp'));
  const { fetchSourceManga } = await fixtureGraphql(backend,
    'mutation($title:String!){fetchSourceManga(input:{source:"0",page:1,type:SEARCH,query:$title}){mangas{id title}}}', { title });
  const book = fetchSourceManga.mangas.find((entry) => entry.title === title);
  assert.ok(book);
  await fixtureGraphql(backend, 'mutation($id:Int!){setMangaMetas(input:{items:[{mangaIds:[$id],metas:[{key:"yomikura.notes.v1",value:"Earlier note"}]}]}){metas{value}}}', { id: book.id });
  const localText = 'First reader draft · ' + '🌙'.repeat(2400);
  const otherText = 'Second reader draft';
  const [editorA, editorB] = await Promise.all([noteEditor(first, book.id, title), noteEditor(second, book.id, title)]);
  await Promise.all([expect(editorA).toHaveValue('Earlier note'), expect(editorB).toHaveValue('Earlier note')]);
  await Promise.all([editorA.fill(localText), editorB.fill(otherText)]);
  const api = backend + '/api/graphql';
  let waiting = 0, release;
  const barrier = new Promise((resolve) => { release = resolve; });
  const alignWrites = async (route) => {
    if (route.request().postDataJSON()?.operationName !== 'SaveBookNoteRevision') return route.fallback();
    waiting += 1;
    if (waiting === 2) release();
    await barrier;
    await route.continue();
  };
  const devices = [first, second];
  const readMeta = async () => (await fixtureGraphql(backend, 'query($id:Int!){manga(id:$id){meta{key value}}}', { id: book.id })).manga.meta;
  const isRevision = (entry) => /^yomikura\.notes\.v2:[a-f0-9-]{36}$/.test(entry.key);
  await Promise.all(devices.map(({ page }) => page.route(api, alignWrites)));
  try {
    await Promise.all(devices.map(({ page }) => page.getByRole('button', { name: 'Sync note', exact: true }).click()));
    await expect.poll(() => waiting, { timeout: 25000 }).toBe(2);
    await expect.poll(async () => (await readMeta()).filter(isRevision).length, { timeout: 25000 }).toBe(2);
    for (const { page } of devices) await expect(page.getByRole('button', { name: 'Sync note', exact: true })).toBeEnabled();
  } finally {
    release();
    await Promise.all(devices.map(({ page }) => page.unroute(api, alignWrites)));
  }

  await Promise.all(devices.map((device) => noteEditor(device, book.id, title)));
  for (const { page } of devices) {
    const competing = page.locator('.yomi-note-conflict');
    await expect(competing).toContainText(localText);
    await expect(competing).toContainText(otherText);
    await expect(competing.getByRole('button', { name: /^Keep library version / })).toHaveCount(2);
  }
  const merged = 'Reviewed and combined on the first device';
  await editorA.fill(merged);
  await first.page.getByRole('button', { name: 'Keep the text in my editor', exact: true }).click();
  await expect(first.page.getByRole('status').filter({ hasText: 'Saved to your library and this device.' })).toBeVisible();
  await expect(await noteEditor(second, book.id, title)).toHaveValue(merged);
  await expect(second.page.locator('.yomi-note-conflict')).toHaveCount(0);
  const persisted = await readMeta();
  assert.equal(persisted.filter(isRevision).length, 3);
  assert.equal(persisted.find((entry) => entry.key === 'yomikura.notes.v1')?.value, 'Earlier note');
  assert.ok(persisted.every(({ value }) => value.length <= 4096));
  return { sharedBaseline: true, competingRevisionsVisible: true, resolutionSynced: true, earlierSnapshotRetained: true,
    longNoteLength: localText.length, archivedRevisions: 3 };
}

async function connectWeb(page, origin) {
  await page.goto(origin + '/setup');
  const settings = () => page.evaluate(() => JSON.parse(localStorage.getItem('yomikura-settings') ?? '{}').state ?? {});
  await expect.poll(async () => (await settings()).connectionStatus, { timeout: 20000 }).toMatch(/^(connected|error)$/);
  const current = await settings();
  if (current.connectionStatus === 'connected') {
    if (current.serverBaseUrl === origin) return;
    await page.getByRole('button', { name: 'Connect another library', exact: true }).click();
  }
  const address = page.getByLabel('Your Suwayomi address', { exact: true });
  await address.fill(origin);
  await page.getByRole('button', { name: 'Connect my library', exact: true }).click();
  await expect(page.getByText('Your library is connected. Next, choose your sources below.', { exact: true })).toBeVisible({ timeout: 30000 });
}

export async function verifyNotesExtensionsAndChannel(fixture) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  const { page, appOrigin, backend, desktop } = fixture;
  const releaseChannel = await verifyReleaseLabels(page, appOrigin, desktop);
  const browser = desktop ? await chromium.launch() : page.context().browser();
  assert.ok(browser);
  const context = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const other = await context.newPage();
    await connectWeb(other, backend);
    const webChannel = await verifyReleaseLabels(other, backend, false);
    assert.equal(releaseChannel.version, webChannel.version);
    const notes = await verifyConcurrentNotes({ ...fixture, first: { page, appOrigin }, second: { page: other, appOrigin: backend } });
    console.log('Concurrent note checks ' + JSON.stringify(notes));
    await context.close();
    const extensions = await verifyExtensionUpdates(fixture);
    return { notes, extensions, releaseChannel, webChannel };
  } finally {
    await context.close().catch(() => undefined);
    if (desktop) await browser.close();
  }
}

export async function verifyInstalledNotesExtensionsAndChannel({ page, appOrigin, webRoot, evidenceDir, java, ...fixture }) {
  assert.ok(path.isAbsolute(webRoot || ''));
  const rootDir = await mkdtemp(path.join(evidenceDir, 'notes-and-extensions-'));
  const settings = path.join(rootDir, 'settings');
  const javaTemp = path.join(rootDir, 'java-temp');
  await mkdir(settings);
  await mkdir(javaTemp);
  await writeFile(path.join(settings, 'migrations.xml'),
    '<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE properties SYSTEM "http://java.sun.com/dtd/properties.dtd"><properties><entry key="version">3</entry></properties>');
  await cp(webRoot, path.join(rootDir, 'webUI'), { recursive: true });
  const holder = createServer().listen(0, '127.0.0.1');
  await once(holder, 'listening');
  const { port } = holder.address();
  await new Promise((resolve) => holder.close(resolve));
  const backend = 'http://127.0.0.1:' + port;
  const server = startSuwayomi(fixture.jar, {
    rootDir, port, java, webUIEnabled: true, webUIFlavor: 'CUSTOM', systemTrayEnabled: false,
  }, ['-Djava.io.tmpdir=' + javaTemp]);
  try {
    await waitForFixture('stock Suwayomi hosting the companion ZIP', async () => (await fixtureGraphql(backend, '{aboutServer{version}}')).aboutServer.version, 90000);
    await page.goto(appOrigin + '/settings/connection');
    await page.getByRole('button', { name: 'Add Server Profile', exact: true }).click();
    await page.getByLabel('Profile Name', { exact: true }).fill('Disposable notes and extensions');
    await page.getByLabel('Server URL', { exact: true }).fill(backend);
    await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
    await expect(page.getByText('Connected Successfully', { exact: true })).toBeVisible({ timeout: 30000 });
    return await verifyNotesExtensionsAndChannel({ ...fixture, desktop: true, page, appOrigin, backend, rootDir, evidenceDir });
  } finally { await stopSuwayomi(server); }
}
