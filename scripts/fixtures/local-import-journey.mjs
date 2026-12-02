import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect } from '@playwright/test';
import { sha256 } from './hosted-suwayomi.mjs';

export async function verifyLocalImport({ page, appOrigin, backend, rootDir, source, desktop }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  const artwork = path.join(source, 'public', 'demo');
  const fixtures = await mkdtemp(path.join(process.env.RUNNER_TEMP, 'local-import-fixtures-'));
  await promisify(execFile)(desktop ? 'python' : 'python3', [
    path.join(source, 'scripts', 'fixtures', 'make-local-import.py'), fixtures, artwork,
  ], { windowsHide: true, timeout: 30000 });

  const title = 'Local Import Story';
  const destination = path.join(rootDir, 'local', title);
  const epub = 'Chapter 03.epub';
  const accepted = ['Chapter 01.cbz', 'Chapter 02.zip'];
  if (!desktop) accepted.push(epub);
  const files = accepted.map((name) => path.join(fixtures, name));
  await page.goto(appOrigin + '/settings/advanced');
  const importer = page.getByRole('region', { name: 'Local archive import', exact: true });
  await expect(importer.getByRole('region', { name: 'Server folder instructions' })).toContainText('Manga Title/Chapter 02/001.jpg');
  await expect(importer).toContainText('For CBR/RAR');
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
    await expect(picker).toHaveAttribute('accept', '.cbz,.zip');
    for (const name of ['Chapter 02.cbr', 'Chapter 05.rar', epub]) {
      await picker.setInputFiles([files[0], path.join(fixtures, name)]);
      await expect(importer.getByRole('alert').filter({ hasText: name })).toContainText('Extract the images into a chapter folder');
      await expect(submit).toBeDisabled();
      await assert.rejects(stat(destination), { code: 'ENOENT' });
    }

    await select(files);
    await expect(importer.getByRole('status').filter({ hasText: '2 archives copied and verified' })).toBeVisible();
    assert.deepEqual((await readdir(destination)).sort(), [...accepted].sort());
    await select([files[0]]);
    await expect(importer.getByRole('alert').filter({ hasText: 'already exists' })).toBeVisible();
  } else {
    await expect(picker).toHaveCount(0);
    await expect(importer).toContainText('The local folder in Suwayomi’s data directory');
    await mkdir(destination, { recursive: true });
    for (const name of accepted) await copyFile(path.join(fixtures, name), path.join(destination, name));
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
  if (desktop) {
    const epubFolder = path.join(destination, 'Chapter 03');
    await mkdir(epubFolder);
    for (const name of ['001.webp', '002.webp']) {
      await copyFile(path.join(fixtures, 'epub-pages', name), path.join(epubFolder, name));
    }
  }
  const expectedPage = sha256(await readFile(firstPage));

  const book = await openLocalTitle(page, appOrigin, title);
  const pageHashes = {};
  for (const number of ['01', '02', '03', '04']) {
    await page.goto(book);
    await page.getByRole('link', { name: new RegExp(`^Chapter ${number}\\b`) }).click({ timeout: 30000 });
    pageHashes[number] = await hashDisplayedPage(page, backend, 1, `Chapter ${number} should decode its first image`);
    assert.equal(pageHashes[number], expectedPage, `Chapter ${number} should display the original page`);
  }
  return {
    archiveHashes, pageHashes,
    rarFallback: desktop ? 'RAR4 and RAR5 batches rejected before writing' : 'Server folder instructions explained unpacking RAR',
    epub: desktop ? 'The picker directed EPUB to an image folder. The extracted page displayed.' : 'The image EPUB opened directly on the Linux server.',
    input: desktop ? 'Verified managed importer and server image folder' : 'Verified server folder instructions and reader',
  };
}

export async function openLocalTitle(page, appOrigin, title) {
  await page.goto(appOrigin + '/library');
  await page.getByRole('link', { name: 'Add books', exact: true }).click();
  await page.getByRole('region', { name: 'localsourcelang sources', exact: true })
    .getByRole('link', { name: 'Browse Local source', exact: true }).click();
  await page.getByRole('link', { name: title, exact: true }).click({ timeout: 45000 });
  await expect(page).toHaveURL(/\/manga\/\d+$/);
  return page.url();
}

export async function hashDisplayedPage(page, backend, number, description = `Decode page ${number}`) {
  const image = page.locator('[id^="reader-page-"]').getByRole('img', { name: `Page ${number}`, exact: true });
  await expect(image, description).toHaveCSS('opacity', '1', { timeout: 30000 });
  const displayedPage = await image.evaluate((element) => {
    if (!element.naturalWidth) throw new Error('The reader did not decode the fixture image');
    return element.currentSrc;
  });
  assert.equal(new URL(displayedPage).origin, backend);
  const response = await fetch(displayedPage, { signal: AbortSignal.timeout(10000) });
  assert.ok(response.ok, `Get the displayed page ${number}`);
  return sha256(Buffer.from(await response.arrayBuffer()));
}
