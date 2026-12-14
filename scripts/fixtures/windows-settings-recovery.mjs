import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect } from '@playwright/test';

export async function verifyWindowsSettingsRecovery({ page, origin, closeWindow, launch, waitFor, savedPageHashes, originalHashes, report }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.equal(process.env.RUNNER_OS, 'Windows');
  const mirror = path.join(process.env.APPDATA, 'app.yomikura', 'yomikura-settings.json');
  const rawLocal = () => page().evaluate(() => localStorage.getItem('yomikura-settings'));
  const settings = async () => JSON.parse(await rawLocal())?.state;
  const readerMode = async (name) => {
    await page().goto(`${origin}/settings/reader`);
    await page().getByRole('combobox', { name: 'Reading mode', exact: true }).click();
    await page().getByRole('option', { name, exact: true }).click();
  };
  const reopenLibrary = async () => {
    await closeWindow();
    await launch();
    await expect(page().getByRole('link', { name: 'First Reading', exact: true }).first()).toBeVisible({ timeout: 60000 });
    assert.deepEqual(await savedPageHashes(), originalHashes);
  };

  await page().goto(`${origin}/settings/appearance`);
  await page().getByRole('button', { name: 'Light', exact: true }).click();
  await readerMode('Right to left');
  const recoveredProfile = await waitFor('settings written to recovery file', async () => {
    const disk = JSON.parse(await readFile(mirror, 'utf8')).state;
    return disk.themeMode === 'light' && disk.readerMode === 'RTL' && disk.profiles.find((profile) => profile.id === disk.activeProfileId);
  });
  assert.match(recoveredProfile.url, /^http:\/\/127\.0\.0\.1:\d+$/);

  const invalid = await page().evaluate(() => {
    const malformed = '{"state":';
    localStorage.setItem('yomikura-settings', malformed);
    return localStorage.getItem('yomikura-settings');
  });
  assert.equal(invalid, '{"state":');
  await reopenLibrary();
  const restored = await settings();
  assert.equal(restored.themeMode, 'light');
  assert.equal(restored.readerMode, 'RTL');
  assert.equal(restored.activeProfileId, recoveredProfile.id);
  assert.deepEqual(restored.profiles.find((profile) => profile.id === restored.activeProfileId), recoveredProfile);
  await expect(page().locator('html')).toHaveClass(/\blight-theme\b/);
  report.checks.push('A malformed WebView settings copy recovered the saved profile, appearance and reading mode from the native mirror. All downloaded page hashes survived.');
  const oldPreferences = await readFile(mirror, 'utf8');
  assert.equal(JSON.parse(oldPreferences).state.readerMode, 'RTL');

  // Deny replacement of the committed file using a real Windows file handle.
  // The staged write can finish, but the native rename must fail.
  const holder = spawn('pwsh', ['-NoProfile', '-NonInteractive', '-Command', String.raw`
    $ErrorActionPreference = 'Stop'
    $handle = [System.IO.File]::Open($env:YOMIKURA_FIXTURE_MIRROR, 'Open', 'Read', 'Read')
    try {
      [Console]::WriteLine('LOCKED')
      [void][Console]::ReadLine()
    } finally { $handle.Dispose() }
  `], { env: { ...process.env, YOMIKURA_FIXTURE_MIRROR: mirror }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  let lockOutput = '', lockError = '';
  holder.stdout.on('data', (chunk) => { lockOutput += chunk; });
  holder.stderr.on('data', (chunk) => { lockError += chunk; });
  holder.on('error', (error) => { lockError += String(error); });
  holder.stdin.on('error', (error) => { lockError += String(error); });
  try {
    await waitFor('Windows settings file lock', () => {
      if (lockError) throw new Error(lockError);
      return lockOutput.includes('LOCKED');
    }, 10000);
    const committed = await readFile(mirror, 'utf8');
    await readerMode('Vertical pages');
    await waitFor('new preferences staged through the installed app', async () => JSON.parse(await readFile(`${mirror}.pending`, 'utf8')).state.readerMode === 'VERTICAL', 10000);
    assert.equal((await settings()).readerMode, 'VERTICAL');
    assert.equal(await readFile(mirror, 'utf8'), committed, 'The blocked write must preserve the last complete native copy');
    await reopenLibrary();
    assert.equal((await settings()).readerMode, 'VERTICAL');
    assert.equal(await readFile(mirror, 'utf8'), committed);
    report.checks.push('Windows blocked the mirror replacement after staging a new setting. On restart, the current WebView settings and original library remained accessible.');

    await page().goto(`${origin}/settings/advanced`);
    await page().getByRole('button', { name: 'Reset settings', exact: true }).click();
    await page().getByRole('alertdialog', { name: 'Reset all settings?', exact: true }).getByRole('button', { name: 'Continue', exact: true }).click();
    await page().getByRole('alertdialog', { name: 'Final confirmation', exact: true }).getByRole('button', { name: 'Reset settings', exact: true }).click();
    await waitFor('reset written to the local settings', async () => (await settings()).readerMode === 'WEBTOON');
    await closeWindow();
    await launch();
    await waitFor('settings hydrated after restart', async () => (await settings())?.themeMode === 'dark' && (await settings())?.readerMode === 'WEBTOON');
    await expect(page().locator('html')).not.toHaveClass(/\blight-theme\b/);
    assert.equal(await readFile(mirror, 'utf8'), committed, 'The old recovery copy must remain as a control for the reset');
    assert.deepEqual(await savedPageHashes(), originalHashes);
    report.checks.push('Reset settings restored the default theme and reader mode across a restart in the presence of a stale mirror. Downloaded page hashes remained identical.');
  } finally {
    holder.stdin.end('\n');
    await waitFor('settings file lock to release', () => holder.exitCode !== null, 5000).catch(() => holder.kill());
  }

  // Even a valid-looking staged file is uncommitted. If both committed copies
  // are damaged, the reader should start from defaults and retain the library.
  await page().evaluate((malformed) => localStorage.setItem('yomikura-settings', malformed), invalid);
  await closeWindow();
  await writeFile(`${mirror}.pending`, oldPreferences);
  await writeFile(mirror, invalid);
  await launch();
  const book = page().getByRole('link', { name: 'First Reading', exact: true }).first();
  const setup = page().getByRole("button", { name: "Skip to library setup" });
  await expect(book.or(setup).first()).toBeVisible({ timeout: 60000 });
  if (await setup.isVisible()) {
    await setup.click();
    await page().getByRole("button", { name: "Set up my library", exact: true }).click();
    await page().getByRole("button", { name: "Open my reading room" }).click({ timeout: 60000 });
  }
  await expect(book).toBeVisible({ timeout: 60000 });
  assert.equal((await settings()).themeMode, 'dark');
  assert.equal((await settings()).readerMode, 'WEBTOON');
  assert.deepEqual(await savedPageHashes(), originalHashes);
  report.checks.push('With both committed settings copies damaged, the installed app ignored a valid-looking uncommitted file and reopened the same library with default preferences and identical downloaded pages.');
}
