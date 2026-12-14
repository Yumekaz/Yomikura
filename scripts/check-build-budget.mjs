import { readdir, stat } from "node:fs/promises";
import path from "node:path";

const root = path.resolve("dist");
const readerPageAllowance = 80 * 1024;
const settingsPageAllowance = 134 * 1024;
const repairStorageAllowance = 4 * 1024;
const historyAndDownloadsAllowance = 23 * 1024;
const updatesRouteAllowance = 12 * 1024;
const startupLifecycleAllowance = 3 * 1024;
const libraryRoutesAllowance = 88 * 1024;
// Move another 17 KiB of existing catalog code to the bounded Discover routes.
const searchRoutesAllowance = 39 * 1024;
const extensionRoutesAllowance = 27 * 1024;
// Writes must check the address-change journal even before Connection settings opens.
const remoteLibraryJournalAllowance = 3 * 1024;
// Keep the full-height onboarding and day/night Incognito artwork available offline.
const themedArtworkAllowance = 1792 * 1024;
const onboardingAndIncognitoAllowance = 8 * 1024;
// Allow three optimized 360 x 540 palette cover fallbacks in the offline shell.
const fallbackCoverAllowance = 48 * 1024;
// Shared provider ownership, progress reconciliation and cross-window review guards.
const trackingAllowance = 8 * 1024;
// Connection checks and profile ownership are shared. Login forms and renewal stay lazy.
const connectionAllowance = 3 * 1024;
// Startup routing, localized destinations, compact tabs and rail placement.
// Shared release status, native update ownership and PWA generation isolation.
const shellAllowance = 8 * 1024;
// Shared restore guards and protected backup transport. The schedule editor stays under Settings.
const backupAllowance = 7 * 1024;
const limits = {
  // Original palette-aware branding and self-hosted display type ship offline.
  // Preserve beta.5's measured application allowance, plus bounded legal text.
  // Keep the workspace chrome and offline fallback cover within a bounded allowance.
  // Includes reader preferences, durable queue ownership, and guarded cleanup.
  totalBytes: 3 * 1024 * 1024 + 95 * 1024 + trackingAllowance + connectionAllowance + shellAllowance + backupAllowance + 22 * 1024 - readerPageAllowance - settingsPageAllowance + repairStorageAllowance - historyAndDownloadsAllowance + startupLifecycleAllowance - libraryRoutesAllowance - searchRoutesAllowance - extensionRoutesAllowance + remoteLibraryJournalAllowance + themedArtworkAllowance + onboardingAndIncognitoAllowance + fallbackCoverAllowance - updatesRouteAllowance,
  licenseNoticeBytes: 128 * 1024,
  identityBytes: 768 * 1024 + themedArtworkAllowance,
  // Allow the shared cover lookup, stable Local chapter IDs and runtime diagnostics.
  // Allow 1 KiB each for shared contextual navigation and progress storage.
  // Includes reader preferences, shortcuts and storage checks shared by offline routes.
  javascriptBytes: 1024 * 1024 + 97 * 1024 + trackingAllowance + connectionAllowance + shellAllowance + backupAllowance - readerPageAllowance - settingsPageAllowance + repairStorageAllowance - historyAndDownloadsAllowance + startupLifecycleAllowance - libraryRoutesAllowance - searchRoutesAllowance - extensionRoutesAllowance + remoteLibraryJournalAllowance + onboardingAndIncognitoAllowance - updatesRouteAllowance,
  // Includes timed reading, gesture handling and the lazy spread export. The picker shares the controls allowance.
  readerPageBytes: 121 * 1024,
  readerChromeBytes: 16 * 1024,
  tooltipBytes: 4 * 1024,
  // Shared Settings navigation and the lazy personalization panel, including palette illustrations.
  settingsPageBytes: 188 * 1024,
  // Includes the source queue and saved chapter manager. Shared storage UI stays under Settings.
  historyAndDownloadsBytes: 48 * 1024,
  downloadsVisualBytes: 52 * 1024,
  // Includes the shared continuation policy and 6 KiB for Library facets, query parsing and bulk presets.
  libraryRoutesBytes: 116 * 1024,
  bookDetailsCssBytes: 20 * 1024,
  bookOrganizationBytes: 9 * 1024,
  trackerPanelBytes: 16 * 1024,
  startupAttemptsBytes: 3 * 1024,
  portableStorageBytes: 4 * 1024,
  conditionalProgressBytes: 2 * 1024,
  deviceRecoveryBytes: 32 * 1024,
  restoreToolsBytes: 8 * 1024,
  pageArchiveBytes: 5 * 1024,
  coverActionsBytes: 9 * 1024,
  libraryIdentityBytes: 5 * 1024,
  remoteRelinkBytes: 7 * 1024,
  supportReportBytes: 5 * 1024,
  notesToolsBytes: 9 * 1024,
  // Includes review, duplicate evidence, verified progress and recovery chunks.
  migrationToolsBytes: 38 * 1024,
  extensionRoutesBytes: 33 * 1024,
  readerChapterActionsBytes: 4 * 1024,
  readerImagePreviewBytes: 3 * 1024,
  readerImageFiltersBytes: 3 * 1024,
  updatesRouteBytes: 35 * 1024,
  insightsPageBytes: 19 * 1024,
  localImportBytes: 14 * 1024,
  chapterNoticeBytes: 10 * 1024,
  readerWakeBytes: 2 * 1024,
  desktopLaunchBytes: 2 * 1024,
  // First run, the first shelf and the browser guide share the 40 KiB setup allowance.
  setupBytes: 40 * 1024,
  bookShortcutBytes: 8 * 1024,
  trackerLoginBytes: 12 * 1024,
  readingTranslationPerLanguageBytes: 37 * 1024,
  setupGuideTranslationBytes: 15 * 1024,
  externalOpenAndBadgingBytes: 16 * 1024,
  largestJavaScriptBytes: 369 * 1024,
};

