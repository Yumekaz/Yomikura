import assert from 'node:assert/strict';
import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect } from '@playwright/test';

const routes = new Map([
  ['Library', '/library'], ['Updates', '/updates'], ['History', '/history'],
  ['Discover', '/browse/sources'], ['Extensions', '/extensions'], ['Downloads', '/downloads'],
]);
const destinations = [...routes.keys()];

export async function verifyDestination(page, origin, destination) {
  assert.ok(destinations.includes(destination));
  await expect(page).toHaveURL(origin + routes.get(destination));
  const heading = destination === 'History' ? /^(History|No reading history yet)$/ : destination;
  await expect(page.getByRole('heading', { name: heading, exact: true }).first()).toBeVisible({ timeout: 30000 });
}

const activeLibrary = (page) => page.evaluate(() => {
  const state = JSON.parse(localStorage.getItem('yomikura-settings')).state;
  return { id: state.activeProfileId, address: state.serverBaseUrl };
});

export async function verifyInstalledLaunchShortcuts({ page, origin, executable, ps, launch, close, keepRunning, tray, book }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.equal(process.env.RUNNER_OS, 'Windows');
  const initial = await activeLibrary(page);
  const startMenu = async (shortcut) => {
    assert.ok(destinations.includes(shortcut));
    return ps(String.raw`
      $ErrorActionPreference = 'Stop'
      $shell = New-Object -ComObject WScript.Shell
      $programs = [Environment]::GetFolderPath([Environment+SpecialFolder]::Programs)
      $name = $env:YOMIKURA_LAUNCH_NAME
      $expected = '--open=' + $name.ToLowerInvariant()
      $link = Get-Item -LiteralPath (Join-Path $programs ('Yomikura ' + $name + '.lnk'))
      $item = $shell.CreateShortcut($link.FullName)
      if ($item.TargetPath -ne $env:YOMIKURA_LAUNCH_EXE -or $item.Arguments -cne $expected) { throw 'The installed Start menu entry has the wrong command.' }
      Start-Process -FilePath $link.FullName -WindowStyle Hidden
    `, { YOMIKURA_LAUNCH_NAME: shortcut, YOMIKURA_LAUNCH_EXE: executable });
  };

  await keepRunning(true);
  for (const destination of [...destinations.slice(1), 'Library']) {
    const { hiddenWindowHandle } = await tray({ hideOnly: true });
    assert.ok(hiddenWindowHandle, 'The native fixture must identify the app hidden to tray');
    await tray({ hiddenWindowHandle, showOnly: true, destination });
    await verifyDestination(page, origin, destination);
    assert.deepEqual(await activeLibrary(page), initial);
  }
  await expect(page.getByRole('link', { name: book.title, exact: true })).toBeVisible();
  await startMenu('Downloads');
  await verifyDestination(page, origin, 'Downloads');
  assert.deepEqual(await activeLibrary(page), initial);

  const link = path.join(process.env.RUNNER_TEMP, 'yomikura-audit-book.lnk');
  const saveTitle = 'Save Yomikura book shortcut';
  await page.goto(`${origin}/manga/${book.id}`);
  await page.getByRole('button', { name: 'Save Windows book shortcut', exact: true }).click();
  const argument = await ps(String.raw`
    $ErrorActionPreference = 'Stop'
    $shell = New-Object -ComObject WScript.Shell
    $deadline = [DateTime]::UtcNow.AddSeconds(20)
    do {
      $active = $shell.AppActivate($env:YOMIKURA_DIALOG_TITLE)
      if (!$active) { Start-Sleep -Milliseconds 150 }
    } while (!$active -and [DateTime]::UtcNow -lt $deadline)
    if (!$active) { throw 'The Yomikura Save As dialog did not open.' }
    $shell.SendKeys('^a')
    $shell.SendKeys($env:YOMIKURA_BOOK_LINK)
    $shell.SendKeys('{ENTER}')
    do {
      if (Test-Path -LiteralPath $env:YOMIKURA_BOOK_LINK) { break }
      Start-Sleep -Milliseconds 150
    } while ([DateTime]::UtcNow -lt $deadline)
    if (!(Test-Path -LiteralPath $env:YOMIKURA_BOOK_LINK)) { throw 'The book shortcut was not saved.' }
    $item = $shell.CreateShortcut($env:YOMIKURA_BOOK_LINK)
    if ($item.TargetPath -ne $env:YOMIKURA_LAUNCH_EXE -or $item.Arguments -cnotmatch '^--open-book=[a-f0-9]{32}$') {
      throw 'The saved book shortcut has the wrong target.'
    }
    $item.Arguments
  `, { YOMIKURA_LAUNCH_EXE: executable, YOMIKURA_BOOK_LINK: link, YOMIKURA_DIALOG_TITLE: saveTitle });
  await stat(link);
  await expect(page.getByText('Book shortcut saved.', { exact: true })).toBeVisible();
  const openLink = () => ps('Start-Process -FilePath $env:YOMIKURA_BOOK_LINK -WindowStyle Hidden', { YOMIKURA_BOOK_LINK: link });
  await page.goto(origin + '/library');
  await openLink();
  await expect(page).toHaveURL(`${origin}/manga/${book.id}`, { timeout: 30000 });
  await expect(page.getByRole('heading', { name: book.title, exact: true })).toBeVisible();

  await keepRunning(false);
  await close();
  page = await launch([argument]);
  await expect(page).toHaveURL(`${origin}/manga/${book.id}`, { timeout: 30000 });
  assert.deepEqual(await activeLibrary(page), initial);
  await close();

  const preferences = path.join(process.env.APPDATA, 'app.yomikura', 'desktop-window-preferences.json');
  const previous = await readFile(preferences);
  const locked = JSON.stringify({ ...JSON.parse(previous), requireUnlock: true });
  await writeFile(preferences, locked);
  try {
    page = await launch(['--open=updates']);
    const curtain = page.getByRole('heading', { name: 'Your reading room is locked.', exact: true });
    await expect(page.getByRole('button', { name: 'Unlock with Windows Hello', exact: true })).toBeVisible();
    await openLink();
    await expect(curtain).toBeVisible();
    await expect(page.locator('main')).toHaveCount(0);
    assert.equal(new URL(page.url()).pathname, '/');
    assert.equal(await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('take_desktop_destination')), null);
    await close();
  } finally { await writeFile(preferences, previous); }

  // Check the real Start Menu paths on uninstall, including an unrelated link.
  const titles = await ps(String.raw`
    $ErrorActionPreference = 'Stop'
    $programs = [Environment]::GetFolderPath([Environment+SpecialFolder]::Programs)
    $owned = @('Yomikura Updates.lnk', 'Yomikura Downloads.lnk')
    $safe = Join-Path $programs 'Yomikura Unrelated Fixture.lnk'
    if (Test-Path -LiteralPath $safe) { throw 'The unrelated fixture already exists.' }
    $shell = New-Object -ComObject WScript.Shell
    $other = $shell.CreateShortcut($safe)
    $other.TargetPath = "$env:SystemRoot\notepad.exe"
    $other.Save()
    $before = (Get-FileHash -LiteralPath $safe).Hash
    $linkHashes = @{}
    foreach ($link in $owned) { $linkHashes[$link] = (Get-FileHash -LiteralPath (Join-Path $programs $link)).Hash }
    . (Join-Path (Get-Location) 'scripts/qualification-uninstall-command.ps1')
    $root = Split-Path -Parent $env:YOMIKURA_LAUNCH_EXE
    $entry = Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Yomikura'
    $command = Resolve-QualificationUninstall $entry.UninstallString $root
    $process = Start-Process -FilePath $command.executable -ArgumentList ($command.prefix + '/S') -Wait -PassThru -WindowStyle Hidden
    if ($process.ExitCode) { throw 'The fixture uninstall failed.' }
    foreach ($link in $owned) { if ((Get-FileHash -LiteralPath (Join-Path $programs $link)).Hash -ne $linkHashes[$link]) { throw "An unreceipted shortcut was changed: $link" } }
    if ((Get-FileHash -LiteralPath $safe).Hash -ne $before) { throw 'Uninstall changed an unrelated shortcut.' }
    $owned -join ', '
  `, { YOMIKURA_LAUNCH_EXE: executable });
  return { installedShortcuts: titles, trayDestinations: destinations, selectedLibraryRetained: true,
    warmStartMenuLaunch: true, realBookFile: true, warmBookShortcut: true, coldBookShortcut: true,
    windowLockPreserved: true, uninstallRetainedUnreceiptedLinks: true };
}

