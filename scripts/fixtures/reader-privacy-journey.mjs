import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium, expect } from '@playwright/test';
import { stopSuwayomi as stopFixtureProcess, waitForFixture } from './hosted-suwayomi.mjs';

export async function verifyWindowsCapture({ page, origin, capture }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.equal(process.env.RUNNER_OS, 'Windows');
  await page.goto(origin + '/settings/privacy');
  const protect = page.getByRole('checkbox', { name: 'Protect screen captures', exact: true });
  await expect(protect).toBeEnabled();
  const before = await protect.isChecked();
  const sample = async (enabled) => {
    if (await protect.isChecked() !== enabled) await protect.click();
    await expect(protect).toBeChecked({ checked: enabled });
    await expect(protect).toBeEnabled();
    await page.bringToFront();
    const result = await capture();
    assert.equal(result.sampledPixels, 144);
    return result;
  };
  await page.evaluate(() => {
    const probe = document.createElement('div');
    probe.id = 'fixture-capture-probe';
    probe.setAttribute('aria-hidden', 'true');
    Object.assign(probe.style, { position: 'fixed', inset: '50% auto auto 50%', transform: 'translate(-50%, -50%)',
      width: '96px', height: '96px', background: '#f72185', zIndex: '2147483640', pointerEvents: 'none' });
    document.querySelector('main').append(probe);
  });
  try {
    const exposed = await sample(false);
    if (exposed.affinity !== null) assert.equal(exposed.affinity, 0);
    assert.ok(exposed.markerPixels >= 140, 'The desktop screenshot saw the real test window');
    const hidden = await sample(true);
    if (hidden.affinity !== null) assert.ok(hidden.affinity === 1 || hidden.affinity === 17, 'Windows enabled supported capture protection');
    assert.equal(hidden.markerPixels, 0);
    const restored = await sample(false);
    if (restored.affinity !== null) assert.equal(restored.affinity, 0);
    assert.ok(restored.markerPixels >= 140);
    return { exposed, hidden, restored, actualScreenCapture: true };
  } finally {
    await page.locator('#fixture-capture-probe').evaluate(element => element.remove());
    if (before !== await protect.isChecked()) {
      await protect.click();
      await expect(protect).toBeChecked({ checked: before });
    }
  }
}

export async function verifyLockedTrayReturn({ origin, launch, tray }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.equal(process.env.RUNNER_OS, 'Windows');
  const preferences = path.join(process.env.APPDATA, 'app.yomikura', 'desktop-window-preferences.json');
  const originalPreferences = await readFile(preferences);
  await writeFile(preferences, JSON.stringify({ ...JSON.parse(originalPreferences), requireUnlock: true, closeToTray: true }));
  try {
    const page = await launch(['--open=library']);
    const locked = page.getByRole('heading', { name: 'Your reading room is locked.', exact: true });
    const expectLocked = async () => {
      await expect(locked).toBeVisible();
      await expect(page.locator('main')).toHaveCount(0);
      await expect(page).toHaveURL(origin + '/');
      assert.equal(await page.evaluate(async () => (await window.__TAURI_INTERNALS__.invoke('get_desktop_preferences')).locked), true);
    };
    await expectLocked();
    const { hiddenWindowHandle } = await tray({ hideOnly: true, lockedStartup: true });
    assert.ok(hiddenWindowHandle);
    await tray({ showOnly: true, hiddenWindowHandle, lockedStartup: true });
    await expectLocked();
    await page.getByRole('button', { name: 'Unlock with Windows Hello', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Your reading room is still locked.' })).toBeVisible({ timeout: 20000 });
    await expectLocked();
    await tray({ checkMenuAndQuit: true, destination: 'Updates' });
    return { lockedStartup: true, stillLockedAfterTrayReturn: true, unavailableHelloStayedLocked: true };
  } finally {
    await writeFile(preferences, originalPreferences);
  }
}

export async function verifyBrowserPrivacy({ origin, book, evidenceDir, executable = chromium.executablePath(), headless = false }) {
  if (!headless) assert.equal(process.env.GITHUB_ACTIONS, 'true');
  const profile = await mkdtemp(path.join(evidenceDir, 'privacy-profile-'));
  const chrome = spawn(executable, [
    `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
    '--no-first-run', '--no-default-browser-check', '--no-sandbox', '--window-size=1280,900',
    ...(headless ? ['--headless=new'] : []), 'about:blank',
  ], { windowsHide: true, stdio: 'ignore' });
  let failure, browser;
  chrome.on('error', error => { failure = error; });
  try {
    const port = await waitForFixture('the disposable browser DevTools port', async () => {
      if (failure) throw failure;
      const [line] = (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split(/\r?\n/);
      return /^\d+$/.test(line) && Number(line) > 0 && Number(line) <= 65535 ? line : undefined;
    }, 20000);
    // This CDP connection leaves the real browser's focus and visibility alone.
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { noDefaults: true, timeout: 15000 });
    const page = browser.contexts()[0].pages()[0];
    await page.goto(origin + '/setup');
    const connected = page.getByText('Your current library is connected.', { exact: true });
    const address = page.getByRole('textbox', { name: 'Your Suwayomi address', exact: true });
    await expect(address.or(connected).first()).toBeVisible();
    if (!await connected.isVisible()) {
      await address.fill(origin);
      await page.getByRole('button', { name: 'Connect my library', exact: true }).click();
    }
    await expect(connected).toBeVisible();
    return await verifyPrivacyTabs(page, origin, book);
  } finally {
    if (browser) {
      const session = await browser.newBrowserCDPSession().catch(() => undefined);
      await session?.send('Browser.close').catch(() => undefined);
      await browser.close().catch(() => undefined);
    }
    await stopFixtureProcess(chrome);
  }
}

async function verifyPrivacyTabs(page, origin, book) {
  await page.bringToFront();
  await page.goto(origin + '/settings/privacy');
  const setting = page.getByRole('checkbox', { name: 'Hide books when you switch away', exact: true });
  await setting.check();
  const context = page.context();
  const other = await context.newPage();
  try {
    await page.bringToFront();
    await page.goto(origin + '/reader/' + book.chapters[0].id);
    const reader = page.getByRole('region', { name: 'Reading surface', exact: true });
    await expect(reader).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true);
    await other.bringToFront();
    await expect.poll(() => page.evaluate(() => document.hidden || !document.hasFocus()), { timeout: 12000 }).toBe(true);
    await expect(page.getByRole('heading', { name: 'A moment of quiet.', exact: true })).toBeVisible();
    await expect(page.locator('.yomi-privacy-content')).toHaveAttribute('inert', '');
    await expect(reader).toHaveCount(0);
    await page.bringToFront();
    await expect(reader).toBeVisible();
    await expect(page.getByRole('heading', { name: 'A moment of quiet.', exact: true })).toHaveCount(0);
    return { actualTabSwitch: true, hiddenReaderInert: true, readerReturned: true };
  } finally {
    await other.close();
    await page.bringToFront();
    await page.goto(origin + '/settings/privacy');
    await setting.uncheck();
  }
}
