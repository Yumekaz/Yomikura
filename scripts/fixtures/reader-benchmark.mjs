import { goToReaderPage } from "./reader-controls.mjs";
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { expect } from '@playwright/test';
import { seedLargeLocal } from './large-local-journey.mjs';
import { addFixtureBooks } from './library-recovery-journey.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';

const title = 'Benchmark Mixed Volume';
const chapterCount = 12;
const pageCount = 10;
const dimensions = [[720, 1040], [1600, 900], [480, 4800], [720, 960], [500, 310]];
const mib = 1024 * 1024;

export async function prepareReadingBenchmark(fixture) {
  const { page, backend, rootDir } = fixture;
  const catalog = await seedLargeLocal(fixture);
  const images = await page.evaluate((sizes) => sizes.map(([width, height], index) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const draw = canvas.getContext('2d');
    draw.fillStyle = '#fff';
    draw.fillRect(0, 0, width, height);
    // Leave unequal margins on the spread. The color boundary marks the original seam.
    const left = index === 1 ? 128 : 24;
    const right = index === 1 ? 48 : 24;
    for (let band = 0; band < 10; band++) {
      const y = 24 + band * (height - 48) / 10;
      const bandHeight = (height - 48) / 10;
      draw.fillStyle = band % 2 ? '#21646a' : '#052e3d';
      draw.fillRect(left, y, width / 2 - left, bandHeight);
      draw.fillStyle = band % 2 ? '#95371f' : '#46213b';
      draw.fillRect(width / 2, y, width / 2 - right, bandHeight);
    }
    return canvas.toDataURL('image/png').split(',')[1];
  }), dimensions);
  const pages = images.map((image) => Buffer.from(image, 'base64'));
  for (let chapter = 1; chapter <= chapterCount; chapter++) {
    const folder = path.join(rootDir, 'local', title, `Chapter ${chapter}`);
    await mkdir(folder, { recursive: true });
    await Promise.all(Array.from({ length: pageCount }, (_, index) =>
      writeFile(path.join(folder, `${String(index + 1).padStart(3, '0')}.png`), pages[index % pages.length])));
  }
  const query = (document, variables, timeout) => fixtureGraphql(backend, document, variables, timeout);
  const { fetchSourceManga } = await query('mutation{fetchSourceManga(input:{source:"0",type:POPULAR,page:1}){mangas{id title} hasNextPage}}', undefined, 90000);
  const entries = fetchSourceManga.mangas;
  assert.equal(fetchSourceManga.hasNextPage, false);
  assert.equal(entries.length, catalog.titles.length + 1);
  const book = entries.find((item) => item.title === title);
  assert.ok(book);
  for (let index = 0; index < entries.length; index += 100) {
    await addFixtureBooks(backend, entries.slice(index, index + 100).map(({ id }) => id));
  }
  const { fetchChapters } = await query('mutation($id:Int!){fetchChapters(input:{mangaId:$id}){chapters{id name chapterNumber}}}', { id: book.id });
  const chapters = fetchChapters.chapters.sort((a, b) => a.chapterNumber - b.chapterNumber);
  assert.equal(chapters.length, chapterCount);
  await expect.poll(async () => (await query('{libraryUpdateStatus{jobsInfo{isRunning}}}')).libraryUpdateStatus.jobsInfo.isRunning,
    { timeout: 120000, message: 'Wait for Suwayomi to finish initializing the library membership' }).toBe(false);
  const { mangas } = await query('{mangas(filter:{inLibrary:{equalTo:true}},first:1){totalCount}}');
  assert.equal(mangas.totalCount, entries.length);
  return { book, chapters, inventory: { titles: entries.length, localFolders: catalog.chapters + chapterCount, pagesPerMeasuredChapter: pageCount } };
}

export async function selectReaderSetting(page, name, value) {
  const control = page.getByRole('combobox', { name, exact: true });
  if ((await control.textContent())?.trim() === value) return;
  await control.click();
  await page.getByRole('option', { name: value, exact: true }).click();
}

export function readerPageButton(page, index) {
  return page.getByRole('button', { name: `Go to page ${index}`, exact: true });
}

function visiblePage(page, index) {
  return page.locator('[id^="reader-page-"]').getByRole('img', { name: `Page ${index}`, exact: true });
}

async function waitForPage(page, index) {
  await expect(visiblePage(page, index)).toHaveCSS('opacity', '1', { timeout: 15000 });
  await expect(readerPageButton(page, index)).toHaveAttribute('aria-current', 'page');
}

const percentile = (values, fraction) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * fraction) - 1];

