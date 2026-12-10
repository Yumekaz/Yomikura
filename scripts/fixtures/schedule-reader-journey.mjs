import { goToReaderPage } from "./reader-controls.mjs";
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { expect } from "@playwright/test";
import { waitForFixture } from "./hosted-suwayomi.mjs";
import { addFixtureBooks, fixtureChapter, fixtureLocalBooks } from "./library-recovery-journey.mjs";
import { savedChapter } from "./download-repair-journey.mjs";
import { fixtureGraphql } from "./runtime-compatibility.mjs";

export async function prepareScheduleServer(rootDir) {
  assert.ok(rootDir);
  const settings = path.join(rootDir, "settings");
  await mkdir(settings, { recursive: true });
  const preferences = '<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE properties SYSTEM "http://java.sun.com/dtd/properties.dtd">';
  const previous = Date.now() - 24 * 60 * 60 * 1000;
  await writeFile(path.join(rootDir, "server.conf"), "server.globalUpdateInterval = 0\n", { flag: "wx" });
  await writeFile(path.join(settings, "server_util.xml"),
    `${preferences}<properties><entry key="lastAutomatedGlobalUpdate">${previous}</entry></properties>`, { flag: "wx" });
  await writeFile(path.join(settings, "migrations.xml"),
    `${preferences}<properties><entry key="version">3</entry></properties>`, { flag: "wx" });
}

export async function verifyServerSchedule({ page, appOrigin, backend, rootDir, source, createPeer }) {
  const updatePolicy = (globalUpdateInterval) => fixtureGraphql(backend,
    "mutation($input:SetSettingsInput!){setSettings(input:$input){settings{globalUpdateInterval}}}",
    { input: { settings: { globalUpdateInterval, excludeUnreadChapters: false, excludeNotStarted: false, excludeCompleted: false } } });
  const serverStatus = async () => {
    const data = await fixtureGraphql(backend,
      "{lastUpdateTimestamp{timestamp} libraryUpdateStatus{jobsInfo{isRunning finishedJobs totalJobs}}}");
    return { when: Number(data.lastUpdateTimestamp.timestamp), ...data.libraryUpdateStatus.jobsInfo };
  };
  const countScheduled = async () => (await readFile(path.join(rootDir, "logs", "application.log"), "utf8").catch(() => ""))
    .match(/Trigger global update \(interval=/g)?.length ?? 0;

  await updatePolicy(0);
  const books = await fixtureLocalBooks({ backend, rootDir, source }, { "Schedule fixture": ["Chapter 1"] });
  await addFixtureBooks(backend, [books.get("Schedule fixture").id]);
  const requests = [];
  const watch = (client) => client.on("request", (request) => {
    if (request.url() === backend + "/api/graphql" && request.method() === "POST" &&
      request.postDataJSON()?.operationName === "UpdateLibrary") requests.push(request.url());
  });
  watch(page);
  const peer = await createPeer?.();
  if (peer) watch(peer.page);
  try {
    for (const client of peer ? [page, peer.page] : [page]) {
      await client.goto(appOrigin + "/settings/library");
      await expect(client.getByRole("combobox", { name: "Library automatic checks" })).toBeVisible();
      // Model an older device setting in each isolated client profile.
      await client.evaluate(() => {
        const settings = JSON.parse(localStorage.getItem("yomikura-settings"));
        settings.state.libraryUpdateIntervalHours = 6;
        localStorage.setItem("yomikura-settings", JSON.stringify(settings));
      });
      await client.reload();
      await expect(client.getByText(/Earlier versions requested an extra check.*6 hours/)).toBeVisible();
      await client.goto(appOrigin + "/updates");
    }
    await expect(page.getByRole("button", { name: "Check for updates", exact: true })).toBeEnabled({ timeout: 30000 });
    if (peer) {
      await expect(peer.page.getByRole("button", { name: "Check for updates", exact: true })).toBeEnabled({ timeout: 30000 });
      await peer.page.context().setOffline(true);
    }
    const before = await serverStatus(), earlierRuns = await countScheduled();
    const interval = 6;
    const { setSettings } = await updatePolicy(interval);
    assert.equal(setSettings.settings.globalUpdateInterval, interval);
    const after = await waitForFixture("one completed scheduled check on Suwayomi", async () => {
      const state = await serverStatus();
      return state.when > before.when && !state.isRunning && state.totalJobs > 0 && state.finishedJobs === state.totalJobs && state;
    }, 55000);
    await updatePolicy(0);
    assert.equal(await countScheduled(), earlierRuns + 1);
    assert.deepEqual(requests, []);
    const last = (client) => client.getByText(/Last check started/).locator("time");
    await expect(last(page)).toHaveAttribute("datetime", new Date(after.when).toISOString(), { timeout: 40000 });
    if (peer) {
      await peer.page.context().setOffline(false);
      await peer.page.reload();
      await expect(last(peer.page)).toHaveAttribute("datetime", new Date(after.when).toISOString(), { timeout: 30000 });
    }
    const result = page.getByText("Library check results", { exact: true });
    await result.click();
    await expect(page.getByRole("list", { name: "Results by book" }).getByRole("listitem")
      .filter({ hasText: "Schedule fixture" })).toContainText("Checked");
    await page.getByRole("button", { name: "Check for updates", exact: true }).click();
    const manual = await waitForFixture("the requested manual check", async () => {
      const state = await serverStatus();
      return state.when > after.when && !state.isRunning && state.finishedJobs === state.totalJobs && state;
    }, 30000);
    await expect(last(page)).toHaveAttribute("datetime", new Date(manual.when).toISOString(), { timeout: 40000 });
    assert.equal(requests.length, 1);
    assert.equal(await countScheduled(), earlierRuns + 1);
    return { scheduledServerJobs: 1, unexpectedClientRequests: 0,
      sharedClientReconnect: !!peer, manualRequests: 1, result: "Checked" };
  } finally {
    await updatePolicy(0);
    await peer?.page.context().close();
  }
}

const pageCount = 14;
const title = "Strip performance fixture";

async function seedTallBooks({ page, backend, rootDir }) {
  const art = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 480; canvas.height = 6400;
    const drawing = canvas.getContext("2d");
    for (let stripe = 0; stripe < 16; stripe++) {
      drawing.fillStyle = stripe % 2 ? "#1b3e43" : "#803e32";
      drawing.fillRect(0, stripe * 400, canvas.width, 400);
    }
    return canvas.toDataURL("image/png").split(",")[1];
  });
  for (const chapter of [1, 2, 3]) {
    const folder = path.join(rootDir, "local", title, "Chapter " + chapter);
    await mkdir(folder, { recursive: true });
    for (let index = 1; index <= pageCount; index++) {
      await writeFile(path.join(folder, String(index).padStart(3, "0") + ".png"), Buffer.from(art, "base64"));
    }
  }
  const local = await fixtureGraphql(backend, 'mutation($title:String!){fetchSourceManga(input:{source:"0",page:1,type:SEARCH,query:$title}){mangas{id title}}}', { title });
  const { id } = local.fetchSourceManga.mangas.find((book) => book.title === title);
  const { fetchChapters } = await fixtureGraphql(backend,
    "mutation($id:Int!){fetchChapters(input:{mangaId:$id}){chapters{id name chapterNumber sourceOrder}}}", { id });
  assert.equal(fetchChapters.chapters.length, 3);
  return { id, chapters: [...fetchChapters.chapters].sort((a, b) => a.chapterNumber - b.chapterNumber) };
}

