param(
    [Parameter(Mandatory)][int] $AppPid,
    [Parameter(Mandatory)][string] $Executable,
    [Parameter(Mandatory)][int] $BackendPid,
    [ValidatePattern('^http://127\.0\.0\.1:\d+$')][string] $RestoreOrigin,
    [ValidatePattern('^\d+$')][string] $RestoreId
)

$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows') {
    throw 'Use the installed tray fixture only on a disposable Windows runner.'
}
$app = Get-Process -Id $AppPid
if ($app.Path -ne $Executable -or $app.MainWindowHandle -eq [IntPtr]::Zero) {
    throw 'The installed test window could not be identified.'
}

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class TrayFixture {
    private delegate bool WindowCallback(IntPtr hwnd, IntPtr parameter);

    [DllImport("user32.dll")]
    private static extern bool EnumWindows(WindowCallback callback, IntPtr parameter);
    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out int pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetClassName(IntPtr hwnd, StringBuilder name, int size);
    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool PostMessage(IntPtr hwnd, uint message, UIntPtr wparam, IntPtr lparam);

    public static IntPtr Find(int pid, string className, bool visible) {
        IntPtr found = IntPtr.Zero;
        var name = new StringBuilder(128);
        EnumWindows((hwnd, _) => {
            int owner;
            GetWindowThreadProcessId(hwnd, out owner);
            if (owner != pid || (visible && !IsWindowVisible(hwnd))) return true;
            name.Clear();
            GetClassName(hwnd, name, name.Capacity);
            if (name.ToString() != className) return true;
            found = hwnd;
            return false;
        }, IntPtr.Zero);
        return found;
    }
}
'@

$main = $app.MainWindowHandle
if (!$app.CloseMainWindow()) { throw 'Could not send Close to the test window.' }
$deadline = [DateTime]::UtcNow.AddSeconds(8)
while ([TrayFixture]::IsWindowVisible($main) -and [DateTime]::UtcNow -lt $deadline) {
    Start-Sleep -Milliseconds 100
}
if ([TrayFixture]::IsWindowVisible($main) -or $app.HasExited) { throw 'Close did not hide the running app.' }
$null = Get-Process -Id $BackendPid
Write-Output 'Close hid the app while its original managed server remained running.'

# tray-icon v0.25.1 uses this notification callback for a right-click.
# https://github.com/tauri-apps/tray-icon/blob/tray-icon-v0.25.1/src/platform_impl/windows/mod.rs
$tray = [TrayFixture]::Find($AppPid, 'tray_icon_app', $false)
if ($tray -eq [IntPtr]::Zero) { throw 'Could not find the test process tray window.' }
if (![TrayFixture]::PostMessage($tray, 6002, [UIntPtr]::Zero, [IntPtr]0x0205)) { throw 'Could not open the native tray menu.' }

$popup = [IntPtr]::Zero
$deadline = [DateTime]::UtcNow.AddSeconds(8)
do {
    $popup = [TrayFixture]::Find($AppPid, '#32768', $true)
    if ($popup -ne [IntPtr]::Zero) { break }
    Start-Sleep -Milliseconds 100
} while ([DateTime]::UtcNow -lt $deadline)
if ($popup -eq [IntPtr]::Zero) { throw 'The test process did not open a visible native menu.' }

$menu = [System.Windows.Automation.AutomationElement]::FromHandle($popup)
$condition = [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::NameProperty, 'Quit Yomikura')
$item = $menu.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
if (!$item -or !$item.Current.IsEnabled) { throw 'The Quit Yomikura menu item was unavailable.' }
$pattern = $item.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
if ($RestoreId) {
    $body = @{
        query = 'query($id:String!){restoreStatus(id:$id){state mangaProgress totalManga}}'
        variables = @{ id = $RestoreId }
    } | ConvertTo-Json -Compress
    $status = (Invoke-RestMethod -Uri "$RestoreOrigin/api/graphql" -Method Post -ContentType 'application/json' -Body $body -TimeoutSec 4).data.restoreStatus
    if ($status.state -ne 'RESTORING_MANGA' -or $status.mangaProgress -ge $status.totalManga) { throw 'The backend restore must still be running immediately before Quit.' }
    Write-Output ($status | ConvertTo-Json -Compress)
}
$pattern.Invoke()
Write-Output 'Invoked the Quit Yomikura item through the native menu.'
