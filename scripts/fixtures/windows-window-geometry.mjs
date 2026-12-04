import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { waitForFixture } from './hosted-suwayomi.mjs';

const probeWindow = String.raw`
  $ErrorActionPreference = 'Stop'
  Add-Type -TypeDefinition @'
  using System;
  using System.Runtime.InteropServices;
  public static class ReadingRoomWindow {
    [StructLayout(LayoutKind.Sequential)]
    public struct Rect { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)]
    public struct Monitor { public uint Size; public Rect Display, Work; public uint Flags; }
    [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr window);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect rect);
    [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr window, uint flags);
    [DllImport("user32.dll")] public static extern bool GetMonitorInfo(IntPtr monitor, ref Monitor info);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr window);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
    [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr window, int command);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int w, int h, uint flags);
  }
'@
  $testProcess = [int]$env:YOMIKURA_TEST_PID
  $window = if ($env:YOMIKURA_TEST_WINDOW_HANDLE) { [IntPtr]([long]$env:YOMIKURA_TEST_WINDOW_HANDLE) }
    else { (Get-Process -Id $testProcess).MainWindowHandle }
  if ($window -eq [IntPtr]::Zero) { throw 'Installed test window was not found.' }
  $owner = [uint32]0
  [ReadingRoomWindow]::GetWindowThreadProcessId($window, [ref]$owner) | Out-Null
  if ($owner -ne $testProcess) { throw 'The window handle no longer belongs to the installed test app.' }
  [ReadingRoomWindow]::SetThreadDpiAwarenessContext([IntPtr](-4)) | Out-Null
  if ($env:YOMIKURA_TEST_WINDOW_SHOW) {
    [ReadingRoomWindow]::ShowWindowAsync($window, [int]$env:YOMIKURA_TEST_WINDOW_SHOW) | Out-Null
    return
  }
  if ($env:YOMIKURA_TEST_WINDOW_RECT) {
    $r = $env:YOMIKURA_TEST_WINDOW_RECT | ConvertFrom-Json -AsHashtable
    if (![ReadingRoomWindow]::SetWindowPos($window, [IntPtr]::Zero, $r.x, $r.y, $r.width, $r.height, 0x14)) { throw 'Failed to place the installed test window.' }
    return
  }
  $frame = [ReadingRoomWindow+Rect]::new()
  $monitor = [ReadingRoomWindow+Monitor]::new()
  $monitor.Size = [Runtime.InteropServices.Marshal]::SizeOf($monitor)
  $handle = [ReadingRoomWindow]::MonitorFromWindow($window, 2)
  if (![ReadingRoomWindow]::GetWindowRect($window, [ref]$frame) -or ![ReadingRoomWindow]::GetMonitorInfo($handle, [ref]$monitor)) { throw 'Could not measure the installed test window.' }
  @{
    handle = $window.ToInt64()
    dpi = [ReadingRoomWindow]::GetDpiForWindow($window)
    frame = $frame
    work = $monitor.Work
    maximized = [ReadingRoomWindow]::IsZoomed($window)
    minimized = [ReadingRoomWindow]::IsIconic($window)
  } | ConvertTo-Json -Compress
`;

function inside({ frame, work }) {
  return frame.Left >= work.Left && frame.Top >= work.Top && frame.Right <= work.Right && frame.Bottom <= work.Bottom;
}

async function setRunnerDisplayScale(ps, percent) {
  return JSON.parse(await ps(String.raw`
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
    Start-Process -FilePath 'ms-settings:display'
    $root = [System.Windows.Automation.AutomationElement]::RootElement
    $name = [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::NameProperty, 'Settings')
    $scaleId = [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::AutomationIdProperty, 'SystemSettings_Display_Scaling_ItemSizeOverride_ComboBox')
    $until = [DateTime]::UtcNow.AddSeconds(20)
    do {
      Start-Sleep -Milliseconds 400
      $settings = $root.FindFirst([System.Windows.Automation.TreeScope]::Children, $name)
      if ($settings) { $scale = $settings.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $scaleId) }
    } while (!$scale -and [DateTime]::UtcNow -lt $until)
    if (!$scale -or !$scale.Current.IsEnabled) {
      @{applied=$false; reason='Windows did not expose the Scale menu.'} | ConvertTo-Json -Compress
      return
    }
    $selection = $scale.GetCurrentPattern([System.Windows.Automation.SelectionPattern]::Pattern)
    $target = '^{0}%($|\s)' -f ([int]$env:YOMIKURA_TEST_DPI_PERCENT)
    if (@($selection.Current.GetSelection() | Where-Object { $_.Current.Name -match $target }).Count -eq 1) {
      @{applied=$true} | ConvertTo-Json -Compress
      return
    }
    $expand = $scale.GetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern)
    $expand.Expand()
    Start-Sleep -Milliseconds 600
    $listItem = [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::ListItem)
    $items = @($settings.FindAll([System.Windows.Automation.TreeScope]::Descendants, $listItem) |
      Where-Object { $_.Current.Name -match '^\d+%($|\s)' -and !$_.Current.IsOffscreen })
    $matching = @($items | Where-Object { $_.Current.Name -match $target -and $_.Current.IsEnabled })
    if ($matching.Count -ne 1) {
      $expand.Collapse()
      @{applied=$false; reason='Requested scale is unavailable.'; choices=@($items | ForEach-Object { $_.Current.Name })} | ConvertTo-Json -Compress
      return
    }
    $matching[0].GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern).Select()
    @{applied=$true} | ConvertTo-Json -Compress
  `, { YOMIKURA_TEST_DPI_PERCENT: String(percent) }));
}

