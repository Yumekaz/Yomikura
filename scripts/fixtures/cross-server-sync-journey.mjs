import { openReaderPagePreviews } from "./reader-controls.mjs";
import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { waitForFixture } from './hosted-suwayomi.mjs';
import { addFixtureBooks, fixtureChapter, fixtureLocalBooks } from './library-recovery-journey.mjs';
import { readerPageButton } from './reader-benchmark.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';
import { addProfile, startLibrary } from './shared-library-journey.mjs';
import { startSyncYomiFixture } from './syncyomi-service.mjs';

const status = (backend) => fixtureGraphql(backend, '{lastSyncStatus{startDate endDate state errorMessage}}')
  .then(({ lastSyncStatus }) => lastSyncStatus);
const quiet = (value) => !value || ['SUCCESS', 'ERROR'].includes(value.state);

async function synchronize(backend, apiKey) {
  const before = await waitForFixture('the previous library sync to finish', async () => {
    const value = await status(backend);
    return quiet(value) && { value };
  });
  const { startSync } = await fixtureGraphql(backend, 'mutation{startSync(input:{}){result}}');
  assert.equal(startSync.result, 'SUCCESS', 'Suwayomi must accept the manual sync');
  const finished = await waitForFixture('Suwayomi to finish the requested sync', async () => {
    const value = await status(backend);
    return value && value.startDate !== before.value?.startDate && quiet(value) && value;
  });
  assert.equal(finished.state, 'SUCCESS', String(finished.errorMessage ?? 'SyncYomi must confirm the merge').replaceAll(apiKey, '[fixture key]'));
}

function updateChapter(backend, id, patch) {
  return fixtureGraphql(backend, 'mutation($input:UpdateChapterInput!){updateChapter(input:$input){chapter{id}}}', { input: { id, patch } });
}

async function readerAt(page, appOrigin, id, position) {
  await page.goto(appOrigin + '/reader/' + id);
  await openReaderPagePreviews(page);
  await expect(readerPageButton(page, position)).toHaveAttribute('aria-current', 'page', { timeout: 25000 });
  const image = page.getByRole('region', { name: 'Reading surface', exact: true }).getByRole('img', { name: 'Page ' + position, exact: true });
  await expect(image).toHaveCSS('opacity', '1', { timeout: 15000 });
}

export async function verifyCrossServerSync(fixture) {
  const { page, appOrigin, backend, rootDir, source, stockJar, java, evidenceDir } = fixture;
  const service = await startSyncYomiFixture(evidenceDir);
  let secondary;
  const title = 'SyncYomi Reading Fixture';
  try {
    secondary = await startLibrary({ evidenceDir, stockJar, java });
    assert.notEqual(secondary.backend, backend);
    const [primaryBooks, peerBooks] = await Promise.all([
      fixtureLocalBooks({ backend, rootDir, source }, { [title]: ['Chapter 1'] }),
      fixtureLocalBooks({ ...secondary, source }, { 'Independent Local Book': ['Chapter 1', 'Chapter 2', 'Chapter 3', 'Chapter 4'], [title]: ['Chapter 1'] }),
    ]);
    const primaryBook = primaryBooks.get(title), peerBook = peerBooks.get(title);
    const first = primaryBook.chapters[0].id, second = peerBook.chapters[0].id;
    assert.notEqual(first, second, 'Both servers must use independent chapter records');
    await addFixtureBooks(backend, [primaryBook.id]);
    for (const [address, id] of [[backend, first], [secondary.backend, second]]) {
      const { fetchChapterPages } = await fixtureGraphql(address, 'mutation($id:Int!){fetchChapterPages(input:{chapterId:$id}){pages}}', { id });
      assert.equal(fetchChapterPages.pages.length, 3);
      await fixtureGraphql(address, 'mutation($input:SetSettingsInput!){setSettings(input:$input){settings{syncYomiEnabled}}}', {
        input: { settings: { syncYomiHost: service.address, syncYomiApiKey: service.apiKey, syncYomiEnabled: true,
          syncDataManga: true, syncDataChapters: true, syncDataCategories: true, syncDataHistory: true } },
      });
    }

    await updateChapter(backend, first, { lastPageRead: 1, isBookmarked: true });
    await synchronize(backend, service.apiKey);
    await synchronize(secondary.backend, service.apiKey);
    assert.deepEqual(await fixtureChapter(secondary.backend, second).then(({ lastPageRead, isBookmarked }) => ({ lastPageRead, isBookmarked })),
      { lastPageRead: 1, isBookmarked: true });
    const { manga } = await fixtureGraphql(secondary.backend, 'query($id:Int!){manga(id:$id){inLibrary}}', { id: peerBook.id });
    assert.ok(manga.inLibrary, 'The sync must carry the title into the second library');

    // Chapter versions advance on meaningful edits. Make competing changes
    // on both backends before either syncs, with a higher version on the first.
    for (const lastPageRead of [2, 0, 2]) await updateChapter(backend, first, { lastPageRead });
    await updateChapter(secondary.backend, second, { lastPageRead: 0 });
    assert.equal((await fixtureChapter(backend, first)).lastPageRead, 2);
    assert.equal((await fixtureChapter(secondary.backend, second)).lastPageRead, 0);
    await synchronize(backend, service.apiKey);
    await synchronize(secondary.backend, service.apiKey);
    assert.equal((await fixtureChapter(secondary.backend, second)).lastPageRead, 2);

    // After convergence, a further edit from the second server must travel back.
    await updateChapter(secondary.backend, second, { lastPageRead: 1, isBookmarked: false });
    await synchronize(secondary.backend, service.apiKey);
    await synchronize(backend, service.apiKey);
    for (const [address, id] of [[backend, first], [secondary.backend, second]]) {
      const { lastPageRead, isBookmarked, isRead } = await fixtureChapter(address, id);
      assert.deepEqual({ lastPageRead, isBookmarked, isRead }, { lastPageRead: 1, isBookmarked: false, isRead: false });
    }
    await readerAt(page, appOrigin, first, 2);
    await addProfile(page, appOrigin, 'Second SyncYomi fixture', secondary.backend);
    await readerAt(page, appOrigin, second, 2);
    return { syncYomi: service.version, independentLibraries: true, firstSharedPage: 2,
      competingPages: [3, 1], convergedPage: 3, secondServerEdit: 2, bothReadersResumed: true };
  } catch (error) {
    throw new Error(String(error.message ?? error).replaceAll(service.apiKey, '[fixture key]'));
  } finally {
    await secondary?.stop();
    await service.close();
  }
}
