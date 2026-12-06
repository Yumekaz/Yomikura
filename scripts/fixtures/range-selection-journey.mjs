import assert from 'node:assert/strict';
import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { expect } from '@playwright/test';
import { fixtureGraphql } from './runtime-compatibility.mjs';

export async function verifyRangeSelection({ page, appOrigin, backend, rootDir, source }) {
  const prefix = 'Range Selection Fixture ';
  const titles = ['Alpha', 'Bravo', 'Charlie'].map((label) => prefix + label);
  for (const title of titles) {
    for (const number of [1, 2, 3]) {
      const chapter = path.join(rootDir, 'local', title, 'Chapter ' + number);
      await mkdir(chapter, { recursive: true });
      await copyFile(path.join(source, 'public/demo/paper-garden-page.webp'), path.join(chapter, '001.webp'));
    }
  }
  const query = (document, variables) => fixtureGraphql(backend, document, variables);
  const { fetchSourceManga } = await query(
    'mutation($title:String!){fetchSourceManga(input:{source:"0",page:1,type:SEARCH,query:$title}){mangas{id title}}}', { title: prefix.trim() },
  );
  const books = titles.map((title) => fetchSourceManga.mangas.find((manga) => manga.title === title));
  assert.ok(books.every(Boolean));
  for (const { id } of books) {
    await query('mutation($id:Int!){updateManga(input:{id:$id,patch:{inLibrary:true}}){manga{id}}}', { id });
  }
  const categoryName = 'Range selection shelf';
  const { createCategory: { category } } = await query('mutation($name:String!){createCategory(input:{name:$name}){category{id}}}', { name: categoryName });

  await page.goto(appOrigin + '/library');
  await page.getByRole('searchbox', { name: 'Search library', exact: true }).fill(prefix.trim());
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await page.getByRole('button', { name: titles[0], exact: true }).click();
  await page.getByRole('button', { name: titles[2], exact: true }).click({ modifiers: ['Shift'] });
  await expect(page.getByRole('button', { name: titles[1], exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('searchbox', { name: 'Search library', exact: true }).fill(titles[1]);
  await expect(page.getByRole('status').filter({ hasText: '2 hidden and excluded from actions' })).toBeVisible();
  await page.getByRole('button', { name: 'Categories', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Bulk Categories', exact: true });
  await expect(dialog.getByText('Applying to 1 selected title', { exact: true })).toBeVisible();
  await dialog.getByRole('checkbox', { name: categoryName, exact: true }).check();
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const membership = async ({ id }) => (await query('query($id:Int!){manga(id:$id){categories{nodes{id}}}}', { id })).manga.categories.nodes.some(({ id }) => id === category.id);
  assert.deepEqual(await Promise.all(books.map(membership)), [false, true, false]);

  const search = page.getByRole('searchbox', { name: 'Search library', exact: true });
  await search.fill(prefix.trim());
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await page.getByRole('button', { name: 'Select visible', exact: true }).click();
  await search.fill(titles[2]);
  await page.getByRole('button', { name: 'Categories', exact: true }).click();
  await dialog.getByRole('button', { name: 'Remove', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove titles', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const inLibrary = async ({ id }) => (await query('query($id:Int!){manga(id:$id){inLibrary}}', { id })).manga.inLibrary;
  assert.deepEqual(await Promise.all(books.map(inLibrary)), [true, true, false]);

  await page.goto(appOrigin + '/manga/' + books[0].id);
  const select = (number) => page.getByRole('checkbox', { name: 'Select Chapter ' + number, exact: true });
  await page.getByRole('button', { name: 'Select chapters', exact: true }).click({ timeout: 30000 });
  await select(1).check();
  await select(3).press('Shift+Space');
  await expect(select(2)).toBeChecked();
  await page.getByRole('searchbox', { name: 'Search chapters', exact: true }).fill('Chapter 3');
  await expect(page.getByRole('status').filter({ hasText: '2 hidden and excluded from actions' })).toBeVisible();
  await page.getByRole('button', { name: 'Mark read', exact: true }).click();
  const readState = async () => {
    const { manga } = await query('query($id:Int!){manga(id:$id){chapters{nodes{chapterNumber isRead}}}}', { id: books[0].id });
    return manga.chapters.nodes.toSorted((a, b) => a.chapterNumber - b.chapterNumber).map(({ isRead }) => isRead);
  };
  await expect.poll(readState, { timeout: 20000 }).toEqual([false, false, true]);
  return { gridRange: 3, filteredCategoryWrites: 1, filteredLibraryRemovals: 1, keyboardChapterRange: 3, filteredChapterWrites: 1 };
}
