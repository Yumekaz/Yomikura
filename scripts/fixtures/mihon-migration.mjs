import assert from 'node:assert/strict';
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect } from '@playwright/test';
import { sha256 } from './hosted-suwayomi.mjs';

export const mihonFixture = process.env.YOMIKURA_MIHON_FIXTURE;

export async function seedMihonLocalPages(root, source) {
  for (const chapter of ['Chapter 1', 'Chapter 2']) {
    const folder = path.join(root, 'local', 'Mihon Migration Story', chapter);
    await mkdir(folder, { recursive: true });
    for (let page = 1; page <= 4; page++) {
      const art = page % 2 ? 'paper-garden-page.webp' : 'moonlit-courier-page.webp';
      await copyFile(path.join(source, 'public', 'demo', art), path.join(folder, `00${page}.webp`));
    }
  }
}

export async function verifyMihonRestore(page, appOrigin, backend) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.ok(path.isAbsolute(mihonFixture), 'The Mihon export must come from the downloaded fixture artifact');
  const manifest = JSON.parse(await readFile(path.join(mihonFixture, 'manifest.json'), 'utf8'));
  assert.equal(manifest.version, 'v0.21.3');
  assert.equal(manifest.commit, 'feadad5e1e2bf638be6e2ca317d11657b09d4596');
  assert.equal(manifest.apkSha256, 'ec762db5e17d334a2dc0adf6c6ae9aec400499217e7625e8b7fbd40a86887671');
  assert.equal(manifest.export, 'Mihon Create backup screen');
  const archive = await readFile(path.join(mihonFixture, 'mihon-migration.tachibk'));
  assert.equal(sha256(archive), manifest.backupSha256);
  assert.match(backend, /^http:\/\/127\.0\.0\.1:\d+$/);
  async function library() {
    const response = await fetch(backend + '/api/graphql', {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(10000),
      body: JSON.stringify({ query: `{
        mangas(filter: { inLibrary: { equalTo: true } }) {
          nodes {
            id title sourceId
            categories { nodes { name } }
            chapters { nodes { id name lastPageRead isBookmarked isRead } }
          }
        }
      }` }),
    });
    const body = await response.json();
    assert.ok(response.ok && body.data && !body.errors, JSON.stringify(body.errors));
    return body.data.mangas.nodes;
  }
  assert.deepEqual(await library(), [], 'Start with an empty Suwayomi library');

  await page.goto(appOrigin + '/settings/backup');
  const picker = page.locator('input[type="file"][accept=".tachibk"]');
  const missing = page.getByRole('alertdialog', { name: 'Restore with missing sources or trackers?' });
  async function openMissingSourceReview() {
    await expect(picker).toBeEnabled({ timeout: 30000 });
    await picker.setInputFiles({ name: 'mihon-migration.tachibk', mimeType: 'application/gzip', buffer: archive });
    await page.getByRole('button', { name: 'Back up and restore', exact: true }).click();
    await expect(missing.getByText(new RegExp(manifest.missingCatalog))).toBeVisible({ timeout: 30000 });
  }
  await openMissingSourceReview();
  await missing.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(missing).toHaveCount(0);
  assert.deepEqual(await library(), [], 'Cancel the warning without changing the library');
  await openMissingSourceReview();
  await missing.getByRole('button', { name: 'Back up and restore anyway', exact: true }).click();
  await expect(page.getByText(/^Backup restored successfully/).first()).toBeVisible({ timeout: 45000 });
  await expect(page.getByRole('region', { name: 'Saved backups' }).getByText(/Safety copy/)).toBeVisible();

  const books = await library();
  assert.deepEqual(books.map(({ title }) => title).sort(), [manifest.localTitle, manifest.missingTitle].sort());
  const local = books.find(({ title }) => title === manifest.localTitle);
  const missingBook = books.find(({ title }) => title === manifest.missingTitle);
  assert.equal(String(local.sourceId), '0');
  assert.equal(String(missingBook.sourceId), manifest.missingSourceId, 'The restored source ID retains every digit');
  assert.deepEqual(local.categories.nodes.map(({ name }) => name).sort(), [...manifest.categories].sort());
  assert.deepEqual(missingBook.categories.nodes.map(({ name }) => name), ['Migration Keep']);

  const localChapter = local.chapters.nodes.find(({ name }) => name === 'Chapter 1');
  const missingChapter = missingBook.chapters.nodes.find(({ name }) => name === 'Chapter 1');
  assert.equal(local.chapters.nodes.length, 2);
  assert.equal(local.chapters.nodes.find(({ name }) => name === 'Chapter 2')?.isRead, true);
  assert.deepEqual([localChapter?.lastPageRead, localChapter?.isBookmarked, localChapter?.isRead], [2, true, false]);
  assert.deepEqual([missingChapter?.lastPageRead, missingChapter?.isBookmarked, missingChapter?.isRead], [1, true, false]);

  await page.goto(`${appOrigin}/manga/${local.id}`);
  await expect(page.getByRole('heading', { name: manifest.localTitle, exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Resume', exact: true }).first().click();
  await expect(page).toHaveURL(new RegExp(`/reader/${localChapter.id}$`));
  await expect(page.getByText('3 of 4 pages', { exact: true })).toBeVisible({ timeout: 30000 });
  await expect(page.locator('[id^="reader-page-"]').getByRole('img', { name: 'Page 3', exact: true })).toHaveCSS('opacity', '1');

  await page.goto(`${appOrigin}/manga/${missingBook.id}`);
  await expect(page.getByRole('heading', { name: manifest.missingTitle, exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Resume', exact: true }).first().click();
  const recovery = page.getByRole('alert').filter({ hasText: 'This title’s source is missing' });
  await expect(recovery).toBeVisible({ timeout: 30000 });
  await expect(recovery.getByRole('link', { name: 'Open Extensions' })).toHaveAttribute('href', '/extensions');
  await expect(recovery.getByRole('link', { name: 'Browse alternate sources' })).toBeVisible();
  const afterFailure = (await library()).find(({ id }) => id === missingBook.id).chapters.nodes[0];
  assert.deepEqual(afterFailure, missingChapter, 'The failed read must preserve the restored bookmark and progress');

  return {
    backupSha256: manifest.backupSha256, mihon: manifest.version,
    checks: ['Named warning before restore and cancel without changes', 'Verified safety backup',
      'Two categories with correct membership', 'Bookmarks, read state and page positions survived',
      'Opened copied local art and resumed at page 3', 'Missing source offers Extensions and preserves its chapter data'],
  };
}
