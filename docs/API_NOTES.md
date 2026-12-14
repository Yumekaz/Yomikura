# Suwayomi Server API Notes

This document contains notes on the Suwayomi Server GraphQL schema and API surface, discovered during Phase 3 of the Yomikura project. 

The checked-in contracts come from direct introspection of the tested Suwayomi servers.

## Discovered Schema Information

- **Endpoint:** `POST /api/graphql`
- **Tooling:** We use `graphql-codegen` along with `graphql-request` to generate our TypeScript SDK.
- **Generated Types:** Our types and SDK are automatically generated to `src/api/graphql/generated/graphql.ts`.

## Versioned compatibility checks

The checked-in schemas come from checksum-verified Suwayomi v2.3.2243 and v2.4.2373 servers running disposable loopback libraries. `pnpm codegen` uses the v2.4.2373 snapshot, so generation works with a stopped server.

The minimum supported GraphQL baseline for existing servers is Suwayomi v2.3.2243. The managed Windows installer uses the pinned v2.4.2373 runtime. Use the managed version or a current compatible Suwayomi release for new setups. The older baseline omits platform details in Settings. Conditional progress writes require a runtime that exposes the corresponding input field.

Run `node scripts/verify-suwayomi-contract.mjs --pinned` to validate both snapshots. The Windows build also checks the running managed server. The same documents cover backup uploads, library identity, recovery matching, progress capability detection, chapter discovery, and the protected library connection probe. Validation checks argument types, nested fields and fragments. Generate the SDK after changing a request document.

Before updating the managed pin, verify the candidate against a populated Local library in both directions. An installed candidate that preserves a chapter file path and source order can keep using the matching saved pages and progress after its display metadata changes. Older records without a confirmed Local path still need the original chapter metadata to match before pending writes can replay.

## Core Queries Implemented

### `ConnectionTest`
*Location: `src/api/graphql/queries/connectionTest.graphql`*

Onboarding checks the Suwayomi name and version before offering the address. A successful probe establishes reachability only. Opening a library also requires reading its identity.
```graphql
query ConnectionTest {
  __typename
  aboutServer { name version }
}
```

### Connecting to protected libraries

