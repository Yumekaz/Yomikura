param(
    [string] $Destination = (Join-Path $env:RUNNER_TEMP 'yomikura-clean-installer'),
    [switch] $TestRuntimeDownload,
    [switch] $TestJavaDownload
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows') {
    throw 'The patched-runtime installer is only for disposable Windows verification runners.'
}
$runtime = Join-Path $env:RUNNER_TEMP 'local-metadata-runtime'
$manifest = Get-Content -LiteralPath (Join-Path $runtime 'runtime.json') -Raw | ConvertFrom-Json
$jar = Join-Path $runtime 'Suwayomi-Server-v2.4.2373.jar'
if ($manifest.sha256 -cnotmatch '^[a-f0-9]{64}$' -or
    $manifest.upstream -cne '9f8cc818b5df6d0e7e10e0de415903635d2c04de') {
    throw 'The staged runtime provenance is invalid.'
}
if ((Get-FileHash -LiteralPath $jar).Hash -ne $manifest.sha256) {
    throw 'The staged JAR does not match the verified build.'
}
if ((Get-FileHash -LiteralPath 'patches/suwayomi/local-chapter-comicinfo.patch').Hash -ne $manifest.patchSha256 -or
    (Get-FileHash -LiteralPath 'patches/suwayomi/opds-subpath.patch').Hash -ne $manifest.opdsPatchSha256 -or
    (Get-FileHash -LiteralPath 'patches/suwayomi/local-covers-on-demand.patch').Hash -ne $manifest.coversPatchSha256 -or
    (Get-FileHash -LiteralPath 'patches/suwayomi/download-queue-order.patch').Hash -ne $manifest.queuePatchSha256 -or
    (Get-FileHash -LiteralPath 'patches/suwayomi/conditional-chapter-progress.patch').Hash -ne $manifest.progressPatchSha256 -or
    (Get-FileHash -LiteralPath 'patches/suwayomi/interrupted-download-pages.patch').Hash -ne $manifest.downloadRecoveryPatchSha256) {
    throw 'The staged build was created from different patch bytes.'
}
$sourcePath = 'src-tauri/src/lib.rs'
$officialDigest = 'dd05d523cc785b7acf90c9feac0bc84c53d5fb3af5ab2a33653646e2076e5217'
$source = Get-Content -LiteralPath $sourcePath -Raw
if ([regex]::Matches($source, $officialDigest).Count -ne 1) { throw 'The production runtime pin changed.' }
$stagedSource = $source.Replace($officialDigest, $manifest.sha256)
if ($TestRuntimeDownload) {
    $stockName = 'Suwayomi-Server-v2.4.2373.jar'
    $stagedName = 'Suwayomi-Server-v2.4.2373-yomikura-staged.jar'
    $officialUrl = 'https://github.com/Suwayomi/Suwayomi-Server/releases/download/v2.4.2373/' + $stockName
    if (!$source.Contains($officialUrl) -or !$source.Contains('"' + $stockName + '"')) {
        throw 'The production runtime file name or URL changed.'
    }
    $stagedSource = $stagedSource.Replace($officialUrl, 'https://localhost:9449/releases/' + $stagedName).Replace('"' + $stockName + '"', '"' + $stagedName + '"')
}
if ($TestJavaDownload) {
    $javaPin = [regex]::Match($source, '(?s)\("windows",\s*"x86_64"\)\s*=>\s*\(\s*"(?<url>https://[^"]+)"')
    if (!$javaPin.Success) { throw 'The production Windows Java URL changed.' }
    $stagedSource = $stagedSource.Replace($javaPin.Groups['url'].Value, 'https://localhost:9449/releases/java.zip')
}
Set-Content -LiteralPath $sourcePath -Value $stagedSource -NoNewline
# Build this installer with no release updater artifact or signing credentials.
$configPath = Join-Path $env:RUNNER_TEMP 'staged-suwayomi-tauri.json'
'{"bundle":{"createUpdaterArtifacts":false}}' | Set-Content -LiteralPath $configPath
pnpm tauri build --bundles nsis --config $configPath
$installers = @(Get-ChildItem -LiteralPath 'src-tauri/target/release/bundle/nsis' -File -Filter '*-setup.exe')
if ($installers.Count -ne 1) { throw 'Expected a single staged Windows installer.' }
New-Item -Path $Destination -ItemType Directory -Force | Out-Null
Copy-Item -LiteralPath $installers[0].FullName -Destination $Destination
