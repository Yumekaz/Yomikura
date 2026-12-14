# Release readiness

Follow the [managed backend qualification and rollback policy](MANAGED_BACKEND.md) before changing the desktop server pin.

This checklist describes what must be true before publishing a Yomikura release. It is focused on reliability and user trust rather than new product features.

## Required checks

```bash
pnpm run verify:release
pnpm run test:e2e
```

The release verification command runs TypeScript checks, unit tests, a production build, and a bundle-size budget check. CI additionally runs the production dependency audit and the Windows installer lifecycle test.
Tag-triggered builds repeat release verification and the browser interaction suite. The release workflow creates a draft and verifies the uploaded Windows installer and the extracted web ZIP against the tag's commit. Review the notes and platform evidence before promoting the draft through the workflow.

Pushes to `codex/reading-room` also run Verify and upload the Windows installer as the `yomikura-windows-installer` workflow artifact after the installer smoke test. This test build does not create a GitHub release. Verify can also be manually dispatched against the branch. Artifacts expire after seven days.

## Local candidate checks

Record the full source revision, channel, toolchain, artifact digests and test environment together. Verify each package's SPDX inventory with the corresponding installer or ZIP and include the detached updater signature whenever the inventory lists one. Matching digests establish byte identity. Verify the updater signature and Windows publisher separately on the final distribution.

Run the browser suite against a fresh extraction of the ZIP. Set `YOMIKURA_TEST_WEB_ROOT` to that same directory for the offline test server. Exercise root and nested installations, including an offline sibling during cache replacement. Keep simulated worker changes and asset-only fixture builds separate from the unchanged package.

On desktop, check that Settings and the banner retire the same stale offer. Verify that a failed installer handoff resumes eligible device jobs and leaves manually paused jobs alone. A managed server follows the application pin. Only independently managed servers receive upstream upgrade suggestions.

## Installed-app checks

On a clean Windows runner, the verification workflow must prove:

1. The NSIS installer exists and is a realistic size.
2. Installation registers Yomikura correctly.
3. A seeded user-selected storage folder, using the same pinned and SHA-256-verified Suwayomi build plus Java 21, lets the installed app start its local engine and report the pinned version through GraphQL.
4. The installed executable and its owned backend remain alive through the launch smoke window, then close cleanly.
5. Uninstallation removes the application executable.
6. The selected library, default library directory, and local settings survive uninstall. The installer also preserves unrelated files in the install directory and a neighboring directory reached through a junction.
7. Local-engine startup stays under three minutes and the combined application/backend working set stays below 1.5 GB on the clean runner.

The test does not delete arbitrary user folders. It uses a temporary runner folder and an explicit sentinel file.
The installer lifecycle gate pre-stages its runtime to isolate installation from third-party download delays. A separate **Verify** run with **release_journey** enabled exercises the installed Windows wizard from an empty profile with Java unavailable to the app. The same run packages the candidate web files and opens the extracted ZIP on a real Suwayomi server in a fresh browser. The public homepage and its released-reader workflow remain separate.