async function readerMemory(page, client) {
  const measurements = await page.evaluate(() => {
    const loaded = [...document.querySelectorAll('main img')].filter((image) => image.naturalWidth && image.naturalHeight);
    const previews = loaded.filter((image) => image.closest("button[aria-label^='Go to page ']"));
    return { artworkImages: loaded.length - previews.length, previewImages: previews.length,
      decodedPixelBytes: loaded.reduce((bytes, image) => bytes + image.naturalWidth * image.naturalHeight * 4, 0) };
  });
  const heap = await client.send("Runtime.getHeapUsage");
  return { ...measurements, usedJsHeapBytes: heap.usedSize, externalJsStorageBytes: heap.backingStorageSize ?? null };
}

function goToPage(page, index) {
  return page.getByRole("button", { name: "Go to page " + (index + 1), exact: true });
}

function artwork(page, chapterId, index) {
  return page.locator(`[data-reader-chapter="${chapterId}"][data-reader-page="${index}"]`);
}

async function waitForImage(page, chapter, index) {
  const image = artwork(page, chapter.id, index).locator("img");
  await expect.poll(() => image.evaluateAll((images) => images.some((item) => item.naturalWidth > 0)), { timeout: 30000 }).toBe(true);
  await expect(goToPage(page, index)).toHaveAttribute("aria-current", "page");
}

