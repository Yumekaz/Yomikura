# P0-Q Windows lifecycle qualification

**Decision: NO-GO for P1.** Native safety and recovery behavior passed the tests below. Installer-wide qualification remains open. No Setup or Uninstall command ran against the workstation account. No Windows feature, account or host setting was changed. No branch, tag, artifact or updater was published.

## Exact candidate

| Field | Observed value |
|---|---|
| Source revision | e25e5f110b6bd1d4f89471a3f3ce06bf8c5e8846 |
| Setup | Yomikura_1.0.26_x64-setup.exe, unsigned, 10,871,245 bytes |
| Setup SHA-256 | e755ad6660abb5165b9d7e34eeef002eb20880c9cfc2c3ceeb4f047c2cc031b8 |
| Embedded app.exe SHA-256 | b1a7219d80e6f301128c9e8350d86cea8b59215f44bc97aeb79202c80c17c7b3 |
| Embedded Rust helper SHA-256 | 4a59220064ea45ed225851164a7b285f41d4a74511aba6f452592b582499b575 |
| Public v1.0.25 Setup SHA-256 | 8ea0ae175dd256f2c48d89afcd5718c0a125ce4a1db840c2229fc40e6dcff3c8 |
| Public v1.0.25 extracted app.exe SHA-256 | f74a0f2e90aeeb61e9c80773b38b4603c9b9585ff49977b3d259b2713397fc4a |

The exact NSIS archive integrity check passed. The extracted application and helper matched their local Tauri and Rust build outputs byte-for-byte. The archive contained the new yomikura-uninstall.exe and carried no legacy PowerShell cleanup script. Size is 66.4% above the earlier 6,531,280-byte v1.0.26 preview and 1,372 bytes below the provisional P0 build. The embedded application is 22,135,296 bytes and the embedded helper 444,416 bytes before compression. This comparison measures output size. Installation time, startup time, peak disk overhead, and memory require an isolated installed test.

## Independent review

| Entry point or control | Finding |
|---|---|
| Interactive, silent, passive and update Setup | All enter the NSIS WebView2 section's shared native preflight, then delegate package publication and final receipt verification to the Rust helper. NSIS retains prerequisite, shortcut and Registry duties. Static review verifies routing across modes. |
| Windows Uninstall entry point | New Setup registers yomikura-uninstall.exe. Both NSIS uninstall paths delegate binary removal to the same Rust policy and receipt checks. The new Setup never invokes legacy uninstall.exe. Existing legacy files and unreceipted shortcuts can remain. A pre-existing copy of the legacy uninstaller is still dangerous if launched directly. |
| Reset | Old cached frontends still resolve wipe_all_data. The registered Tauri command always refuses permanent deletion. Reset onboarding and Reset settings still follow their original preserving frontend flow. There is no alternate shipped PowerShell wipe. Ordinary app features such as explicitly removing a saved chapter remain separate from application lifecycle policy. |
| Signed update and maintenance | Tauri's signed updater keeps its own download verification and native NSIS handoff. The frontend retains the owned-restore guard and checkpoints device jobs. It is a separate in-process maintenance guard from the NSIS lifetime mutex and SQLite lease. The lease spans Rust operations. The NSIS mutex serializes Setup through its Registry steps. The Registry and filesystem effects do not share one database transaction. |
| Receipt and tampering | Catalog schema and quick integrity checks reject unsupported or invalid databases. DPAPI protects evidence in the context of the current user, operation kind, target and field. File identity and digest are checked separately before mutation. DPAPI cannot authorize against an adversary executing as the same Windows user and does not make this a signed publisher receipt. Catalog loss or corruption preserves files and can block repair. No automatic trust reset is introduced. |
| Filesystem containment | The native backend opens components and package files by handle, rejects links, checks identities, and verifies the same file handle on mutation. SQLite sidecars, optional shortcuts, and Registry accesses still use platform paths. Redirected Known Folders, alternate mounts, and concurrent shell writers remain qualification cases. |
| Backend shutdown | Pinned Suwayomi has JVM hooks for HTTP and HikariCP. No supported managed shutdown-and-database-closed acknowledgement was established. P0-Q adds no database stop, migration or deletion mechanism. Setup protects the app using Restart Manager observations and access checks. Existing Rust close/quit uses its owned child handle and can be forceful. An unrelated synthetic process was observed alive across the native busy check. Actual running Suwayomi and unrelated Java remain VM cases. |

