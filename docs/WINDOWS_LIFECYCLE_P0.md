# Windows lifecycle safety foundation

This checkpoint covers P0. It retains NSIS, Tauri, Rust, React, Suwayomi, and the Ink & Ember setup and removal windows.

## Boundary

```mermaid
flowchart LR
    U["Windows Setup, update or uninstall"] --> N["NSIS shell and Windows registration"]
    N --> H["Rust lifecycle helper"]
    H --> P["Shared resource policy"]
    H --> W["Pinned Windows directory and file handles"]
    H --> J["Local WinSQLite catalog and verified operation steps"]
    R["Tauri reset command"] --> P
    T["Tauri updater"] --> D["Checkpoint device jobs and keep restore guard"]
    D --> N
    L["Suwayomi, WebView2 and user files"] -. preserved .- P
```

The helper needs no external Rust crate. It uses Windows WinSQLite, CNG SHA-256, and user-scoped DPAPI. Setup stages a payload in its private NSIS directory. MakeNSIS includes the app's SHA-256 in the package. The helper verifies that hash, then verifies the generated uninstaller's staged bytes through copy, publication, and registration. Tauri updater package authentication and Windows Authenticode are separate from this payload check.

The helper pins each directory component for file operations and verifies the identity and content of the open file before renaming or disposing it. It rejects reparse points and unexpected hard links. The maintenance lease serializes participants, while NSIS Setup holds its own lifetime mutex across the helper calls and shell registration. The helper checks for a running app and leaves it for the user to close. Locked objects and changed receipts block package file operations. The Rust helper is never authorized to delete databases, notes, cache, downloads, imports, exports, backups, or unknown files.

### Receipt and journal

Default database path is **%LOCALAPPDATA%\app.yomikura\lifecycle\catalog.sqlite3**. Schema version 1 uses the rollback journal with synchronous EXTRA and a separate exclusive lease file. The complete matching installation operation and its protected evidence form the P0 receipt.

| Table | Purpose |
|---|---|
| operations | Operation ID, kind, install location, pending or terminal state, and timestamps. At most one pending operation. |
| operation_evidence | Operation ID plus immutable named evidence. The manager protects root identity and version, incoming digests, previous file fingerprints, staging identity, and installed fingerprints with DPAPI. |
| operation_steps | Durable per-operation intent and verified flags. A retry rechecks actual files and registration. |
| legacy_observations | Previously recorded paths used only as observations. No deletion privileges. |

A file moved to its previous location can be recovered by rerunning the identical Setup. Partial copy recovery uses the journaled file ID and a new copy from the verified package. If interruption occurs before a newly created draft's identity is recorded, the unknown draft is left intact. If valid registration and removal are already proven after a crash, recovery can finish the journal outcome idempotently. Keep the release artifact until updates qualify on an isolated copy.

DPAPI detects alteration independently of SQLite, but is not a trust boundary against a principal who can execute code under the same Windows user. WinSQLite still opens the DB and rollback sidecar by path inside the pinned control directory. Drive relettering, external volumes, redirected Known Folders and restoration of an old catalog snapshot need exact-package qualification. Release support for this checkpoint is Windows x64 per-user. Only fixed local storage was used in the native tests.

## Upgrade and removal

- The supported legacy bridge is the official x64 v1.0.25 installation with matching registration and executable SHA-256. Upgrade in place. Setup never executes its old uninstaller. Explicitly competing registrations or unrecognized legacy payloads are refused. The recorded existing library locations are imported without reading or claiming their contents. No Suwayomi, WebView2, or reader storage schema is changed by Setup.
- Before P0, the optional PowerShell cleanup could remove the default H2 database and entire WebView profile. The in-app wipe had broader reach. P0 removes those deletion paths and offers app-only uninstall. The old cached native wipe command returns a preserving error. Reset onboarding and Reset settings remain available.
- Windows Settings points to the new yomikura-uninstall.exe once the bridge registers it. A retained legacy uninstall.exe, previous executable copies and unreceipted shortcuts are reported as retained. Use the Windows Settings entry for a migrated installation. Removal retries use the new uninstaller to finish its verified journal.
- Ordinary tray quit and updater resource cleanup reuse the existing Rust backend lifecycle. This checkpoint does not treat forced Java termination as a graceful database close. The pinned Suwayomi HTTP and database-pool shutdown hooks exist, but a desktop-controlled graceful shutdown has not been qualified. P0 performs no database move or deletion.

## Reproduce

Run build and test commands at the repository root from a Windows x64 developer shell with Rust stable, MSVC and the Windows SDK, Node and the repository's pnpm version.