export async function benchmarkReading({ page, appOrigin, prepareStart, sampleProcesses, benchmark, dwellMs = 1000 }) {
  const { chapters, book, inventory } = benchmark;
  await page.goto(appOrigin + '/settings/reader');
  await selectReaderSetting(page, 'Reading mode', 'Left to right');
  const opened = await prepareStart();
  page = opened.page;
  const shelf = page.locator('[aria-label="Library books"]');
  await expect(shelf.getByRole('link', { name: 'Benchmark Album 001', exact: true })).toBeVisible({ timeout: 45000 });
  const startupMs = Math.round(performance.now() - opened.started);

  const searchStarted = performance.now();
  await page.getByRole('searchbox', { name: 'Search library', exact: true }).fill(book.title);
  const bookLink = shelf.getByRole('link', { name: book.title, exact: true });
  await expect(bookLink).toBeVisible();
  const librarySearchMs = Math.round(performance.now() - searchStarted);
  await bookLink.click();
  const chapterOne = page.locator('a.yomi-chapter-content').filter({ has: page.getByText(chapters[0].name, { exact: true }) });
  await expect(chapterOne).toBeVisible();

  const cdp = await page.context().newCDPSession(page);
  const firstPages = [], turns = [], samples = [];
  const started = performance.now();
  const sample = async (phase) => {
    const { usedSize, backingStorageSize } = await cdp.send('Runtime.getHeapUsage');
    samples.push({ phase, elapsedMs: Math.round(performance.now() - started), jsHeapBytes: usedSize,
      externalJsBytes: backingStorageSize ?? null, ...await sampleProcesses(page) });
  };
  try {
    for (const [chapterIndex, chapter] of chapters.entries()) {
      const begin = performance.now();
      if (chapterIndex === 0) await chapterOne.click();
      else await page.locator('.yomi-reader-bottom').getByRole('link', { name: 'Next', exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/reader/${chapter.id}$`));
      await waitForPage(page, 1);
      firstPages.push(Math.round(performance.now() - begin));
      if (chapterIndex === 0) {
        await cdp.send('HeapProfiler.collectGarbage');
        await sample('first decoded page');
      }
      for (let index = 2; index <= pageCount; index++) {
        const turn = performance.now();
        await goToReaderPage(page, index);
        await waitForPage(page, index);
        const duration = performance.now() - turn;
        turns.push(Math.round(duration));
        await delay(Math.max(0, dwellMs - duration));
      }
      if ((chapterIndex + 1) % 3 === 0) await sample(`chapter ${chapterIndex + 1}`);
    }
    await cdp.send('HeapProfiler.collectGarbage');
    await sample('after collection');
  } finally {
    await cdp.detach();
  }
  const elapsedMs = Math.round(performance.now() - started);
  const pageTurnP95Ms = percentile(turns, 0.95);
  const retainedJsGrowthBytes = Math.max(0, samples.at(-1).jsHeapBytes - samples[0].jsHeapBytes);
  const appResidentPeakBytes = Math.max(...samples.map(({ appResidentBytes }) => appResidentBytes));
  const serverResidentPeakBytes = Math.max(...samples.map(({ serverResidentBytes }) => serverResidentBytes));
  const peakResidentBytes = Math.max(...samples.map(({ appResidentBytes, serverResidentBytes }) => appResidentBytes + serverResidentBytes));
  const finalQuarterAppGrowthBytes = Math.max(0, samples.at(-2).appResidentBytes - samples.at(-3).appResidentBytes);
  const measurements = { inventory, startupMs, librarySearchMs, elapsedMs, decodedPageVisits: firstPages.length + turns.length,
    firstPageMs: firstPages[0], chapterOpenP95Ms: percentile(firstPages, 0.95), pageTurnP95Ms, retainedJsGrowthBytes,
    appResidentPeakBytes, serverResidentPeakBytes, peakResidentBytes, finalQuarterAppGrowthBytes, samples };
  console.log('Reader performance ' + JSON.stringify(measurements));

  // Keep the reading workload's client and Java ceilings separate. The
  // installer smoke test retains its separate startup working-set budget.
  assert.ok(startupMs <= 35000, 'Open a populated library within the startup ceiling');
  assert.ok(librarySearchMs <= 3000, 'Show a filtered library within the search ceiling');
  assert.ok(measurements.chapterOpenP95Ms <= 5000, 'Decode the first page within the chapter-opening ceiling');
  assert.ok(pageTurnP95Ms <= 1200, 'Keep 95% of page turns within the interaction ceiling');
  assert.ok(retainedJsGrowthBytes <= 64 * mib, 'Bound retained renderer heap after repeated chapters');
  assert.ok(appResidentPeakBytes <= 1280 * mib, 'Bound the reader and its browser processes during the full reading workload');
  assert.ok(serverResidentPeakBytes <= 768 * mib, 'Bound the Suwayomi working set separately');
  assert.ok(finalQuarterAppGrowthBytes <= 128 * mib, 'Keep late-session working-set growth within the reading ceiling');
  return { page, measurements };
}

export async function sampleHostedReaderProcesses(page, serverPid) {
  const client = await page.context().browser().newBrowserCDPSession();
  try {
    const { processInfo } = await client.send('SystemInfo.getProcessInfo');
    const processIds = [...processInfo.map(({ id }) => id), serverPid];
    const { stdout } = await promisify(execFile)('ps', ['-p', processIds.join(','), '-o', 'pid=,rss=,cputimes=']);
    const rows = stdout.trim().split('\n').map((row) => row.trim().split(/\s+/).map(Number));
    const server = rows.find(([pid]) => pid === serverPid);
    const reader = rows.filter(([pid]) => pid !== serverPid);
    assert.ok(server && reader.length > 0, 'Measure the isolated browser and Suwayomi processes');
    return { appResidentBytes: reader.reduce((bytes, row) => bytes + row[1] * 1024, 0), serverResidentBytes: server[1] * 1024,
      appCpuSeconds: reader.reduce((total, row) => total + row[2], 0), serverCpuSeconds: server[2] };
  } finally {
    await client.detach();
  }
}
