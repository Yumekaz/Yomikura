import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rename, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import path from "node:path";
import { checkoutRoot } from "./releases.mjs";
import { patchedSuwayomi } from "../../scripts/fixtures/patched-suwayomi.mjs";
import { olderRuntime, stockRuntime } from "../../scripts/fixtures/suwayomi-runtime-pins.mjs";

const candidate = process.env.YOMIKURA_CANDIDATE_WEB === '1';
const libraryJourney = candidate ? process.env.YOMIKURA_LIBRARY_JOURNEY : undefined;
if (candidate) assert.equal(process.env.GITHUB_ACTIONS, 'true');
const build = JSON.parse(await readFile(path.join(checkoutRoot, candidate ? '.cache/candidate-web/build.json' : '.cache/public-site-current-build.json'), 'utf8'));
const require = createRequire(path.join(build.source, "package.json"));
const { chromium, firefox, webkit, expect } = require("@playwright/test");
const engine = process.env.YOMIKURA_TEST_BROWSER ?? "chromium";
const browserType = { chromium, firefox, webkit }[engine];
assert.ok(browserType, "Choose Chromium, Firefox or WebKit.");
const startsPatched = ['patched-chapter-metadata', 'patched-local-covers'].includes(libraryJourney);
const patched = (startsPatched || ['runtime-transition', 'runtime-direct', 'runtime-compatibility'].includes(libraryJourney))
  ? await patchedSuwayomi() : undefined;
const patchedRuntime = patched ? { ...stockRuntime, label: 'patched-current', sha256: patched.sha256, jar: patched.jar } : null;
const runtimes = !candidate ? JSON.parse(await readFile(new URL("./server-runtimes.json", import.meta.url), "utf8"))
  : libraryJourney === 'runtime-compatibility' ? [stockRuntime, patchedRuntime, olderRuntime]
  : [startsPatched ? patchedRuntime : stockRuntime];
const mihon = candidate && process.env.YOMIKURA_MIHON_FIXTURE ? await import("../../scripts/fixtures/mihon-migration.mjs") : null;
for (const runtime of runtimes) {
  await verifyRuntime(runtime);
  if (mihon) await verifyRuntime(runtime, mihon);
}

async function writePassReport(root, report) {
  const contents = JSON.stringify(report, null, 2);
  await writeFile(path.join(root, "result.json"), contents);
  if (candidate && process.env.YOMIKURA_WEB_REPORT) await writeFile(process.env.YOMIKURA_WEB_REPORT, contents);
}

