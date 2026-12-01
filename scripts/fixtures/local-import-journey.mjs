import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect } from '@playwright/test';
import { sha256 } from './hosted-suwayomi.mjs';

export async function verifyLocalImport({ page, appOrigin, rootDir, source, desktop }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  const artwork = path.join(source, 'public', 'demo');
  const fixtures = await mkdtemp(path.join(process.env.RUNNER_TEMP, 'local-import-fixtures-'));
  await promisify(execFile)(desktop ? 'python' : 'python3', [
    path.join(source, 'scripts', 'fixtures', 'make-local-import.py'), fixtures, artwork,
  ], { windowsHide: true, timeout: 30000 });

  const title = 'Local Import Story';
  const destination = path.join(rootDir, 'local', title);
  const accepted = ['Chapter 01.cbz', 'Chapter 02.cbr', 'Chapter 03.epub'];
  const rar5 = 'Chapter 05.rar';
  const files = accepted.map((name) => path.join(fixtures, name));
  await page.goto(appOrigin + '/settings/advanced');
  const importer = page.getByRole('region', { name: 'Local archive import', exact: true });
  await expect(importer.getByRole('region', { name: 'Server folder instructions' })).toContainText('Manga Title/Chapter 02/001.jpg');
  await expect(importer).toContainText('For RAR5');
  const picker = importer.getByLabel('Archive files', { exact: true });
  if (desktop) {
    const manga = importer.getByLabel('Manga title', { exact: true });
    const submit = importer.getByRole('button', { name: 'Import to Local source', exact: true });
    const select = async (archives) => {
      await picker.setInputFiles(archives);
      await manga.fill(title);
      await submit.click();
    };
    await expect(picker).toBeEnabled({ timeout: 30000 });
    await select([files[0], path.join(fixtures, rar5)]);
    await expect(importer.getByRole('alert').filter({ hasText: 'uses RAR5' })).toContainText('Extract the images into a chapter folder');
    await assert.rejects(stat(destination), { code: 'ENOENT' });

    await select(files);
    await expect(importer.getByRole('status').filter({ hasText: '3 archives copied and verified' })).toBeVisible();
    assert.deepEqual((await readdir(destination)).sort(), [...accepted].sort());
    await select([files[0]]);
    await expect(importer.getByRole('alert').filter({ hasText: 'already exists' })).toBeVisible();
  } else {
    await expect(picker).toHaveCount(0);
    await expect(importer).toContainText('The local folder in Suwayomi’s data directory');
    await mkdir(destination, { recursive: true });
    for (const name of [...accepted, rar5]) await copyFile(path.join(fixtures, name), path.join(destination, name));
  }

  const archiveHashes = {};
  for (const name of accepted) {
    archiveHashes[name] = sha256(await readFile(path.join(destination, name)));
    assert.equal(archiveHashes[name], sha256(await readFile(path.join(fixtures, name))));
  }
  const folder = path.join(destination, 'Chapter 04');
  await mkdir(folder);
  const firstPage = path.join(artwork, 'paper-garden-page.webp');
  await copyFile(firstPage, path.join(folder, '001.webp'));
  await copyFile(path.join(artwork, 'moonlit-courier-page.webp'), path.join(folder, '002.webp'));
  const expectedPage = sha256(await readFile(firstPage));

  await page.goto(appOrigin + '/library');
  await page.getByRole('link', { name: 'Add books', exact: true }).click();
  await page.getByRole('link', { name: 'Browse Local source', exact: true }).click();
  await page.getByRole('link', { name: title, exact: true }).click({ timeout: 45000 });
  const book = page.url();
  const pageHashes = {};
  for (const number of ['01', '02', '03', '04']) {
    await page.goto(book);
    await page.getByRole('link', { name: new RegExp(`^Chapter ${number}\\b`) }).click({ timeout: 30000 });
    const image = page.locator('[id^="reader-page-"]').getByRole('img', { name: 'Page 1', exact: true });
    await expect(image).toHaveCSS('opacity', '1', { timeout: 30000 });
    pageHashes[number] = await image.evaluate(async (element) => {
      if (!element.naturalWidth) throw new Error('The reader did not decode the fixture image');
      const response = await fetch(element.currentSrc);
      if (!response.ok) throw new Error('The decoded reader page cannot be fetched');
      const bytes = await crypto.subtle.digest('SHA-256', await response.arrayBuffer());
      return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
    });
    assert.equal(pageHashes[number], expectedPage, `Chapter ${number} should display the original page`);
  }
  if (!desktop) {
    await page.goto(book);
    await page.getByRole('link', { name: /^Chapter 05\b/ }).click({ timeout: 30000 });
    await expect(page.getByRole('button', { name: 'Retry reader', exact: true })
      .or(page.getByText('No pages returned.', { exact: true }))).toBeVisible({ timeout: 30000 });
  }
  return {
    archiveHashes, pageHashes,
    rar5: desktop ? 'Rejected before writing any archive' : 'Bundled Suwayomi failed to read the RAR5 chapter',
    input: desktop ? 'Verified managed importer and server image folder' : 'Verified server folder instructions and reader',
  };
}