export async function verifyStripPerformance(fixture, { baseline = false } = {}) {
  const { page, backend, appOrigin, desktop } = fixture;
  const { id, chapters } = await seedTallBooks(fixture);
  const [first, second] = chapters;
  const failedIndex = 6;
  let fail = true;
  const requests = [];
  const matches = backend + `/api/v1/manga/${id}/chapter/*/page/*`;
  const network = async (route) => {
    const url = new URL(route.request().url());
    const tail = url.pathname.match(/\/chapter\/(\d+)\/page\/(\d+)$/);
    if (tail) {
      requests.push({ chapter: Number(tail[1]), page: Number(tail[2]) });
      await delay(120);
      if (fail && Number(tail[1]) === second.sourceOrder && Number(tail[2]) === failedIndex) {
        await route.fulfill({ status: 503, headers: { "access-control-allow-origin": "*" }, body: "Fixture image temporarily unavailable" });
        return;
      }
    }
    await route.continue();
  };
  await page.addInitScript(() => Object.defineProperty(navigator, "connection", {
    configurable: true, value: Object.assign(new EventTarget(), { effectiveType: "2g", type: "wifi", saveData: false }),
  }));
  await page.goto(appOrigin + "/settings/reader");
  const mode = page.getByRole("combobox", { name: "Reading mode", exact: true });
  if (!/Long strip/i.test(await mode.innerText())) {
    await mode.click();
    await page.getByRole("option", { name: "Long strip", exact: true }).click();
  }
  const client = await page.context().newCDPSession(page);
  const samples = [];
  const sample = async (phase, started) => samples.push({ phase, elapsedMs: Date.now() - started, ...await readerMemory(page, client) });
  await page.route(matches, network);
  try {
    for (const [index, chapter] of chapters.entries()) {
      const started = Date.now();
      await page.goto(appOrigin + "/reader/" + chapter.id);
      await waitForImage(page, chapter, 0);
      // Let a slow prefetch complete so the demand count includes speculative work.
      await delay(700);
      const initial = [...new Set(requests.filter((request) => request.chapter === chapter.sourceOrder).map((request) => request.page))];
      await sample(`chapter-${index + 1}-first-image`, started);
      samples.at(-1).initialPagesRequested = initial;
      if (!baseline) assert.ok(initial.length <= 2, `Slow prefetch fetched ${initial.length} pages before scrolling: ${initial}`);
      const jump = index === 1 ? failedIndex : 10;
      const startedJump = Date.now();
      await goToReaderPage(page, jump + 1);
      if (index === 1) {
        const error = artwork(page, chapter.id, jump);
        const retry = error.getByRole("button", { name: "Retry", exact: true });
        await expect(retry).toBeVisible({ timeout: 30000 });
        assert.equal((await fixtureChapter(backend, chapter.id)).isRead, false);
        fail = false;
        await retry.click();
        await waitForImage(page, chapter, jump);
        await expect.poll(async () => (await fixtureChapter(backend, chapter.id)).lastPageRead).toBe(jump);
        await page.reload();
        await waitForImage(page, chapter, jump);
      } else {
        await waitForImage(page, chapter, jump);
        await expect.poll(async () => (await fixtureChapter(backend, chapter.id)).lastPageRead).toBe(jump);
      }
      await sample(`chapter-${index + 1}-jump`, startedJump);
    }
  } finally { await page.unroute(matches, network); }

  try {
    await page.goto(appOrigin + "/manga/" + id);
    const save = page.getByRole("button", { name: desktop ? "Save Chapter 1 for offline reading" : "Save Chapter 1 on this device", exact: true });
    await save.click();
    await expect(page.getByRole("button", { name: "Remove offline download of Chapter 1", exact: true })).toBeVisible({ timeout: 90000 });
    const cached = await savedChapter(page, { id: first.id, backend });
    assert.ok(cached.hashes.length === pageCount && cached.hashes.every(Boolean));
    assert.ok(cached.pageTiles?.length, "Expected lossless tiles for the saved tall pages");
    const requestsWhileOffline = [];
    const blockBackend = async (route) => {
      requestsWhileOffline.push(route.request().url());
      await route.abort("connectionrefused");
    };
    await page.route(matches, blockBackend);
    const api = backend + "/api/graphql";
    const offline = (route) => route.abort("connectionrefused");
    await page.route(api, offline);
    if (!desktop) await page.context().setOffline(true);
    try {
      const started = Date.now();
      await page.goto(appOrigin + "/reader/" + first.id);
      await waitForImage(page, first, 10);
      await delay(900);
      await sample("offline-resume", started);
      if (!baseline) {
        assert.ok(samples.at(-1).previewImages <= 3, "Slow-network thumbnails must share the reader's load-ahead window");
        assert.deepEqual(requestsWhileOffline, []);
      }
      assert.equal((await savedChapter(page, { id: first.id, backend })).isRead, cached.isRead);
    } finally {
      if (!desktop) await page.context().setOffline(false);
      await page.unroute(api, offline);
      await page.unroute(matches, blockBackend);
    }
    return { chapters: chapters.length, pageDimensions: [480, 6400], pagesPerChapter: pageCount, delayPerImageMs: 120,
      middlePageRetryAndResume: true, offlineTiles: cached.pageTiles.length, samples, peakDecodedBytes: Math.max(...samples.map(({ decodedPixelBytes }) => decodedPixelBytes)) };
  } finally { await client.detach(); }
}
