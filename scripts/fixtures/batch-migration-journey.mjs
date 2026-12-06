import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect } from '@playwright/test';
import { compileExtensionUpdateFixtures } from './extension-update-journey.mjs';
import { addFixtureBooks, fixtureChapter, fixtureLocalBooks } from './library-recovery-journey.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';

async function installSource(backend, artifacts, name) {
  const filename = `${name}-1.jar`;
  const form = new FormData();
  form.append('operations', JSON.stringify({ query: 'mutation($file:Upload!){installExternalExtension(input:{extensionFile:$file}){extension{isInstalled source{nodes{id name}}}}}', variables: { file: null } }));
  form.append('map', JSON.stringify({ 0: ['variables.file'] }));
  form.append('0', new File([await readFile(path.join(artifacts, filename))], filename, { type: 'application/java-archive' }));
  const response = await fetch(backend + '/api/graphql', { method: 'POST', body: form, signal: AbortSignal.timeout(30000) });
  const body = await response.json();
  const extension = body.data?.installExternalExtension?.extension;
  assert.ok(response.ok && extension?.isInstalled, 'Suwayomi must load the original loopback fixture source');
  assert.equal(extension.source.nodes.length, 1);
  return extension.source.nodes[0];
}

async function chooseSource(dialog, control, name) {
  await dialog.getByRole('combobox', { name: control, exact: true }).click();
  await dialog.page().getByRole('option', { name, exact: true }).click();
}

