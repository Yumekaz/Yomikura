$ErrorActionPreference = 'Stop'
if ($env:SOURCE_RUN -notmatch '^\d+$') { throw 'Expected a numeric Actions run ID.' }
$api = "repos/$env:GH_REPO/actions/runs/$env:SOURCE_RUN"
$run = gh api $api | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or $run.repository.full_name -cne $env:GH_REPO -or $run.head_repository.full_name -cne $env:GH_REPO -or
    $run.path -ne '.github/workflows/verify.yml' -or $run.event -ne 'workflow_dispatch' -or $run.head_sha -notmatch '^[a-f0-9]{40}$') {
    throw 'The installer must come from a Verify workflow in this repository.'
}
$jobs = gh api "$api/jobs?per_page=100" | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or -not ($jobs.jobs | Where-Object { $_.name -eq 'Desktop installer (Windows)' -and $_.conclusion -eq 'success' })) {
    throw 'The source run did not pass the Windows installer job.'
}
"commit=$($run.head_sha)" >> $env:GITHUB_OUTPUT