async function verifyRuntime(runtime, migration) {
const { version, sha256 } = runtime;
const cache = process.env.SUWAYOMI_CACHE || path.join(checkoutRoot, ".cache/site-server-deps"); await mkdir(cache, { recursive: true });
assert.match(version, /^\d+\.\d+\.\d+$/); assert.match(sha256, /^[a-f0-9]{64}$/);
const jarName = `Suwayomi-Server-v${version}.jar`, expected = sha256;
const jar = runtime.jar ?? path.join(cache, jarName);
async function digest(file) { const hash = createHash("sha256"); for await (const bytes of createReadStream(file)) hash.update(bytes); return hash.digest("hex"); }
if (!runtime.jar && (!await stat(jar).catch(() => null) || await digest(jar) !== expected)) {
  if (await stat(jar).catch(() => null)) await rename(jar, jar + `.unverified-${Date.now()}`);
  const part = jar + `.part-${Date.now()}`;
  const response = await fetch(`https://github.com/Suwayomi/Suwayomi-Server/releases/download/v${version}/${jarName}`, { signal: AbortSignal.timeout(180000) });
  assert.ok(response.ok && response.body, `Pinned server download returned HTTP ${response.status}`);
  await pipeline(Readable.fromWeb(response.body), createWriteStream(part));
  assert.equal(await digest(part), expected, "Pinned server SHA-256 differs; failed bytes are retained");
  await rename(part, jar);
}
const parent = path.join(checkoutRoot, ".cache/web-guide-live"); await mkdir(parent, { recursive: true });
const root = await mkdtemp(path.join(parent, `library-${version}-`));
const scheduleJourney = libraryJourney === "schedule-reader-inventory"
  ? await import("../../scripts/fixtures/schedule-reader-journey.mjs") : undefined;
if (scheduleJourney) await scheduleJourney.prepareScheduleServer(root);
await cp(build.webRoot, path.join(root, "webUI"), { recursive: true });
if (migration) {
  await migration.seedMihonLocalPages(root, build.source);
} else if (!libraryJourney || libraryJourney === "off") {
  const chapter = path.join(root, "local/Web Guide Story/Chapter 1"); await mkdir(chapter, { recursive: true });
  await cp(path.join(build.source, "public/demo/moonlit-courier-page.webp"), path.join(chapter, "001.webp"));
  await cp(path.join(build.source, "public/demo/paper-garden-page.webp"), path.join(chapter, "002.webp"));
  await cp(path.join(build.source, "public/demo/moonlit-courier-page.webp"), path.join(chapter, "003.webp"));
  await cp(path.join(build.source, "public/demo/paper-garden-page.webp"), path.join(chapter, "004.webp"));
  await cp(path.join(build.source, "public/demo/moonlit-courier.webp"), path.join(root, "local/Web Guide Story/cover.webp"));
}
const log = createWriteStream(path.join(root, "server.log"));
const java = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, "bin", process.platform === "win32" ? "java.exe" : "java") : "java";
const origin = "http://127.0.0.1:4599";
let child, exit, exited = false, spawnError, browser, page;
const reliabilityJourney = libraryJourney === "offline-migration-restore";
const searchReaderJourney = libraryJourney === "library-search-reader";
const pageToolsJourney = libraryJourney === "updates-pins-page-tools";
const resetJourney = libraryJourney === "reset-navigation";
const localPowerJourney = libraryJourney === "local-power-notices";
let profile;
function startServer(selectedJar = jar) {
exited = false; spawnError = undefined;
child = spawn(java, ["-Xmx512m", "-XX:ActiveProcessorCount=2", ...(reliabilityJourney ? [`-Dyomikura.fixture.origin=${origin}`] : []), `-Dsuwayomi.tachidesk.config.server.rootDir=${root}`, "-Dsuwayomi.tachidesk.config.server.port=4599", "-Dsuwayomi.tachidesk.config.server.ip=127.0.0.1", "-Dsuwayomi.tachidesk.config.server.webUIFlavor=CUSTOM", "-Dsuwayomi.tachidesk.config.server.webUIEnabled=true", "-Dsuwayomi.tachidesk.config.server.initialOpenInBrowserEnabled=false", "-Dsuwayomi.tachidesk.config.server.kcefEnabled=false", "-jar", selectedJar], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
child.stdout.pipe(log, { end: false }); child.stderr.pipe(log, { end: false });
exit = new Promise((resolve) => child.once("exit", () => { exited = true; resolve(); }));
child.once("error", (error) => { spawnError = error; });
}
async function readyServer() {
  const deadline = Date.now() + 180000;
  while (true) {
    if (spawnError) throw spawnError;
    assert.equal(exited, false, "Pinned test server exited; inspect retained server.log");
    const response = await fetch(origin + "/api/graphql", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query: "{ aboutServer { version } }" }), signal: AbortSignal.timeout(2000) }).catch(() => null);
    if (response?.ok && (await response.json()).data?.aboutServer?.version) break;
    assert.ok(Date.now() < deadline, "Pinned CUSTOM WebUI server did not become ready"); await delay(500);
  }
}
async function stopServer(requireGraceful = false) {
  if (exited || !child) return;
  child.kill("SIGTERM");
  const graceful = await Promise.race([exit.then(() => true), delay(15000).then(() => false)]);
  if (!graceful) { child.kill("SIGKILL"); await exit; }
  assert.ok(graceful || !requireGraceful, "Server did not stop gracefully; restart preservation is not proven");
}
const viewportOptions = { viewport: { width: 1440, height: 980 }, reducedMotion: "reduce" };
async function openPersistentReader() {
  profile ??= await mkdtemp(path.join(process.env.RUNNER_TEMP, "yomikura-offline-browser-"));
  browser = await browserType.launchPersistentContext(profile, { ...viewportOptions, headless: !localPowerJourney && !["reader-launch", "locale-open-updates", "reader-language-share"].includes(libraryJourney) });
  page = browser.pages()[0] ?? await browser.newPage();
  return page;
}
async function openReader(libraryExists = false) {
  if (reliabilityJourney || searchReaderJourney || pageToolsJourney || localPowerJourney || ["language-accessibility", "window-language", "reader-launch", "locale-open-updates", "reader-language-share"].includes(libraryJourney)) await openPersistentReader();
  else {
    browser = await chromium.launch();
    const context = await browser.newContext(viewportOptions);
    page = await context.newPage();
  }
  await page.goto(origin + "/setup");
  await expect(page.getByRole("heading", { name: "Your browser. Your reading room.", exact: true })).toBeVisible({ timeout: 30000 });
  await page.getByLabel("Your Suwayomi address", { exact: true }).fill(origin);
  await page.getByRole("button", { name: "Connect my library", exact: true }).click();
  await expect(page.getByText(libraryExists ? "Your current library is connected." : "Your library is connected. Next, choose your sources below.", { exact: true })).toBeVisible({ timeout: 30000 });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 45000 }).toBe(true);
  await expect(page.getByText(/An app update is ready/)).toHaveCount(0);
}
try {
  startServer(); await readyServer();
  const html = await fetch(origin + "/"); assert.equal(html.status, 200); assert.match(await html.text(), /<title>Yomikura<\/title>/);
  await openReader();
  if (libraryJourney === "source-site-session" || libraryJourney === "cross-server-sync") {
    const evidenceDir = await mkdtemp(path.join(process.env.RUNNER_TEMP, "yomikura-sync-libraries-"));
    const fixture = { page, appOrigin: origin, backend: origin, rootDir: root, stockJar: jar,
      java, desktop: false, source: build.source, evidenceDir };
    const report = { commit: build.commit, runtime: version, webZipSha256: build.sha256, result: "PASS" };
    if (libraryJourney === "source-site-session") {
      const { verifySourceSiteSessions } = await import("../../scripts/fixtures/source-site-session-journey.mjs");
      report.sourceSiteSession = await verifySourceSiteSessions({
        ...fixture, webViewRuntime: process.env.YOMIKURA_FIXTURE_WEBVIEW_RUNTIME,
      });
    } else {
      const { verifyBinaryKoReader } = await import("../../scripts/fixtures/koreader-binary-journey.mjs");
      const { verifyCrossServerSync } = await import("../../scripts/fixtures/cross-server-sync-journey.mjs");
      report.koReaderBinary = await verifyBinaryKoReader(fixture);
      report.crossServerSync = await verifyCrossServerSync(fixture);
    }
    await writePassReport(root, report);
    console.log(JSON.stringify(report));
    return;
  }
  if (libraryJourney === "tracker-accounts") {
    const { verifyTrackerAccounts } = await import("../../scripts/fixtures/tracker-accounts-journey.mjs");
    const trackerAccounts = await verifyTrackerAccounts({ page, appOrigin: origin, backend: origin, rootDir: root, source: build.source, desktop: false });
    const report = { commit: build.commit, runtime: version, webZipSha256: build.sha256, trackerAccounts, result: "PASS" };
    await writePassReport(root, report);
    console.log(JSON.stringify(report));
    return;
  }
  if (libraryJourney === "reader-sync") {
    const { verifyReaderSync } = await import("../../scripts/fixtures/reader-sync-journey.mjs");
    const readerSync = await verifyReaderSync({ page, appOrigin: origin, backend: origin, rootDir: root, source: build.source });
    const report = { commit: build.commit, runtime: version, webZipSha256: build.sha256, readerSync, result: "PASS" };
    await writePassReport(root, report);
    console.log(JSON.stringify(report));
    return;
  }
  if (libraryJourney === "shared-library") {
    const { verifySharedLibrary } = await import("../../scripts/fixtures/shared-library-journey.mjs");
    const sharedLibrary = await verifySharedLibrary({ page, appOrigin: origin, backend: origin, rootDir: root,
      source: build.source, stockJar: jar, evidenceDir: path.dirname(root), java, desktop: false });
    const report = { commit: build.commit, runtime: version, webZipSha256: build.sha256, sharedLibrary, result: "PASS" };
    await writePassReport(root, report);
    console.log(JSON.stringify(report));
    return;
  }
  if (libraryJourney === "reader-language-share") {
    const { prepareNavigatorBook } = await import("../../scripts/fixtures/reader-navigation-journey.mjs");
    const { verifyReaderLocales } = await import("../../scripts/fixtures/reader-locale-details-journey.mjs");
    const { verifyWebSharedTitle } = await import("../../scripts/fixtures/shared-title-journey.mjs");
    const { verifyBrowserPrivacy } = await import("../../scripts/fixtures/reader-privacy-journey.mjs");
    const { verifyReaderPower } = await import("../../scripts/fixtures/reader-power-journey.mjs");
    const fixture = { backend: origin, rootDir: root, source: build.source };
    const book = await prepareNavigatorBook(fixture);
    const readerLocales = await verifyReaderLocales({ page, origin, backend: origin, book });
    console.log("Reader locales " + JSON.stringify(readerLocales));
    const sharedTitles = await verifyWebSharedTitle(page, origin);
    console.log("Shared title " + JSON.stringify(sharedTitles));
    const readerPower = await verifyReaderPower({ ...fixture, page, appOrigin: origin, desktop: false });
    console.log("Browser reader power " + JSON.stringify(readerPower));
    await browser.close();
    const browserPrivacy = await verifyBrowserPrivacy({ origin, book, evidenceDir: root });
    console.log("Browser privacy " + JSON.stringify(browserPrivacy));
    const report = { commit: build.commit, runtime: version, webZipSha256: build.sha256, readerLocales, sharedTitles, browserPrivacy, readerPower, result: "PASS" };
    await writePassReport(root, report);
    console.log(JSON.stringify(report));
    return;
  }
  if (libraryJourney === "locale-open-updates") {
    const { prepareExternalOpenFixture, verifyInstalledWebUpdatesAndExternalOpen } = await import("../../scripts/fixtures/updates-external-open-journey.mjs");
    const { verifyFullSetupLocales } = await import("../../scripts/fixtures/full-setup-locales-journey.mjs");
    const fixture = await prepareExternalOpenFixture({ backend: origin, rootDir: root, source: build.source, evidenceDir: path.join(root, "external-open") });
    const localeCoverage = await verifyFullSetupLocales(page, origin, fixture);
    const externalOpenAndUpdates = await verifyInstalledWebUpdatesAndExternalOpen(page, origin, origin, fixture);
    const report = { commit: build.commit, runtime: version, webZipSha256: build.sha256, localeCoverage, externalOpenAndUpdates, result: "PASS" };
    await writePassReport(root, report);
    console.log(JSON.stringify(report));
    return;
  }
  if (libraryJourney === "reader-launch") {
    const { prepareNavigatorBook, verifyReaderNavigation } = await import("../../scripts/fixtures/reader-navigation-journey.mjs");
    const { verifyInstalledWebApp, verifyWebBookShortcut } = await import("../../scripts/fixtures/launch-shortcuts.mjs");
    const { verifyReadingStatistics } = await import("../../scripts/fixtures/reading-statistics-journey.mjs");
    const { verifySetupAndReaderCopy } = await import("../../scripts/fixtures/language-accessibility-journey.mjs");
    const book = await prepareNavigatorBook({ backend: origin, rootDir: root, source: build.source });
    const launchShortcuts = await verifyInstalledWebApp(page, origin);
    const bookShortcut = await verifyWebBookShortcut(page, origin, book);
    const readerNavigation = await verifyReaderNavigation({ page, appOrigin: origin, backend: origin, book,
      restart: async () => { await browser.close(); return openPersistentReader(); } });
    const readingStatistics = await verifyReadingStatistics({ page, origin, book });
    const setupAndReaderCopy = await verifySetupAndReaderCopy({ page, appOrigin: origin, book });
    const report = { commit: build.commit, runtime: version, webZipSha256: build.sha256, launchShortcuts, bookShortcut, readerNavigation, readingStatistics, setupAndReaderCopy, result: "PASS" };
    await writePassReport(root, report);
    console.log(JSON.stringify(report));
    return;
  }
  if (libraryJourney === "language-accessibility" || libraryJourney === "window-language") {
    const { prepareAccessBook, verifyCoreLocaleCoverage, verifyLanguageAccessibility } = await import("../../scripts/fixtures/language-accessibility-journey.mjs");
    const book = await prepareAccessBook({ backend: origin, rootDir: root, source: build.source });
    const restart = async () => { await browser.close(); return openPersistentReader(); };
    const languageAccessibility = await verifyLanguageAccessibility({ page, appOrigin: origin, backend: origin, book, restart });
    const report = { commit: build.commit, runtime: version, webZipSha256: build.sha256, languageAccessibility, result: "PASS" };
    if (libraryJourney === "window-language") {
      report.coreLocales = await verifyCoreLocaleCoverage({ page, appOrigin: origin, backend: origin, book, restart });
    }
    await writePassReport(root, report);
    console.log(JSON.stringify(report));
    return;
  }
  if (libraryJourney === "copy-shortcut-recovery") {
    const { verifyShortcutScope } = await import("../../scripts/fixtures/shortcut-scope-journey.mjs");
    const shortcutScope = await verifyShortcutScope({ page, appOrigin: origin, backend: origin, rootDir: root, source: build.source });
    const report = { commit: build.commit, runtime: version, webZipSha256: build.sha256, shortcutScope, result: "PASS" };
    await writePassReport(root, report);
    console.log(JSON.stringify(report));
    return;
  }
  if (localPowerJourney) {
    const { verifyLocalImport } = await import("../../scripts/fixtures/local-import-journey.mjs");
    const { verifyReaderPower } = await import("../../scripts/fixtures/reader-power-journey.mjs");
    const { verifyNewChapterNotices } = await import("../../scripts/fixtures/new-chapter-notices-journey.mjs");
    const fixture = { page, appOrigin: origin, backend: origin, rootDir: root, source: build.source, desktop: false };
    const localFolder = await verifyLocalImport({ ...fixture, imageFolders: true });
    console.log("Local folder " + JSON.stringify(localFolder.chapterFolder));
    const readerPower = await verifyReaderPower(fixture);
    console.log("Reader power " + JSON.stringify(readerPower));
    const { evidence: chapterNotices } = await verifyNewChapterNotices({ ...fixture, away: async (_reader, work) => {
      await browser.close();
      await work();
      return openPersistentReader();
    } });
    const report = { commit: build.commit, runtime: version, webZipSha256: build.sha256, localFolder, readerPower, chapterNotices, result: "PASS" };
    await writePassReport(root, report);
    console.log(JSON.stringify(report));
    return;
  }
  if (resetJourney) {
    const { verifyCompactNavigation, verifyPreservingResets } = await import("../../scripts/fixtures/reset-navigation-journey.mjs");
    const fixture = { page, appOrigin: origin, backend: origin, rootDir: root, source: build.source, desktop: false };
    const compactNavigation = await verifyCompactNavigation(fixture);
    const preservingResets = (await verifyPreservingResets(fixture)).evidence;
    const report = { commit: build.commit, runtime: version, webZipSha256: build.sha256, compactNavigation, preservingResets, result: "PASS" };
    await writePassReport(root, report);
    console.log(JSON.stringify(report));
    return;
  }
  if (libraryJourney === "reader-performance-about") {
    const { benchmarkReading, prepareReadingBenchmark, sampleHostedReaderProcesses } = await import("../../scripts/fixtures/reader-benchmark.mjs");
    const { verifyReaderDisplay } = await import("../../scripts/fixtures/reader-display-journey.mjs");
    const { verifyAboutHelp } = await import("../../scripts/fixtures/about-help-journey.mjs");
    const fixture = { page, appOrigin: origin, backend: origin, rootDir: root, source: build.source, desktop: false };
    const benchmark = await prepareReadingBenchmark(fixture);
    const reading = await benchmarkReading({ ...fixture, benchmark, prepareStart: async () => {
      const old = page.context();
      const storageState = await old.storageState();
      await old.close();
      const started = performance.now();
      const context = await browser.newContext({ ...viewportOptions, storageState });
      page = await context.newPage();
      await page.goto(origin + "/library");
      return { page, started };
    }, sampleProcesses: (reader) => sampleHostedReaderProcesses(reader, child.pid) });
    const readerDisplay = await verifyReaderDisplay({ ...fixture, page, benchmark });
    console.log("Reader display " + JSON.stringify(readerDisplay));
    const aboutHelp = await verifyAboutHelp({ ...fixture, page });
    const report = { commit: build.commit, runtime: version, webZipSha256: build.sha256, readingPerformance: reading.measurements,
      readerDisplay, aboutHelp, result: "PASS" };
    await writePassReport(root, report);
    console.log(JSON.stringify(report));
    return;
  }
  if (["local-import", "scheduled-backups", "local-chapter-metadata", "patched-chapter-metadata", "portable-cbz", "opds", "custom-covers", "runtime-transition", "runtime-direct", "runtime-compatibility", "large-local", "patched-local-covers", "reader-chapter-actions", "reading-care", "history-and-queue", "retention-and-progress", "address-and-support", "notes-extensions-channel", "offline-migration-restore", "library-search-reader", "updates-pins-page-tools", "schedule-reader-inventory", "storage-search-calendar"].includes(libraryJourney)) {
    const result = { commit: build.commit, runtime: version, webZipSha256: build.sha256 };
    if (libraryJourney === "local-import") {
      const { verifyLocalImport } = await import("../../scripts/fixtures/local-import-journey.mjs");
      result.localImport = await verifyLocalImport({ page, appOrigin: origin, backend: origin, rootDir: root, source: build.source, desktop: false });
    } else if (libraryJourney === "storage-search-calendar") {
      const { verifySearchLibraryActions, verifyUpcomingCalendar } = await import("../../scripts/fixtures/search-calendar-journey.mjs");
      const fixture = { page, appOrigin: origin, backend: origin, rootDir: root, source: build.source,
        jar, javaHome: process.env.JAVA_HOME, evidenceDir: root };
      result.searchLibraryActions = await verifySearchLibraryActions(fixture);
      console.log("Search actions " + JSON.stringify(result.searchLibraryActions));
      result.upcomingCalendar = await verifyUpcomingCalendar(fixture);
    } else if (libraryJourney === "large-local" || libraryJourney === "patched-local-covers") {
      const { benchmarkLargeLocal } = await import("../../scripts/fixtures/large-local-journey.mjs");
      const fixture = { page, appOrigin: origin, backend: origin, rootDir: root, source: build.source, desktop: false };
      result.largeLocal = await benchmarkLargeLocal({ ...fixture, onDemand: startsPatched });
      if (startsPatched) {
        const { verifyLocalCoverFormats } = await import("../../scripts/fixtures/local-cover-formats.mjs");
        const { verifyCustomCovers } = await import("../../scripts/fixtures/custom-cover-journey.mjs");
        const { verifyOpdsJourney } = await import("../../scripts/fixtures/opds-journey.mjs");
        result.localCoverFormats = await verifyLocalCoverFormats(fixture);
        result.customCovers = await verifyCustomCovers({ ...fixture,
          exportDirectory: await mkdtemp(path.join(process.env.RUNNER_TEMP, "local-cover-exports-")) });
        result.opds = await verifyOpdsJourney({ ...fixture, jar, java, patched: true, verifyCover: true });
      }
    } else if (libraryJourney === "history-and-queue") {
      const { verifyHistorySearch } = await import("../../scripts/fixtures/history-search-journey.mjs");
      const { verifyServerQueue } = await import("../../scripts/fixtures/server-queue-journey.mjs");
      const fixture = { page, appOrigin: origin, backend: origin, rootDir: root, source: build.source, desktop: false };
      result.historySearch = await verifyHistorySearch(fixture);
      result.serverQueue = await verifyServerQueue({ ...fixture, java, webRoot: build.webRoot, evidenceDir: root });
    } else if (libraryJourney === "retention-and-progress") {
      const { verifyServerQueue } = await import("../../scripts/fixtures/server-queue-journey.mjs");
      result.retentionAndProgress = await verifyServerQueue({ page, appOrigin: origin, source: build.source, desktop: false,
        java, webRoot: build.webRoot, evidenceDir: root, stockJar: jar });
    } else if (libraryJourney === "address-and-support") {
      const { verifyAddressAndSupport } = await import("../../scripts/fixtures/address-and-support-journey.mjs");
      result.addressAndSupport = await verifyAddressAndSupport({ page, appOrigin: origin, backend: origin, rootDir: root,
        source: build.source, desktop: false, java, jar, evidenceDir: root });
    } else if (libraryJourney === "notes-extensions-channel") {
      const { verifyNotesExtensionsAndChannel } = await import("../../scripts/fixtures/notes-release-journey.mjs");
      result.notesExtensionsAndChannel = await verifyNotesExtensionsAndChannel({
        page, appOrigin: origin, backend: origin, desktop: false, jar,
        javaHome: process.env.JAVA_HOME, source: build.source, rootDir: root, evidenceDir: root,
      });
    } else if (scheduleJourney) {
      assert.ok(build.sbom, "Expected the exact web ZIP inventory from the package job");
      const fixture = { page, appOrigin: origin, backend: origin, rootDir: root, source: build.source, desktop: false };
      result.sbom = build.sbom;
      result.librarySchedule = await scheduleJourney.verifyServerSchedule({ ...fixture, createPeer: async () => {
        const context = await browser.newContext({ ...viewportOptions, timezoneId: "America/Los_Angeles", storageState: await page.context().storageState() });
        return { page: await context.newPage() };
      } });
      console.log("Library schedule " + JSON.stringify(result.librarySchedule));
      result.stripPerformance = await scheduleJourney.verifyStripPerformance(fixture);
    } else if (pageToolsJourney) {
      const { verifyUpdatesPinsPageTools } = await import("../../scripts/fixtures/updates-pins-page-tools.mjs");
      result.updateAndPageTools = await verifyUpdatesPinsPageTools({
        page, appOrigin: origin, backend: origin, rootDir: root, source: build.source,
        desktop: false, jar, java, evidenceDir: root,
        restart: async () => { await browser.close(); browser = undefined; return openPersistentReader(); },
      });
    } else if (searchReaderJourney) {
      const fixture = { page, appOrigin: origin, backend: origin, rootDir: root, source: build.source, desktop: false };
      result.browser = engine;
      result.userAgent = await page.evaluate(() => navigator.userAgent);
      if (engine === "chromium") {
        const { verifyLibraryMetadata, verifyReaderRecovery } = await import("../../scripts/fixtures/search-and-reader-journey.mjs");
        result.libraryMetadata = await verifyLibraryMetadata(fixture);
        result.readerRecovery = await verifyReaderRecovery(fixture);
      }
      const { verifyDeviceSaveAfterRestart } = await import("../../scripts/fixtures/library-recovery-journey.mjs");
      result.offlineReading = (await verifyDeviceSaveAfterRestart({ ...fixture,
        closeClient: async () => { await browser?.close(); browser = undefined; },
        openClient: openPersistentReader, stopBackend: () => stopServer(true),
      })).evidence;
    } else if (reliabilityJourney) {
      const { verifyLibraryReliability } = await import("../../scripts/fixtures/library-recovery-journey.mjs");
      result.libraryReliability = (await verifyLibraryReliability({ page, backend: origin, appOrigin: origin, rootDir: root,
        desktop: false, jar, javaHome: process.env.JAVA_HOME, source: build.source, evidenceDir: root,
        closeClient: async () => { await browser?.close(); browser = undefined; }, openClient: openPersistentReader,
        stopBackend: () => stopServer(true),
      })).evidence;
    } else if (libraryJourney === "reading-care") {
      const { verifyReadingCare } = await import("../../scripts/fixtures/reading-care-journey.mjs");
      result.readingCare = await verifyReadingCare({ page, appOrigin: origin, backend: origin, rootDir: root, source: build.source, desktop: false,
        resize: () => page.setViewportSize({ width: 700, height: 760 }) });
    } else if (libraryJourney === "reader-chapter-actions") {
      const { verifyReaderChapterActions } = await import("../../scripts/fixtures/reader-chapter-actions-journey.mjs");
      result.readerChapterActions = await verifyReaderChapterActions({ page, appOrigin: origin, backend: origin, rootDir: root, source: build.source, desktop: false });
    } else if (libraryJourney === "opds") {
      const { verifyOpdsJourney } = await import("../../scripts/fixtures/opds-journey.mjs");
      result.opds = await verifyOpdsJourney({ page, appOrigin: origin, backend: origin, rootDir: root, source: build.source, desktop: false, java, jar });
    } else if (libraryJourney === "custom-covers") {
      const { verifyCustomCovers } = await import("../../scripts/fixtures/custom-cover-journey.mjs");
      const exportDirectory = await mkdtemp(path.join(process.env.RUNNER_TEMP, "book-covers-"));
      result.customCovers = await verifyCustomCovers({ page, appOrigin: origin, backend: origin, rootDir: root, source: build.source, desktop: false, exportDirectory });
    } else if (libraryJourney === "runtime-compatibility") {
      const { verifyRuntimeCompatibility } = await import("../../scripts/fixtures/runtime-compatibility.mjs");
      result.compatibility = await verifyRuntimeCompatibility({ page, appOrigin: origin, backend: origin, rootDir: root, source: build.source, runtime });
    } else if (libraryJourney === "runtime-transition" || libraryJourney === "runtime-direct") {
      const { verifyRuntimeTransition } = await import("../../scripts/fixtures/runtime-transition-journey.mjs");
      result.runtimeTransition = { patchedJarSha256: patched.sha256, stockJarSha256: expected };
      result.runtimeTransition.library = await verifyRuntimeTransition({
        page, appOrigin: origin, backend: origin, rootDir: root, source: build.source, desktop: false,
        stockJar: libraryJourney === "runtime-transition" ? jar : undefined,
        prepareLegacy: libraryJourney !== "runtime-direct",
        switchRuntime: async (target) => {
          await stopServer(true);
          startServer(target === 'patched' ? patched.jar : jar);
          await readyServer();
          return { page, backend: origin };
        },
      });
    } else if (libraryJourney === "scheduled-backups") {
      const { verifyDeviceSchedule, verifyServerSchedule } = await import("../../scripts/fixtures/scheduled-backup-journey.mjs");
      result.serverSchedule = await verifyServerSchedule({
        page, appOrigin: origin, rootDir: root, source: build.source,
        server: {
          origin,
          query: async (query, variables) => {
            const response = await fetch(origin + "/api/graphql", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(10000) });
            const body = await response.json();
            assert.ok(response.ok && body.data && !body.errors, JSON.stringify(body.errors));
            return body.data;
          },
        },
        hideReader: async () => { await browser.close(); browser = undefined; },
        stopServer: () => stopServer(true),
        restartServer: async () => { startServer(); await readyServer(); return { origin }; },
      });
      await openReader(true);
      result.deviceSchedule = await verifyDeviceSchedule({ page, appOrigin: origin, backend: origin, twoTabs: true });
    } else {
      const { verifyLocalChapterMetadata, verifyPortableCbz } = await import("../../scripts/fixtures/comic-info-journey.mjs");
      const fixture = { page, appOrigin: origin, backend: origin, rootDir: root, source: build.source, desktop: false };
      if (libraryJourney !== "portable-cbz") {
        result.localMetadata = await verifyLocalChapterMetadata({ ...fixture, patched: !!patched });
        if (patched) {
          result.patchedRuntime = { upstream: patched.upstream, sha256: patched.sha256, patchSha256: patched.patchSha256, opdsPatchSha256: patched.opdsPatchSha256 };
          console.log(JSON.stringify({ localMetadata: result.localMetadata, patchedRuntime: result.patchedRuntime }));
          const { verifyOpdsJourney } = await import("../../scripts/fixtures/opds-journey.mjs");
          result.opds = await verifyOpdsJourney({ ...fixture, jar, java, patched: true });
        }
      } else {
        const exportDirectory = await mkdtemp(path.join(process.env.RUNNER_TEMP, "reader-cbz-"));
        result.portableCbz = await verifyPortableCbz({ ...fixture, exportDirectory });
      }
    }
    await writeFile(path.join(root, "result.json"), JSON.stringify({ ...result, result: "PASS" }, null, 2));
    console.log(JSON.stringify({ ...result, result: "PASS" }));
    return;
  }
  if (migration) {
    const result = { runtime: version, webZipSha256: build.sha256, ...await migration.verifyMihonRestore(page, origin, origin, { java, jar }) };
    await writeFile(path.join(root, "result.json"), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
    return;
  }
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Add books", exact: true }).click();
  await page.getByRole("link", { name: "Browse Local source", exact: true }).click();
  await page.getByRole("link", { name: "Web Guide Story", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Web Guide Story", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Add to Library", exact: true }).click();
  await page.getByRole("button", { name: "Save to library", exact: true }).click();
  await expect(page.getByRole("button", { name: "In Library", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Resume", exact: true }).first().click();
  await expect(page.locator('[id^="reader-page-"]').getByRole("img", { name: "Page 1", exact: true })).toHaveCSS("opacity", "1", { timeout: 30000 });
  await page.getByRole("button", { name: "Go to page 3", exact: true }).click();
  await expect(page.locator('[id^="reader-page-"]').getByRole("img", { name: "Page 3", exact: true })).toHaveCSS("opacity", "1");
  await expect(page.getByText("3 of 4 pages", { exact: true })).toBeVisible();
  await expect.poll(async () => { const response = await fetch(origin + "/api/v1/manga/1/chapters"); return (await response.json())[0]?.lastPageRead; }).toBe(2);
  await page.reload();
  await expect(page.getByText("3 of 4 pages", { exact: true })).toBeVisible({ timeout: 30000 });
  await expect(page.locator('[id^="reader-page-"]').getByRole("img", { name: "Page 3", exact: true })).toHaveCSS("opacity", "1");
  await page.goto(origin + "/library"); await page.reload();
  await expect(page.getByRole("link", { name: "Web Guide Story", exact: true }).first()).toBeVisible({ timeout: 30000 });
  // Stop only after Suwayomi acknowledged the middle-page write. Reopen in
  // a fresh browser so retained client state cannot conceal a server regression.
  await browser.close(); browser = undefined;
  await stopServer(true); startServer(); await readyServer();
  browser = await chromium.launch();
  page = await browser.newPage({ viewport: { width: 1440, height: 980 }, reducedMotion: "reduce" });
  await page.goto(origin + "/setup");
  await page.getByLabel("Your Suwayomi address", { exact: true }).fill(origin);
  await page.getByRole("button", { name: "Connect my library", exact: true }).click();
  await expect(page.getByText("Your current library is connected.", { exact: true })).toBeVisible({ timeout: 30000 });
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await page.getByRole("link", { name: "Web Guide Story", exact: true }).first().click();
  await page.getByRole("link", { name: "Resume", exact: true }).first().click();
  await expect(page.getByText("3 of 4 pages", { exact: true })).toBeVisible({ timeout: 30000 });
  await expect(page.locator('[id^="reader-page-"]').getByRole("img", { name: "Page 3", exact: true })).toHaveCSS("opacity", "1");
  await page.screenshot({ path: path.join(root, "after-restart.jpg"), type: "jpeg", quality: 85 });
  await page.getByRole("button", { name: "Go to page 2", exact: true }).click();
  await expect(page.getByText("2 of 4 pages", { exact: true })).toBeVisible();
  await expect.poll(async () => { const response = await fetch(origin + "/api/v1/manga/1/chapters"); return (await response.json())[0]?.lastPageRead; }).toBe(1);
  const report = { result: "PASS", commit: build.commit ?? build.reader?.commit, webZipSha256: build.sha256,
    runtime: `Suwayomi v${version} / Java 21`, customWebUI: "PASS: unpacked ordinary web build served at root", guideConnectionForm: "PASS", sourceDiscovery: "PASS: built-in Local, original-art pages only", categoryAwareLibraryAdd: "PASS", reading: "PASS: decoded original-art pages", progress: "PASS: acknowledged middle-page position, reload, graceful server restart and fresh-browser resume at page3; intentional backward reading saved at page2", firstInstallUpdateNotice: "PASS: no waiting-update notice in a fresh browser", normalDeepLinkRefresh: "PASS: /setup, /reader/1 and /library", boundaries: ["isolated empty backend", "no user library modified", "third-party extensions and interactive OS bundle launcher not exercised"] };
  await writePassReport(root, report);
  console.log(`Verified the downloadable web build on real pinned Suwayomi v${version} CUSTOM WebUI: guide connect, Local discovery, library add, decoded pages, middle-page resume across a graceful server restart, fresh-browser service-worker installation and deep-link refresh.`);
} catch (error) {
  if (page && !page.isClosed()) { await page.screenshot({ path: path.join(root, "failed-page.jpg"), fullPage: true, type: "jpeg", quality: 85 }).catch(() => {}); await writeFile(path.join(root, "failed-dom.txt"), await page.locator("body").innerText().catch(() => "Unavailable")); }
  await writeFile(path.join(root, "failure.txt"), String(error)); throw error;
} finally {
  await browser?.close();
  await stopServer();
  log.end();
}
}
