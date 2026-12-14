import { goToReaderPage } from "./reader-controls.mjs";
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, readdir, utimes } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect } from '@playwright/test';
import { sha256, waitForFixture } from './hosted-suwayomi.mjs';
import { hashDisplayedPage, openLocalTitle } from './local-import-journey.mjs';

const execute = promisify(execFile);
const readerPages = ['paper-garden-page.webp', 'moonlit-courier-page.webp'];
const chapterLinks = (page) => page.locator('a.yomi-chapter-content');

async function fixtureTool(source, desktop, ...args) {
  const { stdout } = await execute(desktop ? 'python' : 'python3', [
    path.join(source, 'scripts', 'fixtures', 'comic-info-fixture.py'), ...args,
  ], { windowsHide: true, timeout: 30000 });
  return stdout;
}

async function getLocalBook(backend, bookUrl) {
  const id = Number(new URL(bookUrl).pathname.split('/').at(-1));
  assert.ok(Number.isSafeInteger(id) && id > 0);
  const response = await fetch(backend + '/api/graphql', {
    method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(10000),
    body: JSON.stringify({
      query: 'query($id:Int!){manga(id:$id){title author chapters{nodes{id name chapterNumber uploadDate scanlator}}}}',
      variables: { id },
    }),
  });
  const result = await response.json();
  assert.ok(response.ok && !result.errors && result.data?.manga, JSON.stringify(result.errors));
  return result.data.manga;
}

function milliseconds(value) {
  const number = Number(value);
  return number < 30000000000 ? number * 1000 : number;
}

export async function verifyLocalChapterMetadata({ page, appOrigin, backend, rootDir, source, desktop, patched = false }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  const title = 'Local Metadata Story';
  const directory = path.join(rootDir, 'local', title);
  const demo = path.join(source, 'public', 'demo');
  const dates = {
    'Chapter 02': '2025-06-04T12:00:00Z',
    'Chapter 02.5': '2025-06-03T12:00:00Z',
    'Chapter 10': '2025-06-02T12:00:00Z',
    Interlude: '2025-06-01T12:00:00Z',
  };
  await fixtureTool(source, desktop, directory, demo);
  for (const [name, date] of Object.entries(dates)) {
    const original = new Date(date);
    await utimes(path.join(directory, `${name}.cbz`), original, original);
  }
  const manual = JSON.parse(await fixtureTool(source, desktop, 'inspect', path.join(directory, 'Chapter 02.5.cbz')));
  assert.equal(manual.metadata.Number, '7.25');
  assert.equal(manual.metadata.Translator, 'Embedded translator');
  const names = patched ? ['Chapter 02', 'Embedded subtitle', 'Embedded chapter ten', 'Interlude'] : Object.keys(dates);
  const numbers = [2, patched ? 7.25 : 2.5, 10, -1];
  const uploadDates = [dates['Chapter 02'], patched ? '2024-02-29T00:00:00Z' : dates['Chapter 02.5'], dates['Chapter 10'], dates.Interlude];

  await page.goto(appOrigin + '/settings/advanced');
  await expect(page.getByRole('region', { name: 'Server folder instructions' })).toContainText('Chapter 02.5.cbz');
  const book = await openLocalTitle(page, appOrigin, title);
  await expect(chapterLinks(page).locator(':scope > span:first-child')).toHaveText(names, { timeout: 30000 });
  await expect(page.getByText('Fixture Author', { exact: true })).toBeVisible({ timeout: 30000 });
  const manga = await getLocalBook(backend, book);
  assert.deepEqual([manga.title, manga.author], [title, 'Fixture Author']);
  assert.equal(manga.chapters.nodes.length, names.length);
  const parsed = Object.fromEntries(manga.chapters.nodes.map(({ name, ...chapter }) => [name, chapter]));
  for (const [index, name] of names.entries()) {
    assert.equal(parsed[name]?.chapterNumber, numbers[index], name);
    assert.equal(milliseconds(parsed[name].uploadDate), Date.parse(uploadDates[index]), name);
    assert.equal(parsed[name].scanlator?.trim() || '', patched && index === 1 ? 'Embedded translator' : '', name);
  }
  await chapterLinks(page).filter({ has: page.getByText('Chapter 02', { exact: true }) }).click();
  const next = page.getByRole('link', { name: 'Next', exact: true });
  await expect(next).toHaveAttribute('href', `/reader/${parsed[names[1]].id}`, { timeout: 30000 });
  await next.click();
  assert.equal(await hashDisplayedPage(page, backend, 1), manual.pageHashes[0]);
  return {
    order: names.map((name, index) => ({ name, number: parsed[name].chapterNumber, uploadDate: uploadDates[index] })),
    readerNext: names[1],
    seriesMetadata: 'Title and author read from series ComicInfo',
    perChapterMetadata: patched ? 'Read embedded title, decimal number, leap date and translator. Invalid and missing fields used the filename and modification time.' : 'Pinned Suwayomi used the filename and modification time. Embedded title, number, date and translator were unapplied.',
  };
}