export async function verifyWebLaunchShortcuts(page, origin) {
  await page.goto(origin + '/library');
  await verifyDestination(page, origin, 'Library');
  const initial = await activeLibrary(page);
  const manifestUrl = await page.locator('link[rel="manifest"]').evaluate(element => element.href);
  const manifest = await (await page.request.get(manifestUrl)).json();
  const installedRoutes = manifest.shortcuts.map(({ name, url }) => [name, new URL(url, manifestUrl).href]);
  assert.deepEqual(installedRoutes, destinations.map(name => [name, origin + routes.get(name)]));
  for (const [name, address] of installedRoutes) {
    await page.goto(address);
    await verifyDestination(page, origin, name);
    assert.deepEqual(await activeLibrary(page), initial);
  }
  return { manifestShortcuts: destinations, scopedUrls: true, activeLibraryRetained: true };
}

export async function verifyWebBookShortcut(page, origin, book) {
  await page.goto(`${origin}/manga/${book.id}`);
  await page.getByRole('button', { name: 'More book actions', exact: true }).click();
  await page.getByRole('button', { name: 'Create book shortcut link', exact: true }).click();
  const input = page.getByRole('textbox', { name: 'Book shortcut link', exact: true });
  await expect(input).toHaveValue(/\/open-book#[a-f0-9]{32}$/);
  const address = await input.inputValue();
  assert.equal(new URL(address).origin, new URL(origin).origin);
  await page.goto(address);
  await expect(page).toHaveURL(`${origin}/manga/${book.id}`);
  await expect(page.getByRole('heading', { name: book.title, exact: true })).toBeVisible();

  const wrongEdition = async (route) => {
    const request = route.request().postDataJSON();
    if (request.operationName !== 'RecoverySourceBook') return route.fallback();
    const upstream = await route.fetch();
    const reply = await upstream.json();
    reply.data.manga.url += '-different-edition';
    await route.fulfill({ json: reply });
  };
  await page.route('**/api/graphql', wrongEdition);
  try {
    await page.goto(address);
    await expect(page.getByRole('heading', { name: 'Book shortcut unavailable', exact: true })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'original edition' })).toBeVisible();
    await expect(page).toHaveURL(address);
  } finally { await page.unroute('**/api/graphql', wrongEdition); }
  return { profileLocalBookmark: true, rejectedReusedBookId: true };
}

