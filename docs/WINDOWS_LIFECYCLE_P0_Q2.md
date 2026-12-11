# P0-Q2 Windows lifecycle qualification infrastructure

**NO-GO for P1.** The workflow and harnesses are ready for an authorized disposable Windows run. Q2 did not start the installer, execute an uninstall, change host virtualization settings, or dispatch GitHub Actions. The production payload and Ink & Ember interface have no Q2 changes.

## Candidate and isolation

| Item | Evidence |
|---|---|
| Baseline source | e25e5f110b6bd1d4f89471a3f3ce06bf8c5e8846 |
| Existing local x64 installer SHA-256 | e755ad6660abb5165b9d7e34eeef002eb20880c9cfc2c3ceeb4f047c2cc031b8 |
| Local package resolution | Exact hash and source pairing passed in Plan mode. A wrong hash and a wrong source for the baseline both failed. |
| GitHub Actions | Verify and Released Windows reliability workflows exist. GitHub-hosted Windows jobs use disposable VMs. The new manual workflow is local, with read-only repository permissions. |
| Windows Sandbox and Hyper-V | No usable Sandbox binary or Hyper-V interface was exposed. Feature-state queries required elevation. Feature state remains unverified. |
| VMware and VirtualBox | No executable or service was found in the inspected installed locations. |
| WSL and local profiles | No usable WSL guest or pre-existing disposable Windows profile was available. A Windows user profile would not isolate kernel, disk, or machine policy. |
| VHD images | DiskPart and Storage cmdlets are available. The new harness creates images only inside a disposable hosted job. No image was created or attached on the workstation. |

