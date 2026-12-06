import assert from 'node:assert/strict';
import { utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect } from '@playwright/test';
import { startFixtureExtensionStore } from './extension-update-journey.mjs';
import { stopFixtureServer } from './hosted-suwayomi.mjs';
import { addFixtureBooks, fixtureChapter, fixtureLocalBooks } from './library-recovery-journey.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';

async function createCollection(backend, name) {
  const { createCategory } = await fixtureGraphql(backend,
    'mutation($name:String!){createCategory(input:{name:$name}){category{id}}}', { name });
  return createCategory.category.id;
}

export async function verifySearchLibraryActions(fixture) {
  const { page, appOrigin, backend } = fixture;
  const title = 'Migration Story', standalone = 'Standalone search fixture';
  const books = await fixtureLocalBooks(fixture, { [title]: ['Chapter 1'], [standalone]: ['Chapter 1'] });
  const original = books.get(title);
  await addFixtureBooks(backend, [original.id]);
  const category = 'Read this weekend', collectionId = await createCollection(backend, category);
  const { server, url } = await startFixtureExtensionStore(fixture);
  const preferences = () => page.getByRole('link', { name: 'Preferences for Fixture Alpha', exact: true });
  const query = (document, variables) => fixtureGraphql(backend, document, variables);
  const membership = async (id) => (await query('query($id:Int!){manga(id:$id){inLibrary categories{nodes{id}}}}', { id })).manga;
  try {
    await page.goto(appOrigin + '/extensions/repos');
    await page.getByLabel('Extension Store descriptor URL', { exact: true }).fill(url);
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Trust and add', exact: true }).click();
    await expect(page.getByText('Local update fixture', { exact: true })).toBeVisible({ timeout: 30000 });
    await page.goto(appOrigin + '/extensions');
    await page.getByRole('button', { name: 'Install Fixture Alpha', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Extension installed' })).toBeVisible({ timeout: 45000 });
    const { sources } = await query('{sources{nodes{id name isConfigurable}}}');
    const alpha = sources.nodes.find(({ name }) => name === 'Fixture Alpha');
    assert.ok(alpha?.isConfigurable);
    const { fetchSourceManga } = await query('mutation($source:LongString!){fetchSourceManga(input:{source:$source,page:1,type:SEARCH,query:"Migration Story"}){mangas{id title}}}', { source: alpha.id });
    const alternate = fetchSourceManga.mangas.find((book) => book.title === title);
    assert.ok(alternate && alternate.id !== original.id);
    const { fetchChapters } = await query('mutation($id:Int!){fetchChapters(input:{mangaId:$id}){chapters{id name}}}', { id: alternate.id });
    const chapter = fetchChapters.chapters.find(({ name }) => name === 'Chapter 1');
    await query('mutation($id:Int!){updateChapter(input:{id:$id,patch:{isBookmarked:true,lastPageRead:1}}){chapter{id}}}', { id: chapter.id });
    const before = await fixtureChapter(backend, chapter.id);

    const global = appOrigin + '/browse/search?q=Migration+Story';
    await page.goto(global);
    const add = page.getByRole('button', { name: `Add ${title} to library`, exact: true });
    await add.focus({ timeout: 45000 });
    await page.keyboard.press('Enter');
    const review = page.getByRole('dialog', { name: 'Possible duplicates', exact: true });
    await expect(review.getByRole('heading', { name: title, exact: true })).toBeVisible();
    await expect(review.getByText('Local source', { exact: true })).toBeVisible();
    await review.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(add).toBeFocused();
    assert.equal((await membership(alternate.id)).inLibrary, false);

    await preferences().click();
    await expect(page.getByRole('checkbox', { name: 'Fixture reader preference', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Back to results', exact: true }).click();
    await expect(page).toHaveURL(global);
    await add.click();
    await review.getByRole('button', { name: 'Add anyway', exact: true }).click();
    const choices = page.getByRole('dialog', { name: 'Add to library', exact: true });
    await choices.getByRole('checkbox', { name: category, exact: true }).check();
    await choices.getByRole('button', { name: 'Save to library', exact: true }).click();
    await expect(page.getByText('In Library', { exact: true })).toHaveCount(2);
    await expect(page).toHaveURL(global);
    assert.deepEqual(await membership(alternate.id), { inLibrary: true, categories: { nodes: [{ id: collectionId }] } });
    assert.equal((await membership(original.id)).inLibrary, true);
    assert.deepEqual(await fixtureChapter(backend, chapter.id), before);

    const alphaBrowse = appOrigin + `/browse/${alpha.id}?query=Migration+Story`;
    await page.goto(alphaBrowse);
    await preferences().click();
    await expect(page.getByRole('checkbox', { name: 'Fixture reader preference', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Back to results', exact: true }).click();
    await expect(page).toHaveURL(alphaBrowse);
    await expect(page.getByText('In Library', { exact: true })).toBeVisible();

    const localBrowse = appOrigin + '/browse/0?query=Standalone+search+fixture';
    await page.goto(localBrowse);
    await page.getByRole('button', { name: `Add ${standalone} to library`, exact: true }).click();
    await choices.getByRole('button', { name: 'Save to library', exact: true }).click();
    await expect(page.getByText('In Library', { exact: true })).toBeVisible();
    await expect(page).toHaveURL(localBrowse);
    assert.equal((await membership(books.get(standalone).id)).inLibrary, true);
    return { globalAdd: true, sourceAdd: true, preferencesFromBoth: true, duplicateCancelledAndReviewed: true,
      category: true, chapterStatePreserved: true };
  } finally {
    await stopFixtureServer(server);
  }
}

export async function verifyUpcomingCalendar(fixture) {
  const { page, appOrigin, backend, rootDir } = fixture;
  const name = 'Weekly Calendar Fixture';
  const chapters = ['Chapter 1', 'Chapter 2', 'Chapter 3', 'Chapter 4'];
  const stamps = ['2026-03-04T05:30:00Z', '2026-03-11T04:30:00Z', '2026-03-18T04:30:00Z', '2026-03-25T04:30:00Z'];
  const title = (await fixtureLocalBooks(fixture, { [name]: chapters })).get(name);
  const folder = path.join(rootDir, 'local', name);
  await writeFile(path.join(folder, 'details.json'), JSON.stringify({ status: 1 }));
  for (const [index, chapter] of chapters.entries()) {
    const stamp = new Date(stamps[index]);
    await utimes(path.join(folder, chapter), stamp, stamp);
  }
  await fixtureGraphql(backend, 'mutation($id:Int!){fetchMangaAndChapters(input:{id:$id,fetchManga:true,fetchChapters:true}){manga{status} chapters{uploadDate}}}', { id: title.id })
    .then(({ fetchMangaAndChapters }) => {
      assert.equal(fetchMangaAndChapters.manga.status, 'ONGOING');
      assert.deepEqual(fetchMangaAndChapters.chapters.map(({ uploadDate }) => Number(uploadDate)).sort(), stamps.map(Date.parse));
    });
  await addFixtureBooks(backend, [title.id]);
  const id = await createCollection(backend, 'Weekly releases');
  await fixtureGraphql(backend, 'mutation($id:Int!,$category:Int!){updateMangaCategories(input:{id:$id,patch:{addToCategories:[$category]}}){manga{id}}}', { id: title.id, category: id });

  const session = await page.context().newCDPSession(page);
  const date = (label) => page.getByRole('group', { name: 'Calendar dates', exact: true }).getByRole('button', { name: new RegExp('^' + label) });
  const opened = () => page.getByRole('link', { name: new RegExp(name) });
  try {
    await page.clock.setFixedTime(new Date('2026-03-31T16:00:00Z'));
    const results = {};
    for (const [timezoneId, expected] of [['America/New_York', 'April 1'], ['America/Los_Angeles', 'March 31']]) {
      await session.send('Emulation.setTimezoneOverride', { timezoneId });
      await page.goto(appOrigin + '/upcoming');
      await expect(page.getByText(/eligible books checked/)).toBeVisible({ timeout: 30000 });
      const tuesday = date('Tuesday, March 31, 2026');
      const wednesday = date('Wednesday, April 1, 2026');
      const filter = page.getByText('Filter collections', { exact: true });
      await filter.click();
      await page.getByRole('button', { name: 'Weekly releases: any', exact: true }).click();
      await filter.click();
      await expect(page.getByRole('list', { name: 'Active collection filters' })).toContainText('Include Weekly releases');
      await expect(tuesday).toHaveAttribute('aria-current', 'date');
      await page.getByRole('button', { name: 'Next month', exact: true }).focus();
      await page.keyboard.press('Tab');
      await expect(tuesday).toBeFocused();
      await page.keyboard.press('ArrowRight');
      await expect(wednesday).toBeFocused();
      await expect(page.getByRole('heading', { name: 'April 2026', exact: true })).toBeVisible();
      await page.keyboard.press('PageDown');
      await expect(date('Friday, May 1, 2026')).toBeFocused();
      await page.keyboard.press('PageUp');
      await expect(wednesday).toBeFocused();
      if (expected === 'March 31') {
        await page.keyboard.press('ArrowLeft');
        await expect(tuesday).toBeFocused();
        await expect(tuesday).toHaveAccessibleName(/1 estimated releases/);
      } else {
        await expect(wednesday).toHaveAccessibleName(/1 estimated releases/);
      }
      await page.keyboard.press('Enter');
      await expect(opened()).toBeVisible();
      await filter.click();
      await page.getByRole('button', { name: 'Weekly releases: include', exact: true }).click();
      await filter.click();
      await expect(page.getByRole('list', { name: 'Active collection filters' })).toContainText('Exclude Weekly releases');
      await expect(opened()).toHaveCount(0);
      await page.getByRole('button', { name: 'Clear collection filters', exact: true }).click();
      await expect(filter).toBeFocused();
      await expect(opened()).toBeVisible();
      results[timezoneId] = expected;
    }
    return { estimates: results, keyboardMonthAndDate: true, visibleIncludeAndExclude: true };
  } finally {
    await page.clock.setFixedTime(new Date());
    await session.send('Emulation.setTimezoneOverride', { timezoneId: '' });
    await session.detach();
  }
}
