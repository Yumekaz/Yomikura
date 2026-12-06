import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect } from '@playwright/test';
import { fixtureLocalBooks } from './library-recovery-journey.mjs';

// Restrict permission changes to directories made by this test on the runner.
const changeAcl = String.raw`
  $ErrorActionPreference = 'Stop'
  $folder = Get-Item -LiteralPath $env:YOMIKURA_COPY_FIXTURE
  $acl = Get-Acl -LiteralPath $folder.FullName
  $user = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
  $rule = [System.Security.AccessControl.FileSystemAccessRule]::new($user, 'Delete, DeleteSubdirectoriesAndFiles', 'ContainerInherit, ObjectInherit', 'None', 'Deny')
  if ($env:YOMIKURA_BLOCK_COPY -eq 'true') { $acl.AddAccessRule($rule) }
  else { $acl.RemoveAccessRuleSpecific($rule) }
  Set-Acl -LiteralPath $folder.FullName -AclObject $acl
`;
const pending = (name) => /^\.yomikura-copy-.*\.pending$/.test(name);

export async function verifyWindowsCopyRecovery({ page, appOrigin, ps, ...fixture }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.equal(process.env.RUNNER_OS, 'Windows');
  const title = 'Copy recovery fixture';
  const book = (await fixtureLocalBooks({ ...fixture, page }, { [title]: ['Chapter 1'] })).get(title);
  const original = await readFile(path.join(fixture.source, 'public/demo/paper-garden-page.webp'));
  const selectedFolder = path.join(fixture.rootDir, 'local', title);
  const existing = path.join(selectedFolder, 'Chapter 1', '001.webp');
  const denyPublish = (folder, block) => ps(changeAcl, { YOMIKURA_COPY_FIXTURE: folder, YOMIKURA_BLOCK_COPY: String(block) });

  // Select and copy through the real installed form, using an original fixture CBZ.
  const fixtures = await mkdtemp(path.join(process.env.RUNNER_TEMP, 'copy-recovery-'));
  const input = path.join(fixtures, 'Chapter 2.cbz');
  await page.goto(`${appOrigin}/reader/${book.chapters[0].id}`);
  const exportSettings = path.join(process.env.APPDATA, 'app.yomikura', 'reader-export-directory.json');
  const previousDirectory = await readFile(exportSettings).catch((error) => {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  });
  const networkRoot = path.join(fixtures, 'share');
  await mkdir(networkRoot);
  const name = `yomikura-copy-${randomUUID()}`;
  const share = `\\\\localhost\\${name}`;
  let shared = false;
  const item = 'Export chapter as CBZ';
  const actions = page.getByRole('button', { name: 'Page actions', exact: true });
  const menu = page.getByRole('menuitem', { name: item, exact: true });
  const exportChapter = async (outcome) => {
    const dismiss = page.getByRole('button', { name: 'Dismiss notification', exact: true });
    if (await dismiss.isVisible()) await dismiss.click();
    if (!await menu.isVisible()) await actions.click();
    await menu.click();
    const toast = page.locator('.yomi-toast');
    await expect(toast).toBeVisible({ timeout: 20000 });
    assert.match(await toast.locator('span').first().textContent(), outcome);
  };
  const success = /Export saved and verified in your chosen folder\./;
  try {
    await ps(String.raw`
      $ErrorActionPreference = 'Stop'
      $account = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
      New-SmbShare -Name $env:YOMIKURA_COPY_SHARE -Path $env:YOMIKURA_COPY_FIXTURE -FullAccess $account -Temporary -CachingMode None | Out-Null
    `, { YOMIKURA_COPY_SHARE: name, YOMIKURA_COPY_FIXTURE: networkRoot });
    shared = true;
    const series = path.join(networkRoot, title);
    await mkdir(series);
    const first = `${title} - Chapter 1.cbz`;
    const saved = path.join(series, first);
    await writeFile(exportSettings, JSON.stringify(networkRoot));
    await exportChapter(success);
    const archive = await readFile(saved);
    await writeFile(input, archive, { flag: 'wx' });

    await writeFile(exportSettings, JSON.stringify(share));
    const nativeDirectory = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('get_reader_export_directory'));
    assert.ok(nativeDirectory.endsWith(name), 'The installed exporter accepted the loopback UNC destination');
    await denyPublish(series, true);
    try {
      await exportChapter(/The export could not be written:/);
      const files = await readdir(series);
      assert.deepEqual(files.filter((file) => !pending(file)), [first]);
      assert.ok(files.some(pending), 'The real copy reached the publication boundary');
      assert.deepEqual(await readFile(saved), archive);
    } finally { await denyPublish(series, false); }
    await exportChapter(success);
    const retry = path.join(series, first.replace('.cbz', ' (1).cbz'));
    assert.deepEqual(await readFile(retry), archive);

    await page.goto(`${appOrigin}/settings/advanced`);
    const importer = page.getByRole('region', { name: 'Local archive import', exact: true });
    await importer.getByLabel('Archive files', { exact: true }).setInputFiles(input);
    await importer.getByLabel('Manga title', { exact: true }).fill(title);
    const submit = importer.getByRole('button', { name: 'Import to Local source', exact: true });
    await denyPublish(selectedFolder, true);
    try {
      await submit.click();
      await expect(importer.getByRole('alert').filter({ hasText: 'Could not finish Chapter 2.cbz' })).toBeVisible({ timeout: 30000 });
      const files = await readdir(selectedFolder);
      assert.ok(!files.includes('Chapter 2.cbz') && files.some(pending));
      assert.deepEqual(await readFile(existing), original);
    } finally { await denyPublish(selectedFolder, false); }
    await submit.click();
    await expect(importer.getByRole('status').filter({ hasText: '1 archives copied and verified' })).toBeVisible({ timeout: 30000 });
    assert.deepEqual(await readFile(path.join(selectedFolder, 'Chapter 2.cbz')), archive);
    assert.deepEqual(await readFile(input), archive);
    assert.deepEqual(await readFile(saved), archive);
    return { managedImportRetried: true, uncExportRetried: true, previousChaptersPreserved: true,
      interruptedPublicationKeptDraftPrivate: true, sourceAndExportBytesPreserved: true, shareType: 'Windows loopback SMB' };
  } finally {
    if (previousDirectory) await writeFile(exportSettings, previousDirectory);
    else await unlink(exportSettings).catch((error) => { if (error.code !== 'ENOENT') throw error; });
    if (shared) await ps(String.raw`
      $ErrorActionPreference = 'Stop'
      $share = Get-SmbShare -Name $env:YOMIKURA_COPY_SHARE
      if ($share.Path -ne $env:YOMIKURA_COPY_FIXTURE) { throw 'The share no longer points to the fixture' }
      Remove-SmbShare -Name $share.Name -Force
    `, { YOMIKURA_COPY_SHARE: name, YOMIKURA_COPY_FIXTURE: networkRoot });
  }
}
