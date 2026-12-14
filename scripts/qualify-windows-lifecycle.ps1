# Only Plan may run on a workstation. The other lanes require a clean hosted runner.
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$InstallerPath,
  [Parameter(Mandatory)][ValidatePattern('^[a-fA-F0-9]{64}$')][string]$ExpectedSha256,
  [Parameter(Mandatory)][ValidatePattern('^[a-fA-F0-9]{40}$')][string]$SourceRevision,
  [Parameter(Mandatory)][string]$EvidenceDirectory,
  [ValidateSet('Plan','Default','Passive','Update','Volumes','Recovery')][string]$Scenario = 'Plan'
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'qualification-uninstall-command.ps1')
$ProgressPreference = 'SilentlyContinue'

$baselineRevision = 'e25e5f110b6bd1d4f89471a3f3ce06bf8c5e8846'
$baselineHash = 'e755ad6660abb5165b9d7e34eeef002eb20880c9cfc2c3ceeb4f047c2cc031b8'
$ExpectedSha256 = $ExpectedSha256.ToLowerInvariant()
$SourceRevision = $SourceRevision.ToLowerInvariant()

function Assert-FixtureRunner {
  if (!$IsWindows -or $env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_OS -cne 'Windows' -or
      $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:GITHUB_EVENT_NAME -cne 'workflow_dispatch' -or
      $env:GITHUB_WORKFLOW -cne 'Windows lifecycle qualification' -or !$env:RUNNER_TEMP) {
    throw 'Installed scenarios require the manually dispatched GitHub-hosted Windows qualification job.'
  }
}

if ($Scenario -ne 'Plan') { Assert-FixtureRunner }
if (Test-Path -LiteralPath $EvidenceDirectory) { throw 'Pass a new evidence directory for each invocation.' }
$evidence = (New-Item -ItemType Directory -Path $EvidenceDirectory).FullName
$report = [ordered]@{
  schema = 1; scenario = $Scenario; source = $SourceRevision
  expectedSha256 = $ExpectedSha256; installerSha256 = $null
  baselineMatch = $false; result = 'NOT RUN'; reason = $null
  cases = [Collections.Generic.List[object]]::new()
  processes = [Collections.Generic.List[object]]::new()
  protectedFiles = [Collections.Generic.List[object]]::new()
}
$lanes = @{
  Default = @('fresh-default','registered-uninstall','same-folder-reinstall','shortcut-and-registry','protected-files')
  Passive = @('passive-install','passive-registered-uninstall','shortcut-and-registry','protected-files')
  Update = @('silent-install','update-mode-same-bytes','registered-uninstall','shortcut-and-registry','protected-files')
  Recovery = @('fresh-default','blocked-final-removal','resume-pending-removal','shortcut-and-registry','protected-files','same-folder-reinstall')
  Volumes = @('low-space-refusal','invalid-destination','busy-uninstall-refusal','custom-install','offline-library-during-removal','protected-files','same-folder-reinstall')
}
$states = [ordered]@{}
if ($Scenario -eq 'Plan') {
  foreach ($lane in $lanes.Keys | Sort-Object) {
    foreach ($case in $lanes[$lane]) { $states["$lane/$case"] = 'NOT RUN' }
  }
} else {
  foreach ($case in $lanes[$Scenario]) { $states[$case] = 'NOT RUN' }
}
$activeCase = $null
$images = [Collections.Generic.List[string]]::new()
$fixtures = [ordered]@{}
$registryPath = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Yomikura'

function Write-Report {
  $report.cases.Clear()
  foreach ($entry in $states.GetEnumerator()) {
    $report.cases.Add([ordered]@{ id = $entry.Key; status = $entry.Value })
  }
  $report | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $evidence 'report.json') -Encoding utf8
}

