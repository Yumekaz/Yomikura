import { openReaderPagePreviews } from "./reader-controls.mjs";
import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { fixtureLocalBooks } from './library-recovery-journey.mjs';
import { readerPageButton, selectReaderSetting } from './reader-benchmark.mjs';

export async function verifyReaderPower({ page, appOrigin, desktop, hideReader, showReader, nativeWake, ...fixture }) {
  const title = 'Reader display and power fixture';
  const { chapters } = (await fixtureLocalBooks({ ...fixture, page }, { [title]: ['Chapter 1'] })).get(title);
  const route = `${appOrigin}/reader/${chapters[0].id}`;
  const settings = `${appOrigin}/settings/reader`;
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  if (!desktop) {
    const cdp = await page.context().newCDPSession(page);
    // This journey launches a disposable persistent profile. CDP addresses its
    // default browser context by omitting the optional incognito context ID.
    await cdp.send('Browser.setPermission', { permission: { name: 'screen-wake-lock' }, setting: 'granted', origin: appOrigin });
    await cdp.detach();
    await page.addInitScript(() => {
      const enter = Element.prototype.requestFullscreen;
      Element.prototype.requestFullscreen = function (...args) {
        return enter.apply(this, args).catch((error) => { window.fixtureFullscreenFailure = error.message; throw error; });
      };
      const wake = navigator.wakeLock;
      if (!wake) return;
      const request = wake.request.bind(wake);
      window.fixtureWake = { acquired: 0, released: 0 };
      wake.request = async (...args) => {
        const lock = await request(...args);
        window.fixtureWake.acquired++;
        lock.addEventListener('release', () => { window.fixtureWake.released++; }, { once: true });
        return lock;
      };
    });
  }
  const hasWake = desktop ? nativeWake : () => page.evaluate(() => {
    const { acquired, released } = window.fixtureWake ?? {};
    return acquired > released;
  });
  const size = () => page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const fullscreen = desktop ? () => page.evaluate(() => window.__TAURI_INTERNALS__.invoke('plugin:window|is_fullscreen', { label: 'main' }))
    : () => page.evaluate(() => !!document.fullscreenElement);
  await page.goto(settings);
  await selectReaderSetting(page, 'Reading mode', 'Left to right');
  const wakeSetting = page.getByRole('checkbox', { name: /Keep the screen awake/ });
  const flash = page.getByRole('checkbox', { name: /Refresh flash for e-ink displays/ });
  await wakeSetting.check();
  await flash.check();
  if (desktop) await page.getByRole('checkbox', { name: 'Start the reader in fullscreen', exact: true }).check();
  const original = await size();
  await expect.poll(fullscreen).toBe(false);
  await page.goto(route);
  // A real browser may need a successful user-activated fullscreen entry.
  if (!desktop) await page.getByRole('button', { name: 'Enter fullscreen', exact: true }).click();
  const unavailable = page.getByText('Fullscreen is unavailable in this window.', { exact: true });
  await expect.poll(async () => await fullscreen() || !desktop && await unavailable.isVisible(), { timeout: 15000 }).toBe(true);
  const enteredFullscreen = await fullscreen();
  if (!enteredFullscreen) assert.ok(await page.evaluate(() => window.fixtureFullscreenFailure));
  await expect.poll(hasWake, { timeout: 15000 }).toBe(true);
  if (desktop) {
    const handle = await hideReader();
    await expect.poll(hasWake, { timeout: 12000 }).toBe(false);
    await showReader(handle);
    await expect.poll(hasWake, { timeout: 15000 }).toBe(true);
  }

  await page.evaluate(() => {
    window.fixtureFlashCount = 0;
    new MutationObserver((entries) => {
      for (const entry of entries) {
        for (const child of entry.addedNodes) {
          if (child instanceof Element && child.classList.contains('yomi-reader-eink-refresh')) window.fixtureFlashCount++;
        }
      }
    }).observe(document.querySelector('[data-reader-session]'), { childList: true, subtree: true });
  });
  const count = () => page.evaluate(() => window.fixtureFlashCount);
  assert.equal(await count(), 0);
  const zoom = page.getByRole('button', { name: 'Zoom in', exact: true });
  await zoom.click();
  await page.getByRole('button', { name: 'Reset reader zoom', exact: true }).click();
  assert.equal(await count(), 0);
  await openReaderPagePreviews(page);
  await readerPageButton(page, 2).click();
  await expect.poll(count).toBe(1);
  await expect(page.locator('.yomi-reader-eink-refresh')).toHaveCount(0);
  await page.clock.setFixedTime(new Date(Date.now() + 1000));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await readerPageButton(page, 3).click();
  await expect(readerPageButton(page, 3)).toHaveAttribute('aria-current', 'page');
  assert.equal(await count(), 1);

  await page.getByRole('link', { name: 'Back to manga details', exact: true }).click();
  await expect.poll(fullscreen, { timeout: 12000 }).toBe(false);
  await expect.poll(hasWake, { timeout: 12000 }).toBe(false);
  if (desktop) await expect.poll(size).toEqual(original);
  await page.clock.setFixedTime(new Date());
  return { readerReleasedWake: true, trayReleasedAndRenewedWake: !!desktop, fullscreenRestored: enteredFullscreen,
    fullscreenDenialExplained: !enteredFullscreen,
    originalWindowSizeRestored: !!desktop, flashedOnlyOnPageTurn: true, reducedMotionSuppressedFlash: true };
}
