import { goToReaderPage } from "./reader-controls.mjs";
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect } from '@playwright/test';
import { sha256 } from './hosted-suwayomi.mjs';

export async function verifyLocalImport({ page, appOrigin, backend, rootDir, source, desktop, imageFolders = false }) {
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
  const chapterFolder = imageFolders ? await verifyImageFolder({ page, appOrigin, backend, title, fixtures, folder, destination, desktop, artwork }) : undefined;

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
    chapterFolder,
    rarFallback: desktop ? 'RAR4 and RAR5 batches rejected before writing' : 'Server folder instructions explained unpacking RAR',
    epub: desktop ? 'The picker directed EPUB to an image folder. The extracted page displayed.' : 'The image EPUB opened directly on the Linux server.',
    input: desktop ? 'Verified managed importer and server image folder' : 'Verified server folder instructions and reader',
  };
}

async function verifyImageFolder({ page, appOrigin, backend, title, fixtures, folder, destination, desktop, artwork }) {
  const target = path.join(destination, 'Chapter 05.cbz');
  const source = path.join(fixtures, 'Chapter 05');
  const first = path.join(artwork, 'paper-garden-page.webp'), second = path.join(artwork, 'moonlit-courier-page.webp');
  await mkdir(source);
  await copyFile(first, path.join(source, '1.webp'));
  await copyFile(second, path.join(source, '2.webp'));
  await copyFile(first, path.join(source, '10.webp'));
  const damaged = path.join(destination, 'Chapter 00.cbz');
  const badBytes = Buffer.from('Incomplete comic archive fixture');
  await writeFile(damaged, badBytes, { flag: 'wx' });
  await page.goto(appOrigin + '/settings/advanced');
  const panel = page.getByRole('region', { name: 'Local archive import', exact: true });
  const disclosure = panel.getByText('Import an image folder', { exact: true });
  if (desktop) {
    await disclosure.click();
    const form = panel.getByRole('form', { name: 'Import an image folder', exact: true });
    const picker = form.getByLabel('Image chapter folder', { exact: true });
    const submit = form.getByRole('button', { name: 'Import image chapter', exact: true });
    await expect(picker).toHaveAttribute('webkitdirectory', '');
    await expect(submit).toBeDisabled();
    await picker.setInputFiles(source);
    await expect(form.getByRole('status')).toContainText('3 images');
    await form.getByLabel('Manga title for this folder', { exact: true }).fill(title);

    // Hold the first decoder call so the cancellation happens before native copy begins.
    await page.evaluate(() => {
      const original = window.createImageBitmap;
      window.createImageBitmap = async (...args) => {
        window.createImageBitmap = original;
        await new Promise((resolve) => { window.releaseFixtureImage = resolve; });
        return original(...args);
      };
    });
    await submit.click();
    await form.getByRole('button', { name: 'Cancel import', exact: true }).click();
    await page.evaluate(() => window.releaseFixtureImage());
    await expect(form.getByRole('status').filter({ hasText: 'Chapter import cancelled.' })).toBeVisible();
    await assert.rejects(readFile(target), { code: 'ENOENT' });
    await submit.click();
    await expect(form.getByRole('status').filter({ hasText: 'Chapter copied and verified.' })).toBeVisible({ timeout: 30000 });
    const original = sha256(await readFile(target));
    assert.equal(sha256(await readFile(path.join(source, '2.webp'))), sha256(await readFile(second)));
    await picker.setInputFiles(source);
    await submit.click();
    await expect(form.getByRole('alert')).toContainText('already exists');
    assert.equal(sha256(await readFile(target)), original);

    await form.getByLabel('Chapter name', { exact: true }).fill(path.basename(folder));
    await submit.click();
    await expect(form.getByRole('alert')).toContainText('already exists');
    await assert.rejects(stat(folder + '.cbz'), { code: 'ENOENT' });
    assert.ok(!(await readdir(destination)).some((name) => name.startsWith('.yomikura-copy-')));
  } else {
    await expect(disclosure).toHaveCount(0);
    await expect(panel.getByRole('region', { name: 'Server folder instructions' })).toBeVisible();
    const hostChapter = path.join(destination, path.basename(source));
    await mkdir(hostChapter);
    for (const name of await readdir(source)) await copyFile(path.join(source, name), path.join(hostChapter, name));
  }

  const book = await openLocalTitle(page, appOrigin, title);
  await page.locator('a.yomi-chapter-content').filter({ has: page.getByText('Chapter 05', { exact: true }) }).click();
  assert.equal(await hashDisplayedPage(page, backend, 1), sha256(await readFile(first)));
  await goToReaderPage(page, 2);
  assert.equal(await hashDisplayedPage(page, backend, 2), sha256(await readFile(second)));
  assert.deepEqual(await readFile(damaged), badBytes);
  return { selectedFolder: desktop, hostFolder: !desktop, cancelledWithoutCopy: desktop,
    existingArchiveAndFolderPreserved: desktop, naturalPageOrder: true, damagedArchiveKeptSeparate: true, book: new URL(book).pathname };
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
