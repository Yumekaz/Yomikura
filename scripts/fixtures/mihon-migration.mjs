import assert from 'node:assert/strict';
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { expect } from '@playwright/test';
import { sha256 } from './hosted-suwayomi.mjs';
import { verifyManualBackupScopes } from './manual-backup-scopes.mjs';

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

export async function verifyMihonRestore(page, appOrigin, backend, runtime) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.ok(path.isAbsolute(mihonFixture), 'The Mihon export must come from the downloaded fixture artifact');
  const manifest = JSON.parse(await readFile(path.join(mihonFixture, 'manifest.json'), 'utf8'));
  assert.equal(manifest.version, 'v0.21.3');
  assert.equal(manifest.commit, 'feadad5e1e2bf638be6e2ca317d11657b09d4596');
  assert.equal(manifest.apkSha256, 'ec762db5e17d334a2dc0adf6c6ae9aec400499217e7625e8b7fbd40a86887671');
  assert.equal(manifest.export, 'Mihon Create backup screen');
  assert.ok(manifest.history?.[manifest.localTitle]?.['Chapter 1'] && manifest.tracker, 'Use the verified Mihon export with history and tracker metadata');
  const archive = await readFile(path.join(mihonFixture, 'mihon-migration.tachibk'));
  assert.equal(sha256(archive), manifest.backupSha256);
  assert.match(backend, /^http:\/\/127\.0\.0\.1:\d+$/);
  async function graphql(query, variables) {
    const response = await fetch(backend + '/api/graphql', {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(10000),
      body: JSON.stringify({ query, variables }),
    });
    const body = await response.json();
    assert.ok(response.ok && body.data && !body.errors, JSON.stringify(body.errors));
    return body.data;
  }
  const library = async () => (await graphql(`{
    mangas(filter: { inLibrary: { equalTo: true } }) {
      nodes {
        id title sourceId
        categories { nodes { id name } }
        chapters { nodes { id name lastPageRead lastReadAt isBookmarked isRead } }
      }
    }
  }`)).mangas.nodes;
  assert.deepEqual(await library(), [], 'Start with an empty Suwayomi library');

  await page.goto(appOrigin + '/settings/backup');
  const picker = page.locator('input[type="file"][accept=".tachibk"]');
  await rejectIncompatibleBackups(page, picker, graphql, library);
  const missing = page.getByRole('alertdialog', { name: 'Restore with missing sources or trackers?' });
  async function openMissingSourceReview() {
    await expect(picker).toBeEnabled({ timeout: 30000 });
    await picker.setInputFiles({ name: 'mihon-migration.tachibk', mimeType: 'application/gzip', buffer: archive });
    await page.getByRole('button', { name: 'Review restore', exact: true }).click();
    await expect(missing.getByText(new RegExp(manifest.missingCatalog))).toBeVisible({ timeout: 30000 });
    await expect(missing).toContainText(manifest.tracker.name);
  }
  await openMissingSourceReview();
  await missing.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(missing).toHaveCount(0);
  assert.deepEqual(await library(), [], 'Cancel the warning without changing the library');
  await openMissingSourceReview();
  await missing.getByRole('button', { name: 'Back up and restore anyway', exact: true }).click();
  await expect(page.getByText(/^Backup restored[ .]/).first()).toBeVisible({ timeout: 45000 });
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

  await verifyRestoredHistoryAndTracking({ page, appOrigin, graphql, manifest, books, local });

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

  const manualBackupScopes = await verifyManualBackupScopes({ page, appOrigin, graphql, runtime });
  const retainedPages = await verifySelectedSections({ page, appOrigin, backend, graphql, library, local, localChapter });

  return {
    backupSha256: manifest.backupSha256, mihon: manifest.version,
    manualBackupScopes,
    checks: ['Unsupported file and invalid gzip payload rejected before library or backup writes',
      'Named source and tracker warning before restore and cancel without changes', 'Verified safety backup',
      'Two categories with correct membership', 'Bookmarks, read state and page positions survived',
      'Exact restored chapter timestamps and latest entries shown in History',
      'Supported tracker retained its provider, remote and library IDs and fractional chapter progress while signed out',
      'Opened copied local art and resumed at page 3', 'Missing source offers Extensions and preserves its chapter data',
      'Escape and final cancellation preserved server state and backup count',
      'Collections-only restore kept chapter progress, settings, notes and the library identity',
      'Settings-only restore applied the saved preference and retained all books, collections and chapter progress', retainedPages],
  };
}

