import { goToReaderPage } from "./reader-controls.mjs";
import assert from 'node:assert/strict';
import { copyFile, mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { expect } from '@playwright/test';
import { waitForFixture } from './hosted-suwayomi.mjs';
import { openLocalTitle } from './local-import-journey.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';

export async function verifyPortableStorage({ page, appOrigin, executable, serverData, source, hashes, restart, backendArguments }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.equal(process.env.RUNNER_OS, 'Windows');
  const portable = path.join(path.dirname(executable), 'YomikuraPortable');
  const normalized = (value) => path.win32.normalize(value).toLowerCase();
  const verifyRuntimeCache = async (folder) => {
    const temp = path.join(folder, 'runtime-temp');
    assert.ok((await stat(temp)).isDirectory());
    const argument = '-Djava.io.tmpdir=' + temp.replaceAll('\\', '/');
    assert.ok((await backendArguments()).replaceAll('\\', '/').toLowerCase().includes(argument.toLowerCase()));
  };
  const settings = () => page.evaluate(() => JSON.parse(localStorage.getItem('yomikura-settings')).state);
  const advanced = () => page.goto(appOrigin + '/settings/advanced');
  const activeFolder = (target, previous = null) => waitForFixture('connected library in ' + target, async () => {
    const value = await settings();
    return normalized(value.serverDataPath) === normalized(target)
      && (!previous || value.serverBaseUrl !== previous)
      && value.connectionStatus === 'connected' && value;
  }, 360000);
  const original = await activeFolder(serverData);
  await verifyRuntimeCache(serverData);
  const title = 'Storage Round Trip Fixture';
  async function seed(folder) {
    const chapter = path.join(folder, 'local', title, 'Chapter 1');
    await mkdir(chapter, { recursive: true });
    for (let page = 1; page <= 4; page++) {
      await copyFile(path.join(source, 'public/demo/paper-garden-page.webp'), path.join(chapter, '00' + page + '.webp'));
    }
  }
  const bookNote = async () => {
    await page.locator('summary').filter({ hasText: 'My notes' }).click();
    return page.getByRole('textbox', { name: 'A note for ' + title, exact: true });
  };
  await seed(serverData);
  const originalBook = await openLocalTitle(page, appOrigin, title);
  await page.getByRole('button', { name: 'Add to Library', exact: true }).click();
  await page.getByRole('button', { name: 'Save to library', exact: true }).click();
  await (await bookNote()).fill('Draft from the original library.');
  await expect(page.getByRole('status').filter({ hasText: 'Saved on this device' })).toBeVisible();
  await page.getByRole('button', { name: 'Save Chapter 1 for offline reading', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Remove offline download of Chapter 1', exact: true })).toBeVisible({ timeout: 60000 });
  const pages = await hashes();
  assert.equal(pages.length, 4);
  await page.getByRole('link', { name: 'Resume', exact: true }).first().click();
  await goToReaderPage(page, 2);
  const reader = new URL(page.url()).pathname;
  const chapterId = Number(reader.split('/').at(-1));
  const readPosition = async (backend) => (await fixtureGraphql(backend, 'query($id:Int!){chapter(id:$id){lastPageRead isRead}}', { id: chapterId })).chapter;
  await expect.poll(() => readPosition(original.serverBaseUrl), { timeout: 20000 }).toEqual({ lastPageRead: 1, isRead: false });

  await advanced();
  const panel = () => page.getByRole('region', { name: 'Portable mode (data next to app)', exact: true });
  const usePortable = panel().getByRole('button', { name: 'Use portable folder', exact: true });
  const dialog = () => page.getByRole('alertdialog');
  await usePortable.click();
  await expect(dialog()).toContainText(portable.replaceAll('\\', '/'));
  await dialog().getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.equal((await settings()).serverDataPath, original.serverDataPath);
  assert.equal(await stat(portable).catch(() => null), null);
  await usePortable.click();
  await dialog().getByRole('button', { name: 'Use portable folder', exact: true }).click();
  const alternate = await activeFolder(portable, original.serverBaseUrl);
  await verifyRuntimeCache(portable);
  assert.equal(normalized(alternate.portableReturnPath), normalized(serverData));
  assert.equal(alternate.managedLibraryProfileId, original.managedLibraryProfileId);
  await page.goto(appOrigin + '/library');
  await expect(page.getByRole('link', { name: 'Add books', exact: true })).toBeVisible();

  // A second managed root can reuse the same manga and chapter IDs.
  await seed(portable);
  const portableBook = await openLocalTitle(page, appOrigin, title);
  assert.equal(portableBook, originalBook);
  await expect(await bookNote()).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Save Chapter 1 for offline reading', exact: true })).toBeVisible();

  await page.goto(appOrigin + '/settings/connection');
  await page.getByRole('button', { name: 'Add Server Profile', exact: true }).click();
  await page.getByLabel('Profile Name', { exact: true }).fill('Fixture remote library');
  // Use a separately saved profile. Its address is intentionally unreachable.
  await page.getByLabel('Server URL', { exact: true }).fill('http://127.0.0.1:39201');
  await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Delete Fixture remote library profile', exact: true })).toBeVisible();
  const remote = (await settings()).profiles.find(({ name }) => name === 'Fixture remote library');
  assert.equal((await settings()).activeProfileId, remote.id);
  await advanced();
  await expect(panel().getByText('Open your local library to change its storage folder.', { exact: true })).toBeVisible();
  assert.equal((await settings()).managedLibraryProfileId, original.managedLibraryProfileId);
  await page.goto(appOrigin + '/settings/connection');
  await page.getByRole('button', { name: 'Switch Server', exact: true }).click();
  await activeFolder(portable);
  page = await restart();
  await activeFolder(portable);
  await advanced();
  await expect(panel()).toContainText(alternate.portableReturnPath);
  await panel().getByRole('button', { name: 'Return to previous folder', exact: true }).click();
  await expect(dialog()).toContainText(alternate.portableReturnPath);
  await dialog().getByRole('button', { name: 'Return to library folder', exact: true }).click();
  const restored = await activeFolder(serverData, alternate.serverBaseUrl);
  assert.equal(restored.serverBaseUrl, original.serverBaseUrl);
  assert.deepEqual(restored.profiles.find(({ id }) => id === remote.id), remote);
  assert.equal(restored.portableMode, false);
  assert.equal(restored.portableReturnPath, null);

  await page.goto(originalBook);
  await expect(await bookNote()).toHaveValue('Draft from the original library.');
  await expect(page.getByRole('button', { name: 'Remove offline download of Chapter 1', exact: true })).toBeVisible();
  assert.deepEqual(await hashes(), pages);
  assert.deepEqual(await readPosition(restored.serverBaseUrl), { lastPageRead: 1, isRead: false });
  await page.goto(appOrigin + reader);
  await expect(page.getByText('2 of 4 pages', { exact: true })).toBeVisible();
  await expect(page.locator('[id^="reader-page-"]').getByRole('img', { name: 'Page 2', exact: true })).toHaveCSS('opacity', '1');
  return { cancelledWithoutCreatingFolder: true, distinctAddressWithOverlappingIds: true, separateJavaCaches: true, persistedAcrossRestart: true,
    remoteProfilePreserved: true, originalDraftAndReadPosition: true, originalPageHashes: pages };
}