```powershell
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm test
node --test scripts/release-artifacts.test.mjs
$env:YOMIKURA_TEST_PATH_ROOT = (Resolve-Path '.cache').Path
$lifecycleTests = Join-Path $env:YOMIKURA_TEST_PATH_ROOT 'lifecycle-tests.exe'
rustc --edition=2021 --test src-tauri/src/lifecycle/main.rs -o $lifecycleTests
& $lifecycleTests --test-threads=1
pnpm tauri build --bundles nsis --no-sign
```

Run installer journeys **only in an isolated Windows VM or dedicated CI runner**. The scripts below can install and remove the product under the selected Windows account.

1. Use the exact build SHA-256 and archive the installer and generated uninstaller digests. Run current Windows Installer smoke in Verify or run scripts/smoke-test-installer.ps1 with its required InstallerPath and a disposable PreservedStoragePath. Exercise interactive, /S, /P and /UPDATE separately. Confirm the registered Yomikura uninstall command points to yomikura-uninstall.exe.
2. Run the existing Windows upgrade harness at scripts/released-windows-upgrade.mjs with the candidate installer (Verify's Candidate upgrade from v1.0.25 job). Repeat with selected default, custom and portable libraries. Capture the process list or trace to prove the legacy uninstaller was never launched. Compare settings, server configuration, a note draft, pending progress, bookmark, saved-page hashes, downloaded comics and backup bytes.
3. Exercise Windows Settings removal, then reinstall. Include an unknown file beside the app, a separate user directory, matching and unrelated shortcuts, a %LOCALAPPDATA% data sentinel, and one on a second volume. Check hashes and the resulting Windows entry.
4. Interrupt at staging, publication, registration and final removal, using VM checkpoints for power-loss tests. Repeat with locked files, a second setup process, nearly full storage, an unavailable drive and a changed Registry value. Reopen with the identical installer and verify the known original or recovered candidate, with all protected bytes preserved.
5. Run installed reset-navigation and the existing signed staging-updater journeys. Confirm the older native wipe invocation is blocked and both preserving resets continue to work. Signed live distribution remains subject to separate approval and qualification.

## P0 acceptance

| Criterion | Evidence boundary |
|---|---|
| Native ownership, locking, typed errors and recoverable staging | Covered by the standalone Windows fixture suite. |
| Overwriting the public v1.0.25 install and restoring the same reader state | Bridge implemented. Exact package journey remains a VM/CI gate. |
| App-only removal and preserved user data | Policy and native fixture behavior verified. The actual generated uninstaller and Windows Settings path remain a VM/CI gate. |
| Temporary/irreversible data removal | Deferred. The retired commands preserve data. |
| Power loss, real low disk, profile redirection and removable-media matrix | Still needs an isolated Windows run. |
| Graceful managed Java and H2 shutdown | Upstream hooks located. No P0 operation relies on clean closure of the database. |
| Production signing, installer/update release | Separate release gate. |

Start P1 with exact package qualification, including interruption and same-user v1.0.25 migration. Then qualify a Suwayomi shutdown handshake and verified shortcut ownership, with a recovery entry point that does not depend on Setup remaining on disk.


## Local build evidence

- Final local unsigned Windows x64 NSIS package SHA-256: 679312A2E283375D3199B9DFCCCAF09865E3015A64BC979C3F69E80A0672474C.
- 21 standalone Windows lifecycle tests, 43 Tauri Rust unit tests, 714 frontend unit tests, and 18 release-artifact tests passed. TypeScript, the production frontend build, and the bundle budget also passed.
- The official v1.0.25 installed executable name and digest were checked against two retained installed-upgrade reports. The fresh P0 package was built without executing the package against the workstation account. The generated uninstaller has not been qualified through Windows Settings.
- A clean Windows VM was unavailable. The P0 checklist retains exact-package installation, in-place legacy upgrade, uninstallation, stable updater and sudden power-loss testing as pending. Earlier Windows package results do not cover this new helper.

If the NSIS network fetch fails, Tauri can reuse a local tool cache. For this build the cached NSIS 3.13 archive and Tauri's NSIS plug-in were rechecked against the pinned bundler hashes, then staged under the isolated Cargo target directory. A local-only config overlay set bundle.useLocalToolsDir to true and bundle.createUpdaterArtifacts to false. The final bundling command reused the previously patched release application.

## P0-Q follow-up

See [Windows lifecycle qualification](WINDOWS_LIFECYCLE_P0_QUALIFICATION.md) for the corrected candidate, exact SHA-256 values, updated acceptance matrix, and remaining installed-package gates. P1 remains gated.
