import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { addFixtureBooks, fixtureChapter, fixtureLocalBooks } from './library-recovery-journey.mjs';
import { selectReaderSetting } from './reader-benchmark.mjs';

export async function prepareNavigatorBook(fixture) {
  const title = 'Reading Controls Fixture';
  const book = (await fixtureLocalBooks(fixture, { [title]: ['Chapter 1', 'Chapter 2'] })).get(title);
  await addFixtureBooks(fixture.backend, [book.id]);
  return book;
}

export async function verifyReaderNavigation({ page, appOrigin, backend, book, restart }) {
  const chapters = [...book.chapters].sort((left, right) => left.chapterNumber - right.chapterNumber);
  assert.equal(chapters.length, 2);
  const settings = '/settings/reader';
  const slider = () => page.getByRole('slider', { name: 'Vertical page navigator', exact: true });
  const surface = () => page.getByRole('region', { name: 'Reading surface', exact: true });
  const position = () => page.getByLabel('Reading position', { exact: true });
  const verifyPage = async (number) => {
    await expect(slider()).toHaveValue(String(number - 1), { timeout: 25000 });
    await expect(slider()).toHaveAttribute('aria-valuetext', `Page ${number} of 3`);
    await expect(surface().getByRole('img', { name: `Page ${number}`, exact: true })).toHaveCSS('opacity', '1', { timeout: 25000 });
  };
  const toggle = (name) => page.getByRole('checkbox', { name: new RegExp(`^${name}( |$)`) });

  await page.goto(appOrigin + settings);
  await selectReaderSetting(page, 'Reading mode', 'Left to right');
  await selectReaderSetting(page, 'Page transitions', 'Fade');
  await selectReaderSetting(page, 'Shortcut scope', 'When the reading surface has focus');
  await toggle('Show page number').check();
  await toggle('Vertical page navigator').check();
  await toggle('Place the navigator on the left').check();
  const record = page.getByRole('button', { name: 'Record for Next page', exact: true });
  await record.click();
  await record.press('q');
  await expect(page.getByText('Q assigned to Next page.', { exact: true })).toBeVisible();

  await page.goto(`${appOrigin}/reader/${chapters[0].id}`);
  await verifyPage(1);
  await expect(slider()).toHaveAttribute('aria-orientation', 'vertical');
  await expect(slider().locator('..')).toHaveClass(/on-left/);
  // Clicking the value above the slider must not reach the reader's left tap zone.
  await slider().locator('..').locator('span').first().click();
  await verifyPage(1);
  await slider().focus();
  await page.keyboard.press('End');
  await expect(slider()).toBeFocused();
  await verifyPage(3);
  await page.keyboard.press('Home');
  await verifyPage(1);
  // Quick input on the range should not wait for the reader's fade animation.
  await slider().press('ArrowRight');
  await slider().press('ArrowRight');
  await verifyPage(3);
  await slider().press('q');
  await verifyPage(3);
  await expect(page).toHaveURL(new RegExp(`/reader/${chapters[0].id}$`));
  await surface().press('q');
  await expect(page).toHaveURL(new RegExp(`/reader/${chapters[1].id}$`), { timeout: 25000 });
  await verifyPage(1);

  await surface().evaluate(element => {
    const target = element.getBoundingClientRect();
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: target.width / 2, clientY: innerHeight / 2 }));
  });
  await expect(slider()).toHaveCount(0);
  await expect(position()).toHaveText('1 / 3');
  await surface().press('q');
  await expect(position()).toHaveText('2 / 3');
  await expect.poll(async () => (await fixtureChapter(backend, chapters[1].id)).lastPageRead).toBe(1);

  page = await restart(page);
  await page.goto(`${appOrigin}/reader/${chapters[1].id}`);
  await verifyPage(2);
  await surface().press('q');
  await verifyPage(3);
  return { independentSliderInput: true, rapidPageJumps: true, remappedKeyScopedToReader: true,
    chapterBoundary: true, pageIndicatorWithControlsHidden: true, savedPageAfterRestart: 2 };
}
