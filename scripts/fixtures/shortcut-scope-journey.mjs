import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { fixtureChapter, fixtureLocalBooks } from './library-recovery-journey.mjs';
import { readerPageButton, selectReaderSetting } from './reader-benchmark.mjs';

export async function verifyShortcutScope({ page, appOrigin, ...fixture }) {
  const name = 'Reader shortcut scope fixture';
  const book = (await fixtureLocalBooks({ ...fixture, page }, { [name]: ['Chapter 1'] })).get(name);
  const route = `${appOrigin}/reader/${book.chapters[0].id}`;
  const settings = `${appOrigin}/settings/reader`;
  const position = (number) => expect(readerPageButton(page, number)).toHaveAttribute('aria-current', 'page');
  const help = page.getByRole('dialog', { name: 'Reader shortcuts', exact: true });
  const surface = page.getByRole('region', { name: 'Reading surface', exact: true });
  const keyHandled = (key, modifiers = {}) => page.evaluate(({ key, modifiers }) => {
    const event = new KeyboardEvent('keydown', { key, ...modifiers, bubbles: true, cancelable: true });
    document.activeElement.dispatchEvent(event);
    return event.defaultPrevented;
  }, { key, modifiers });

  await page.goto(settings);
  await selectReaderSetting(page, 'Reading mode', 'Left to right');
  await expect(page.getByRole('combobox', { name: 'Shortcut scope', exact: true })).toContainText('Throughout the reader');
  await selectReaderSetting(page, 'Shortcut scope', 'When the reading surface has focus');
  const record = page.getByRole('button', { name: 'Record for Next page', exact: true });
  await record.click();
  await record.press('q');
  await expect(page.getByText('Q assigned to Next page.', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Shortcut scope', exact: true })).toContainText('When the reading surface has focus');
  await page.goto(route);
  await position(1);
  await page.evaluate(() => document.activeElement?.blur());
  assert.equal(await keyHandled('q'), false);
  assert.equal(await keyHandled('?'), false);

  await surface.focus();
  assert.equal(await keyHandled('f', { ctrlKey: true }), false);
  assert.equal(await keyHandled('0', { ctrlKey: true }), false);
  await page.keyboard.press('?');
  await expect(help).toContainText('Shortcuts are active when the reading surface has focus.');
  await expect(help.getByText('Next page', { exact: true }).locator('..')).toContainText('Q');
  await page.keyboard.press('q');
  await position(1);
  await page.keyboard.press('Escape');
  await expect(surface).toBeFocused();
  await page.keyboard.press('q');
  await position(2);

  // The fixture adds a normal text field outside the reading surface.
  await page.evaluate(() => {
    const field = document.createElement('input');
    field.setAttribute('aria-label', 'Fixture text field');
    document.body.prepend(field);
    field.focus();
  });
  await page.keyboard.type('q');
  await expect(page.getByRole('textbox', { name: 'Fixture text field' })).toHaveValue('q');
  await position(2);
  await expect.poll(async () => (await fixtureChapter(fixture.backend, book.chapters[0].id)).lastPageRead).toBe(1);

  await page.goto(settings);
  await page.getByRole('button', { name: 'Reset shortcuts', exact: true }).click();
  await expect(page.getByText('Default shortcuts restored.', { exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Shortcut scope', exact: true })).toContainText('When the reading surface has focus');
  await selectReaderSetting(page, 'Shortcut scope', 'Throughout the reader');
  await page.goto(route);
  await position(2);
  await page.evaluate(() => document.activeElement?.blur());
  assert.equal(await keyHandled('q'), false);
  await page.keyboard.press('ArrowLeft');
  await position(1);
  return { scopePersists: true, remapAndReset: true, dialogAndTextInputProtected: true, browserModifiersRetained: true, bothScopes: true };
}