The [managed backend policy](MANAGED_BACKEND.md) applies to every runtime change. UI Login is qualified separately from Basic Auth and Simple Login. Check both allowed versions in the native and hosted clients when revising the pin. Verify the [stock login and renewal mutations](https://github.com/Suwayomi/Suwayomi-Server/blob/9f8cc818b5df6d0e7e10e0de415903635d2c04de/server/src/main/kotlin/suwayomi/tachidesk/graphql/mutations/UserMutation.kt) and the [server user model](https://github.com/Suwayomi/Suwayomi-Server/blob/9f8cc818b5df6d0e7e10e0de415903635d2c04de/server/src/main/kotlin/suwayomi/tachidesk/server/user/UserType.kt). The two supported server releases have a single configured library administrator. Treat newer multi-user servers as a separate capability contract requiring verified user identity, per-account storage isolation and permission checks.

UI Login checks the server version and protected category access before sending the form. It verifies protected access again before accepting the result. The client retains its login during a temporary service failure. A rejected renewal requires a new sign-in. A confirmed renewal may retry a read once. Changes that need another attempt require review.

Connection timeout and optional retry belong to the selected remote profile. The timeout applies to each probe and library identity read. A single retry is shared across those reads. Creating a marker is a separate write and never consumes this retry. The alternate address comparison reads one explicitly entered address without credentials. A duplicated marker can indicate a copy. Comparison cannot switch profiles or migrate storage.

## Upcoming Discoveries
As we move into **Phase 4 (Library Flow)** and beyond, this document will be expanded with actual queries for:
- Library Manga retrieval (`getLibrary`)
- Extension Repositories
- Source Browsing
- Reader Chapter Page fetching

*Note: The frontend does NOT perform any content scraping or execution of Android extensions. All data fetching logic passes cleanly through the Suwayomi backend GraphQL API.*

## Library Queries
### \mangas\ query
- Used to fetch the user's library by filtering \inLibrary: { equalTo: true }\.
- Supports fetching by \categoryId\ via the same \ilter\ block.
- Thumbnail URLs can be absolute or relative. If relative, they must be prefixed with the Suwayomi server base URL.

### \categories\ query
- Fetches all user-created library categories.
- Useful for building filter tabs on the library page.

## Manga Details Queries
### \manga(id: Int!)\ query
- Used to fetch detailed metadata for a single manga, including its source, status, and description.
- Fetches all associated chapters in a \ChapterNodeList\.
- \uploadDate\ is returned as a \LongString\ scalar which we explicitly cast to string on the frontend.

## Reader Queries & Mutations
### \fetchChapterPages(input: FetchChapterPagesInput!)\ mutation
- Fetches the array of image URLs for a chapter. Executed on mount as a mutation since it may trigger a source scraping event.
- Reader image rendering should prefer Suwayomi's backend page endpoint and keep returned page URLs as fallback, because some source image hosts block direct browser hotlinking.

### \chapter(id: Int!)\ query
- Used in the reader to fetch the chapter name, current progress (\lastPageRead\), and the sibling chapters (nested under \manga\) to calculate the Next and Previous chapter routing.

### \updateChapter(input: UpdateChapterInput!)\ mutation
- Patches the \isRead\ and \lastPageRead\ properties in the Suwayomi backend to persist user reading progress across sessions.

## Browse Queries & Mutations
### \sources\ query
- Fetches all installed extensions/sources available on the backend. Returns \SourceType\ including \id\ (LongString), \
ame\, \iconUrl\, and \lang\.

### \etchSourceManga(input: FetchSourceMangaInput!)\ mutation
- Fetches manga directly from a source catalog. Requires \source\ ID, \page\ number, and a \	ype\ enum (POPULAR, LATEST, SEARCH). If SEARCH is used, a \query\ string is required. Returns \FetchSourceMangaPayload\ which includes \mangas\ and \hasNextPage\.

### \updateManga(input: UpdateMangaInput!)\ mutation (Toggle Library)
- Used to toggle the \inLibrary\ status of a manga. Used when viewing a newly discovered manga in MangaDetailPage.

## Complete connection collections

On the released v2.3.2243 chapter query, `nodes` contains the full result page while `edges` contains boundary records. Full list consumers use nodes and `pageInfo` for cursor continuation; chapter/category snapshots, history and bulk actions also select node collections. The real four-record response contained four nodes and two edges. [Released implementation](https://github.com/Suwayomi/Suwayomi-Server/blob/v2.3.2243/server/src/main/kotlin/suwayomi/tachidesk/graphql/queries/ChapterQuery.kt#L250-L280).

Updates select `fetchedAt`, `uploadDate` and `manga.inLibraryAt`, with matching date mode and an ID tie-breaker. See the [completion report](RELIABILITY_COMPLETION_2026-10-24.md) for actual timestamp, pagination and native evidence.

## Client progress recovery

Verified on 2026-10-23 with Suwayomi v2.3.2243. The client persists reading intents before attempting `updateChapter`, captures their endpoint, and replays them through a serialized backend worker. Reset/unread are explicit barriers; earlier acknowledgements cannot remove a newer client intent.

`UpdateChapterInput` supports the chapter ID, optional client mutation ID and a patch containing read/bookmark/position fields. It has no expected-version comparison. The client checks current chapter ownership and progress before automatic replay, but that check and the mutation are not an atomic server transaction. Competing server changes require review; perfect simultaneous multi-device conflict resolution is not claimed.

Pending state is independent of a Suwayomi library backup. See [offline progress recovery](RELIABILITY_BATCH_2_2026-10-23.md) for the persistence, conflict and verification contract, including the backend durability limit observed during forced-stop testing.

## Client reader settings

Title-specific preferences are scoped by canonical backend endpoint, live/demo mode and manga ID. Reader controls use the effective title setting and write to that scope; inherited controls edit global defaults. Earlier numeric-only entries are preserved for an explicit owning-server association in Settings → Reader. These client preferences remain separate from Suwayomi library backups. See [reader settings verification](RELIABILITY_BATCH_4_2026-10-23.md).

## Migration contracts

Migration refreshes the destination using `fetchMangaAndChapters(input: { id, fetchManga: true, fetchChapters: true })`. Stored chapter queries alone do not fetch newly discovered source chapters. Complete chapter loading uses `chapters(condition: { mangaId }, first: 200, after: ..., order: [{ by: ID, byType: ASC }])` and checks totals, ownership and cursor progression.

Chapter state, category union and destination membership must be confirmed before a separately selected replacement removes the original from the library. These operations have no shared backend transaction or expected-version guard. Pending client intent is not proof of server confirmation. See [migration verification and limits](RELIABILITY_BATCH_5_2026-10-24.md).

## Tracker binding and verification

`searchTracker(input: { trackerId, query })` provides the remote work selected for `bindTrack(input: { mangaId, trackerId, remoteId, private })`. Preserve `LongString` remote IDs without numeric conversion. `trackProgress({ mangaId })` synchronizes existing bindings; it is not a search or bind operation.

The pinned tracker implementation can catch individual provider errors and return older records. The client verifies each binding through `fetchTrack({ recordId })` before reporting synchronization confirmation. Manual edits refresh the provider first and send only changed fields; local unlink uses `deleteRemoteTrack: false`.

Eligible reading acknowledgements atomically retain a separate tracker retry marker in the progress head. Reading progress can be saved while tracker verification remains pending. See [tracker verification and account limitations](RELIABILITY_BATCH_6_2026-10-24.md).

## Catalog filter contracts

`source(id: ...) { filters }` exposes filter definitions. Default fields need per-type aliases because their union return types differ. `fetchSourceManga(input: { type: SEARCH, query, filters })` applies positional changes; `POPULAR` and `LATEST` do not use those filter changes. Empty-title filtered searches still require `SEARCH`.

The pinned dispatcher supports root checkbox/text/select/tri-state/sort and one group level containing checkbox/text/select/tri-state. Deeper groups and grouped sorts are not applied. Positional snapshots must be checked against current definitions. Preserve explicit false, zero and empty text; omit a null sort change.

Suwayomi v2.3.2243's built-in Local-source search advertises Date sorting but ignores the selected field index. The client disables that known option only for that source/version. See [catalog filter verification and binary evidence](RELIABILITY_BATCH_7_2026-10-24.md).

## Download and device-cache ownership

Live web downloads remain Suwayomi-managed through `enqueueChapterDownload`. Native/device-cache work captures endpoint, live/demo mode and chapter ID before queuing; a profile change cannot retarget a running job or its cancellation/deletion. Local queue persistence must complete before fetching begins.

Completed page metadata retains original page paths, actual network URLs and unique attempt-specific CacheStorage keys separately. The attempt/owner query markers are local storage keys and are never added to a network image request. Cache lookup requires matching endpoint/mode metadata; reference-safe cleanup retains bytes still used by another completed record. Selected-server clearing is scoped to that endpoint/mode, including its identifiable orphan attempts. Live/demo server queue queries also have separate keys.

See [download/cache verification and native limits](RELIABILITY_BATCH_8_2026-10-24.md) and the [current reliability handoff](RELIABILITY_STATUS_2026-10-24.md). Device caches, queue jobs and pending progress are independent of a Suwayomi library backup.

## Backup export and restore

Verified on 2026-10-23 against the pinned Suwayomi v2.3.2243 server using a disposable local-source library.

- `createBackup(input: {}) { url }` returns a download URL. A returned URL does not confirm that Yomikura retained the file. Download, validate and save its bytes before recording success or beginning a protected restore.
- Exported files are gzip-compressed `.tachibk` archives. This batch retains library metadata, history and categories; downloaded pages and Yomikura settings are outside this artifact.
- The server's multipart parser supports top-level upload variables. Use `mutation RestoreBackup($backup: Upload!) { restoreBackup(input: { backup: $backup }) { id status { state mangaProgress totalManga } } }`, an `operations` part with `variables: { backup: null }`, and a `map` part containing `{ "0": ["variables.backup"] }`.
- Mapping `variables.input.backup` leaves the nested field null on this version. The failed real-server response and the corrected successful restore are retained in the reliability validation artifacts.
- Poll `restoreStatus(id: ...)` after receiving the job ID. A submitted job or a polling timeout is not confirmed completion. Only `SUCCESS` confirms completion; `FAILURE` is a server-reported failure.

Source: [v2.3.2243 multipart request parser](https://github.com/Suwayomi/Suwayomi-Server/blob/v2.3.2243/server/src/main/kotlin/suwayomi/tachidesk/graphql/server/JavalinGraphQLRequestParser.kt#L44-L107). See [reliability verification](RELIABILITY_BATCH_1_2026-10-23.md) for local validation and limits.

### Backup ownership and portability

The default manual export includes library entries, collections, chapter progress, bookmarks, reading history and tracking links. Host data is optional. In **Choose backup sections** every flag is sent explicitly. Excluding books also excludes chapters, history and tracking. The stock server can still include collection names when collection memberships are off. A retained custom backup lists the sections requested. This list does not prove that a provider supplied all records.

Use the separate device recovery file for saved pages, pending progress, notes and portable preferences including navigation. Keep the original server backup too. Prefer a recovery file with source identifiers when moving to a rebuilt server. Review unmatched chapters before continuing. Applying a recovered read does not authorize marking other editions, updating a tracker or deleting downloads. Exported files should be stored privately. Yomikura cannot control the device owner's cloud or OS backup policy.

### Scheduling

The device schedule checks for due work while Yomikura is running. The server schedule is independent and uses server time. An external server can create automatic backups with Yomikura closed. On Windows, hiding to the tray can leave a managed server running. Quitting stops it. Server configuration changes are reviewed and read back on the two supported pins. The client does not edit the server filesystem path or send account-specific fields these versions lack.

A saved schedule confirms configuration only. Check an actual file and periodically restore a copy into an isolated library. The [pinned scheduler](https://github.com/Suwayomi/Suwayomi-Server/blob/9f8cc818b5df6d0e7e10e0de415903635d2c04de/server/src/main/kotlin/suwayomi/tachidesk/manga/impl/backup/proto/ProtoBackupExport.kt#L61-L148) uses calendar-day intervals, can start immediately with earlier settings and removes expired automatic files before creating a replacement. A retention setting of zero disables that cleanup. Keep an independent verified copy before changing retention.

### Restore boundaries

Choose a trusted gzip-compressed `.tachibk` file up to 512 MiB. The client checks the gzip stream before server validation. A protected Windows connection has a lower 32 MiB response limit for the required safety download. If that copy exceeds the limit, restore stops before submission. Use the hosted reader for larger archives. Native multipart requests use the selected HTTPS library, fixed operations and the current in-memory sign-in. A rejected or uncertain upload is never automatically resubmitted.

Yomikura records a write pause before submitting a restore. Web Locks coordinate updated tabs in the same storage partition where available. They cannot coordinate other browsers, installations or older clients. Check the server before choosing to keep the current library after an interruption. If an identity changes or is missing, review the destination explicitly. A missing result does not imply that the server rolled back. A successful server job can still skip individual titles. Check the books, progress and missing providers before deleting any recovery copies.

## Extensions Queries & Mutations
### `settings { extensionRepos }` query
- Fetches the configured extension-store/repository URLs exposed by the server's compatibility API.

### \setSettings(input: SetSettingsInput!)\ mutation
- Used to overwrite \extensionRepos\ when adding or deleting a repository URL.

### `fetchExtensions(input: FetchExtensionsInput!)` mutation
- Triggers the backend to refresh all configured extension stores. Current stores use the full `index.json` format; the older minified index may contain only compatibility notices.

### \extensions\ query
- Fetches the compiled catalog of all available extensions. Returns \ExtensionType\ including \pkgName\, \
ame\, \lang\, \isNsfw\, \isInstalled\, \iconUrl\, and \ersionName\.

### \updateExtension(input: UpdateExtensionInput!)\ mutation
- Used to install or uninstall an extension by its \pkgName\ (passed as \id\).
