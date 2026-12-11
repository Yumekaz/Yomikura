param(
    [Parameter(Mandatory)]
    [ValidateSet('Inspect', 'Remove')]
    [string] $Mode
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

function Read-OrdinaryItem([string] $Path, [bool] $Directory) {
    try {
        $item = Get-Item -LiteralPath $Path -Force
    } catch [System.Management.Automation.ItemNotFoundException] {
        return
    }
    if ((($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) -or
        ($item.PSIsContainer -ne $Directory)) {
        throw 'The data path contains links or an unexpected file type.'
    }
    return $item
}

function Assert-OrdinaryParents([string] $Path) {
    $parent = [IO.Directory]::GetParent($Path)
    while ($null -ne $parent) {
        $null = Read-OrdinaryItem $parent.FullName $true
        $parent = $parent.Parent
    }
}

function Normalize-Directory([string] $Path) {
    if ($Path.StartsWith('\\?\UNC\', [StringComparison]::OrdinalIgnoreCase)) {
        $Path = '\\' + $Path.Substring(8)
    } elseif ($Path.StartsWith('\\?\', [StringComparison]::OrdinalIgnoreCase)) {
        $Path = $Path.Substring(4)
    }
    if ($Path -notmatch '^(?:[A-Za-z]:[\\/]|\\\\[^\\]+\\[^\\]+)') {
        throw 'An existing library registration could not be verified.'
    }
    return [IO.Path]::GetFullPath($Path).TrimEnd('\')
}


# Lexical names can refer to the same NTFS directory through SUBST, short
# names, or different drive letters. Compare normalized names from open handles.
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

public static class YomiPathIdentity
{
    [DllImport("kernel32.dll", EntryPoint = "CreateFileW", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern SafeFileHandle Open(string path, uint access, uint share, IntPtr security,
        uint creation, uint flags, IntPtr templateFile);

    [DllImport("kernel32.dll", EntryPoint = "GetFinalPathNameByHandleW", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern uint FinalPath(SafeFileHandle handle, StringBuilder path, uint capacity, uint flags);

    public static string Resolve(string path)
    {
        const uint openExisting = 3, shareAll = 7, backupSemantics = 0x02000000, openReparsePoint = 0x00200000;
        using (var handle = Open(path, 0, shareAll, IntPtr.Zero, openExisting, backupSemantics | openReparsePoint, IntPtr.Zero))
        {
            if (handle.IsInvalid)
                throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());

            var value = new StringBuilder(32768);
            uint result = FinalPath(handle, value, (uint)value.Capacity, 1);
            if (result == 0 || result >= value.Capacity)
                throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
            return value.ToString();
        }
    }
}
"@

function Get-DirectoryIdentity([string] $Path) {
    $current = $Path
    $suffix = ''
    while (!(Read-OrdinaryItem $current $true)) {
        $parent = [IO.Directory]::GetParent($current)
        if (!$parent) { throw 'A local data drive could not be verified.' }
        $suffix = '\' + [IO.Path]::GetFileName($current) + $suffix
        $current = $parent.FullName
    }
    return [YomiPathIdentity]::Resolve($current).TrimEnd('\') + $suffix
}

function Test-Inside([string] $Path, [string] $Root) {
    return $Path.Equals($Root, [StringComparison]::OrdinalIgnoreCase) -or
        $Path.StartsWith($Root + '\', [StringComparison]::OrdinalIgnoreCase)
}

function Assert-DisjointRegistrations([string] $Target, [string] $DefaultLibrary, [string[]] $Registrations) {
    foreach ($location in $Registrations) {
        if ($location.Equals($DefaultLibrary, [StringComparison]::OrdinalIgnoreCase) -and
            (Test-Inside $Target $DefaultLibrary)) {
            continue
        }
        if ((Test-Inside $Target $location) -or (Test-Inside $location $Target)) {
            throw 'The removal would overlap a registered library.'
        }
    }
}

function Get-CheckedTree([string] $Path, [bool] $Directory) {
    $root = Read-OrdinaryItem $Path $Directory
    if ($null -eq $root) { return }
    if ($Directory) {
        foreach ($entry in Get-ChildItem -LiteralPath $root.FullName -Force) {
            Get-CheckedTree $entry.FullName $entry.PSIsContainer
        }
    }
    return $root
}

function New-CleanupPlan([string] $localData, [string] $roamingData) {
    if (!$localData -or !$roamingData) { throw 'Windows did not resolve the user data folders.' }
    $config = Normalize-Directory (Join-Path $roamingData 'app.yomikura')
    $data = Normalize-Directory (Join-Path $localData 'app.yomikura')
    $library = Join-Path $data 'server-data'
    Assert-OrdinaryParents $config
    Assert-OrdinaryParents $data
    $null = Read-OrdinaryItem $config $true
    $null = Read-OrdinaryItem $data $true
    $null = Read-OrdinaryItem $library $true
    $libraryIdentity = Get-DirectoryIdentity $library

    $registrations = @()
    $record = Read-OrdinaryItem (Join-Path $config 'managed-storage-path.txt') $false
    if ($record) {
        if ($record.Length -gt 256KB) { throw 'The registered library list could not be verified.' }
        $registrations = @(Get-Content -LiteralPath $record.FullName -Encoding UTF8 |
            Where-Object { $_.Trim() } | ForEach-Object {
                $location = Normalize-Directory $_.Trim()
                Assert-OrdinaryParents $location
                Get-DirectoryIdentity $location
            })
    }

    foreach ($name in 'yomikura-settings.json', 'yomikura-settings.json.pending',
        'desktop-window-preferences.json', 'reader-export-directory.json', '.window-state.json') {
        $candidate = Read-OrdinaryItem (Join-Path $config $name) $false
        if ($candidate) {
            Assert-DisjointRegistrations ([YomiPathIdentity]::Resolve($candidate.FullName)) $libraryIdentity $registrations
            $candidate
        }
    }

    $profile = Read-OrdinaryItem (Join-Path $data 'EBWebView') $true
    if ($profile) {
        $profileState = Read-OrdinaryItem (Join-Path $profile.FullName 'Local State') $false
        if (!$profileState) { throw 'The local Yomikura WebView profile could not be verified.' }
        Assert-DisjointRegistrations (Get-DirectoryIdentity $profile.FullName) $libraryIdentity $registrations
        $profile
    }

    $databases = @(
        foreach ($name in 'database.mv.db', 'database.mv.db.mv.db') {
            Read-OrdinaryItem (Join-Path $library $name) $false
        }
    )
    if ($databases.Count -gt 0) {
        $marker = Read-OrdinaryItem (Join-Path $library '.yomikura-managed-storage') $false
        if (!$marker -or $marker.Length -gt 128 -or
            [IO.File]::ReadAllText($marker.FullName).Trim() -cne 'YOMIKURA_MANAGED_STORAGE_V1') {
            throw 'The default library database could not be verified.'
        }
        foreach ($database in $databases) {
            Assert-DisjointRegistrations ([YomiPathIdentity]::Resolve($database.FullName)) $libraryIdentity $registrations
            $database
        }
    }
}

function Restore-StagedTarget($Entry) {
    try {
        Assert-OrdinaryParents $Entry.Original
        if ((Read-OrdinaryItem $Entry.Path $Entry.Directory) -and
            !(Test-Path -LiteralPath $Entry.Original)) {
            Move-Item -LiteralPath $Entry.Path -Destination $Entry.Original
        }
    } catch {
        # A changed parent or destination leaves the staged path intact.
    }
}

try {
    $localData = [Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData)
    $roamingData = [Environment]::GetFolderPath([Environment+SpecialFolder]::ApplicationData)
    $plan = @(New-CleanupPlan $localData $roamingData)
    [long] $bytes = 0
    foreach ($target in $plan) {
        Assert-OrdinaryParents $target.FullName
        foreach ($entry in Get-CheckedTree $target.FullName $target.PSIsContainer) {
            if (!$entry.PSIsContainer) {
                if (($entry.Attributes -band [IO.FileAttributes]::ReadOnly) -ne 0) {
                    throw 'The planned cleanup contains read-only local data.'
                }
                $bytes += $entry.Length
            }
        }
    }
    if ($Mode -eq 'Inspect') {
        if ($plan.Count -eq 0) { exit 2 }
        [Console]::Write([math]::Ceiling($bytes / 1MB).ToString([Globalization.CultureInfo]::InvariantCulture))
        exit 0
    }

    # Stage each owned path beside itself so an open database or profile fails
    # before any staged data is deleted. Only the checked files and directory
    # entries are removed, with no recursive delete operation following links.
    $staged = [Collections.Generic.List[object]]::new()
    try {
        foreach ($target in $plan) {
            Assert-OrdinaryParents $target.FullName
            if (!(Read-OrdinaryItem $target.FullName $target.PSIsContainer)) {
                throw 'The local data changed during uninstall.'
            }
            $name = '.yomikura-uninstall-' + [guid]::NewGuid().ToString('N')
            Move-Item -LiteralPath $target.FullName -Destination (Join-Path $target.PSParentPath $name)
            $staged.Add([pscustomobject] @{
                Path = Join-Path ([IO.Path]::GetDirectoryName($target.FullName)) $name
                Original = $target.FullName
                Directory = $target.PSIsContainer
            })
        }
    } catch {
        for ($index = $staged.Count - 1; $index -ge 0; $index--) {
            Restore-StagedTarget $staged[$index]
        }
        throw
    }

    for ($index = 0; $index -lt $staged.Count; $index++) {
        $target = $staged[$index]
        $beganRemoval = $false
        try {
            Assert-OrdinaryParents $target.Path
            foreach ($entry in Get-CheckedTree $target.Path $target.Directory) {
                Assert-OrdinaryParents $entry.FullName
                $checked = Read-OrdinaryItem $entry.FullName $entry.PSIsContainer
                if (!$checked) { continue }
                if ($checked.PSIsContainer) {
                    [IO.Directory]::Delete($checked.FullName, $false)
                } else {
                    [IO.File]::Delete($checked.FullName)
                }
                $beganRemoval = $true
            }
        } catch {
            $remaining = $index + [int]$beganRemoval
            for (; $remaining -lt $staged.Count; $remaining++) {
                Restore-StagedTarget $staged[$remaining]
            }
            throw
        }
    }
    exit 0
} catch {
    [Console]::Error.WriteLine('Local data removal could not be verified. Review your Yomikura data folders.')
    exit 1
}
