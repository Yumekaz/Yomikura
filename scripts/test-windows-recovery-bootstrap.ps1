[CmdletBinding()]
param(
    [Parameter(Mandatory)] [string] $Runner,
    [Parameter(Mandatory)] [ValidatePattern('^[a-fA-F0-9]{64}$')] [string] $ExpectedSha256
)

$ErrorActionPreference = 'Stop'
$account = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($account)
$session = (Get-Process -Id $PID).SessionId
if ([Environment]::MachineName -ine 'YOMIKURA-Q3' -or
    $account.Name -ine 'YOMIKURA-Q3\Q3Reader' -or $session -eq 0 -or
    $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Run only in the disposable standard Q3Reader desktop session.'
}

$fixture = 'C:\Users\Q3Reader\P1M3RecoveryQualification'
$local = [Environment]::GetFolderPath('LocalApplicationData')
$programs = [Environment]::GetFolderPath('Programs')
if ($local -ine 'C:\Users\Q3Reader\AppData\Local' -or
    $programs -ine 'C:\Users\Q3Reader\AppData\Roaming\Microsoft\Windows\Start Menu\Programs') {
    throw 'Unexpected Q3Reader known folders.'
}

$product = Join-Path $local 'app.yomikura'
$shortcut = Join-Path $programs 'Yomikura Recovery.lnk'
$external = 'T:\Q3\unrelated-volume-sentinel.txt'
$externalExpected = 'A2C5CC5A411BE3BC89CC1788538EBF1DDEBC41A42BC6F2DD2F5040F26EB2A414'
$runnerItem = Get-Item -LiteralPath $Runner
if ($runnerItem.PSIsContainer -or ($runnerItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'Use an ordinary qualification runner file.'
}

function Get-Sha256([string] $Path) {
    (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash
}

if ((Get-Sha256 $runnerItem.FullName) -ine $ExpectedSha256) {
    throw 'Qualification runner identity mismatch.'
}
if ((Get-Sha256 $external) -ine $externalExpected) {
    throw 'Synthetic unrelated-volume sentinel identity mismatch.'
}
foreach ($path in @($fixture, $product, $shortcut)) {
    if (Get-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue) {
        throw "The isolated fixture requires an unused path. Existing path: $path"
    }
}

function Invoke-ExactProcess([string] $Image, [string[]] $Arguments, [string] $Evidence, [int] $ExpectedExit) {
    $options = @{
        FilePath = $Image
        ArgumentList = $Arguments
        WorkingDirectory = $fixture
        PassThru = $true
        RedirectStandardOutput = (Join-Path $fixture "$Evidence-stdout.txt")
        RedirectStandardError = (Join-Path $fixture "$Evidence-stderr.txt")
    }
    $process = Start-Process @options
    $null = $process.Handle
    if (!$process.WaitForExit(30000)) {
        throw "No exact process exit observed for $Evidence."
    }
    if ($process.ExitCode -ne $ExpectedExit) {
        throw "$Evidence returned $($process.ExitCode), expected $ExpectedExit."
    }
    $process.ExitCode
}

function Open-ExplorerShortcut {
    # Use the actual Programs view to open the shortcut.
    $explorer = Join-Path ([Environment]::GetFolderPath('Windows')) 'explorer.exe'
    Start-Process -FilePath $explorer -ArgumentList ('"{0}"' -f $programs)
    $shell = New-Object -ComObject Shell.Application
    $deadline = [Diagnostics.Stopwatch]::StartNew()
    while ($deadline.Elapsed.TotalSeconds -lt 25) {
        foreach ($window in $shell.Windows()) {
            try {
                if ([string]$window.FullName -ine $explorer -or $window.HWND -eq 0 -or
                    [string]$window.Document.Folder.Self.Path -ine $programs) { continue }
                $folder = $window.Document.Folder
                $item = $folder.ParseName('Yomikura Recovery.lnk')
                if (!$item -or [string]$item.Path -ine $shortcut) { continue }
            } catch { continue }
            $item.InvokeVerb()
            return [int64]$window.HWND
        }
        Start-Sleep -Milliseconds 250
    }
    throw 'No interactive Explorer view for the published Programs shortcut was observed.'
}

New-Item -ItemType Directory -Path $fixture | Out-Null
$report = [ordered]@{
    Outcome = 'FAIL'
    Session = $session
    Account = $account.Name
    RunnerSha256 = $ExpectedSha256.ToUpperInvariant()
    ExplorerWindow = $null
    SeedExit = $null
    ForgedWorkerExit = $null
    Controller = $null
    Worker = $null
    Before = [ordered]@{ Unrelated = (Get-Sha256 $external) }
    After = [ordered]@{}
    Error = $null
}
$exitCode = 2
try {
    $seed = Join-Path $fixture 'seed'
    New-Item -ItemType Directory -Path $seed | Out-Null
    $seedRunner = Join-Path $seed 'yomikura-recovery.exe'
    [IO.File]::Copy($runnerItem.FullName, $seedRunner, $false)
    if ((Get-Sha256 $seedRunner) -ine $ExpectedSha256) { throw 'Staged source hash mismatch.' }

    $localSentinel = Join-Path $fixture 'protected-reader-sentinel.txt'
    New-Item -ItemType File -Path $localSentinel -Value 'Synthetic protected reader bytes' | Out-Null
    $report.Before['Protected'] = Get-Sha256 $localSentinel
    $report.SeedExit = Invoke-ExactProcess $seedRunner @('publish-recovery-fixture', $ExpectedSha256.ToLowerInvariant()) 'seed' 0
    $state = Join-Path $product 'lifecycle'
    $installed = Join-Path $state 'yomikura-recovery.exe'
    $catalog = Join-Path $state 'catalog.sqlite3'
    $installApp = Join-Path $fixture 'install\app.exe'
    $report.Before['Worker'] = Get-Sha256 $installed
    $report.Before['Shortcut'] = Get-Sha256 $shortcut
    $report.Before['Catalog'] = Get-Sha256 $catalog
    if ($report.Before.Worker -ine $ExpectedSha256) { throw 'Published worker hash mismatch.' }

    # Remove the exact copy this fixture created, then the empty seed
    # directory. The separately staged transfer input is retained.
    if ((Get-Sha256 $seedRunner) -ine $ExpectedSha256 -or @(Get-ChildItem -LiteralPath $seed -Force).Count -ne 1) {
        throw 'The seed workspace changed after publication.'
    }
    Remove-Item -LiteralPath $seedRunner
    [IO.Directory]::Delete($seed, $false)
    if ((Test-Path -LiteralPath $seed) -or (Test-Path -LiteralPath $installApp)) {
        throw 'The source-free or absent-app condition was not established.'
    }

    $report.ForgedWorkerExit = Invoke-ExactProcess $installed @('recover-bridge-worker-v1', '4', '4', '4') 'forged-worker' 2
    $controllerResult = Join-Path $fixture 'recovery-controller.json'
    $workerResult = Join-Path $fixture 'recovery-worker.json'
    $controllerError = Join-Path $fixture 'recovery-controller-error.txt'
    foreach ($path in @($controllerResult, $workerResult, $controllerError)) {
        if (Test-Path -LiteralPath $path) { throw 'The forged direct invocation produced unexpected evidence.' }
    }

    $report.ExplorerWindow = Open-ExplorerShortcut
    $deadline = [Diagnostics.Stopwatch]::StartNew()
    while (!(Test-Path -LiteralPath $controllerResult)) {
        if (Test-Path -LiteralPath $controllerError) { throw (Get-Content -Raw -LiteralPath $controllerError) }
        if ($deadline.Elapsed.TotalSeconds -ge 55) { throw 'No final recovery controller result was observed.' }
        Start-Sleep -Milliseconds 150
    }
    $report.Controller = Get-Content -LiteralPath $controllerResult -Raw | ConvertFrom-Json
    $report.Worker = Get-Content -LiteralPath $workerResult -Raw | ConvertFrom-Json
    $started = Get-Content -LiteralPath (Join-Path $fixture 'recovery-started.json') -Raw | ConvertFrom-Json
    foreach ($field in @('operation', 'session', 'controllerPid', 'controllerCreation', 'workerPid', 'workerCreation')) {
        if ($started.$field -ne $report.Controller.$field) { throw "Controller start/completion mismatch: $field" }
    }
    if ($report.Controller.workerExit -ne 0 -or !$report.Worker.bound -or
        $report.Controller.workerPid -eq $report.Controller.controllerPid -or
        $report.Controller.operation -ne $report.Worker.operation -or
        $report.Controller.workerPid -ne $report.Worker.workerPid -or
        $report.Controller.workerCreation -ne $report.Worker.workerCreation -or
        $report.Controller.session -ne $session -or $report.Worker.session -ne $session -or
        (Test-Path -LiteralPath $seed) -or (Test-Path -LiteralPath $installApp)) {
        throw 'The exact worker completion or source-free postcondition failed.'
    }
    $report.Outcome = 'PASS'
    $exitCode = 0
} catch {
    $report.Error = $_.Exception.Message
} finally {
    try {
        $observed = [ordered]@{ Unrelated = $external; Protected = $localSentinel; Worker = $installed; Shortcut = $shortcut; Catalog = $catalog }
        foreach ($key in $report.Before.Keys) {
            $report.After[$key] = Get-Sha256 $observed[$key]
            if ($report.Before[$key] -ine $report.After[$key]) {
                $report.Outcome = 'FAIL'
                $report.Error = "Hash changed for $key. $($report.Error)"
                $exitCode = 2
            }
        }
    } catch {
        $report.Outcome = 'FAIL'
        $report.Error = "Postcondition capture failed. $($_.Exception.Message) $($report.Error)"
        $exitCode = 2
    }
    $report | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $fixture 'recovery-qualification.json') -Encoding UTF8
}
exit $exitCode