export async function verifyWindowsDisplayScales({ page, reader, pid, ps, restart }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.equal(process.env.RUNNER_OS, 'Windows');
  const actualDpi = async () => JSON.parse(await ps(probeWindow, { YOMIKURA_TEST_PID: String(pid()) })).dpi;
  const originalPercent = Math.round(await actualDpi() / 96 * 100);
  const results = [];
  let changed = false;
  try {
    for (const percent of [100, 125, 150]) {
      if (percent !== Math.round(await actualDpi() / 96 * 100)) {
        const selection = await setRunnerDisplayScale(ps, percent);
        if (!selection.applied) { results.push({ percent, ...selection }); continue; }
        changed = true;
        await waitForFixture(`installed window receives ${percent}% scale from Windows`, async () => (await actualDpi()) === 96 * percent / 100, 20000);
        page = await restart();
      }
      const geometry = await verifyWindowsWindowGeometry({ page, reader, pid, ps, restart: async () => page = await restart() });
      assert.equal(geometry.measuredDpi, 96 * percent / 100);
      results.push({ percent, ...geometry });
      console.log('Installed display scale ' + JSON.stringify(results.at(-1)));
    }
  } finally {
    if (changed) assert.equal((await setRunnerDisplayScale(ps, originalPercent)).applied, true, 'Restore the disposable session scale');
  }
  return results;
}

export async function verifyWindowsWindowGeometry({ page, reader, pid, ps, restart }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.equal(process.env.RUNNER_OS, 'Windows');
  let owner, windowHandle;
  const request = (parameters = {}) => {
    const current = pid();
    if (owner !== current) { owner = current; windowHandle = undefined; }
    return ps(probeWindow, { ...parameters, YOMIKURA_TEST_PID: String(current), YOMIKURA_TEST_WINDOW_HANDLE: String(windowHandle ?? '') });
  };
  const measure = async () => {
    const result = JSON.parse(await request());
    windowHandle = result.handle;
    return result;
  };
  const show = (command) => request({ YOMIKURA_TEST_WINDOW_SHOW: String(command) });
  const place = (rect) => request({ YOMIKURA_TEST_WINDOW_RECT: JSON.stringify(rect) });
  const fitted = (label) => waitForFixture(label, async () => {
    const measured = await measure();
    return !measured.minimized && !measured.maximized && inside(measured) ? measured : null;
  }, 15000);

  const baseline = await fitted('normal installed window within the work area');
  assert.ok(baseline.dpi >= 96, 'A real Windows DPI must be measured');
  const { work } = baseline;
  const width = Math.min(work.Right - work.Left - 24, 760);
  const height = Math.min(work.Bottom - work.Top - 24, 590);
  assert.ok(width >= 400 && height >= 360);
  await place({ x: work.Right - width + 72, y: work.Bottom - height + 48, width, height });
  assert.equal(inside(await measure()), false, 'The interrupted session must leave a partly off-screen window');

  page = await restart();
  const relocated = await fitted('partly off-screen position recovered after restart');
  assert.equal(relocated.frame.Right - relocated.frame.Left, width);
  assert.equal(relocated.frame.Bottom - relocated.frame.Top, height);
  console.log(`Recovered the unchanged ${width} × ${height} installed window at ${relocated.dpi} DPI.`);
  await show(3);
  await waitForFixture('installed window maximizes', async () => (await measure()).maximized, 12000);
  await show(9);
  await fitted('installed window returns from maximize above the taskbar');
  await show(6);
  await waitForFixture('installed window minimizes', async () => (await measure()).minimized, 12000);
  await show(9);
  await fitted('installed window returns from minimize above the taskbar');

  await page.goto(reader);
  const trigger = page.getByRole('button', { name: 'Reader shortcuts', exact: true });
  await trigger.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Reader shortcuts', exact: true });
  await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeFocused();
  const dialogBounds = await dialog.evaluate(element => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: innerWidth, height: innerHeight };
  });
  assert.ok(dialogBounds.left >= 0 && dialogBounds.top >= 0 && dialogBounds.right <= dialogBounds.width && dialogBounds.bottom <= dialogBounds.height);
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  return { measuredDpi: baseline.dpi, workArea: work, restoredWithoutResizing: true, maximizeRestore: true,
    minimizeRestore: true, dialogWithinClient: true };
}
