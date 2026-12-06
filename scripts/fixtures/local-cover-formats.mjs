import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect } from '@playwright/test';
import { fixtureGraphql } from './runtime-compatibility.mjs';
import { hashDisplayedPage } from './local-import-journey.mjs';
import { sha256 } from './hosted-suwayomi.mjs';

export async function verifyLocalCoverFormats({ page, appOrigin, backend, rootDir, source, desktop }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  const artwork = path.join(source, 'public', 'demo');
  const fixtures = await mkdtemp(path.join(process.env.RUNNER_TEMP, 'local-cover-formats-'));
  await promisify(execFile)(desktop ? 'python' : 'python3', [
    path.join(source, 'scripts', 'fixtures', 'make-local-import.py'), fixtures, artwork,
  ], { windowsHide: true, timeout: 30000 });
  const local = path.join(rootDir, 'local');
  const original = sha256(await readFile(path.join(artwork, 'paper-garden-page.webp')));
  const custom = sha256(await readFile(path.join(artwork, 'moonlit-courier-page.webp')));
  const formats = [
    { label: 'CBZ', archive: 'Chapter 01.cbz' },
    { label: 'EPUB', archive: 'Chapter 03.epub' },
    { label: 'Damaged Neighbor', archive: 'Chapter 01.cbz', damaged: true },
    { label: 'Existing', archive: 'Chapter 01.cbz', explicit: true },
  ];
  for (const entry of formats) {
    entry.title = 'Local Cover Formats ' + entry.label;
    entry.dir = path.join(local, entry.title);
    await mkdir(entry.dir, { recursive: true });
    await copyFile(path.join(fixtures, entry.archive), path.join(entry.dir, entry.archive));
    if (entry.damaged) await writeFile(path.join(entry.dir, 'Chapter 00.epub'), 'This file is incomplete');
    if (entry.explicit) await copyFile(path.join(artwork, 'moonlit-courier-page.webp'), path.join(entry.dir, 'cover.webp'));
  }
  const { fetchSourceManga } = await fixtureGraphql(backend, 'mutation { fetchSourceManga(input:{source:"0", page:1, type:SEARCH, query:"Local Cover Formats"}) { mangas { id title thumbnailUrl } } }');
  assert.equal(fetchSourceManga.mangas.length, formats.length);
  const result = {};
  for (const entry of formats) {
    const book = fetchSourceManga.mangas.find((book) => book.title === entry.title);
    assert.ok(book);
    const coverFile = path.join(entry.dir, 'cover.jpg');
    await assert.rejects(readFile(coverFile), { code: 'ENOENT' });
    const url = new URL(book.thumbnailUrl, backend);
    assert.equal(url.origin, backend);
    const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
    assert.equal(response.status, 200, entry.title);
    assert.match(response.headers.get('content-type'), /^image\/webp/);
    const coverHash = sha256(Buffer.from(await response.arrayBuffer()));
    assert.equal(coverHash, entry.explicit ? custom : original);
    if (entry.explicit) await assert.rejects(readFile(coverFile), { code: 'ENOENT' });
    else assert.equal(sha256(await readFile(coverFile)), coverHash);
    await page.goto(appOrigin + '/manga/' + book.id);
    const chapter = page.locator('a.yomi-chapter-content').filter({ hasText: path.parse(entry.archive).name });
    await expect(chapter).toBeVisible({ timeout: 30000 });
    if (entry.label === 'EPUB') {
      await expect(page.locator('.yomi-detail-summary').getByText('Local Fixture Author', { exact: true })).toBeVisible();
      await expect(chapter.getByText('Local Fixture Author', { exact: true })).toBeVisible();
    }
    await chapter.click();
    assert.equal(await hashDisplayedPage(page, backend, 1), original);
    result[entry.label] = { coverHash, chapterRead: true };
  }
  return result;
}
