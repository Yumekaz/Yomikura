import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect } from '@playwright/test';
import { addFixtureBooks, fixtureLocalBooks } from './library-recovery-journey.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';

const invitationTitle = 'Extension Store invitation';
const invitationUrl = 'https://example.invalid/yomikura-store.json';
const storeLink = (scheme, url = invitationUrl) => `${scheme}://extension-store?url=${encodeURIComponent(url)}`;

export async function prepareExternalOpenFixture({ backend, rootDir, source, evidenceDir }) {
  const title = 'New Chapters Fixture';
  const old = (await fixtureLocalBooks({ backend, rootDir, source }, { [title]: ['Chapter 1'] })).get(title);
  await addFixtureBooks(backend, [old.id]);
  await fixtureGraphql(backend, 'mutation($id:Int!){updateChapter(input:{id:$id,patch:{isRead:true}}){chapter{isRead}}}', { id: old.chapters[0].id });
  const book = (await fixtureLocalBooks({ backend, rootDir, source }, { [title]: ['Chapter 1', 'Chapter 2'] })).get(title);
  const chapter = book.chapters.find((item) => item.name === 'Chapter 2');
  assert.ok(chapter);
  const { chapter: release } = await fixtureGraphql(backend, 'query($id:Int!){chapter(id:$id){fetchedAt}}', { id: chapter.id });
  const { createBackup } = await fixtureGraphql(backend, 'mutation{createBackup(input:{}){url}}');
  const downloaded = await fetch(new URL(createBackup.url, backend), { signal: AbortSignal.timeout(20000) });
  assert.ok(downloaded.ok);
  const bytes = Buffer.from(await downloaded.arrayBuffer());
  assert.deepEqual([...bytes.subarray(0, 2)], [0x1f, 0x8b]);
  const backup = path.join(evidenceDir, 'Opened library backup.tachibk');
  const invalid = path.join(evidenceDir, 'Invalid archive.tachibk');
  await mkdir(evidenceDir, { recursive: true });
  await writeFile(backup, bytes);
  await writeFile(invalid, 'not a backup');
  const raw = Number(release.fetchedAt);
  const fetchedAt = Number.isFinite(raw) ? raw * (raw < 30000000000 ? 1000 : 1) : Date.parse(release.fetchedAt);
  assert.ok(Number.isFinite(fetchedAt) && fetchedAt > 0);
  return { book, chapter, fetchedAt, backup, invalid };
}

async function openCorrectBook(page, origin, fixture) {
  await expect(page).toHaveURL(origin + '/updates');
  await expect(page.getByRole('heading', { name: 'Updates', exact: true })).toBeVisible();
  await page.getByRole('group', { name: `${fixture.book.title} · ${fixture.chapter.name}`, exact: true })
    .getByRole('link', { name: fixture.book.title, exact: true }).click();
  await expect(page).toHaveURL(origin + '/manga/' + fixture.book.id);
  await expect(page.getByRole('heading', { name: fixture.book.title, exact: true })).toBeVisible();
}
async function markUpdateRead(page, origin, fixture) {
  await page.goto(origin + '/updates');
  await page.getByRole('button', { name: 'Select chapters', exact: true }).click();
  await page.getByRole('checkbox', { name: `Select ${fixture.chapter.name} from ${fixture.book.title}`, exact: true }).check();
  await page.getByRole('button', { name: 'Mark read', exact: true }).click();
  await expect(page.getByText('1 chapter updated.', { exact: true })).toBeVisible();
}

async function enableBadge(page, origin) {
  await page.goto(origin + '/settings/library');
  const setting = page.getByRole('checkbox', { name: /^Show unread update count/ });
  if (!await setting.isChecked()) await setting.check();
  await expect(setting).toBeChecked();
}

