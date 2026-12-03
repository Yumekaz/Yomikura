import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect } from '@playwright/test';
import { fixtureChapter } from './library-recovery-journey.mjs';
import { openLocalTitle } from './local-import-journey.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';

const marker = '.yomikura-managed-storage';
const markerContents = 'YOMIKURA_MANAGED_STORAGE_V1';

export async function verifyInstalledLibraryFolders({ page, appOrigin, backend, serverData, source, ps, hashes, restart }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.equal(process.env.RUNNER_OS, 'Windows');
  const registration = path.join(process.env.APPDATA, 'app.yomikura', 'managed-storage-path.txt');
  const registered = await readFile(registration, 'utf8');
  const setupMarker = path.join(serverData, marker);
  assert.equal(await readFile(setupMarker, 'utf8'), markerContents);
  const bridge = (name, dataPath) => page.evaluate(({ name, dataPath }) =>
    window.__TAURI_INTERNALS__.invoke(name, { dataPath }).then(() => 'ok', (error) => String(error)), { name, dataPath });

  const root = await mkdtemp(path.join(process.env.RUNNER_TEMP, 'library-folder-fixtures-'));
  const rejected = path.join(root, 'documents');
  const unsupported = path.join(root, 'ordinary-file.txt');
  const denied = path.join(root, 'write-denied');
  const invalid = path.join(root, 'invalid-marker');
  await mkdir(rejected);
  await mkdir(denied);
  await mkdir(invalid);
  const originalFiles = { 'server.conf': 'server.port = 7788\n', 'database.mv.db': 'Unrelated document', 'personal.txt': 'Fixture bytes' };
  for (const [name, value] of Object.entries(originalFiles)) await writeFile(path.join(rejected, name), value, { flag: 'wx' });
  await writeFile(unsupported, 'Fixture file', { flag: 'wx' });
  await writeFile(path.join(invalid, marker), 'Different marker', { flag: 'wx' });
  const scope = { YOMIKURA_FIXTURE_FOLDER: denied };
  const accessRule = String.raw`
    $ErrorActionPreference = 'Stop'
    $folder = $env:YOMIKURA_FIXTURE_FOLDER
    $identity = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
    $rule = [System.Security.AccessControl.FileSystemAccessRule]::new($identity, 'CreateFiles, CreateDirectories', 'Deny')
    $acl = Get-Acl -LiteralPath $folder
  `;
  await ps(accessRule + ' $acl.AddAccessRule($rule); Set-Acl -LiteralPath $folder -AclObject $acl', scope);
  try {
    const newPath = path.join(root, 'new library');
    assert.equal(await bridge('validate_library_folder', newPath), 'ok');
    assert.equal(await stat(newPath).catch(() => null), null);
    for (const [folder, message] of [[rejected, /unrecognized library/], [unsupported, /regular library folder/],
      [denied, /not writable/], [invalid, /unrecognized Yomikura storage marker/]]) {
      assert.match(await bridge('validate_library_folder', folder), message);
      assert.match(await bridge('download_suwayomi_jar', folder), message);
    }
    assert.deepEqual((await readdir(rejected)).sort(), Object.keys(originalFiles).sort());
    for (const [name, value] of Object.entries(originalFiles)) assert.equal(await readFile(path.join(rejected, name), 'utf8'), value);
    assert.deepEqual(await readdir(denied), []);
    assert.deepEqual(await readdir(invalid), [marker]);
    assert.equal(await readFile(path.join(invalid, marker), 'utf8'), 'Different marker');
    assert.equal(await readFile(unsupported, 'utf8'), 'Fixture file');
    assert.equal(await readFile(registration, 'utf8'), registered);
  } finally {
    await ps(accessRule + ' $acl.RemoveAccessRuleSpecific($rule); Set-Acl -LiteralPath $folder -AclObject $acl', scope);
  }

  const title = 'Reopen a saved library';
  const pages = path.join(serverData, 'local', title, 'Chapter 1');
  await mkdir(pages, { recursive: true });
  for (const [index, name] of ['paper-garden-page', 'moonlit-courier-page', 'paper-garden-page'].entries()) {
    await writeFile(path.join(pages, `00${index + 1}.webp`), await readFile(path.join(source, 'public/demo', name + '.webp')), { flag: 'wx' });
  }
  const bookUrl = new URL(await openLocalTitle(page, appOrigin, title));
  const bookId = Number(bookUrl.pathname.split('/').at(-1));
  assert.ok(Number.isSafeInteger(bookId) && bookId > 0);
  await page.getByRole('button', { name: 'Add to Library', exact: true }).click();
  await page.getByRole('button', { name: 'Save to library', exact: true }).click();
  await page.getByRole('button', { name: 'Save Chapter 1 for offline reading', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Remove offline download of Chapter 1', exact: true })).toBeVisible({ timeout: 60000 });
  const savedPages = await hashes();
  assert.equal(savedPages.length, 3);
  const { manga } = await fixtureGraphql(backend, 'query($id:Int!){manga(id:$id){chapters{nodes{id}}}}', { id: bookId });
  const chapter = manga.chapters.nodes[0];
  await fixtureGraphql(backend, 'mutation($id:Int!){updateChapter(input:{id:$id,patch:{isBookmarked:true,lastPageRead:1}}){chapter{id}}}', { id: chapter.id });

  async function checkSavedLibrary() {
    await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible({ timeout: 90000 });
    const current = () => page.evaluate(() => JSON.parse(localStorage.getItem('yomikura-settings')).state);
    await expect.poll(async () => (await current()).connectionStatus, { timeout: 90000 }).toBe('connected');
    const active = await current();
    assert.equal(path.normalize(active.serverDataPath), path.normalize(serverData));
    await page.goto(bookUrl.href);
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Remove offline download of Chapter 1', exact: true })).toBeVisible();
    const restored = await fixtureChapter(active.serverBaseUrl, chapter.id);
    assert.equal(restored.isBookmarked, true);
    assert.equal(restored.lastPageRead, 1);
    assert.deepEqual(await hashes(), savedPages);
    return active.serverBaseUrl;
  }

  page = await restart(async () => {
    assert.equal(await readFile(setupMarker, 'utf8'), markerContents);
    await writeFile(setupMarker, markerContents + '\n');
  });
  await checkSavedLibrary();
  assert.equal(await readFile(setupMarker, 'utf8'), markerContents + '\n');
  page = await restart(async () => {
    assert.equal(await readFile(setupMarker, 'utf8'), markerContents + '\n');
    await unlink(setupMarker);
  });
  const address = await checkSavedLibrary();
  assert.equal(await readFile(setupMarker, 'utf8'), markerContents);
  return { page, backend: address, evidence: { newManagedLibrary: true, existingMarkerUntouched: true,
    legacyReopened: true, savedPageCount: savedPages.length, rejectedFolders: 4, rejectedFilesUnchanged: true } };
}
