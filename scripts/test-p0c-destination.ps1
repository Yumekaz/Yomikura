[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$MakeNsis,
  [Parameter(Mandatory)][string]$EvidenceDirectory
)
$ErrorActionPreference = 'Stop'
if (!$IsWindows -or (Test-Path -LiteralPath $EvidenceDirectory)) { throw 'Use a new disposable Windows fixture directory.' }
$fixture = (New-Item -ItemType Directory -Path $EvidenceDirectory).FullName
$repo = Split-Path -Parent $PSScriptRoot
$source = Get-Content -LiteralPath (Join-Path $repo 'src-tauri/installer/installer.nsi') -Raw
$parser = [regex]::Match($source, '(?ms)^Function YomiReadDestination\r?\n.*?^FunctionEnd').Value
if (!$parser) { throw 'Setup destination parser not found.' }
$probe = @'
Unicode true
RequestExecutionLevel user
SilentInstall silent
!include LogicLib.nsh
!include FileFunc.nsh
Var YomiExplicitDestination
InstallDir "$EXEDIR\synthetic-default"
OutFile "destination-probe.exe"
!macro YomiStopInInit MESSAGE
  SetErrorLevel 2
  Abort
!macroend
Function .onInit
  Call YomiReadDestination
FunctionEnd
Section
  FileOpen $0 "$EXEDIR\observed.txt" w
  FileWrite $0 "$YomiExplicitDestination|$INSTDIR"
  FileClose $0
SectionEnd
'@
Set-Content -LiteralPath (Join-Path $fixture 'probe.nsi') -Value ($probe + [char]10 + $parser) -Encoding utf8
$compiler = (Resolve-Path -LiteralPath $MakeNsis).Path
Push-Location $fixture
try {
  & $compiler '/V2' 'probe.nsi'
  if ($LASTEXITCODE) { throw 'Could not compile the destination fixture.' }
} finally { Pop-Location }
$ancestor = Join-Path $fixture 'ordinary file.txt'
[IO.File]::WriteAllText($ancestor, 'protected fixture')
$hash = (Get-FileHash -LiteralPath $ancestor -Algorithm SHA256).Hash
$explicit = Join-Path $ancestor 'Yomikura'
$observed = Join-Path $fixture 'observed.txt'
foreach ($option in '/S','/P','/P /UPDATE') {
  $process = Start-Process -FilePath (Join-Path $fixture 'destination-probe.exe') -ArgumentList "$option /D=$explicit" -Wait -PassThru -WindowStyle Hidden
  if ($process.ExitCode -ne 0 -or (Get-Content -LiteralPath $observed -Raw) -cne ("1|" + $explicit)) {
    throw "NSIS lost the exact invalid destination under $option."
  }
}
$process = Start-Process -FilePath (Join-Path $fixture 'destination-probe.exe') -ArgumentList '/S' -Wait -PassThru -WindowStyle Hidden
if ($process.ExitCode -ne 0 -or (Get-Content -LiteralPath $observed -Raw) -notlike '0|*synthetic-default') { throw 'Default selection changed.' }
if ((Get-FileHash -LiteralPath $ancestor -Algorithm SHA256).Hash -cne $hash) { throw 'The protected synthetic file changed.' }
'PASS: Raw /D= preserved across silent, passive, and update arguments; omitted /D= uses the probe default.'


# Reproduce the NSIS exit-code split with a worker that never touches the app,
# registry or any file outside the fixture. The direct worker is the form used
# by the native controller after staging a verified copy.
$workerSource = @'
Unicode true
RequestExecutionLevel user
SilentInstall silent
SilentUnInstall silent
OutFile "worker-seed.exe"
Section
  WriteUninstaller "$EXEDIR\worker-probe.exe"
SectionEnd
Section Uninstall
  SetErrorLevel 2
  Abort
SectionEnd
'@
Set-Content -LiteralPath (Join-Path $fixture 'worker.nsi') -Value $workerSource -Encoding utf8
Push-Location $fixture
try {
  & $compiler '/V2' 'worker.nsi'
  if ($LASTEXITCODE) { throw 'Could not compile the uninstall worker fixture.' }
} finally { Pop-Location }
$seed = Start-Process -FilePath (Join-Path $fixture 'worker-seed.exe') -ArgumentList '/S' -Wait -PassThru -WindowStyle Hidden
if ($seed.ExitCode) { throw 'Could not seed the uninstall fixture.' }
$worker = Join-Path $fixture 'worker-probe.exe'
$bootstrap = Start-Process -FilePath $worker -ArgumentList '/S' -Wait -PassThru -WindowStyle Hidden
$synchronous = Start-Process -FilePath $worker -ArgumentList "/S _?=$fixture" -Wait -PassThru -WindowStyle Hidden
if ($bootstrap.ExitCode -ne 0 -or $synchronous.ExitCode -ne 2) {
  throw 'The NSIS bootstrap and synchronous worker did not report the expected distinct exit codes.'
}
'PASS: Stock uninstall launch returned 0; the directly waited worker returned failure 2.'
