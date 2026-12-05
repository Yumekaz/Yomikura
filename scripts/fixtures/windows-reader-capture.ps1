param(
    [Parameter(Mandatory)][int] $AppPid,
    [Parameter(Mandatory)][string] $Executable
)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows') {
    throw 'Capture the synthetic marker only on a disposable Windows runner.'
}
$app = Get-Process -Id $AppPid
if ($app.Path -ne $Executable -or $app.MainWindowHandle -eq [IntPtr]::Zero) {
    throw 'The installed fixture window was not identified.'
}
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class YomikuraCaptureFixture {
    [StructLayout(LayoutKind.Sequential)]
    public struct Point { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)]
    public struct Rect { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr window, out Rect rect);
    [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr window, ref Point point);
    [DllImport("user32.dll")] public static extern bool GetWindowDisplayAffinity(IntPtr window, out uint affinity);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
}
'@
$handle = $app.MainWindowHandle
$oldDpi = [YomikuraCaptureFixture]::SetThreadDpiAwarenessContext([IntPtr](-4))
try {
    $null = [YomikuraCaptureFixture]::SetForegroundWindow($handle)
    $deadline = [DateTime]::UtcNow.AddSeconds(5)
    while ([YomikuraCaptureFixture]::GetForegroundWindow() -ne $handle -and [DateTime]::UtcNow -lt $deadline) {
        Start-Sleep -Milliseconds 150
        $null = [YomikuraCaptureFixture]::SetForegroundWindow($handle)
    }
    if ([YomikuraCaptureFixture]::GetForegroundWindow() -ne $handle) {
        throw 'The capture probe requires the foreground fixture window.'
    }
    $frame = [YomikuraCaptureFixture+Rect]::new()
    $point = [YomikuraCaptureFixture+Point]::new()
    $affinity = [uint32]0
    if (![YomikuraCaptureFixture]::GetClientRect($handle, [ref]$frame)) { throw 'The fixture bounds could not be read.' }
    $mode = if ([YomikuraCaptureFixture]::GetWindowDisplayAffinity($handle, [ref]$affinity)) { $affinity } else { $null }
    $point.X = [int]($frame.Right / 2)
    $point.Y = [int]($frame.Bottom / 2)
    if (![YomikuraCaptureFixture]::ClientToScreen($handle, [ref]$point)) { throw 'No screen position for the synthetic marker.' }
    $pixels = New-Object Drawing.Bitmap 12,12
    try {
        $capture = [Drawing.Graphics]::FromImage($pixels)
        try { $capture.CopyFromScreen($point.X - 6, $point.Y - 6, 0, 0, $pixels.Size) }
        finally { $capture.Dispose() }
        $matches = 0
        foreach ($x in 0..11) {
            foreach ($y in 0..11) {
                $pixel = $pixels.GetPixel($x, $y)
                if ($pixel.R -eq 247 -and $pixel.G -eq 33 -and $pixel.B -eq 133) { $matches++ }
            }
        }
        @{ affinity = $mode; markerPixels = $matches; sampledPixels = 144 } | ConvertTo-Json -Compress
    } finally { $pixels.Dispose() }
} finally {
    if ($oldDpi -ne [IntPtr]::Zero) { $null = [YomikuraCaptureFixture]::SetThreadDpiAwarenessContext($oldDpi) }
}