async function rejectIncompatibleBackups(page, picker, graphql, library) {
  const backups = page.getByRole('region', { name: 'Saved backups' });
  await expect(backups.getByText('No saved backups for this server.')).toBeVisible();
  const serverState = async () => ({ books: await library(), categories: (await graphql('{ categories { nodes { id name } } }')).categories.nodes });
  const journal = () => page.evaluate(() => localStorage.getItem('yomikura-library-restores-v1'));
  const before = await serverState(), priorJournal = await journal();

  await expect(picker).toBeEnabled();
  await picker.setInputFiles({ name: 'unsupported.json', mimeType: 'application/json', buffer: Buffer.from('{"library":[]}') });
  await expect(page.getByRole('alert').filter({ hasText: 'Choose a Suwayomi-compatible .tachibk library backup.' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Choose what to restore' })).toHaveCount(0);

  // A real gzip envelope with a truncated Protobuf length field must fail server preflight.
  await picker.setInputFiles({ name: 'invalid-payload.tachibk', mimeType: 'application/gzip', buffer: gzipSync(Buffer.from([0x0a, 0x80])) });
  await page.getByRole('button', { name: 'Review restore', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Suwayomi could not validate this backup' })).toBeVisible({ timeout: 30000 });
  await expect(page.getByRole('alertdialog', { name: 'Restore this backup?', exact: true })).toHaveCount(0);
  await expect(backups.getByRole('listitem')).toHaveCount(0);
  assert.deepEqual(await serverState(), before);
  assert.equal(await journal(), priorJournal);
}

async function verifyRestoredHistoryAndTracking({ page, appOrigin, graphql, manifest, books, local }) {
  const expectedHistory = Object.entries(manifest.history).map(([title, chapters]) => {
    const book = books.find((entry) => entry.title === title);
    assert.ok(book);
    for (const [chapter, readAt] of Object.entries(chapters)) {
      const restored = book.chapters.nodes.find((entry) => entry.name === chapter);
      assert.equal(Number(restored?.lastReadAt), readAt / 1000, `${title} ${chapter} should retain its last-read timestamp`);
    }
    const [[chapter, readAt]] = Object.entries(chapters).sort((a, b) => b[1] - a[1]);
    return { title, chapter, readAt };
  }).sort((a, b) => b.readAt - a.readAt);

  await page.goto(`${appOrigin}/history`);
  await expect(page.getByRole('heading', { name: 'History', exact: true })).toBeVisible();
  const rows = page.locator('article.yomi-history-row');
  await expect(rows.locator('.yomi-history-title')).toHaveText(expectedHistory.map((item) => item.title));
  for (const item of expectedHistory) {
    const row = rows.filter({ has: page.getByRole('link', { name: item.title, exact: true }) });
    await expect(row.getByText(item.chapter, { exact: true })).toBeVisible();
    await expect(row.locator('time')).toHaveAttribute('datetime', new Date(item.readAt).toISOString());
  }

  const tracker = manifest.tracker;
  const result = await graphql(`query($id:Int!){
    trackers { nodes { id name isLoggedIn } }
    manga(id:$id) { trackRecords { nodes { trackerId remoteId libraryId title remoteUrl lastChapterRead totalChapters status } } }
  }`, { id: local.id });
  const provider = result.trackers.nodes.find((entry) => entry.id === tracker.trackerId);
  assert.deepEqual(provider, { id: tracker.trackerId, name: tracker.name, isLoggedIn: false });
  assert.equal(result.manga.trackRecords.nodes.length, 1);
  const record = result.manga.trackRecords.nodes[0];
  const { name, ...expectedTrack } = tracker;
  assert.deepEqual({ ...record, remoteId: String(record.remoteId), libraryId: String(record.libraryId) }, expectedTrack);

  await page.goto(`${appOrigin}/manga/${local.id}`);
  const card = page.getByRole('region', { name: 'Tracking', exact: true }).getByRole('region', { name, exact: true });
  await expect(card.getByRole('link', { name: tracker.title, exact: true })).toHaveAttribute('href', tracker.remoteUrl);
  await expect(card.getByText(`${tracker.lastChapterRead} / ${tracker.totalChapters}`, { exact: true })).toBeVisible();
}

async function verifySelectedSections({ page, appOrigin, backend, graphql, library, local, localChapter }) {
  const settings = async () => (await graphql('{ settings { maxSourcesInParallel } }')).settings.maxSourcesInParallel;
  const setParallelSources = async (value) => {
    await graphql('mutation($input:SetSettingsInput!){setSettings(input:$input){settings{maxSourcesInParallel}}}', {
      input: { settings: { maxSourcesInParallel: value } },
    });
    assert.equal(await settings(), value);
  };
  const libraryMarker = async () => (await graphql('{ metas { nodes { key value } } }')).metas.nodes.find((item) => item.key === 'yomikura.library.identity.v1')?.value;
  const categories = async () => (await graphql('{ categories { nodes { id name order } } }')).categories.nodes;
  const booksAndChapters = async () => (await library()).map(({ categories, ...book }) => ({
    ...book, collectionIds: categories.nodes.map(({ id }) => id).sort((a, b) => a - b),
  }));
  const originalMarker = await libraryMarker();
  assert.ok(originalMarker);
  const savedNote = 'Keep this draft through a collections-only restore.';
  const bookUrl = `${appOrigin}/manga/${local.id}`;
  const note = page.getByLabel(`A note for ${local.title}`, { exact: true });
  const downloaded = page.getByRole('button', { name: 'Remove offline download of Chapter 1', exact: true });

  await page.goto(bookUrl);
  const desktop = await page.evaluate(() => '__TAURI_INTERNALS__' in window);
  await page.locator('summary').filter({ hasText: 'My notes' }).click();
  await note.fill(savedNote);
  await expect(page.getByText(/Saved on this device/).first()).toBeVisible();
  if (desktop) {
    await page.getByRole('button', { name: 'Save Chapter 1 for offline reading', exact: true }).click();
    await expect(downloaded).toBeVisible({ timeout: 60000 });
  }

  await setParallelSources(2);
  const { createBackup } = await graphql('mutation { createBackup(input:{}) { url } }');
  const archiveUrl = new URL(createBackup.url, backend);
  assert.equal(archiveUrl.origin, backend);
  const response = await fetch(archiveUrl, { signal: AbortSignal.timeout(10000) });
  assert.ok(response.ok);
  const mixedBackup = { name: 'mixed-sections.tachibk', mimeType: 'application/gzip', buffer: Buffer.from(await response.arrayBuffer()) };
  await setParallelSources(3);
  const collection = local.categories.nodes[0];
  await graphql('mutation($input:UpdateCategoryInput!){updateCategory(input:$input){category{id name}}}', {
    input: { id: collection.id, patch: { name: 'Local name after backup' } },
  });
  await graphql('mutation($id:Int!){updateChapter(input:{id:$id,patch:{lastPageRead:0,isBookmarked:false}}){chapter{id}}}', { id: localChapter.id });

  await page.goto(`${appOrigin}/settings/backup`);
  const picker = page.locator('input[type="file"][accept=".tachibk"]');
  const options = page.getByRole('dialog', { name: 'Choose what to restore' });
  const saved = page.getByRole('region', { name: 'Saved backups' });
  await expect(saved.getByText(/Safety copy/).first()).toBeVisible();
  const backupCount = await saved.getByRole('listitem').count();
  assert.ok(backupCount > 0);
  const before = { library: await library(), categories: await categories(), settings: await settings() };
  const chapterState = await booksAndChapters();
  const openOptions = async (section) => {
    await expect(picker).toBeEnabled();
    await picker.setInputFiles(mixedBackup);
    await expect(options.getByRole('checkbox', { name: 'Server settings', exact: true })).not.toBeChecked();
    await options.getByRole('checkbox', { name: 'Books', exact: true }).uncheck();
    for (const name of ['Chapters and progress', 'Reading history', 'Tracking links']) {
      await expect(options.getByRole('checkbox', { name, exact: true })).toBeDisabled();
      await expect(options.getByRole('checkbox', { name, exact: true })).not.toBeChecked();
    }
    await options.getByRole('checkbox', { name: 'Client metadata', exact: true }).uncheck();
    if (section === 'Server settings') {
      await options.getByRole('checkbox', { name: 'Collections', exact: true }).uncheck();
      await expect(options.getByRole('button', { name: 'Review restore' })).toBeDisabled();
      await options.getByRole('checkbox', { name: 'Server settings', exact: true }).check();
    }
  };
  const review = page.getByRole('alertdialog', { name: 'Restore this backup?', exact: true });
  const reviewSelection = async (section) => {
    await options.getByRole('button', { name: 'Review restore', exact: true }).click();
    await expect(review.getByText(`Restore ${section} from`, { exact: false })).toBeVisible({ timeout: 30000 });
  };

  await openOptions('Collections');
  await page.keyboard.press('Escape');
  await expect(options).toHaveCount(0);
  await openOptions('Collections');
  await reviewSelection('Collections');
  await review.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(review).toHaveCount(0);
  assert.deepEqual({ library: await library(), categories: await categories(), settings: await settings() }, before);
  await expect(saved.getByRole('listitem')).toHaveCount(backupCount);

  await openOptions('Collections');
  await reviewSelection('Collections');
  await review.getByRole('button', { name: 'Back up and restore', exact: true }).click();
  await expect(page.getByText(/^Backup restored[ .]/).first()).toBeVisible({ timeout: 45000 });
  await expect(saved.getByRole('listitem')).toHaveCount(backupCount + 1);
  assert.ok((await categories()).some(({ name }) => name === collection.name));
  assert.deepEqual(await booksAndChapters(), chapterState);
  assert.equal(await settings(), 3);
  assert.equal(await libraryMarker(), originalMarker);

  await page.goto(bookUrl);
  await page.locator('summary').filter({ hasText: 'My notes' }).click();
  await expect(note).toHaveValue(savedNote);
  if (desktop) await expect(downloaded).toBeVisible();

  await page.goto(`${appOrigin}/settings/backup`);
  const beforeSettings = { library: await library(), categories: await categories() };
  await openOptions('Server settings');
  await reviewSelection('Server settings');
  await review.getByRole('button', { name: 'Back up and restore', exact: true }).click();
  await expect(page.getByText(/^Backup restored[ .]/).first()).toBeVisible({ timeout: 45000 });
  await expect(saved.getByRole('listitem')).toHaveCount(backupCount + 2);
  assert.equal(await settings(), 2);
  assert.deepEqual({ library: await library(), categories: await categories() }, beforeSettings);
  assert.equal(await libraryMarker(), originalMarker);
  if (desktop) {
    await page.goto(bookUrl);
    await expect(downloaded).toBeVisible();
    return 'The Windows device download stayed available after both selective restores';
  }
  await page.goto(`${appOrigin}/reader/${localChapter.id}`);
  await expect(page.locator('[id^="reader-page-"]').getByRole('img', { name: 'Page 1', exact: true })).toHaveCSS('opacity', '1', { timeout: 30000 });
  return 'The web reader decoded the original chapter from Suwayomi after both selective restores';
}
