import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { readerPageButton, selectReaderSetting } from './reader-benchmark.mjs';

export async function verifyReaderDisplay({ page, appOrigin, benchmark }) {
  const readerSettings = appOrigin + '/settings/reader';
  const route = appOrigin + `/reader/${benchmark.chapters[0].id}`;
  await page.goto(readerSettings);
  await selectReaderSetting(page, 'Reading mode', 'Left to right');
  await selectReaderSetting(page, 'Page scaling', 'Screen');
  await selectReaderSetting(page, 'Page rotation', '90° clockwise');
  await selectReaderSetting(page, 'Wide pages in paged reading', 'Read one half at a time');
  await selectReaderSetting(page, 'Wide pages in vertical reading', 'Stack the two halves');
  await page.getByRole('checkbox', { name: 'Reverse split halves in paged reading', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Reverse split halves in long strip', exact: true }).uncheck();
  await page.getByRole('checkbox', { name: /Crop blank borders by default/ }).check();
  await page.getByRole('slider', { name: 'Vertical reading side padding', exact: true }).press('End');

  await page.goto(route);
  const spread = readerPageButton(page, 2);
  await spread.click();
  const artwork = page.locator('[id^="reader-page-"]');
  const surface = page.getByRole('region', { name: 'Reading surface', exact: true });
  const image = artwork.getByRole('img', { name: 'Page 2', exact: true });
  const filters = page.getByRole('button', { name: 'Filters', exact: true });
  const layout = page.getByRole('button', { name: 'Layout', exact: true });
  await filters.click();
  await page.getByRole('slider', { name: 'Brightness', exact: true }).press('End');
  await filters.click();
  await expect(image).toHaveCSS('filter', /brightness\(1\.5\)/);
  await expect(artwork).toHaveAttribute('data-border-crop', 'checked');
  await expect(artwork).toHaveAttribute('data-reader-half', '1');
  await expect(image).toHaveCSS('opacity', '1');
  const geometry = () => image.evaluate((node) => ({
    naturalWidth: node.naturalWidth,
    sourceLeft: Math.round(-parseFloat(node.style.left) / (parseFloat(node.style.width) / node.naturalWidth)),
    rotation: node.parentElement.style.transform,
  }));
  const right = await geometry();
  assert.equal(right.naturalWidth, 1600);
  assert.equal(right.sourceLeft, 800, 'Remove outer margins while keeping the spread seam');
  assert.match(right.rotation, /rotate\(90deg\)/);

  await surface.press('ArrowRight');
  await expect(artwork).toHaveAttribute('data-reader-half', '0');
  await expect(spread).toHaveAttribute('aria-current', 'page');
  const left = await geometry();
  assert.ok(left.sourceLeft >= 115 && left.sourceLeft <= 140, 'Crop only the fixture’s blank left margin');

  const zoom = page.getByRole('button', { name: 'Zoom in', exact: true });
  await zoom.click();
  await expect.poll(async () => Number(await artwork.getAttribute('data-image-zoom'))).toBeGreaterThan(1);
  await expect(image).toHaveCSS('opacity', '1');
  await expect(artwork.getByRole('button', { name: 'Fit page', exact: true })).toBeVisible();
  await artwork.getByRole('button', { name: 'Fit page', exact: true }).click();
  await expect(artwork).toHaveAttribute('data-image-zoom', '1.00');
  await expect(spread).toHaveAttribute('aria-current', 'page');

  await layout.click();
  await selectReaderSetting(page, 'Reading mode', 'Long strip');
  await layout.click();
  const halves = page.locator(`[data-reader-chapter="${benchmark.chapters[0].id}"][data-reader-page="1"] [data-reader-half]`);
  await expect(halves).toHaveCount(2);
  await expect(halves.first()).toHaveAttribute('data-reader-half', '0');
  await expect(halves.last()).toHaveAttribute('data-reader-half', '1');
  await expect(spread).toHaveAttribute('aria-current', 'page');
  await zoom.click();
  await expect.poll(async () => Number(await halves.first().getAttribute('data-image-zoom'))).toBeGreaterThan(1);
  assert.equal(await surface.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
  await expect(spread).toHaveAttribute('aria-current', 'page');

  await page.goto(readerSettings);
  await page.getByRole('checkbox', { name: 'Reverse split halves in long strip', exact: true }).check();
  await expect(page.getByRole('checkbox', { name: 'Reverse split halves in paged reading', exact: true })).toBeChecked();
  await page.goto(route);
  await spread.click();
  await expect(halves.first()).toHaveAttribute('data-reader-half', '1');
  await expect(halves.last()).toHaveAttribute('data-reader-half', '0');
  await expect(halves.last().getByRole('img', { name: 'Page 2', exact: true })).toHaveCSS('filter', /brightness\(1\.5\)/);
  return { independentHalfOrder: true, originalSeam: right.sourceLeft, croppedOuterMargin: left.sourceLeft,
    rotationDegrees: 90, brightnessPercent: 150, zoomResetAtSamePage: true, readerModeKeptPage: true, paddedStripFitsViewport: true };
}