export async function verifyInstalledWebApp(page, origin) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  const controls = await verifyWebLaunchShortcuts(page, origin);
  const manifestUrl = await page.locator('link[rel="manifest"]').evaluate(element => element.href);
  const manifest = await (await page.request.get(manifestUrl)).json();
  const manifestId = new URL(manifest.id ?? manifest.start_url, manifestUrl).href;
  const initial = await activeLibrary(page);
  const context = page.context();
  const cdp = await context.newCDPSession(page);
  const opened = [];
  await cdp.send('PWA.install', { manifestId, installUrlOrBundleUrl: origin + '/library' });
  try {
    await cdp.send('PWA.changeAppUserSettings', { manifestId, displayMode: 'standalone' });
    for (const existing of context.pages()) {
      if (existing !== page) await existing.close();
    }
    const launched = async ({ name, url }) => {
      const address = new URL(url, manifestUrl).href;
      const result = await cdp.send('PWA.launch', { manifestId, url: address });
      assert.ok(result.targetId, 'Chromium must launch a target from the installed app');
      let destination;
      try {
        await expect.poll(async () => {
          for (const remaining of context.pages()) {
            if (remaining !== page && remaining.url() === address && await remaining.evaluate(() => matchMedia('(display-mode: standalone)').matches)) {
              destination = remaining;
              return true;
            }
          }
          return false;
        }, { timeout: 15000, message: `The installed app should open ${name} in its own window` }).toBe(true);
      } catch (error) {
        const targets = await Promise.all(context.pages().map(async (target) => ({
          url: target.url(),
          standalone: await target.evaluate(() => matchMedia('(display-mode: standalone)').matches).catch(() => false),
        })));
        throw new Error(`Chromium did not open ${name} as a standalone app. Targets: ${JSON.stringify(targets)}`, { cause: error });
      }
      await verifyDestination(destination, origin, name);
      assert.deepEqual(await activeLibrary(destination), initial);
      opened.push(destination);
    };
    for (const shortcut of manifest.shortcuts) await launched(shortcut);
    return { ...controls, standalone: true, coldShortcut: manifest.shortcuts[0].name, runningShortcuts: manifest.shortcuts.slice(1).map(item => item.name) };
  } finally {
    await cdp.send('PWA.uninstall', { manifestId });
    for (const app of new Set(opened)) await app.close().catch(() => undefined);
    await cdp.detach();
  }
}