export async function verifyBatchMigration({ page, appOrigin, backend, fixtureArtifacts, ...fixture }) {
  const artifacts = fixtureArtifacts ?? await compileExtensionUpdateFixtures(fixture);
  const [alpha, beta] = await Promise.all(['alpha', 'beta'].map((name) => installSource(backend, artifacts, name)));
  const north = 'Batch Original North', south = 'Batch Original South', unclear = 'Batch Original Ambiguous', destination = 'Batch Ambiguous Edition';
  const titles = await fixtureLocalBooks({ backend, ...fixture }, {
    [north]: ['Chapter 1', 'Chapter 2'], [south]: ['Chapter 1', 'Chapter 2'],
    [unclear]: ['Chapter 1 - A', 'Chapter 1 - B', 'Chapter 2'], [destination]: ['Chapter 1', 'Chapter 2'],
  });
  const originals = [north, south, unclear].map((name) => titles.get(name));
  await addFixtureBooks(backend, originals.map((item) => item.id));
  const query = (document, variables) => fixtureGraphql(backend, document, variables);
  const inspect = async (id) => (await query('query($id:Int!){manga(id:$id){id inLibrary categories{nodes{id}} meta{key value}}}', { id })).manga;
  const pages = (id) => query('mutation($id:Int!){fetchChapterPages(input:{chapterId:$id}){pages}}', { id });
  const chapterOne = (book) => book.chapters.find(({ name }) => name === 'Chapter 1');
  const note = (id, value) => query('mutation($id:Int!,$value:String!){setMangaMetas(input:{items:[{mangaIds:[$id],metas:[{key:"yomikura.notes.v1",value:$value}]}]}){metas{value}}}', { id, value });
  const category = async (name) => (await query('mutation($name:String!){createCategory(input:{name:$name}){category{id}}}', { name })).createCategory.category.id;
  const assign = (id, tag) => query('mutation($id:Int!,$tag:Int!){updateMangaCategories(input:{id:$id,patch:{addToCategories:[$tag]}}){manga{id}}}', { id, tag });
  const targetBook = async (source) => {
    const { fetchSourceManga } = await query('mutation($id:LongString!){fetchSourceManga(input:{source:$id,page:1,type:SEARCH,query:"Migration Story"}){mangas{id title}}}', { id: String(source.id) });
    assert.equal(fetchSourceManga.mangas.length, 1);
    const book = fetchSourceManga.mangas[0];
    const { fetchChapters } = await query('mutation($id:Int!){fetchChapters(input:{mangaId:$id}){chapters{id name}}}', { id: book.id });
    return { ...book, chapters: fetchChapters.chapters };
  };
  const dstA = await targetBook(alpha), dstB = await targetBook(beta);
  const [n, s, ambiguous] = originals;
  assert.notEqual(dstA.id, dstB.id);
  for (const book of [n, s, dstA, dstB]) await pages(chapterOne(book).id);
  for (const book of [n, s]) await query('mutation($id:Int!){updateChapter(input:{id:$id,patch:{lastPageRead:1,isBookmarked:true}}){chapter{id}}}', { id: chapterOne(book).id });
  const originCategory = await category('Original fixture collection');
  const targetCategory = await category('Destination fixture collection');
  await assign(n.id, originCategory);
  await assign(s.id, originCategory);
  await assign(dstA.id, targetCategory);
  await note(n.id, 'Original fixture note');
  await note(dstA.id, 'Destination fixture note');
  await note(s.id, 'Retry fixture note');

  await page.goto(appOrigin + '/settings/advanced');
  await page.getByText('Migrate multiple titles', { exact: true }).click();
  const panel = page.getByRole('region', { name: 'Batch source migration', exact: true });
  for (const book of originals) await panel.getByRole('checkbox', { name: `Select original ${book.title} (${book.id})`, exact: true }).check();
  const dialog = page.getByRole('dialog', { name: 'Source migration', exact: true });
  const open = (book) => panel.getByRole('button', { name: `Review destination for ${book.title}`, exact: true }).click();
  const add = () => dialog.getByRole('button', { name: 'Add to migration batch', exact: true }).click();
  const find = async (source, queryText, title) => {
    await chooseSource(dialog, 'Target source', source);
    await dialog.getByRole('textbox', { name: 'Search query', exact: true }).fill(queryText);
    await dialog.getByRole('button', { name: 'Search matching titles', exact: true }).click();
    await dialog.getByRole('button', { name: title, exact: true }).click();
    await expect(dialog.getByRole('heading', { name: new RegExp('^Review:') })).toBeVisible({ timeout: 30000 });
  };
  const replace = () => dialog.getByRole('checkbox', { name: 'Replace original in library', exact: true });
  await open(n);
  await find(alpha.name, 'Migration Story', 'Migration Story');
  await replace().check();
  await add();
  await open(s);
  await find(alpha.name, 'Migration Story', 'Migration Story');
  await add();
  await expect(dialog.getByRole('alert')).toContainText('This destination is already used in the batch');
  await dialog.getByRole('button', { name: 'Choose another title', exact: true }).click();
  await find(beta.name, 'Migration Story', 'Migration Story');
  await replace().check();
  await add();
  await open(ambiguous);
  const localName = (await query('query{source(id:"0"){name}}')).source.name;
  await find(localName, destination, destination);
  await expect(dialog.getByText(/2 ambiguous/)).toBeVisible();
  await expect(replace()).toBeDisabled();
  await dialog.getByRole('button', { name: 'Close source migration', exact: true }).click();
  assert.equal((await inspect(n.id)).inLibrary, true, 'Review must not run writes');

  const api = backend + '/api/graphql';
  const holdDestination = (route) => {
    const body = route.request().postDataJSON();
    return body?.operationName === 'ToggleMangaLibrary' && body.variables.input.id === dstB.id && body.variables.input.patch.inLibrary === true
      ? route.abort('connectionrefused') : route.fallback();
  };
  const runBatch = async (count) => {
    await panel.getByRole('button', { name: `Run migration batch (${count})`, exact: true }).click();
    await page.getByRole('alertdialog', { name: 'Run these reviewed migrations?', exact: true }).getByRole('button', { name: 'Run migration batch', exact: true }).click();
  };
  await page.route(api, holdDestination);
  try {
    await runBatch(2);
    await expect(panel.getByText('Replaced in the library after verification.', { exact: true })).toBeVisible({ timeout: 45000 });
    await expect(panel.getByRole('status').filter({ hasText: 'The original was kept.' })).toBeVisible({ timeout: 30000 });
  } finally { await page.unroute(api, holdDestination); }
  assert.equal((await inspect(n.id)).inLibrary, false);
  assert.equal((await inspect(s.id)).inLibrary, true);
  assert.equal((await inspect(ambiguous.id)).inLibrary, true);
  assert.equal((await inspect(titles.get(destination).id)).inLibrary, false);
  assert.equal((await inspect(dstB.id)).inLibrary, false);
  assert.equal((await fixtureChapter(backend, chapterOne(s).id)).lastPageRead, 1);
  assert.equal((await fixtureChapter(backend, chapterOne(dstA).id)).lastPageRead, 1);
  assert.equal((await fixtureChapter(backend, chapterOne(dstA).id)).isBookmarked, true);
  const copied = await inspect(dstA.id);
  assert.ok(copied.inLibrary);
  assert.ok([originCategory, targetCategory].every((id) => copied.categories.nodes.some((tag) => tag.id === id)));
  assert.ok(copied.meta.some(({ value }) => /Original fixture note/.test(value) && /Destination fixture note/.test(value)));
  assert.ok((await inspect(n.id)).meta.some(({ value }) => value === 'Original fixture note'));

  await panel.getByRole('button', { name: `Review retry for ${s.title}`, exact: true }).click();
  await expect(dialog.getByRole('heading', { name: new RegExp('^Review:') })).toBeVisible({ timeout: 30000 });
  await expect(replace()).not.toBeChecked();
  await add();
  await runBatch(1);
  await expect(panel.getByText('Copied. Original kept.', { exact: true })).toBeVisible({ timeout: 45000 });
  assert.equal((await inspect(s.id)).inLibrary, true);
  assert.equal((await inspect(dstB.id)).inLibrary, true);
  assert.equal((await fixtureChapter(backend, chapterOne(dstB).id)).lastPageRead, 1);
  return { independentSources: 2, requiredReview: true, reusedDestinationRejected: true, ambiguousReplacementBlocked: true,
    verifiedReplacement: true, keptOriginalOnFailure: true, keptNotesCategoriesBookmarksAndPosition: true, reviewedRetrySucceeded: true };
}
