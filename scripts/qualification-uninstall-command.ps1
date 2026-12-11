# Resolve only the two receipt-compatible qualification command shapes.
function Resolve-QualificationUninstall([string]$Command, [string]$Root) {
  $worker = Join-Path $Root 'yomikura-uninstall.exe'
  if ($Command -ceq ('"' + $worker + '"')) {
    return @{ executable = $worker; prefix = ''; worker = $worker }
  }
  $match = [regex]::Match($Command, '^"([^"]+)" run-uninstaller "([^"]+)"$')
  if (!$match.Success -or $match.Groups[2].Value -cne $Root) {
    throw 'The registered command differs from the expected verified controller and root.'
  }
  $launcher = $match.Groups[1].Value
  $directory = Join-Path $env:LOCALAPPDATA 'app.yomikura/lifecycle'
  $file = Get-Item -LiteralPath $launcher -Force
  if ($file.DirectoryName -ne $directory -or $file.Name -cnotmatch '^uninstall-([0-9a-f]{64})\.exe$' -or
      ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'Unexpected controller location or filename.'
  }
  if ((Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant() -cne $Matches[1]) {
    throw 'Controller bytes differ from the registered identity.'
  }
  return @{ executable = $file.FullName; prefix = 'run-uninstaller "' + $Root + '" '; worker = $worker }
}