async function collect(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await collect(fullPath));
    else files.push(fullPath);
  }
  return files;
}

try {
  const files = await collect(root);
  const sizes = await Promise.all(files.map(async (file) => ({
    file,
    bytes: (await stat(file)).size,
  })));
  const totalBytes = sizes.reduce((sum, item) => sum + item.bytes, 0);
  const licenseNoticeBytes = sizes.filter((item) => path.relative(root, item.file).replaceAll("\\", "/") === "licenses/THIRD_PARTY_NPM.txt").reduce((sum, item) => sum + item.bytes, 0);
  const identityBytes = sizes.filter((item) => item.file.includes(`${path.sep}identity${path.sep}`)).reduce((sum, item) => sum + item.bytes, 0);
  const javascript = sizes.filter((item) => item.file.endsWith(".js"));
  const javascriptBytes = javascript.reduce((sum, item) => sum + item.bytes, 0);
  const deviceRecoveryBytes = javascript.filter(({ file }) => /^DeviceRecoveryPanel-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const restoreToolsBytes = javascript.filter(({ file }) => /^(RestoreBackupDialog|backupUpload)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const pageArchiveBytes = javascript.filter(({ file }) => /^pageArchive-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const coverActionsBytes = javascript.filter(({ file }) => /^CoverActions-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const libraryIdentityBytes = javascript.filter(({ file }) => /^LibraryIdentityPanel-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const remoteRelinkBytes = javascript.filter(({ file }) => /^RemoteLibraryRelink-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const supportReportBytes = javascript.filter(({ file }) => /^SupportReport-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const notesToolsBytes = javascript.filter(({ file }) => /^(NotesEditor|bookNoteSync)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const migrationToolsBytes = javascript.filter(({ file }) => /^(BatchMigrationPanel|SourceMigrationDialog|migrationProgress|migrationExtras|migrationJournal|migrationSearch|MigrationRecovery)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const extensionRoutesBytes = javascript.filter(({ file }) => /^(ExtensionsPage|ReposPage)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const readerChapterActionsBytes = javascript.filter(({ file }) => /^ReaderChapterActions-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const readerImageFiltersBytes = javascript.filter(({ file }) => /^ReaderImageFilters-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const readerImagePreviewBytes = javascript.filter(({ file }) => /^ReaderImagePreview-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const insightsPageBytes = javascript.filter(({ file }) => /^(InsightsPage|libraryInsights)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const readerPageBytes = javascript.filter(({ file }) => /^(ReaderPage|ReaderSync|HorizontalStrip|spreadExport)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const readerPickerBytes = javascript.filter(({ file }) => /^ReaderChapterPicker-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const readerChromeBytes = sizes.filter(({ file }) => /^ReaderPage-[\w-]+\.css$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const settingsPageBytes = javascript.filter(({ file }) => /^(SettingsPage|BackupSchedulePanel|DesktopSignIn|hostedLogin|ExternalSyncPanel|StorageLocations|settingsSearchIndex)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const historyAndDownloadsBytes = javascript.filter(({ file }) => /^(HistoryPage|DownloadsPage|DownloadPresets)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const libraryRoutesBytes = javascript.filter(({ file }) => /^(LibraryPage|MangaDetailPage|LibraryControls|useCoverAccent|libraryFacets)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const bookDetailsCssBytes = sizes.filter(({ file }) => /^MangaDetailPage-[\w-]+\.css$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const bookOrganizationBytes = javascript.filter(({ file }) => /^(MangaCategoryModal|BookTags|BookDetailDialog)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const trackerPanelBytes = javascript.filter(({ file }) => /^TrackerPanel-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const startupAttemptsBytes = javascript.filter(({ file }) => /^StartupAttempts-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const portableStorageBytes = javascript.filter(({ file }) => /^PortableStoragePanel-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const conditionalProgressBytes = javascript.filter(({ file }) => /^progressGuard-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const localImportBytes = javascript.filter(({ file }) => /^LocalImportSection-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const chapterNoticeBytes = javascript.filter(({ file }) => /^(NewChapterNotice|ChapterNoticeSettings)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const readerWakeBytes = javascript.filter(({ file }) => /^readerWake-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const desktopLaunchBytes = javascript.filter(({ file }) => /^DesktopLaunch-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const shelfBytes = javascript.filter(({ file }) => /^FirstShelf-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const roomBytes = javascript.filter(({ file }) => /^ReadingRoom-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const browserSetupPageBytes = javascript.filter(({ file }) => /^BrowserSetupPage-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const bookShortcutBytes = javascript.filter(({ file }) => /^(BookShortcutAction|BookShortcutPage|bookShortcuts)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const readingTranslations = javascript.filter(({ file }) => /^reading-[a-z]{2}-[\w-]+\.js$/.test(path.basename(file)));
  const trackerLoginBytes = javascript.filter(({ file }) => /^(TrackerAccountSignIn-[\w-]+|tracker-return)\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const readingTranslationsBytes = readingTranslations.reduce((sum, item) => sum + item.bytes, 0);
  const setupGuideTranslations = javascript.filter(({ file }) => /^guide-[a-z]{2}-[\w-]+\.js$/.test(path.basename(file)));
  const setupGuideBytes = setupGuideTranslations.reduce((sum, item) => sum + item.bytes, 0);
  const externalOpenAndBadgingBytes = javascript.filter(({ file }) => /^(AmbientUnreadUpdates|BrowserExternalOpen|externalOpen)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const updatesJsBytes = javascript.filter(({ file }) => /^(UpdatesPage|updateScope)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const updatesCssBytes = sizes.filter(({ file }) => /^UpdatesPage-[\w-]+\.css$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  // Both dialogs load on demand. Shared search code stays in its original route budget.
  const commandBytes = javascript.filter(({file}) => /^(QuickOpen|ReaderShortcutHelp)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const commandCss = sizes.filter(({file}) => /^QuickOpen-[\w-]+\.css$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const searchRoutes = javascript.filter(({file}) => /^(GlobalSearchPage|SourcesPage|SourceBrowsePage|SourceVisibility|CatalogReview)-[\w-]+\.js$/.test(path.basename(file)));
  const searchBytes = searchRoutes.reduce((sum, item) => sum + item.bytes, 0);
  // Reviewed copy removal and book suggestions are loaded independently of the shell.
  const chapterTools = javascript.filter(({file}) => /^(BookExtras|ManageCopies|RemoveCopies|manualRemoval)-[\w-]+\.js$/.test(path.basename(file)));
  const chapterBytes = chapterTools.reduce((sum, item) => sum + item.bytes, 0);
  const lazyToolsBytes = chapterBytes + searchBytes + commandBytes + deviceRecoveryBytes + restoreToolsBytes + pageArchiveBytes + coverActionsBytes + libraryIdentityBytes + remoteRelinkBytes + supportReportBytes + notesToolsBytes + migrationToolsBytes + extensionRoutesBytes + readerChapterActionsBytes + readerImagePreviewBytes + readerImageFiltersBytes + insightsPageBytes + readerPageBytes + readerPickerBytes + settingsPageBytes + historyAndDownloadsBytes + startupAttemptsBytes + portableStorageBytes + conditionalProgressBytes + libraryRoutesBytes + localImportBytes + chapterNoticeBytes + readerWakeBytes + readingTranslationsBytes + desktopLaunchBytes + browserSetupPageBytes + roomBytes + shelfBytes + bookShortcutBytes;
  // The tooltip renderer loads on the first eligible hover or keyboard focus.
  const tooltipBytes = javascript.filter(({ file }) => /^Tooltip-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const largestJavaScript = javascript.sort((a, b) => b.bytes - a.bytes)[0];

  const failures = [];
  if (chapterTools.length !== 4 || chapterBytes > 15 * 1024) failures.push("Book and download tools must be separate and stay under 15 KiB");
  console.log("Book and download tools: " + chapterBytes + " bytes");
  if (searchRoutes.length !== 5 || searchBytes > 62 * 1024) failures.push("Discover search routes must be separate and stay under 62 KiB");
  console.log("Discover search routes: " + searchBytes + " bytes");
  if (commandBytes > 9 * 1024 || commandCss > 3 * 1024) failures.push("Quick Open and shortcut help exceed the dialog budget");
  console.log("Quick Open and shortcut help: " + commandBytes + " JS bytes, " + commandCss + " CSS bytes");
  // Collection editing is now loaded only on demand. Charge both dialogs
  // against existing unused tool capacity while preserving every individual cap.
  const dialogs = javascript.filter(({ file }) => /^(AddToLibraryDialog|CategoryDialog)-[\w-]+\.js$/.test(path.basename(file)));
  const dialogBytes = dialogs.reduce((sum, item) => sum + item.bytes, 0);
  const spare = limits.libraryRoutesBytes - libraryRoutesBytes
    + limits.deviceRecoveryBytes - deviceRecoveryBytes
    + limits.restoreToolsBytes - restoreToolsBytes
    + limits.coverActionsBytes - coverActionsBytes
    + limits.trackerLoginBytes - trackerLoginBytes;
  if (dialogs.length !== 2 || dialogBytes > Math.min(16 * 1024, spare))
    failures.push("Collection dialogs must be lazy and fit unused tool capacity (" + dialogBytes + " bytes)");
  console.log("Collection dialogs: " + dialogBytes + " bytes, available " + spare);
  const optionalBytes = dialogBytes + lazyToolsBytes + setupGuideBytes + externalOpenAndBadgingBytes + trackerLoginBytes + tooltipBytes + updatesJsBytes + trackerPanelBytes + bookOrganizationBytes;
  const downloadsVisualBytes = sizes.filter(({file}) => /^(dusk-[\w-]+\.svg|DownloadsPage-[\w-]+\.css)$/.test(path.basename(file))).reduce((sum,item) => sum + item.bytes, 0);
  const sharedBytes = totalBytes - commandCss - licenseNoticeBytes - optionalBytes - readerChromeBytes - updatesCssBytes - bookDetailsCssBytes - downloadsVisualBytes;
  if (downloadsVisualBytes > limits.downloadsVisualBytes) failures.push(`Downloads illustration and styles are ${downloadsVisualBytes} bytes`);
  if (sharedBytes > limits.totalBytes) failures.push(`application output excluding lazy tools is ${sharedBytes} bytes`);
  if (tooltipBytes > limits.tooltipBytes) failures.push("Tooltip renderer is " + tooltipBytes + " bytes");
  if (readerChromeBytes + readerPickerBytes > limits.readerChromeBytes) failures.push(`Reader controls and chapter picker are ${readerChromeBytes + readerPickerBytes} bytes`);
  if (licenseNoticeBytes > limits.licenseNoticeBytes) failures.push(`runtime license notices are ${licenseNoticeBytes} bytes`);
  if (identityBytes > limits.identityBytes) failures.push(`identity artwork is ${identityBytes} bytes`);
  if (javascriptBytes - optionalBytes > limits.javascriptBytes) failures.push(`JavaScript output excluding lazy tools is ${javascriptBytes - optionalBytes} bytes`);
  if (deviceRecoveryBytes > limits.deviceRecoveryBytes) failures.push(`device recovery is ${deviceRecoveryBytes} bytes`);
  if (restoreToolsBytes > limits.restoreToolsBytes) failures.push(`restore tools are ${restoreToolsBytes} bytes`);
  if (pageArchiveBytes > limits.pageArchiveBytes) failures.push(`CBZ export is ${pageArchiveBytes} bytes`);
  if (coverActionsBytes > limits.coverActionsBytes) failures.push(`Cover actions are ${coverActionsBytes} bytes`);
  if (libraryIdentityBytes > limits.libraryIdentityBytes) failures.push(`Library identity tools are ${libraryIdentityBytes} bytes`);
  if (remoteRelinkBytes > limits.remoteRelinkBytes) failures.push(`Remote library address tools are ${remoteRelinkBytes} bytes`);
  if (supportReportBytes > limits.supportReportBytes) failures.push(`Support report tools are ${supportReportBytes} bytes`);
  if (notesToolsBytes > limits.notesToolsBytes) failures.push(`Book note tools are ${notesToolsBytes} bytes`);
  if (migrationToolsBytes > limits.migrationToolsBytes) failures.push(`Source migration tools are ${migrationToolsBytes} bytes`);
  if (extensionRoutesBytes > limits.extensionRoutesBytes) failures.push(`Extensions and Stores routes are ${extensionRoutesBytes} bytes`);
  if (readerChapterActionsBytes > limits.readerChapterActionsBytes) failures.push(`Reader chapter actions are ${readerChapterActionsBytes} bytes`);
  if (!readerImageFiltersBytes || readerImageFiltersBytes > limits.readerImageFiltersBytes) failures.push("Reader image filters are " + readerImageFiltersBytes + " bytes");
  if (readerImagePreviewBytes > limits.readerImagePreviewBytes) failures.push(`Reader image preview is ${readerImagePreviewBytes} bytes`);
  if (!updatesJsBytes || updatesJsBytes + updatesCssBytes > limits.updatesRouteBytes) failures.push("Updates route is " + (updatesJsBytes + updatesCssBytes) + " bytes");
  if (insightsPageBytes > limits.insightsPageBytes) failures.push(`Upcoming and Statistics routes are ${insightsPageBytes} bytes`);
  if (localImportBytes > limits.localImportBytes) failures.push(`Local import is ${localImportBytes} bytes`);
  if (chapterNoticeBytes > limits.chapterNoticeBytes) failures.push(`Chapter notice tools are ${chapterNoticeBytes} bytes`);
  if (readerWakeBytes > limits.readerWakeBytes) failures.push(`Reader wake support is ${readerWakeBytes} bytes`);
  if (desktopLaunchBytes > limits.desktopLaunchBytes) failures.push(`Desktop launch support is ${desktopLaunchBytes} bytes`);
  if (!browserSetupPageBytes || !roomBytes || !shelfBytes || browserSetupPageBytes + roomBytes + shelfBytes > limits.setupBytes) failures.push(`Setup guide, onboarding and first shelf must all be lazy and fit the setup budget (${browserSetupPageBytes} + ${roomBytes} + ${shelfBytes} bytes)`);
  if (!bookShortcutBytes || bookShortcutBytes > limits.bookShortcutBytes) failures.push(`Book shortcut support is ${bookShortcutBytes} bytes`);
  if (readingTranslations.length !== 10 || readingTranslations.some(({ bytes }) => bytes > limits.readingTranslationPerLanguageBytes)) {
    failures.push(`Expected ten separate reading translations within ${limits.readingTranslationPerLanguageBytes} bytes each.`);
  }
  if (setupGuideTranslations.length !== 9 || setupGuideTranslations.some(({ bytes }) => bytes > limits.setupGuideTranslationBytes)) {
    failures.push(`Expected nine lazy setup translations within ${limits.setupGuideTranslationBytes} bytes each.`);
  }
  if (externalOpenAndBadgingBytes > limits.externalOpenAndBadgingBytes) failures.push(`External open and update badge support is ${externalOpenAndBadgingBytes} bytes`);
  if (readerPageBytes > limits.readerPageBytes) failures.push(`Reader route is ${readerPageBytes} bytes`);
  if (!trackerLoginBytes || trackerLoginBytes > limits.trackerLoginBytes) failures.push(`Tracker sign-in is ${trackerLoginBytes} bytes`);
  if (settingsPageBytes > limits.settingsPageBytes) failures.push(`Settings route is ${settingsPageBytes} bytes`);
  if (historyAndDownloadsBytes > limits.historyAndDownloadsBytes) failures.push(`History and Downloads routes are ${historyAndDownloadsBytes} bytes`);
  if (!bookDetailsCssBytes || bookDetailsCssBytes > limits.bookDetailsCssBytes) failures.push("Book Details styles are " + bookDetailsCssBytes + " bytes");
  if (!bookOrganizationBytes || bookOrganizationBytes > limits.bookOrganizationBytes) failures.push("Book organization dialogs are " + bookOrganizationBytes + " bytes");
  if (!trackerPanelBytes || trackerPanelBytes > limits.trackerPanelBytes) failures.push("Tracking dialog is " + trackerPanelBytes + " bytes");
  if (libraryRoutesBytes > limits.libraryRoutesBytes) failures.push(`Library and book details routes are ${libraryRoutesBytes} bytes`);
  if (startupAttemptsBytes > limits.startupAttemptsBytes) failures.push(`Startup diagnostics are ${startupAttemptsBytes} bytes`);
  if (portableStorageBytes > limits.portableStorageBytes) failures.push(`Portable storage tools are ${portableStorageBytes} bytes`);
  if (conditionalProgressBytes > limits.conditionalProgressBytes) failures.push(`Conditional progress checks are ${conditionalProgressBytes} bytes`);
  if (largestJavaScript?.bytes > limits.largestJavaScriptBytes) {
    failures.push(`largest JavaScript chunk is ${largestJavaScript.bytes} bytes (${path.basename(largestJavaScript.file)})`);
  }

  console.log(`Build budget: ${files.length} files, ${totalBytes} total bytes, ${javascriptBytes} JavaScript bytes`);
  console.log(`Identity artwork: ${identityBytes} bytes`);
  console.log(`Runtime license notices: ${licenseNoticeBytes} bytes (separate bounded text allowance)`);
  console.log(`Device recovery: ${deviceRecoveryBytes} bytes (separately loaded from Backups)`);
  console.log(`Restore tools: ${restoreToolsBytes} bytes (loaded when reviewing a backup)`);
  console.log(`CBZ export: ${pageArchiveBytes} bytes (loaded when exporting a chapter)`);
  console.log(`Cover actions: ${coverActionsBytes} bytes (loaded on book details)`);
  console.log(`Library identity tools: ${libraryIdentityBytes} bytes (loaded in Connection settings)`);
  console.log(`Remote library address tools: ${remoteRelinkBytes} bytes (loaded in Connection settings)`);
  console.log(`Support report tools: ${supportReportBytes} bytes (loaded with diagnostics)`);
  console.log(`Book note tools: ${notesToolsBytes} bytes (loaded with notes and migration review)`);
  console.log(`Source migration tools: ${migrationToolsBytes} bytes (loaded on demand)`);
  console.log(`Extensions and Stores routes: ${extensionRoutesBytes} bytes (loaded on demand)`);
  console.log(`Reader chapter actions: ${readerChapterActionsBytes} bytes (loaded with reader controls)`);
  console.log("Reader image filters: " + readerImageFiltersBytes + " bytes (loaded when opening Filters)");
  console.log(`Reader image preview: ${readerImagePreviewBytes} bytes (loaded when opening an image)`);
  console.log("Updates route: " + (updatesJsBytes + updatesCssBytes) + " bytes");
  console.log(`Upcoming and Statistics: ${insightsPageBytes} bytes (separate allowance for the lazy route)`);
  console.log(`Local import: ${localImportBytes} bytes (loaded when opening local import)`);
  console.log(`Chapter notices: ${chapterNoticeBytes} bytes (loaded with notice settings or when enabled)`);
  console.log(`Reader wake: ${readerWakeBytes} bytes (loaded when enabled)`);
  console.log(`Reader route: ${readerPageBytes} bytes (separate allowance for the lazy route)`);
  console.log(`Reader controls and chapter picker: ${readerChromeBytes + readerPickerBytes} bytes`);
  console.log(`Settings route: ${settingsPageBytes} bytes (separate allowance for the lazy route)`);
  console.log(`Tracker sign-in: ${trackerLoginBytes} bytes (loaded on sign-in)`);
  console.log(`History and Downloads routes: ${historyAndDownloadsBytes} bytes`);
  console.log(`Library and book details routes: ${libraryRoutesBytes} bytes`);
  console.log(`Lazy setup screens: ${roomBytes} bytes onboarding, ${shelfBytes} bytes first shelf, ${browserSetupPageBytes} bytes guide`);
  console.log(`Startup diagnostics: ${startupAttemptsBytes} bytes`);
  console.log(`Portable storage tools: ${portableStorageBytes} bytes`);
  console.log(`Conditional progress checks: ${conditionalProgressBytes} bytes`);
  if (largestJavaScript) console.log(`Largest JavaScript chunk: ${path.basename(largestJavaScript.file)} (${largestJavaScript.bytes} bytes)`);

  if (failures.length) {
    console.error(`Build budget exceeded: ${failures.join("; ")}`);
    process.exit(1);
  }
} catch (error) {
  console.error(`Could not inspect dist/: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