The [v1.0.26 candidate verification](https://github.com/Yumekaz/Yomikura/actions/runs/45620000599) downloaded both pinned components through the Windows wizard, added an original-art book, and resumed page 3 after the app and managed server restarted. The packaged web reader passed setup, first reading, deep-link refresh, and resume across a server restart on Suwayomi v2.4.2373. The checks use disposable runners and synthetic books.

The Windows uninstaller preserves reader data. To free chapter storage before uninstall, clear the selected library's device copies in **Settings → Offline storage**. Server downloads are managed separately by the connected library. The first release containing this installer change must tell v1.0.25 users to upgrade in place so they keep their existing data.

Managed local setup downloads a checksum-verified Java 21.0.13.1 runtime when no supported patched Java is available. Existing releases keep their original runtime until the app is updated. The [Adoptium advisory](https://adoptium.net/news/2026/11/temurin-november-2026-cspu-java4shell/) establishes the Java patch floor.

For a managed Suwayomi upgrade, dispatch **Verify** with **extension_migration** enabled. The Windows runner copies a library populated on the previous pin and checks the library identity, extension catalog, saved chapter data, and acknowledged reading position after migration. The browser must open the server download while the source is unavailable. The installed desktop reader must open its device copy while the server is stopped. The runner uses an original fixture extension and demo artwork.

The v2.3.2243 → v2.4.2373 migration passed with patched Java 21. Mihon's restore work informed the check that readers can find and open retained pages. [Windows migration results](https://github.com/Yumekaz/Yomikura/actions/runs/45533669923) · [Suwayomi hotfix](https://github.com/Suwayomi/Suwayomi-Server/releases/tag/v2.4.2373) · [Mihon report](https://github.com/mihonapp/mihon/issues/2574) · [Mihon fix](https://github.com/mihonapp/mihon/pull/3096) · [Mihon restore implementation](https://github.com/mihonapp/mihon/blob/v0.21.3/app/src/main/java/eu/kanade/tachiyomi/data/backup/restore/BackupRestorer.kt)

## Manual beta matrix

For public testers, use the reproducible journey and privacy guidance in [BETA_TESTING.md](BETA_TESTING.md). Treat reports of unexpected data changes as release-blocking until reproduced or disproved.

Before a public release, manually check the installed app through these paths:

- First launch with no Java available.
- First launch with an existing Java runtime.
- Server unavailable, then server restored.
- Invalid server URL and a valid server URL.
- Extension repository that is empty, unreachable, or returns a certificate error.
- Search, open a title, read pages, close, reopen, and resume.
- Download, cancel, restart, and remove a saved chapter.
- Update over an existing installation while preserving the selected data folder.
- Close the window and confirm the Yomikura and owned backend processes exit.
- Uninstall while preserving the user-selected storage folder.

Record the result and the exact user-facing recovery message. A passing build is not proof that these flows work.

## Release evidence

- Keep the commit SHA and workflow run URL with the release notes.
- Verify that every release has the expected installer assets before announcing it.
- The publish workflow creates a SHA-256 checksum file for each platform and attaches it to the GitHub release.
- Checksum entries use the flat filenames downloaded from GitHub. The final job downloads the attached assets and verifies every checksum before review.
- The scanner includes final packager outputs, not nested staging contents. Recovery from older manifests excludes only the two known Debian intermediates (`control.tar.gz` and `data.tar.gz`), refuses to treat those files as release downloads, and still requires all actual packages and signatures.
- Architecture suffixes added to updater archives are reconciled by their original build digest. Missing, changed or ambiguous uploaded files fail verification; hashes are not regenerated from unverified uploads.
- Run the publish workflow from `main` with the draft tag and original build run to retry verification or promote a reviewed draft. The workflow uses the original package reports and checksums. Enable **Publish the draft after verifying the exact Windows installer and web ZIP** when the release is approved. The promotion step checks both asset digests on GitHub before publishing.
- The final job checks updater versions and repository/tag URLs, compares embedded and attached signatures, and verifies the payload signatures against the configured public key with Minisign. See the [Tauri updater contract](https://v2.tauri.app/plugin/updater/) and [Minisign verification instructions](https://jedisct1.github.io/minisign/).
- The security workflow runs CodeQL, dependency review, secret scanning, and produces an SPDX JSON SBOM artifact. Dependabot tracks npm, Cargo, and workflow-action updates.
- Mark artifacts as unsigned until platform signing and notarization are configured.
- Keep the version in `package.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, and `src-tauri/tauri.conf.json` synchronized.

## Current boundary

Windows and macOS platform trust still depend on external signing credentials. A successful CI build proves compilation and packaging, not SmartScreen or Gatekeeper trust.

The configured updater endpoint follows GitHub's latest stable release. Draft and beta releases do not replace that stable channel. Beta testers should download the newer beta installer manually; an “up to date” result describes the stable channel. Forward automatic installation still requires a newer published stable version to exercise the production endpoint end to end.

The Windows updater skips prerelease versions and manifests explicitly marked as previews. If a check fails, use **Retry update check** in the banner or **Check for Updates** in Settings. The reader remains available while the update feed is unreachable.

For an unpublished candidate, **Verify** accepts **staging_updater** to exercise the production-signed installer with a temporary HTTPS feed. The fresh Windows runner builds an older bootstrap using the existing updater public key. The test first checks rejection of changed installer bytes and then serves the original signed payload. The temporary trust root and bootstrap stay on the runner.

The [control run](https://github.com/Yumekaz/Yomikura/actions/runs/45619257996/job/139227631055) relaunched the app but left its old managed Suwayomi process running. The [corrected rehearsal](https://github.com/Yumekaz/Yomikura/actions/runs/45620000599/job/139228571549) kept the library running after a signature failure, stopped the previous backend on a verified install, and reopened the book at the saved position with its note and download present. The correction is in the app running the updater, so it applies when that app receives a future update. For the already-published v1.0.25, closing the app and installing v1.0.26 in place is the verified transition. Its production-feed update still needs its own check after publication.

The [in-place upgrade](https://github.com/Yumekaz/Yomikura/actions/runs/45620000599/job/139228571450) started from the official v1.0.25 installer and preserved progress, bookmarks, an unsynced note, settings, and saved-page hashes. It then recorded 144 decoded page visits across 48 chapter visits in 10 minutes and 12 seconds, including a separate cancellation, simulated storage-quota failure, retry, and offline restart check. The candidate run also passed 565 unit, 264 browser, and 27 native tests.

### Review a Suwayomi runtime change

Keep the previous runtime and a verified library backup while reviewing a runtime change. Record the upstream revision, patch checksums, and JAR SHA-256 for the proposed runtime. Use the Windows installer and web ZIP built from the same candidate commit for these checks.

1. Run **Verify** with `release_journey=true` to build the candidate installer and matching web ZIP.
2. Run **Verify** with that build's `clean_windows_run` and `library_journey=runtime-transition`. It verifies the proposed JAR against the pinned source and patch checksums. If you supply `patched_runtime_run`, use the run that built the same JAR from those sources.
3. Confirm both package reports pass and record the tested commit, installer checksum, web ZIP checksum, and both runtime checksums. The transition checks library identity, a Local bookmark and note, queued reading progress, device page hashes, the installed fixture extension and its catalog, and the bytes of a server download with its source unavailable. The same fixture checks these after returning to the original runtime. Windows also verifies the staged runtime download.
4. Run `library_journey=runtime-compatibility` against the supported server versions and the proposed runtime. Use the migration and authenticated hosting journeys when the change affects the database, source loading, or sessions. For a schema change that prevents an in-place downgrade, verify recovery from the pre-upgrade data and record the restore procedure before changing the runtime pin.

Use the runtime and package reports from the reviewed candidate when deciding whether the runtime is ready for distribution.

### Windows recovery after installing an older client

An older installer can replace Yomikura even when reading progress uses a newer storage format. In the verified downgrade, v1.0.25 could open the app but its reader could not read the upgraded progress journal.

Close the older app and reinstall the same newer Windows version over the existing installation. Keep Yomikura’s app data and Suwayomi library folder in place. In the test, this recovered the newer note and saved chapter offline and synchronized the pending reading position when the original server returned. The test kept Suwayomi at the same version throughout. [Windows recovery verification](https://github.com/Yumekaz/Yomikura/actions/runs/46610710434/job/142514927357)

### Desktop and browser navigation checks

Use disposable profiles and a known recoverable download on the exact candidate. Record the artifact digest, operating system, WebView version and result for each check.

- Open a saved start screen and an explicit launcher shortcut. Verify that the shortcut wins. Check the right and left sidebar at mixed DPI and both sides of the compact breakpoint. Confirm that a repositioned tab keeps its accessible name with labels hidden.
- Use keyboard search from a book and directly in Settings. Confirm that focus moves to the selected control and returns on close. Check reduced motion, forced colors, a screen reader and physical phone safe areas.
- Hide to tray and reopen, then quit separately from the menu, the tray and the window during a device download. Verify the last durable page after restart. Check an owned server alongside an unrelated Java process. Repeat with Windows Hello enabled.
- Exercise blocked maintenance, a pending managed restore, failed and delayed queue writes, cancellation and a second quit request. Verify that a stopped engine with an unresolved record can exit without clearing that record. Check the no-bridge confirmation during startup.
- Deny settings storage during a reset, then verify the original profile and managed server remain available. Confirm recovery with storage restored. Check that switching profiles discards an in-flight support preview and that failed version lookup leaves the observed connection state intact.

### Backup and device recovery checks

Use independent disposable libraries, synthetic notes and known page hashes. Record the server tag, exact build and backup digests separately from the application logs.

- Export library-only, custom and host archives. Verify the requested sections and restore into a clean target. Check that missing sources and trackers are visible before confirmation.
- Change a server schedule, close every client and leave the server running. Verify a new file after the configured time, then recover its test collection on a clean server. Retain a separate known-good file while testing full or unwritable storage.
- On the exact Windows build verify Basic Auth, Simple Login and UI Login through a reverse-proxy subpath. Test rejection, expiry, switching profiles, cancelled validation, loss of the restore reply and an oversized safety export. Verify that no upload is replayed.
- Reopen a pending restore, try another tab, change the library at the same address and check that writes stay paused until review. Exercise the backup file association and a cancelled OS handoff.
- Stage a device recovery file containing navigation preferences, notes, progress and downloaded pages. Interrupt a write and resume. Compare hashes, check that other editions retain their prior state and verify that no tracker request or download deletion was triggered.