Sources: [NSIS template](../src-tauri/installer/installer.nsi), [shared coordinator](../src-tauri/src/lifecycle/main.rs), [Windows path checks](../src-tauri/src/lifecycle/paths.rs), [catalog](../src-tauri/src/lifecycle/catalog.rs), [cached wipe command](../src-tauri/src/lib.rs), [desktop updater](../src/utils/desktopUpdate.ts), [pinned Suwayomi database hooks](https://github.com/Suwayomi/Suwayomi-Server/blob/9f8cc818b5df6d0e7e10e0de415903635d2c04de/server/src/main/kotlin/suwayomi/tachidesk/server/database/DBManager.kt#L169-L175).

## Defects and corrections

| Initial result | Correction and evidence |
|---|---|
| **FAIL** A busy app could reserve a pending durable operation before any package file changed. | Run process and mutation-access preflight before a new operation can reserve maintenance. Disposable running-application and unrelated-process checks passed. |
| **FAIL** Finalization trusted the absence of UninstallString alone for the Windows entry. | Independently verify that UninstallString, DisplayName, DisplayIcon and InstallLocation are absent. An unreadable or residual registration keeps the new uninstaller available for retry. A native regression test exercises every field and access failure. |
| **FAIL** A previous P0 receipt prevented recovery after a reinstall of the official v1.0.25 client. | Accept exactly the pinned legacy executable, at the original verified root, with the legacy registration. A surviving new uninstaller still needs its independent receipt match. The native acceptance test passed. The installed legacy harness now holds the old uninstaller under an exclusive lock throughout the upgrade and compares its hash after registration changes. That strengthened harness has not run for this candidate. |

## Test matrix

**PASS** identifies the layer actually exercised. **FAIL** denotes an observed defect. **BLOCKED** denotes a required test without an available authorized isolated environment. **NOT RUN** denotes an additional test or measurement that was not performed.

| Scenario | Status | Evidence |
|---|---|---|
| Exact Setup archive, embedded application, helper and new uninstall entry | PASS | Archive and byte-for-byte payload checks on e25e5f1. Extracted entry was inspected, not launched as an installed uninstaller. |
| Helper command for legacy data wipe | PASS | Exact extracted helper returned exit 2, Unsupported Yomikura maintenance request. |
| Tampered expected application digest | PASS | Exact extracted helper returned exit 2 before creating the destination. Protected fixture SHA-256 unchanged. |
| Cached frontend calling retired Tauri wipe | PASS source / BLOCKED installed | Tauri registration inspected. Installed reset-navigation job carries the IPC regression. |
| Default-drive fresh install and launch | BLOCKED | Needs clean standard-user Windows with real NSIS and WebView2. |
| Custom-drive fresh install and launch | BLOCKED | Needs second volume in isolated Windows. |
| Public v1.0.25 in-place update | PASS artifact identity / BLOCKED installed | Public app payload matched the bridge pin. Installer transition did not run. |
| Legacy uninstaller never invoked | PASS source / BLOCKED installed | No legacy execution path in the new template. New installed harness uses an exclusive lock on the legacy binary. |
| Preserve custom and portable libraries, real notes, progress, downloads, and backups on upgrade | BLOCKED installed | Requires disposable populated Windows data with before-and-after hashes. |
| Windows Settings uninstall and reinstall | BLOCKED installed | No uninstall registration was changed on this workstation. |
| Interactive, silent, passive and update runtime paths | PASS source / BLOCKED installed | Shared routing verified statically. Mode-by-mode regression needs actual package runs. |
| Locked or running app executable | PASS native / BLOCKED installed | Held file and running disposable process prevented mutation. Native check did not terminate either process. |
| Running Suwayomi and unrelated Java | BLOCKED installed | The unrelated synthetic executable test passed. It is not an installed Java or Suwayomi test. |
| Free-space denial and actual disk exhaustion | BLOCKED installed | No host disk was filled. Exact helper preflight was skipped because the workstation has an existing uninstall registration. |
| Invalid destinations, junctions, hard links, unexpected files | PASS native / BLOCKED installed | Native handle-based tests passed. Exact helper source validated separately. |
| Symbolic links and unavailable or disconnected alternate storage volume | PASS native unavailable directory / BLOCKED installed | Junction fixture passed. A real symlink and volume disconnect were not exercised as installed cases. |
| Tampered receipt evidence, schema and rollback sidecar | PASS native | DPAPI mutation denial, schema mismatch denial, invalid evidence rollback, and hard-linked catalog/sidecar denials. |
| Interrupted copy and concurrent maintenance | PASS native / BLOCKED installed | Killed a real disposable helper process mid-journal, reopened pending intent and reacquired lock. No physical or VM power cut. |
| Partial removal completion | PASS native / BLOCKED installed | Residual Registry fields and read failure block finalization in regression tests. |
| Signed staged updater handoff | BLOCKED installed | Local bundle intentionally unsigned. Existing staging workflow needs an approved isolated runner for the exact candidate. |
| Actual VM power loss, startup and install performance | NOT RUN | Process interruption and package-size measurements are separate evidence. |

The final native suite passed **25 tests**. Its one ignored test is the subprocess entry point explicitly launched by the two qualification cases. Prior P0 frontend and Tauri results remain recorded in the [foundation report](WINDOWS_LIFECYCLE_P0.md), with their original scope.

### Protected-file hashes

| Fixture | Before SHA-256 | After SHA-256 |
|---|---|---|
| Exact extracted helper, obsolete command and digest rejection | 49f01ccb1683fe271770301b28da801ba1ceaa23e4e17d6fdc598ae3494aca00 | 49f01ccb1683fe271770301b28da801ba1ceaa23e4e17d6fdc598ae3494aca00 |
| Disposable process interruption and lock reacquisition | 4ebee6fd16df25411bab8e47ae949385942818dd71306506c99e24a78a39eb56 | 4ebee6fd16df25411bab8e47ae949385942818dd71306506c99e24a78a39eb56 |
| Running app and unrelated-process checks | 4ebee6fd16df25411bab8e47ae949385942818dd71306506c99e24a78a39eb56 | 4ebee6fd16df25411bab8e47ae949385942818dd71306506c99e24a78a39eb56 |

## Isolation and reproduction

Windows Sandbox and Hyper-V feature-state queries required administrator elevation. No Sandbox binary or usable VM interface was exposed to this session. WSL reported no installed distribution. No disposable Windows profile was available and none was created. The remote Verify workflow is available, but the candidate revisions exist locally and the existing runner cannot build those revisions without authorized transfer. No run was dispatched.

From a Windows x64 developer shell with MSVC, Rust, pnpm, and an already available verified 7-Zip executable:

```powershell
$env:YOMIKURA_TEST_PATH_ROOT = (Resolve-Path '.cache').Path
$qualificationTests = Join-Path $env:YOMIKURA_TEST_PATH_ROOT 'lifecycle-qualification-tests.exe'
rustc --edition=2021 --test src-tauri/src/lifecycle/main.rs -o $qualificationTests
& $qualificationTests --test-threads=1 --nocapture
node --check scripts/released-windows-upgrade.mjs
pnpm tauri build --bundles nsis --no-sign
$setup = Get-ChildItem 'src-tauri/target/release/bundle/nsis/*-setup.exe' | Select-Object -First 1
Get-FileHash -Algorithm SHA256 -LiteralPath $setup.FullName
& 7z.exe t $setup.FullName
& 7z.exe l -slt $setup.FullName
```

For isolated installed tests, use the existing **Verify** Windows installer smoke, candidate upgrade, reset-navigation, and staging_updater jobs. Use a separate standard-user snapshot for each scope and two NTFS volumes. Hash synthetic persistent and unrelated files before and after each attempt. Record the generated uninstaller's hash immediately after the new Windows Settings registration is present. Test power loss by cutting power to the disposable VM only. Keep the forced-process result labeled as process interruption.

## P0 acceptance

This checklist preserves the initial local qualification scope. See [corrected hosted results](WINDOWS_LIFECYCLE_P0_Q2.md#corrected-candidate-hosted-requalification--2026-12-11) and the [final acceptance disposition](WINDOWS_LIFECYCLE_P0_Q3.md#final-functional-follow-up) for subsequent acceptance.

- [x] Save the starting and corrected code in local checkpoints.
- [x] Build and identify the exact local package and validate the embedded payloads.
- [x] Verify core path, ownership, process, concurrency, and journal behavior on disposable Windows fixtures.
- [x] Confirm preserving scope in new Setup, Uninstall, updater, and cached wipe source.
- [ ] Execute successful installation, in-place public legacy upgrade, Windows Settings uninstall, and reinstall of the exact package.
- [ ] Confirm old uninstaller replacement and protected data hashes on each installed scope.
- [ ] Qualify signed updater handoff, real backend shutdown boundary, low disk, detached volumes, and VM power loss.

The unchecked rows were release blockers at this initial checkpoint. The subsequent results linked above record their disposition.

## P0-Q2 qualification infrastructure

See [P0-Q2 Windows qualification infrastructure](WINDOWS_LIFECYCLE_P0_Q2.md) for the manual CI workflow, local validation, and remaining VM acceptance procedures.