export async function verifyPortableCbz({ page, appOrigin, backend, rootDir, source, desktop, exportDirectory }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  const title = 'Portable & Pages';
  const chapter = 'Chapter 02.5';
  const directory = path.join(rootDir, 'local', title, chapter);
  const demo = path.join(source, 'public', 'demo');
  const expectedHashes = [];
  await mkdir(directory, { recursive: true });
  for (const [index, name] of readerPages.entries()) {
    const image = path.join(demo, name);
    expectedHashes.push(sha256(await readFile(image)));
    await copyFile(image, path.join(directory, `00${index + 1}.webp`));
  }
  const date = new Date('2024-02-29T12:00:00Z');
  await utimes(directory, date, date);

  const book = await openLocalTitle(page, appOrigin, title);
  await chapterLinks(page).filter({ hasText: /^Chapter 02\.5/ }).click();
  assert.equal(await hashDisplayedPage(page, backend, 1), expectedHashes[0]);
  const action = async (label, fileName) => {
    await page.getByRole('button', { name: 'Page actions', exact: true }).click();
    const item = page.getByRole('menuitem', { name: label, exact: true });
    if (desktop) {
      await item.click();
      await expect(page.getByText('Export saved and verified in your chosen folder.', { exact: true }).last()).toBeVisible({ timeout: 30000 });
      return waitForFixture('native saved archive', async () => {
        const files = await readdir(exportDirectory, { recursive: true });
        const file = files.find((name) => path.basename(name) === fileName);
        return file && path.join(exportDirectory, file);
      });
    }
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), item.click()]);
    assert.equal(download.suggestedFilename(), fileName);
    const file = path.join(exportDirectory, fileName);
    await download.saveAs(file);
    return file;
  };
  const ordinaryName = `${title} - ${chapter}.cbz`;
  const portableName = `Ch. 2.5 - ${ordinaryName}`;
  const ordinary = await action('Export chapter as CBZ', ordinaryName);
  const portable = await action('Export CBZ with chapter details', portableName);
  const ordinaryContents = JSON.parse(await fixtureTool(source, desktop, 'inspect', ordinary));
  const portableContents = JSON.parse(await fixtureTool(source, desktop, 'inspect', portable));
  const pageNames = ['0001.webp', '0002.webp'];
  assert.deepEqual(ordinaryContents, { entries: pageNames, metadata: null, pageHashes: expectedHashes });
  assert.deepEqual(portableContents, {
    entries: [...pageNames, 'ComicInfo.xml'],
    metadata: { Title: chapter, Series: title, Number: '2.5', Year: '2024', Month: '2', Day: '29', PageCount: '2' },
    pageHashes: expectedHashes,
  });

  const copiedTitle = 'Portable Readback';
  const destination = path.join(rootDir, 'local', copiedTitle);
  if (desktop) {
    await page.goto(appOrigin + '/settings/advanced');
    const importer = page.getByRole('region', { name: 'Local archive import', exact: true });
    await importer.getByLabel('Archive files', { exact: true }).setInputFiles(portable);
    await importer.getByLabel('Manga title', { exact: true }).fill(copiedTitle);
    await importer.getByRole('button', { name: 'Import to Local source', exact: true }).click();
    await expect(importer.getByRole('status').filter({ hasText: '1 archives copied and verified' })).toBeVisible({ timeout: 30000 });
  } else {
    await mkdir(destination);
    await copyFile(portable, path.join(destination, portableName));
  }
  const exportedHash = sha256(await readFile(portable));
  assert.equal(sha256(await readFile(path.join(destination, portableName))), exportedHash);
  const restored = await openLocalTitle(page, appOrigin, copiedTitle);
  assert.notEqual(restored, book, 'Open the separate Local copy');
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible({ timeout: 30000 });
  const restoredChapter = chapterLinks(page).filter({ hasText: /^Ch\. 2\.5/ });
  await expect(restoredChapter).toHaveCount(1);
  const restoredBook = await getLocalBook(backend, restored);
  assert.equal(restoredBook.title, title);
  assert.equal(restoredBook.chapters.nodes[0].chapterNumber, 2.5);
  await restoredChapter.click();
  const readback = [await hashDisplayedPage(page, backend, 1)];
  await goToReaderPage(page, 2);
  readback.push(await hashDisplayedPage(page, backend, 2));
  assert.deepEqual(readback, expectedHashes);
  return { archiveSha256: exportedHash, metadata: portableContents.metadata, verifiedPages: readback, imagesOnlyDefault: true, reimportedSeries: restoredBook.title, reimportedChapterNumber: 2.5 };
}