[GitHub-hosted Windows runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners) · [Windows Sandbox configuration](https://learn.microsoft.com/en-us/windows/security/application-security/application-isolation/windows-sandbox/windows-sandbox-configure-using-wsb-file) · [Mount-DiskImage](https://learn.microsoft.com/en-us/powershell/module/storage/mount-diskimage)

## Reusable lanes

| Lane | Assertions and outputs |
|---|---|
| Default, Passive, Update | Execute the pinned candidate, validate HKCU registration and shortcut targets, run the registered local uninstaller, and compare SHA-256 for unrelated files, default and portable library sentinels, and profile data sentinels. Update mode uses the same bytes and does not claim a version transition. |
| Volumes | Create two disposable NTFS images. Verify low-space rejection and then successful installation after releasing the filler on the same image. Reject an invalid destination and a locked executable. Detach the separate synthetic library while executing registered uninstall, then reattach and compare its protected hash. |
| Recovery | Hold the receipt-matching uninstaller open for reading to block deletion while allowing its NSIS self-copy to run. Require a nonzero first result, the app and visible registration removed, and the original uninstaller unchanged. Release the handle and require the exact retained uninstaller to finish recovery before reinstalling. This is a deterministic blocked-finalization case. |
| Legacy and Reader | Fetch the public v1.0.25 package and check its published digest. Keep the legacy uninstaller locked during the candidate upgrade. Compare protected files and verify the new registration. After registered removal and reinstall, reopen the synthetic Suwayomi library and check WebView2 page hashes, progress, bookmark, profile and note draft. |
| Managed smoke | Reuse the pinned private Java and Suwayomi smoke fixture. The pinned mode also fails if uninstall reports success while its registration or executable remains. |
| Native | Run the candidate revision's existing disposable native interruption fixtures. This is source-level process termination and recovery evidence. |
| Signed update | Use the existing Verify staging rehearsal with the new staging_expected_sha256 input. It uses a loopback HTTPS feed and an already signed test artifact. The updater signature and exact Setup digest are distinct checks. |

The Windows runner guard checks the hosted runner environment and manual workflow identity. The installed package lanes refuse a pre-existing app registration, existing app data, and redirected fixture roots. The test invokes only the verified generated uninstaller path from the test registration, never a Registry command string. DiskPart creates the new image. Formatting is scoped to the partition of the newly attached image identified by its file, with boot, system and pre-existing disks excluded.

The new workflow uses separate Windows jobs and provides candidate source, installer digest, measured process exit codes and durations, before/after hash records, and scoped logs. The read-only journal collector keeps known operation names and status flags and omits paths, receipt proofs, and credentials. Its summary fails required automated lanes for missing evidence, mismatched identity, failed cases, or changed protected hashes. Even a successful automated run leaves the interactive and machine-loss gates explicit.

## Run locally without installing

From the repository root, using the exact file already built locally:

```powershell
$setup = (Resolve-Path '.cache/lifecycle-rust/target/release/bundle/nsis/Yomikura_1.0.26_x64-setup.exe').Path
$hash = 'e755ad6660abb5165b9d7e34eeef002eb20880c9cfc2c3ceeb4f047c2cc031b8'
$source = 'e25e5f110b6bd1d4f89471a3f3ce06bf8c5e8846'
$evidence = Join-Path '.cache' ('q2-plan-' + [guid]::NewGuid().ToString('N'))
./scripts/qualify-windows-lifecycle.ps1 -Scenario Plan -InstallerPath $setup -ExpectedSha256 $hash -SourceRevision $source -EvidenceDirectory $evidence
Get-Content -LiteralPath (Join-Path $evidence 'report.json')
node --test scripts/windows-lifecycle-summary.test.mjs
actionlint .github/workflows/windows-lifecycle-qualification.yml .github/workflows/verify.yml
```

Plan writes an identity report and leaves every installed case NOT RUN. A mismatched digest or source pairing writes FAIL. All installed lanes are unavailable from this workstation entry point.

## Run on hosted Windows after approval

1. Make the workflow available to Actions on the repository's default branch and make the intended source revision available to checkout. A local checkout and a local Setup file alone are invisible to the hosted runner.
2. Prefer the exact artifact route when an approved Verify run holds the candidate bytes. Set candidate_source, verify_run and expected_sha256. The workflow validates the producing run, source revision and installer SHA-256 before any job executes the candidate. A public release is unnecessary.
3. Leave verify_run and expected_sha256 empty to build new bytes from the specified revision. The resulting SHA-256 becomes the qualification identity. A build from the same source qualifies the local baseline only if its hash matches. The locally built e755... package has no known hosted artifact. To exercise that exact file without transferring it to GitHub, use the disposable VM procedure below.
4. Once both the workflow and artifact source are authorized, the manual CLI equivalent for an existing artifact is the following. Set the three values for an already verified run.

```powershell
$ref = '<approved-workflow-ref>'
$source = '<full-sha>'
$verifyRun = '<verify-run-id>'
$hash = '<installer-sha256>'
gh workflow run windows-lifecycle-qualification.yml --ref $ref -f "candidate_source=$source" -f "verify_run=$verifyRun" -f "expected_sha256=$hash"
```

For the separate signed rehearsal, the existing Verify workflow supports an exact pin. It needs the existing signed installer and detached updater signature from the specified Verify run. Do not publish a release for this test.

```powershell
$ref = '<approved-workflow-ref>'
$signedRun = '<signed-verify-run-id>'
$hash = '<installer-sha256>'
gh workflow run verify.yml --ref $ref -f "clean_windows_run=$signedRun" -f staging_updater=true -f "staging_expected_sha256=$hash"
```

## Persistent disposable VM procedures

Use a dedicated VM with a known label and VM ID. Start with a clean Windows snapshot, an ordinary local test account, working WebView2, and two blank virtual disks. Keep personal devices, accounts, and directories outside the guest. Transfer the exact Setup as a read-only input. Hash it inside the guest and compare both the source record and SHA-256 before executing it. Copy evidence out from a separate fixture-only directory.

### Interactive Setup and Windows Settings

1. Restore the clean snapshot. Start Setup from the guest Explorer. Choose a dedicated directory on the second disk from the folder picker. Verify the title, destination, native minimize and Close behavior, install choices, and taskbar icon. Check that a second Setup instance refuses or waits.
2. Launch the installed application with original synthetic Local-source images and a test library. Make a bookmark and local note, save a chapter, and read several pages. Preserve exact page/blob hashes and the archive or source file hashes. Save evidence of the selected profile and portable library path. Close the app and verify its owned backend state separately.
3. In **Settings → Apps → Installed apps → Yomikura → Uninstall**, invoke the removal through Settings. Record both the confirmation UI and the final status. Check that the per-user ARP record and package files disappeared, that allowed shortcuts were handled according to policy, and that all protected hashes match.
4. Reinstall to the same location. Reopen the preserved library and verify the note, page hashes, bookmark, and saved progress. A harness launching the registered command only covers the command path. Record this interactive journey separately.

### Removable or disconnected volumes

1. Use a blank device assigned solely to the disposable VM. For fixed-storage simulation, create an empty VHDX in guest Disk Management and record its volume identifier. Keep the program on one disk and the data fixture on another.
2. Register the synthetic library, hash its files, and detach its volume. Run the same app-only lifecycle operation with the library absent. Reattach and confirm identical hashes. For a drive-letter test, use guest Disk Management to give the same approved fixture volume a new letter, then record whether Yomikura reopens it or reports the old location unavailable. Test a distinct blank replacement volume separately and confirm its files remain untouched. A fixed VHD result does not qualify removable-device behavior.
3. For low disk space, use the disposable VHD or guest-only storage, fill the image with a known filler file, and reach less than 8 MiB free. Run the exact setup targeting the image. Require nonzero exit and absent package files and ARP registration. Remove only that filler inside the guest, retry on the same disk, and require success with preserved fixture hashes.

### Interrupted package and abrupt VM power loss

1. Record a clean snapshot and protected SHA-256 manifest. Make independent snapshots before fresh install, public v1.0.25 upgrade and registered removal. In each case observe the journal and package files in the guest. For a predictable application-level interruption use the runner recovery lane, or in the VM hold the generated uninstaller open read-only with FileShare.Read while invoking the verified registered path. This prevents its final deletion and allows an independently verified retry. A forced process exit is also application-level evidence.
2. For actual power loss, stop the **disposable VM** with the hypervisor's power-off command while an operation is in progress, with no guest shutdown request. For Hyper-V, verify the VM ID first, then use Stop-VM -TurnOff against that exact VM. Start it again without reverting its current disk. Repeat at a pending install or upgrade, around executable publication before completed registration, and while registered removal is pending. Capture the phase observed. If the operation completed before the cut, repeat and record the missed interruption.
3. On boot capture the journal and file hashes before recovery or app startup. Retry with the identical hash. Verify the old or new app outcome against the receipt, check ARP and shortcut state, and confirm all protected files survived. Record any retained setup drafts, stale registration, or partial completion. Restore the initial VM snapshot only after recording the result for that attempt.

## Executed results and release-blocker matrix

| Gate | Local Q2 status | What closes it |
|---|---|---|
| Exact baseline artifact identity and workstation guards | PASS | Plan identified the approved bytes and listed 27 installed cases as NOT RUN. Hash and revision mismatches and attempted workstation mutation were rejected. |
| Workflow structure and evidence integrity | PASS | actionlint 1.7.12 validated both workflows. Node summary tests, standalone script syntax and synthetic SQLite redaction checks passed. |
| Native locking, process interruption and protected fixtures | PASS native | 25 tests passed, including real termination of a disposable subprocess and lock recovery. Both process fixtures retained SHA-256 4ebee6fd16df25411bab8e47ae949385942818dd71306506c99e24a78a39eb56. |
| Fresh default, passive, same-byte update mode and managed runtime | BLOCKED installed | Authorized hosted run or disposable Windows guest. |
| Public v1.0.25, custom and portable library preservation, real reader recovery | BLOCKED installed | Exact artifact through the Legacy and Reader lane or isolated VM. |
| Registered command removal, false success checks and partial cleanup retry | BLOCKED installed | Default, Recovery, Legacy and Managed runner evidence. |
| Alternate drive, detached library, real low disk space and locked app | BLOCKED installed | Volumes runner evidence. The lane reports BLOCKED if the runner cannot mount its VHD images. |
| Signed updater handoff | NOT RUN | Authorized, pinned Verify rehearsal from an approved signed artifact. |
| Interactive Windows Settings, standard-user behavior, actual removable storage | NOT RUN | Persistent disposable Windows VM or eligible physical test machine isolated from real data. |
| Abrupt VM power loss and post-boot full package recovery | NOT RUN | Dedicated persistent VM and controlled power cuts as described above. |

The infrastructure reduces the remaining manual scope. It does not qualify an installer on its own. Keep P1 gated until the relevant automated lanes and VM cases have exact-byte evidence.

## Hosted exact-package results · 2026-12-11

The private hosted runs used the original 10,871,245-byte installer and the source and SHA-256 recorded above. The checkout-only preflight verified the private SHA-256 harness. The built-in read-only Actions token downloaded the temporary private prerelease asset, and the Windows jobs independently checked the installer digest. No candidate rebuild was used.

| Lane | Outcome | Observed evidence |
| --- | --- | --- |
| Default | PASS · 5/5 | Default install, Registry and shortcuts, registered removal, and same-folder reinstall passed. All seven protected hashes matched. |
| Passive | PASS · 4/4 | Passive install and registered removal passed. All seven protected hashes matched. |
| Same-byte update | PASS · 5/5 | Silent install, same-byte update mode, and registered removal passed. All seven protected hashes matched. This exercised same-byte mode. |
| Blocked uninstall and recovery | FAIL · 5/6 after diagnostic follow-up | The registered command returned 0 with the final uninstaller removal still pending. The exact retained command subsequently completed recovery and the same-folder reinstall passed. All seven protected hashes matched. |
| Custom and multi-volume | FAIL · 5/7 after diagnostic follow-up | At 4,341,760 free bytes, low-space setup refused with exit 2. An invalid destination under an ordinary file returned 0 and installed to the default directory. A valid custom install passed. With the executable locked, uninstall left both binaries intact but returned 0. Removal with the NTFS fixture library detached, reattachment and same-folder reinstall passed. All nine protected hashes matched. |
| Public v1.0.25 upgrade and reader recovery | PASS | The public installer matched its published SHA-256. The candidate upgraded in place while the legacy uninstaller was held exclusively open and its hash stayed unchanged. The test reopened the synthetic library after registered removal and reinstall, verified note, bookmark, progress and cached page data, and completed 46 chapter visits and 138 decoded page visits before the offline/reconnect checks. Four upgrade file hashes and five removal/reinstall file hashes matched their baselines. |
| Managed Suwayomi smoke | PASS | Verified Java and managed Suwayomi startup, process exit, registered removal and seven protected hash pairs. Startup took 17.1s and combined working set was 931.9 MB. The installed backend's introspected GraphQL schema also validated all 85 exact candidate operations locally. Only public operation fixtures were sent to the hosted harness. |

The installed matrix has **24 PASS and 3 FAIL across 27 assertions** after the targeted follow-ups. Hosted VHD attachment worked. The three failures are candidate behavior at the installer or registered uninstaller boundary. The recovery journal independently recorded an incomplete operation despite exit 0. Diagnostic continuations retained the FAIL rows and verified remaining postconditions on the same candidate. No file-integrity check was relaxed.

The remaining-suite run and the Recovery/Volumes diagnostic used 16m 47s on Windows and 38s on Linux, measured from job start and completion timestamps. The cancelled queued duplicate started no jobs. That is approximately USD 0.17 at the base runner rates before allowances or any billing rounding. Local evidence includes the run and job metadata, per-lane reports, paired hashes, scoped diagnostics, redacted journals and the cleanup record. The temporary prerelease, its tag, and both installer-only Actions artifacts were removed.

P1 remains **NO-GO**. The candidate's false-success paths require correction and requalification on a separately identified installer. The separate VM gates still cover interactive Setup and Windows Settings removal under an ordinary account, actual removable storage and drive-letter changes, independently running Java where required, and abrupt VM power loss with post-boot journal recovery. A signed updater rehearsal remains a separate isolated gate with approved signing evidence and no production feed change. The registered command, fixed VHD simulation, and process-level interruption provide only their scoped evidence.

## P0-C correction and separate candidate

**P1 remains NO-GO.** The original hosted result above is historical evidence for the original installer. The corrective package has its own identity. Its installed results were NOT RUN at the local build checkpoint and are recorded separately below.

### Root causes and correction

- NSIS consumes the final unquoted `/D=` argument and shortens `$CMDLINE`. Its directory initialization rejects a regular-file ancestor and replaces that destination with its compiled placeholder before `.onInit`. Setup then treated the placeholder as an omitted destination and selected the default directory. The corrected startup recovers the exact suffix from `GetCommandLineW`, keeps the path explicit, and checks it with the existing native preflight. The interactive ready page permits choosing another folder after the error. Silent, passive, and update modes return a failure instead of selecting the default. [NSIS 3.13 command parsing](https://github.com/NSIS-Dev/nsis/blob/v313/Source/exehead/Main.c#L217-L260) · [Directory initialization](https://github.com/NSIS-Dev/nsis/blob/v313/Source/exehead/Ui.c#L279-L368)
- Both uninstall failures share one exit-code boundary. NSIS's installed bootstrapper copies itself to a temporary location and closes the child process handle immediately. The Rust helper reported a blocked file or pending finalization to the child. The initial executable still returned 0 because it only reported launch success. A new registered native controller verifies the sealed receipt, runs a pinned temporary worker synchronously through NSIS's internal directory argument, and propagates its exit code. Before accepting exit 0 it verifies the completed journal, absent app/worker, and removed registration. The blocked worker and journal remain available for retry. Errors signal exit 2 across the package path. [NSIS 3.13 uninstall bootstrap](https://github.com/NSIS-Dev/nsis/blob/v313/Source/exehead/Main.c#L364-L394)
- The digest-named controller lives with retained lifecycle metadata so its running image cannot block removal from the installation folder. The generated NSIS worker inside that folder is an internal component. Windows registration and recovery use the verified controller command. Construction, staging, and cleanup of temporary worker bytes use exclusive creation and identity checks. No controller sweep, forced termination, or new authority over library files is introduced. Setup checks the controller digest again before sealing successful registration.

### Local verification and remaining work

| Requirement | Corrective evidence |
|---|---|
| Original invalid folder | Local NSIS fixture retained the exact raw folder when passed with `/S`, `/P`, and `/P /UPDATE`. An ordinary-file ancestor was refused by the native fixture without changing its contents. The updated hosted case also checks no package or registration appears at the default location. |
| Locked app and locked uninstall worker | Synthetic NSIS fixture reproduced stock bootstrap exit 0 and directly waited worker exit 2. Updated hosted tests invoke the receipt-compatible registered controller and retain the original hash and recovery assertions. Real package results remain NOT RUN. |
| Native lifecycle fixtures | 27 passed. The subprocess fixture entry point was ignored by the test runner and was invoked by the dedicated tests. Includes protected file, immutable launcher, locking, and journal checks. |
| Independent review | A separate static reviewer traced the original hosted evidence, pinned NSIS source, registration and path changes, the native worker and receipt flow, and qualification callers. The reviewer identified a missing final controller rehash, then confirmed the correction at the final source revision. Review did not execute an installer. |
| Hosted requalification | Local-only candidate-bound workflow prepared and linted. Its Plan reports all 27 assertions NOT RUN. After explicit approval, push only the private test harness, transfer the pinned bytes through a temporary private prerelease, and rerun Default, Passive, Update, Recovery, Volumes, public v1.0.25 upgrade/reader recovery and Managed Suwayomi. |
| VM and signed updater | Pending interactive Setup correction and Windows Settings removal, standard-user and removable-volume behavior, abrupt VM power loss and post-boot recovery, and the separate signed updater rehearsal. Registered-command and process-level tests cover their own boundaries. |

### Corrective artifact

| Field | Identity |
|---|---|
| Source revision | `820fd0b5a4800dd01c42053ba10f9d6cfed359c5` |
| Installer SHA-256 | `c654d673f32c33927df6575e537e2d94857924ccf65007f56be20849c23dec58` |
| Size | 11,146,977 bytes |
| Embedded Rust lifecycle helper SHA-256 | `2f26e7319393c3e73fc915dfd0f4a60b3cb7cd0ea773e9101b4a425955cf3d1a` |
| Embedded native uninstall controller SHA-256 | `c11eae647fb53462a68c232060591599d0389726f7a29cc2e0013ea9a9084d93` |
| Configuration | Windows x64 per-user NSIS 3.13, Tauri release build, Rust 1.100.1, unsigned local bundle, updater artifact generation disabled. |
| Original candidate | Original SHA-256 reverified as `e755ad6660abb5165b9d7e34eeef002eb20880c9cfc2c3ceeb4f047c2cc031b8`. Original installer and evidence retained. |

### Corrected candidate hosted requalification · 2026-12-11

The private GitHub-native hosted run verified the corrective source and installer digest listed above. Evidence for the original candidate remains separate. This run used the corrected bytes without a rebuild.

| Hosted lane | Corrected candidate result |
| --- | --- |
| Default | PASS · 5/5. Fresh default install, registered removal, reinstall, registration/shortcuts, and protected files. |
| Passive | PASS · 4/4. Passive installation and registered removal with matching protected hashes. |
| Same-byte update | PASS · 5/5. Silent install, same-byte update, registered removal, and protected files. |
| Recovery | PASS · 6/6. The locked-uninstaller case returned exit 2 with the retained recovery state. The verified retry returned 0, and reinstall passed. |
| Volumes | PASS · 7/7. Invalid destinations returned exit 2 in silent, passive, and update modes. Setup left the default directory and the protected ancestor untouched. A locked app returned exit 2 with both package files intact, then registered uninstall succeeded after release. A valid custom install, low-space refusal, detached-library preservation and reinstall passed. |
| Public v1.0.25 upgrade and reader recovery | PASS. The public installer digest matched, and the candidate upgraded in place with the old uninstaller held exclusively open and its bytes unchanged. Registered removal and reinstall retained profile, note, bookmark, progress and saved pages. The sustained run completed 44 chapter visits and 132 decoded page visits, followed by offline restart and server reconnect checks. |
| Managed Suwayomi | PASS. Java and managed Suwayomi startup, the registered uninstall and seven protected hashes passed. Startup was 16.54 seconds. The hosted live schema also validated all 85 exact-source GraphQL operations locally. |

The five registered package lanes and Managed smoke matched all 44 recorded protected-file pairs. Legacy also matched all four upgrade-period and all five removal/reinstall fixture hashes.
The original candidate returned exit 0 for the three refusal cases above. The corrected candidate returned 2 for each refusal, and the corresponding filesystem and registry postconditions passed. Exit codes were read from the actual Setup or registered controller process. The comparisons, runner job timestamps and redacted journals are retained with the independently named local evidence.

Measured compute: 15m 38s on Windows plus 9s on Linux, measured from runner job start and completion timestamps. The temporary private prerelease, tag and installer-only Actions artifact were removed after evidence retrieval.

**P1 remains NO-GO.** Hosted registered uninstall and fixed-VHD tests provide scoped evidence. The dedicated VM gates still cover interactive Setup and Windows Settings uninstall under a standard user, actual removable storage and drive-letter changes, and abrupt VM power loss followed by journal recovery. The signed updater rehearsal still needs separately approved compatible signing evidence and isolated execution.
