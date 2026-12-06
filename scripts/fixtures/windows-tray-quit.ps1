param(
    [Parameter(Mandatory)][int] $AppPid,
    [Parameter(Mandatory)][string] $Executable,
    [int] $BackendPid,
    [long] $HiddenWindowHandle,
    [switch] $HideOnly,
    [switch] $ShowOnly,
    [switch] $CheckMenuAndQuit,
    [switch] $LockedStartup,
    [ValidatePattern('^(Library|Updates( \([0-9]{1,2}\+?\))?|History|Discover|Extensions|Downloads|Search copied title)$')][string] $Destination,
    [ValidatePattern('^http://127\.0\.0\.1:\d+$')][string] $RestoreOrigin,
    [ValidatePattern('^\d+$')][string] $RestoreId
)

$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows') {
    throw 'Use the installed tray fixture only on a disposable Windows runner.'
}
if ($ShowOnly -and (!$HiddenWindowHandle -or $HideOnly -or $RestoreId)) { throw 'Showing requires the recorded hidden window.' }
if ($CheckMenuAndQuit -and (!$Destination -or $ShowOnly -or $HideOnly -or $RestoreId)) { throw 'Checking the menu before Quit requires one label.' }
if ($LockedStartup -and ((!$HideOnly -and !$ShowOnly) -or $Destination -or $RestoreId)) { throw 'A locked startup test can only hide and show the same window.' }
if ($Destination -and !$ShowOnly -and !$CheckMenuAndQuit) { throw 'A destination can only be chosen for the recorded hidden window.' }
$app = Get-Process -Id $AppPid
if ($app.Path -ne $Executable -or (!$HiddenWindowHandle -and $app.MainWindowHandle -eq [IntPtr]::Zero)) {
    throw 'The installed test window could not be identified.'
}

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class TrayFixture {
    private delegate bool WindowCallback(IntPtr hwnd, IntPtr parameter);
    [StructLayout(LayoutKind.Sequential)]
    public struct Rectangle { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)]
    private struct Point { public int X, Y; }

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
    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint message, UIntPtr wparam, IntPtr lparam, uint flags, uint timeout, out IntPtr result);
    [DllImport("user32.dll")]
    private static extern int GetMenuItemCount(IntPtr menu);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetMenuString(IntPtr menu, uint item, StringBuilder text, int capacity, uint flags);
    [DllImport("user32.dll")]
    private static extern bool GetMenuItemRect(IntPtr hwnd, IntPtr menu, uint item, out Rectangle rect);
    [DllImport("user32.dll")]
    private static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")]
    private static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")]
    private static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extraInfo);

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

    public static Rectangle FindItem(IntPtr popup, string label) {
        // MN_GETHMENU returns the real HMENU for this native popup.
        IntPtr menu;
        if (SendMessageTimeout(popup, 0x01E1, UIntPtr.Zero, IntPtr.Zero, 2, 2000, out menu) == IntPtr.Zero || menu == IntPtr.Zero)
            throw new InvalidOperationException("The native popup did not provide its menu handle.");
        int count = GetMenuItemCount(menu);
        var text = new StringBuilder(128);
        for (uint index = 0; index < count; index++) {
            text.Clear();
            GetMenuString(menu, index, text, text.Capacity, 0x400);
            if (text.ToString().Replace("&", "") != label) continue;
            Rectangle rect;
            if (GetMenuItemRect(IntPtr.Zero, menu, index, out rect)) return rect;
            throw new InvalidOperationException("The named tray menu item is not visible.");
        }
        throw new InvalidOperationException("The named tray menu item is not present.");
    }

    public static void Click(IntPtr popup, Rectangle rect) {
        var point = new Point { X = (rect.Left + rect.Right) / 2, Y = (rect.Top + rect.Bottom) / 2 };
        if (WindowFromPoint(point) != popup || !SetCursorPos(point.X, point.Y))
            throw new InvalidOperationException("The test popup no longer owns the selected item position.");
        mouse_event(0x0002, 0, 0, 0, UIntPtr.Zero);
        mouse_event(0x0004, 0, 0, 0, UIntPtr.Zero);
    }
}
'@

if (!$CheckMenuAndQuit) {
    if (!$LockedStartup -and $BackendPid -le 0) { throw 'Tray actions require the disposable library process.' }
    if ($HiddenWindowHandle) {
        if ([TrayFixture]::IsWindowVisible([IntPtr]$HiddenWindowHandle) -or $app.HasExited) { throw 'The original app window must remain hidden until Quit.' }
    } else {
        $main = $app.MainWindowHandle
        if (!$app.CloseMainWindow()) { throw 'Could not send Close to the test window.' }
        $deadline = [DateTime]::UtcNow.AddSeconds(8)
        while ([TrayFixture]::IsWindowVisible($main) -and [DateTime]::UtcNow -lt $deadline) {
            Start-Sleep -Milliseconds 100
        }
        if ([TrayFixture]::IsWindowVisible($main) -or $app.HasExited) { throw 'Close did not hide the running app.' }
    }
    if ($LockedStartup) { Write-Output 'Close hid the locked app.' }
    else {
        $null = Get-Process -Id $BackendPid
        Write-Output 'Close hid the app while its original managed server remained running.'
    }
    if ($HideOnly) {
        Write-Output ("Hidden window handle {0}" -f $main.ToInt64())
        return
    }
}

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

$label = if ($Destination) { $Destination } elseif ($ShowOnly) { 'Show Yomikura' } else { 'Quit Yomikura' }
$item = [TrayFixture]::FindItem($popup, $label)
if ($CheckMenuAndQuit) {
    Write-Output "Verified the $label item in the native menu."
    $label = 'Quit Yomikura'
    $item = [TrayFixture]::FindItem($popup, $label)
}
if ($RestoreId) {
    $body = @{
        query = 'query($id:String!){restoreStatus(id:$id){state mangaProgress totalManga}}'
        variables = @{ id = $RestoreId }
    } | ConvertTo-Json -Compress
    $status = (Invoke-RestMethod -Uri "$RestoreOrigin/api/graphql" -Method Post -ContentType 'application/json' -Body $body -TimeoutSec 4).data.restoreStatus
    if ($status.state -ne 'RESTORING_MANGA' -or $status.mangaProgress -ge $status.totalManga) { throw 'The backend restore must still be running immediately before Quit.' }
    Write-Output ($status | ConvertTo-Json -Compress)
}
[TrayFixture]::Click($popup, $item)
Write-Output "Clicked the $label item in the native menu."
if ($CheckMenuAndQuit -and !$app.WaitForExit(15000)) { throw 'Quit did not close the locked app.' }
if ($ShowOnly) {
    $deadline = [DateTime]::UtcNow.AddSeconds(8)
    while (![TrayFixture]::IsWindowVisible([IntPtr]$HiddenWindowHandle) -and [DateTime]::UtcNow -lt $deadline) {
        Start-Sleep -Milliseconds 100
    }
    if (![TrayFixture]::IsWindowVisible([IntPtr]$HiddenWindowHandle) -or $app.HasExited) { throw 'The native menu did not show the original app window.' }
}
