import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { expect } from '@playwright/test';
import { waitForFixture } from './hosted-suwayomi.mjs';

export async function verifyWindowsStartup({ page, appOrigin, serverData, pidFile, ps }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.equal(process.env.RUNNER_OS, 'Windows');
  const reportPath = path.join(serverData, 'suwayomi-startup.json');
  const attempts = async () => JSON.parse(await readFile(reportPath, 'utf8'));
  const supervise = (operation) => ps(String.raw`
    $ErrorActionPreference = 'Stop'
    Add-Type -Namespace YomikuraFixture -Name ProcessControl -MemberDefinition @'
      [DllImport("ntdll.dll")]
      public static extern int NtSuspendProcess(IntPtr handle);
'@
    $deadline = [DateTime]::UtcNow.AddMinutes(4)
    while (![IO.File]::Exists($env:YOMIKURA_TEST_PID_FILE)) {
      if ([DateTime]::UtcNow -ge $deadline) { throw 'The installed app never published its managed PID.' }
      Start-Sleep -Milliseconds 30
    }
    $engine = Get-Process -Id ([int](Get-Content -LiteralPath $env:YOMIKURA_TEST_PID_FILE -Raw))
    $root = [IO.Path]::GetFullPath($env:YOMIKURA_TEST_RUNTIME_ROOT).TrimEnd('\') + '\'
    if (!$engine.Path.StartsWith($root,[StringComparison]::OrdinalIgnoreCase) -or $engine.ProcessName -ne 'java') {
      throw 'The process is outside the disposable managed runtime.'
    }
    if ($env:YOMIKURA_TEST_STARTUP_ACTION -eq 'hold') {
      if ([YomikuraFixture.ProcessControl]::NtSuspendProcess($engine.Handle) -ne 0) { throw 'Could not suspend fixture Java.' }
    } elseif ($env:YOMIKURA_TEST_STARTUP_ACTION -eq 'exit') {
      $engine.Kill()
      if (!$engine.WaitForExit(10000)) { throw 'The fixture process did not stop.' }
    } else { throw 'Unexpected setup fixture action.' }
    $engine.Id
  `, { YOMIKURA_TEST_STARTUP_ACTION: operation, YOMIKURA_TEST_PID_FILE: pidFile, YOMIKURA_TEST_RUNTIME_ROOT: serverData }, 260000);

  const pause = page.getByRole('button', { name: 'Cancel startup', exact: true });
  const retry = page.getByRole('button', { name: 'Try again', exact: true });
  const first = supervise('hold');
  await page.getByRole('button', { name: 'Set up my library', exact: true }).click();
  const suspended = Number(await first);
  assert.ok(Number.isSafeInteger(suspended) && suspended > 0);
  await expect(pause).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__TAURI_INTERNALS__.invoke('get_backend_status')), { timeout: 4000 }).toBe('starting');
  await expect(page.getByRole('heading', { name: 'Library', exact: true })).toHaveCount(0);
  await pause.click({ timeout: 5000 });
  await expect(page.getByRole('heading', { name: 'Library startup paused.', exact: true })).toBeVisible({ timeout: 5000 });
  await assert.rejects(readFile(pidFile), { code: 'ENOENT' });
  const [cancelled] = await attempts();
  assert.equal(cancelled.outcome, 'cancelled');
  assert.equal(await ps('if (Get-Process -Id ([int]$env:YOMIKURA_TEST_OLD_PID) -ErrorAction SilentlyContinue) { "alive" }', {
    YOMIKURA_TEST_OLD_PID: String(suspended),
  }), '');

  const second = supervise('exit');
  await retry.click();
  const exited = Number(await second);
  assert.ok(Number.isSafeInteger(exited) && exited > 0 && exited !== suspended);
  await expect(retry).toBeVisible({ timeout: 20000 });
  await expect(page.getByRole('heading', { name: 'Your library couldn’t start.', exact: true })).toBeVisible();
  const [failed, previous] = await attempts();
  assert.equal(failed.outcome, 'earlyExit');
  assert.equal(previous.id, cancelled.id);
  assert.equal(typeof failed.exitCode, 'number');
  await page.getByText('Startup diagnostics', { exact: true }).click();
  await expect(page.getByText(/Latest attempt · Suwayomi exited before the library was ready/)).toBeVisible();

  const graphql = (url) => url.hostname === '127.0.0.1' && url.pathname === '/api/graphql';
  let releaseHealth;
  const gate = new Promise((resolve) => { releaseHealth = resolve; });
  let healthRequested = false;
  const waitForHealth = async (route) => { healthRequested = true; await gate; await route.continue(); };
  await page.route(graphql, waitForHealth);
  try {
    await retry.click();
    await waitForFixture('real engine listening while GraphQL is still pending', () => healthRequested, 60000);
    await expect.poll(() => page.evaluate(() => window.__TAURI_INTERNALS__.invoke('get_backend_status'))).toBe('starting');
    await expect(page.getByRole('heading', { name: 'Library', exact: true })).toHaveCount(0);
    releaseHealth();
    await page.getByRole("button", { name: "Open my reading room" }).click({ timeout: 90000 });
    await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible({ timeout: 90000 });
  } finally {
    releaseHealth();
    await page.unroute(graphql, waitForHealth);
  }
  const livePid = Number((await readFile(pidFile, 'utf8')).trim());
  assert.ok(livePid > 0 && livePid !== exited && livePid !== suspended);
  const records = await waitForFixture('verified GraphQL readiness and retained diagnostics', async () => {
    const result = await attempts();
    return result[0]?.outcome === 'ready' && result;
  });
  assert.equal(records.length, 2);
  assert.deepEqual(records[1], failed, 'Successful retry must preserve its preceding failure byte for byte as a record');
  assert.equal(records[0].runtime, 'Suwayomi-Server-v2.4.2373.jar');
  assert.deepEqual(records[0].java, [21, 0, 13, 1]);
  assert.ok(records[0].elapsedMs > 0 && records[0].port > 0);
  assert.ok(!JSON.stringify(records).includes(serverData) && (await stat(reportPath)).size < 8192);

  await page.goto(appOrigin + '/settings/advanced');
  await page.getByText('Startup diagnostics', { exact: true }).click();
  await expect(page.getByText(/Latest attempt · Library ready/)).toBeVisible();
  await expect(page.getByText(/Previous attempt · Suwayomi exited before the library was ready/)).toBeVisible();
  const result = { cancelledWhileJavaHeld: true, oldProcessExited: true, retriedAfterEarlyExit: true, waitedForGraphql: true,
    oneManagedEngineAfterRetry: true, diagnosticRecords: records };
  console.log('Windows startup journey ' + JSON.stringify(result));
  return result;
}