async function reviewStoreWithoutAdding(page, fixtureBackend) {
  const panel = page.getByRole('region', { name: invitationTitle, exact: true });
  await expect(panel.getByText(invitationUrl, { exact: true })).toBeVisible();
  const storesBefore = await fixtureGraphql(fixtureBackend, '{extensionStores{totalCount}}');
  await panel.getByRole('button', { name: 'Review store invitation', exact: true }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Trust example.invalid?', exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  assert.deepEqual(await fixtureGraphql(fixtureBackend, '{extensionStores{totalCount}}'), storesBefore);
}

async function reviewBackupWithoutRestoring(page, fixture) {
  const panel = page.getByRole('region', { name: 'Opened library backup', exact: true });
  await expect(panel.getByText(path.basename(fixture.backup), { exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'Review opened backup', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Choose what to restore', exact: true });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(panel).toHaveCount(0);
}

async function verifyInvalidBackup(page) {
  await page.getByRole('button', { name: 'Review opened backup', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: /gzip|valid Suwayomi backup/i })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Choose what to restore', exact: true })).toHaveCount(0);
}

const librarySnapshot = (backend, fixture) => fixtureGraphql(backend,
  'query($id:Int!){manga(id:$id){id title inLibrary chapters{nodes{id isRead isBookmarked lastPageRead}}} categories{nodes{id name}}}',
  { id: fixture.book.id });

export async function verifyNativeUpdatesAndExternalOpen({ page, origin, backend, fixture, executable, ps, launch, close, keepRunning, tray, quit }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.equal(process.env.RUNNER_OS, 'Windows');
  await enableBadge(page, origin);
  await keepRunning(true);
  const openUpdates = async (label) => {
    const { hiddenWindowHandle } = await tray({ hideOnly: true });
    assert.ok(hiddenWindowHandle);
    await tray({ hiddenWindowHandle, showOnly: true, destination: label });
    await expect(page).toHaveURL(origin + '/updates');
  };
  // Wait for the opt-in request to finish before using the real tray popup.
  await page.waitForTimeout(1900);
  await openUpdates('Updates (1)');
  await openCorrectBook(page, origin, fixture);
  await page.goto(origin + '/settings/privacy');
  const incognito = page.getByRole('checkbox', { name: 'Incognito reading', exact: true });
  await incognito.check();
  await openUpdates('Updates');
  await page.goto(origin + '/settings/privacy');
  await incognito.uncheck();

  const preferences = path.join(process.env.APPDATA, 'app.yomikura', 'desktop-window-preferences.json');
  const originalPreferences = await readFile(preferences);
  try {
    await page.bringToFront();
    const lock = page.getByRole('checkbox', { name: 'Lock when you switch away', exact: true });
    await lock.click();
    await expect.poll(async () => JSON.parse(await readFile(preferences, 'utf8')).requireUnlock, { timeout: 12000 }).toBe(true);
    const { hiddenWindowHandle } = await tray({ hideOnly: true });
    assert.ok(hiddenWindowHandle);
    await tray({ hiddenWindowHandle, showOnly: true, destination: 'Updates' });
    await expect(page.getByRole('heading', { name: 'Your reading room is locked.', exact: true })).toBeVisible();
    await expect(page.getByRole('main')).toHaveCount(0);
    await quit();
  } finally {
    await writeFile(preferences, originalPreferences);
  }
  page = await launch([]);
  await markUpdateRead(page, origin, fixture);
  await openUpdates('Updates');
  const before = await librarySnapshot(backend, fixture);

  const openBackup = async (file) => ps(String.raw`
    $ErrorActionPreference = 'Stop'
    $root = 'HKCU:\Software\Classes'
    $backupKey = Get-Item -LiteralPath "$root\Yomikura.LibraryBackup\shell\open\command"
    $argument = '"' + '--open-backup=' + $env:YOMIKURA_TEST_BACKUP + '"'
    $open = Get-Item -LiteralPath "$root\.tachibk\OpenWithProgids"
    if ($open.GetValueNames() -notcontains 'Yomikura.LibraryBackup') { throw 'The backup Open With entry is missing.' }
    if ($backupKey.GetValue('') -cne ('"' + $env:YOMIKURA_TEST_EXECUTABLE + '" "--open-backup=%1"')) { throw 'The installed backup command points elsewhere.' }
    Start-Process -FilePath $env:YOMIKURA_TEST_EXECUTABLE -ArgumentList $argument -WindowStyle Hidden
  `, { YOMIKURA_TEST_EXECUTABLE: executable, YOMIKURA_TEST_BACKUP: file });
  const openInvitation = (address) => ps('Start-Process -FilePath $env:YOMIKURA_TEST_INVITATION', { YOMIKURA_TEST_INVITATION: address });
  await openBackup(fixture.backup);
  await reviewBackupWithoutRestoring(page, fixture);
  await openBackup(fixture.invalid);
  await verifyInvalidBackup(page);
  await openInvitation(storeLink('yomikura', 'https://example.invalid/index.txt'));
  await expect(page.getByRole('alert').filter({ hasText: 'This Extension Store invitation is invalid.' })).toBeVisible();
  await openInvitation(storeLink('yomikura'));
  await reviewStoreWithoutAdding(page, backend);

  await keepRunning(false);
  await close();
  page = await launch([`--open-backup=${fixture.backup}`]);
  await reviewBackupWithoutRestoring(page, fixture);
  assert.deepEqual(await librarySnapshot(backend, fixture), before);
  return { trayUnread: true, correctBook: true, incognitoCleared: true, lockCleared: true, allReadCleared: true,
    backupRegistration: true, warmBackup: true, coldBackup: true, invalidBackupRejected: true, systemStoreProtocol: true, cancelledBeforeWrites: true };
}

export async function verifyInstalledWebUpdatesAndExternalOpen(page, origin, backend, fixture) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  const context = page.context();
  const manifestUrl = await page.locator('link[rel="manifest"]').evaluate(element => element.href);
  const manifest = await (await page.request.get(manifestUrl)).json();
  const manifestId = new URL(manifest.id ?? manifest.start_url, manifestUrl).href;
  const cdp = await context.newCDPSession(page);
  const clients = new Set();
  await cdp.send('PWA.install', { manifestId, installUrlOrBundleUrl: origin + '/library' });
  try {
    await cdp.send('PWA.changeAppUserSettings', { manifestId, displayMode: 'standalone' });
    const osState = () => cdp.send('PWA.getOsAppState', { manifestId });
    const waitPage = async (destination, ready = async () => true) => {
      let found;
      await expect.poll(async () => {
        for (const target of context.pages().filter(target => target !== page && target.url() === destination)) {
          if (await target.evaluate(() => matchMedia('(display-mode: standalone)').matches).catch(() => false) && await ready(target)) {
            found = target;
            clients.add(target);
            return true;
          }
        }
        return false;
      }, { timeout: 25000 }).toBe(true);
      return found;
    };
    await cdp.send('PWA.launch', { manifestId, url: origin + '/settings/library' });
    const app = await waitPage(origin + '/settings/library');
    await enableBadge(app, origin);
    await expect.poll(async () => (await osState()).badgeCount, { timeout: 20000 }).toBe(1);
    await app.goto(origin + '/updates');
    await openCorrectBook(app, origin, fixture);
    await app.goto(origin + '/settings/privacy');
    const incognito = app.getByRole('checkbox', { name: 'Incognito reading', exact: true });
    await incognito.check();
    await expect.poll(async () => (await osState()).badgeCount).toBe(0);
    await incognito.uncheck();
    await markUpdateRead(app, origin, fixture);
    await expect.poll(async () => (await osState()).badgeCount).toBe(0);
    const before = await librarySnapshot(backend, fixture);
    await app.close();

    const launchFile = async (file) => {
      const result = await cdp.send('PWA.launchFilesInApp', { manifestId, files: [file] });
      assert.ok(result.targetIds.length, 'Chromium launched the associated backup into the installed app');
      return waitPage(origin + '/settings/backup', (client) => client
        .getByRole('region', { name: 'Opened library backup', exact: true })
        .getByText(path.basename(file), { exact: true }).isVisible().catch(() => false));
    };
    const first = await launchFile(fixture.backup);
    await reviewBackupWithoutRestoring(first, fixture);
    const second = await launchFile(fixture.invalid);
    await verifyInvalidBackup(second);
    const handler = manifest.protocol_handlers.find(entry => entry.protocol === 'web+yomikura');
    const storeUrl = new URL(handler.url.replace('%s', encodeURIComponent(storeLink(handler.protocol))), manifestUrl).href;
    await second.goto(storeUrl);
    await reviewStoreWithoutAdding(second, backend);
    assert.deepEqual(await librarySnapshot(backend, fixture), before);
    return { installedBadge: true, correctBook: true, incognitoCleared: true, allReadCleared: true, coldFileHandler: true,
      secondFileHandler: true, invalidBackupRejected: true, browserProtocolRoute: true, cancelledBeforeWrites: true };
  } finally {
    for (const client of clients) await client.close().catch(() => undefined);
    await cdp.send('PWA.uninstall', { manifestId });
    await cdp.detach();
  }
}