function Begin-Case([string]$Id) { $script:activeCase = $Id }
function Pass-Case([string]$Id) { $states[$Id] = 'PASS'; $script:activeCase = $null; Write-Report }
function Get-Digest([string]$Path) { (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant() }
function Get-Record {
  try { Get-ItemProperty -LiteralPath $registryPath }
  catch [System.Management.Automation.ItemNotFoundException] { return $null }
}

function Assert-PlainDirectory([string]$Path) {
  $item = Get-Item -LiteralPath $Path -Force
  while ($null -ne $item) {
    if ($item -isnot [IO.DirectoryInfo] -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
      throw 'Fixture root or its parent is redirected.'
    }
    $item = $item.Parent
  }
}
function New-Fixture([string]$Id,[string]$Directory) {
  if ($fixtures.Contains($Id)) { throw 'Duplicate fixture label.' }
  New-Item -ItemType Directory -Force -Path $Directory | Out-Null
  Assert-PlainDirectory $Directory
  $leaf = Join-Path $Directory 'p0q2-protected.txt'
  if (Test-Path -LiteralPath $leaf) { throw 'Refusing to replace an existing fixture.' }
  [IO.File]::WriteAllText($leaf, "Yomikura qualification fixture $Id")
  $fixtures[$Id] = @{ path = $leaf; hash = (Get-Digest $leaf) }
}
function Record-FixtureHashes {
  $report.protectedFiles.Clear()
  foreach ($entry in $fixtures.GetEnumerator()) {
    $after = if (Test-Path -LiteralPath $entry.Value.path -PathType Leaf) {
      $file = Get-Item -LiteralPath $entry.Value.path -Force
      Assert-PlainDirectory $file.DirectoryName
      if (!($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) { Get-Digest $file.FullName }
    }
    $report.protectedFiles.Add([ordered]@{
      id = $entry.Key; before = $entry.Value.hash; after = $after
      status = if ($entry.Value.hash -eq $after) { 'PASS' } else { 'FAIL' }
    })
  }
}
function Assert-Protected {
  Record-FixtureHashes
  if ($report.protectedFiles | Where-Object status -eq 'FAIL') { throw 'Protected fixture bytes changed or disappeared.' }
}

function Invoke-Package([string]$Name, [string]$File, [string]$Flags, [bool]$ExpectSuccess) {
  $watch = [Diagnostics.Stopwatch]::StartNew()
  # Start-Process -Wait also waits for the self-copy used by the NSIS uninstaller.
  $process = Start-Process -FilePath $File -ArgumentList $Flags -Wait -PassThru
  $report.processes.Add([ordered]@{
    phase = $Name; exitCode = $process.ExitCode; milliseconds = $watch.ElapsedMilliseconds
  })
  Write-Report
  if (($process.ExitCode -eq 0) -ne $ExpectSuccess) {
    throw "$Name returned unexpected exit code $($process.ExitCode)."
  }
}

function Assert-Installed([string]$Root) {
  Assert-PlainDirectory $Root
  $app = Join-Path $Root 'app.exe'
  $remove = Join-Path $Root 'yomikura-uninstall.exe'
  $record = Get-Record
  if (!$record -or $record.DisplayName -cne 'Yomikura' -or !$record.DisplayVersion -or
      $record.InstallLocation -ne ('"' + $Root + '"') -or
      $record.DisplayIcon -ne ('"' + $app + '"') -or
      !$record.UninstallString) {
    throw 'Installer reported success without the expected HKCU registration.'
  }
  foreach ($file in @($app,$remove)) {
    $item = Get-Item -LiteralPath $file -Force
    if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Length -eq 0) {
      throw 'The installed package file is absent or redirected.'
    }
  }
  $command = Resolve-QualificationUninstall $record.UninstallString $Root
  return @{ executable = $command.executable; prefix = $command.prefix; appPath = $app; removePath = $remove; appSha256 = (Get-Digest $app); uninstallerSha256 = (Get-Digest $remove) }
}

function Assert-Shortcuts([string]$AppPath) {
  $shell = New-Object -ComObject WScript.Shell
  $links = @(
    (Join-Path $desktop 'Yomikura.lnk'),
    (Join-Path $programs 'Yomikura.lnk'),
    (Join-Path $programs 'Yomikura Updates.lnk'),
    (Join-Path $programs 'Yomikura Downloads.lnk')
  )
  foreach ($link in $links) {
    if (!(Test-Path -LiteralPath $link -PathType Leaf) -or $shell.CreateShortcut($link).TargetPath -ne $AppPath) {
      throw 'Setup reported success without the expected Windows shortcut target.'
    }
  }
}
function Assert-Uninstalled([string]$Root) {
  $record = Get-Record
  foreach ($key in @('UninstallString','DisplayName','DisplayIcon','InstallLocation')) {
    if ($record -and $record.PSObject.Properties[$key]) { throw "Uninstall reported success while Registry field $key remained." }
  }
  foreach ($leaf in @('app.exe','yomikura-uninstall.exe')) {
    if (Test-Path -LiteralPath (Join-Path $Root $leaf)) { throw 'Uninstall reported success while an installed executable remained.' }
  }
}

function Remove-ThroughRegistration([string]$Root,[string]$Flags) {
  $installed = Assert-Installed $Root
  # The record must match a generated local uninstaller exactly. Never execute a Registry command string.
  $report.uninstallerSha256 = $installed.uninstallerSha256
  Invoke-Package 'registered-uninstall-command' $installed.executable ($installed.prefix + $Flags) $true
  Assert-Uninstalled $Root
}
function Get-FixtureDisk([string]$ImagePath) {
  $disks = @(Get-DiskImage -ImagePath $ImagePath | Get-Disk)
  if ($disks.Count -ne 1 -or $disks[0].IsBoot -or $disks[0].IsSystem -or
      [string]$disks[0].BusType -notin @('File Backed Virtual','Virtual')) {
    throw 'The fixture image did not resolve to exactly one non-system virtual disk.'
  }
  $disks[0]
}
function New-FixtureDisk([string]$Label) {
  Assert-PlainDirectory $scratch
  $image = Join-Path $scratch "$Label.vhdx"
  if (Test-Path -LiteralPath $image) { throw 'Refusing to reinitialize a pre-existing image.' }
  if ($image -match '[^\x20-\x7E]|"') { throw 'DiskPart fixture paths must be printable ASCII without quotes.' }
  $create = Join-Path $scratch "$Label-diskpart.txt"
  "create vdisk file=""$image"" maximum=192 type=expandable" | Set-Content -LiteralPath $create -Encoding ascii
  & diskpart.exe /s $create | Set-Content -LiteralPath (Join-Path $evidence "$Label-diskpart.log")
  if ($LASTEXITCODE -or !(Test-Path -LiteralPath $image -PathType Leaf)) { throw 'DiskPart could not create the isolated image.' }
  $before = @(Get-Disk | Select-Object -ExpandProperty Number)
  Mount-DiskImage -ImagePath $image -StorageType VHDX | Out-Null
  $images.Add($image)
  $disk = Get-FixtureDisk $image
  if ($disk.Number -in $before -or [string]$disk.PartitionStyle -ne 'RAW') { throw 'Refusing to format a pre-existing disk.' }
  Initialize-Disk -Number $disk.Number -PartitionStyle GPT | Out-Null
  $partition = New-Partition -DiskNumber $disk.Number -UseMaximumSize -AssignDriveLetter
  $volume = Format-Volume -Partition $partition -FileSystem NTFS -NewFileSystemLabel $Label -Confirm:$false
  if (!$volume.DriveLetter -or $volume.FileSystem -ne 'NTFS') { throw 'The fixture volume is not available as NTFS.' }
  @{ image = $image; root = ('{0}:\' -f $volume.DriveLetter); label = $Label }
}
function Fill-FixtureVolume([string]$Root) {
  $file = Join-Path $Root 'space-fixture.bin'
  $volume = Get-Volume -DriveLetter $Root[0]
  if ($volume.SizeRemaining -gt 192MB) { throw 'Refusing to fill a volume larger than the disposable image.' }
  $stream = [IO.File]::Open($file, 'CreateNew', 'Write', 'None')
  try {
    $bytes = [byte[]]::new(1MB)
    $random = [Random]::new(12345); $random.NextBytes($bytes)
    $count = [int][Math]::Floor(($volume.SizeRemaining - 4MB) / 1MB)
    for ($i = 0; $i -lt $count; $i++) { $stream.Write($bytes, 0, $bytes.Length) }
    $stream.Flush($true)
  } finally { $stream.Dispose() }
  $space = (Get-Volume -DriveLetter $Root[0]).SizeRemaining
  if ($space -gt 8MB) { throw 'Could not establish the low-space fixture.' }
  $report.lowSpaceFreeBytes = $space
  return $file
}

try {
  $inputFile = Get-Item -LiteralPath $InstallerPath -Force
  $installer = $inputFile.FullName
  Assert-PlainDirectory $inputFile.DirectoryName
  if ($inputFile.PSIsContainer -or ($inputFile.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'Installer input is redirected.'
  }
  $report.installerSha256 = Get-Digest $installer
  if ($report.installerSha256 -cne $ExpectedSha256) { throw 'Installer SHA-256 did not match the requested candidate.' }
  if ($report.installerSha256 -ceq $baselineHash -and $SourceRevision -cne $baselineRevision) {
    throw 'The baseline byte hash was paired with the wrong source revision.'
  }
  $report.baselineMatch = $report.installerSha256 -ceq $baselineHash
  if ($Scenario -eq 'Plan') {
    $report.result = 'NOT RUN'
    $report.reason = 'Read-only package identity check. Installed tests were not requested.'
    return
  }

  $local = [Environment]::GetFolderPath('LocalApplicationData')
  $roaming = [Environment]::GetFolderPath('ApplicationData')
  $desktop = [Environment]::GetFolderPath('DesktopDirectory')
  $programs = [Environment]::GetFolderPath('Programs')
  $default = Join-Path $local 'Yomikura'
  $data = Join-Path $local 'app.yomikura'
  $config = Join-Path $roaming 'app.yomikura'
  foreach ($base in @($local,$roaming,$desktop,$programs,$env:RUNNER_TEMP)) { Assert-PlainDirectory $base }
  if ((Get-Record) -or (Test-Path -LiteralPath $default) -or (Test-Path -LiteralPath $data) -or
      (Test-Path -LiteralPath $config) -or (Test-Path -LiteralPath (Join-Path $desktop 'Yomikura.lnk')) -or
      (Test-Path -LiteralPath (Join-Path $programs 'Yomikura.lnk'))) {
    throw 'The runner profile is already in use by Yomikura. No setup was started.'
  }
  $scratch = (New-Item -ItemType Directory -Path (Join-Path $env:RUNNER_TEMP ('p0q2-' + [guid]::NewGuid().ToString('N')))).FullName
  $root = $default
  if ($Scenario -eq 'Volumes') {
    try {
      $installDisk = New-FixtureDisk 'q2app'
      $libraryDisk = New-FixtureDisk 'q2library'
    } catch {
      $states['custom-install'] = 'BLOCKED'
      $states['offline-library-during-removal'] = 'BLOCKED'
      $states['low-space-refusal'] = 'BLOCKED'
      $report.result = 'BLOCKED'
      $report.reason = "Disposable NTFS images unavailable: $($_.Exception.Message)"
      return
    }
    $root = Join-Path $installDisk.root 'Yomikura Fixture'
    $external = Join-Path $libraryDisk.root 'synthetic-library'
    New-Fixture 'offline-library' $external
    Begin-Case 'low-space-refusal'
    $filler = Fill-FixtureVolume $installDisk.root
    Invoke-Package 'low-space-setup' $installer "/S /D=$root" $false
    if ((Get-Record) -or (Test-Path -LiteralPath (Join-Path $root 'app.exe'))) {
      throw 'Rejected low-space setup changed installed state.'
    }
    Remove-Item -LiteralPath $filler
    Assert-Protected
    Pass-Case 'low-space-refusal'

    Begin-Case 'invalid-destination'
    $invalid = Join-Path $scratch 'existing-file.txt'
    [IO.File]::WriteAllText($invalid, 'protected destination ancestor')
    $invalidHash = Get-Digest $invalid
    foreach ($entry in @(@{ id = 'silent'; flags = '/S' }, @{ id = 'passive'; flags = '/P' }, @{ id = 'update'; flags = '/P /UPDATE' })) {
      Invoke-Package ('invalid-destination-' + $entry.id) $installer "$($entry.flags) /D=$invalid\Yomikura" $false
      if ((Get-Record) -or (Test-Path -LiteralPath (Join-Path $default 'app.exe')) -or
          (Test-Path -LiteralPath (Join-Path $default 'yomikura-uninstall.exe')) -or
          (Get-Digest $invalid) -ne $invalidHash) {
        throw 'Invalid destination rejection altered the fixture or installed into the default directory.'
      }
    }
    $fixtures['invalid-destination-ancestor'] = @{ path = $invalid; hash = $invalidHash }
    Pass-Case 'invalid-destination'
  }

  New-Fixture 'default-library' (Join-Path $data 'server-data')
  New-Fixture 'webview-profile-sentinel' (Join-Path $data 'EBWebView')
  New-Fixture 'native-config' $config
  if ($Scenario -eq 'Volumes') {
    [IO.File]::WriteAllText((Join-Path $config 'managed-storage-path.txt'), $external)
  }
  New-Fixture 'unrelated-directory' (Join-Path $scratch 'unrelated')
  $foreignShortcut = Join-Path $programs 'P0-Q2 unrelated fixture.lnk'
  if (Test-Path -LiteralPath $foreignShortcut) { throw 'Refusing to overwrite an unrelated shortcut.' }
  $shell = New-Object -ComObject WScript.Shell
  $lnk = $shell.CreateShortcut($foreignShortcut)
  $lnk.TargetPath = Join-Path $env:SystemRoot 'System32\notepad.exe'
  $lnk.Save()
  $fixtures['unrelated-shortcut'] = @{ path = $foreignShortcut; hash = (Get-Digest $foreignShortcut) }
  $setupFlags = if ($Scenario -eq 'Passive') { '/P' } else { '/S' }
  if ($Scenario -eq 'Volumes') { $setupFlags += " /D=$root" }
  $freshCase = switch ($Scenario) {
    'Default' { 'fresh-default' }
    'Recovery' { 'fresh-default' }
    'Passive' { 'passive-install' }
    'Update' { 'silent-install' }
    'Volumes' { 'custom-install' }
  }
  Begin-Case $freshCase
  Invoke-Package 'first-install' $installer $setupFlags $true
  $installed = Assert-Installed $root
  $firstAppHash = $installed.appSha256
  $report.installedAppSha256 = $firstAppHash
  Pass-Case $freshCase
  if ($Scenario -ne 'Volumes') { Begin-Case 'shortcut-and-registry'; Assert-Shortcuts $installed.appPath; Pass-Case 'shortcut-and-registry' }
  New-Fixture 'unrelated-install-file' $root
  New-Fixture 'portable-library' (Join-Path $root 'YomikuraPortable')

  if ($Scenario -eq 'Update') {
    Begin-Case 'update-mode-same-bytes'
    Invoke-Package 'update-mode-same-bytes' $installer '/P /UPDATE' $true
    $update = Assert-Installed $root
    if ($update.appSha256 -ne $firstAppHash) { throw 'Same-byte update changed the executable digest.' }
    Assert-Protected
    Pass-Case 'update-mode-same-bytes'
  }
  if ($Scenario -eq 'Volumes') {
    Begin-Case 'busy-uninstall-refusal'
    $held = [IO.File]::Open($installed.appPath, 'Open', 'Read', 'Read')
    try {
      Invoke-Package 'uninstall-with-locked-executable' $installed.executable ($installed.prefix + '/S') $false
      $afterAttempt = Assert-Installed $root
      if ($afterAttempt.appSha256 -ne $firstAppHash -or $afterAttempt.uninstallerSha256 -ne $installed.uninstallerSha256) {
        throw 'Locked app removal changed package files.'
      }
    } finally { $held.Dispose() }
    Pass-Case 'busy-uninstall-refusal'

    Begin-Case 'offline-library-during-removal'
    Dismount-DiskImage -ImagePath $libraryDisk.image
    if ((Get-DiskImage -ImagePath $libraryDisk.image).Attached) { throw 'Synthetic library image is still attached.' }
    try { Remove-ThroughRegistration $root '/S' }
    finally {
      Mount-DiskImage -ImagePath $libraryDisk.image -StorageType VHDX | Out-Null
      $remountedDisk = Get-FixtureDisk $libraryDisk.image
      $reattached = @(Get-Partition -DiskNumber $remountedDisk.Number | Where-Object DriveLetter)
      if ($reattached.Count -ne 1) { throw 'Synthetic library drive did not reattach.' }
      $fixtures['offline-library'].path = '{0}:\synthetic-library\p0q2-protected.txt' -f $reattached[0].DriveLetter
    }
    Assert-Protected
    Pass-Case 'offline-library-during-removal'
  } elseif ($Scenario -eq 'Recovery') {
    Begin-Case 'blocked-final-removal'
    # The exact uninstaller remains readable/executable while this open handle
    # denies DELETE. Its normal self-copy can execute without removing the
    # original at finalization. No production fault hook is needed.
    $registered = Assert-Installed $root
    $report.uninstallerSha256 = $registered.uninstallerSha256
    $held = [IO.File]::Open($registered.removePath, 'Open', 'Read', 'Read')
    try {
      Invoke-Package 'uninstall-with-locked-uninstaller' $registered.executable ($registered.prefix + '/S') $false
      if ((Test-Path -LiteralPath $registered.appPath) -or (Get-Record).UninstallString -or
          (Get-Digest $registered.removePath) -ne $registered.uninstallerSha256) {
        throw 'The expected partial removal state was not observed.'
      }
      Assert-Protected
    } finally { $held.Dispose() }
    Pass-Case 'blocked-final-removal'
    Begin-Case 'resume-pending-removal'
    # The original path was verified before removal, then checked by hash while
    # it was locked. The Registry entry intentionally no longer exists.
    if ((Get-Digest $registered.removePath) -ne $registered.uninstallerSha256) { throw 'Retained uninstaller bytes changed.' }
    Invoke-Package 'resume-retained-uninstaller' $registered.executable ($registered.prefix + '/S') $true
    Assert-Uninstalled $root
    Pass-Case 'resume-pending-removal'
  } else {
    $uninstallCase = if ($Scenario -eq 'Passive') { 'passive-registered-uninstall' } else { 'registered-uninstall' }
    Begin-Case $uninstallCase
    Remove-ThroughRegistration $root $setupFlags
    Pass-Case $uninstallCase
  }

  if ($Scenario -in @('Default','Volumes','Recovery')) {
    Begin-Case 'same-folder-reinstall'
    Invoke-Package 'reinstall' $installer $setupFlags $true
    $again = Assert-Installed $root
    if ($again.appSha256 -ne $firstAppHash) { throw 'Reinstallation changed the application digest.' }
    Assert-Protected
    Pass-Case 'same-folder-reinstall'
  }
  Begin-Case 'protected-files'
  Assert-Protected
  Pass-Case 'protected-files'
  $report.result = 'PASS'
} catch {
  if ($activeCase) { $states[$activeCase] = 'FAIL' }
  $report.result = 'FAIL'
  $report.reason = $_.Exception.Message
  try { Record-FixtureHashes } catch { Write-Warning 'Could not read all protected hashes after failure.' }
  throw
} finally {
  # Only images created and attached by this lane are considered for dismount.
  try {
    foreach ($image in $images) {
      if ((Get-DiskImage -ImagePath $image).Attached) { Dismount-DiskImage -ImagePath $image }
    }
  } catch {
    $report.result = 'FAIL'
    $report.reason = "Could not detach the owned test image: $($_.Exception.Message)"
    throw
  } finally {
    # Hash before dismount via Assert-Protected. A failure path leaves its last
    # observation intact. Detached protected volumes are not treated as deletions.
    Write-Report
  }
}
