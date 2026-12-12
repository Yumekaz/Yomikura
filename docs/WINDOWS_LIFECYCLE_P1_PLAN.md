# Windows lifecycle engineering plan

**Approved direction.** Keep one per-user Windows x64 installation, a stable `app.exe` path, Tauri 2, NSIS, Rust, React, Suwayomi and the Ink & Ember setup and removal experience. Frontend work can proceed independently. Requalify shared behavior when a change actually touches the updater, storage, backup, reading state or native entry points.

## What is already proven

The [P0 policy](WINDOWS_LIFECYCLE_P0.md) limits installation and removal to verified package files. Keep its installation receipt, directory and file pins, maintenance lock, v1 SQLite catalog, durable intents and identity-checked replay. Keep every original failure and [corrected hosted result](WINDOWS_LIFECYCLE_P0_Q2.md#corrected-candidate-hosted-requalification--2026-12-11) tied to its own bytes. The [VM evidence](WINDOWS_LIFECYCLE_P0_Q3.md) covers actual interruption and same-installer recovery. The stalled-write correction was exercised in a separate bootstrap. New builds require new evidence.

The previous [generation contract](WINDOWS_LIFECYCLE_P1_CONTRACT.md), [M1](WINDOWS_LIFECYCLE_P1_M1.md), [M2](WINDOWS_LIFECYCLE_P1_M2.md) and [M3](WINDOWS_LIFECYCLE_P1_M3.md) are historical records. Retire the mandatory LPAC startup probe. Defer the separate stable launcher, permanent generations, generation selector, automatic rollback and separate installed recovery worker. A synthetic renderer cannot establish normal React, profile or database health. Revisit more elaborate recovery only if verified same-installer repair proves inadequate and the extra compatibility and support cost is justified. Retain the P0 registered uninstall controller.

## P1 — Reliable desktop lifecycle

| Work | Acceptance and stopping point |
| --- | --- |
| A. Consolidate | Restore flat package dispatch and strict v1 handling. Unknown schemas, unowned files, stale commands and ambiguous receipts fail safely. Preserve the app-only removal policy, P0 tests and useful detached-worker regressions. Preserve the experiment and its own fixtures as historical work. |
| B. Manage the local backend | Bind startup and cancellation to the intended library and exact owned child. A delayed cancellation cannot stop a ready session. Refuse duplicate or uncertain ownership. Reconnecting to a missing or empty substitute must leave that path untouched. Preserve explicit new setup, recognized legacy data, portable storage and remote connections. |
| B. Protect writes | Use supported graceful shutdown where proven. Exercise active downloads, restore, progress and exit with synthetic populated libraries. Observe process disposition, then reopen and check actual data. Stock HTTP stop and idle reopen alone do not establish ordered writer drain or database close. Refuse operations requiring clean close while evidence is missing. Any runtime patch, pin change or force-stop override needs separate approval. |
| C. Admit updates | Download and verify through Tauri. Keep the bounded download checkpoint and restore interlock. Enforce final eligibility in native code, including alternate IPC and manual Setup. Recheck immediately before handoff. Release the reservation on refusal and resume safe work. Before-exit cleanup cannot veto handoff. |
| C. Upgrade and repair | Qualify public 1.0.25, public 1.0.26 preview and receipted P0 independently, including a P0 install retaining an older public uninstaller. Require verified bytes, registration, file identities and process idleness. Never invoke a historical uninstaller. Preserve unknown installations and refuse unsafe combinations. Keep the original portable root and WebView2 identity. |
| D. Qualify | Run the applicable release and installed gates below. Record PASS, FAIL, BLOCKED and NOT RUN separately with artifact, environment and evidence. Independent review is required before accepting a safety change. |

### Installation and failure policy

1. Validate destination, storage, registration, ownership and signed updater input. Stage and verify incoming files before replacing anything. Recheck process ownership, available space and exclusion at mutation.
2. Persist intent before each effect. Reconcile verified files, registered removal and owned shell routes. Report exit 0 only for verified completion and exit 2 for supported incomplete or refused requests. A started installer is still in progress.
3. Reconcile interrupted operations with the same verified package. Keep that installer retrievable. Expose clear retry or repair instructions for missing Setup, ambiguous ownership and corrupt metadata. Never guess an active version, silently recreate a catalog over an unknown schema, or roll back databases, reader data or the WebView2 profile.
4. Observe normal application startup separately. Verify the real desktop window, React shell and local state, then the configured library and managed process where applicable. A missing drive or unreachable server should offer reconnection and available offline reading. Prevent automatic restart loops.

### Release gates

Keep the [release checklist](RELEASE_READINESS.md), [signing requirements](release-signing.md), build budgets, dependency checks, upstream pin and migration evidence, browser and native regressions, shell and Ink & Ember interaction tests. Use the [existing Windows harness](../scripts/qualify-windows-lifecycle.ps1), [released upgrade test](../scripts/released-windows-upgrade.mjs), [signed rehearsal](../scripts/fixtures/staging-updater.mjs) and [journal collector](../scripts/collect-windows-lifecycle-journal.py).

- Repeat all 27 hosted assertions, legacy reader recovery and managed smoke against the identified candidate. Include locked files, invalid destinations, concurrency, metadata tampering, redirected paths, low space, stale workers, unrelated Java and unexpected files. Keep default, custom, portable, silent, passive, interactive and update lanes.
- Use an isolated standard-user VM for actual Settings removal, reinstall, first normal launch, startup failure and same-disk recovery after abrupt power loss. Test populated profiles, offline pages, pending progress, notes, restore state and physical removable media. Check signed handoff, rejected signatures and interrupted writes. Compare protected and unrelated hashes at the correct quiescent boundaries. Verify expected reader writes semantically after reopening.
- Identify source, installer, helper, broker and every tested artifact by digest. Verify published-package provenance, manifests, checksums and SBOM as required. Updater signatures and Windows Authenticode remain distinct distribution gates. Changed bytes require fresh qualification. External transfers, remote runs, signing and publication retain their separate authorization boundaries.

## P2 — Reader-oriented storage

Start with visibility, free space, backup coverage and deliberate reconnection. Distinguish Suwayomi downloads, local imports, device copies, temporary cache, user settings, notes, progress and backups. Reuse supported server settings first. Offer download placement and bounded cache cleanup with an explicit preview. Treat potentially irreplaceable downloads as preserved by default.

For a requested move, inventory and pin the source and destination, preflight capacity, journal copy progress, verify bytes and identities, then switch configuration and prove reopening. Preserve the original through interruption and verification. A path record, receipt from an unrelated operation or drive letter alone cannot authorize cleanup. Moving a live database needs its own proven shutdown and backup procedure. Automatic rediscovery after drive-letter changes remains unsupported. Obtain approval for the implementation plan before starting storage migration.

## P3 — Demand-driven backlog

Revisit optional offline dependency bundles, deeper removable-media automation, multiple-volume policies, advanced catalog maintenance, additional support diagnostics and enterprise deployment only for demonstrated needs. Each proposal must identify its user, alternative, recurring costs, stop condition and separate qualification matrix. Machine-wide deployment must preserve per-user data boundaries. These options have no bearing on frontend eligibility.
