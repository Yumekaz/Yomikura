import assert from 'node:assert/strict';
import { copyFile, link, mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { expect } from '@playwright/test';

const albumCount = 500;
const seriesCount = 12;
const chaptersPerSeries = 80;
const catalogName = /^Benchmark (Album|Series) \d+$/;

export async function seedLargeLocal({ rootDir, source }) {
  const local = path.join(rootDir, 'local');
  const artwork = path.join(source, 'public', 'demo', 'paper-garden-page.webp');
  // Keep the hard link target inside the disposable library, on the same volume.
  const shared = path.join(local, '.benchmark');
  await mkdir(shared, { recursive: true });
  const titles = [];
  for (const [prefix, titleCount, chapterCount] of [['Album', albumCount, 1], ['Series', seriesCount, chaptersPerSeries]]) {
    // Keep each image below NTFS's limit on links to one file.
    const image = path.join(shared, `${prefix}.webp`);
    await copyFile(artwork, image);
    for (let index = 1; index <= titleCount; index++) {
      const title = `Benchmark ${prefix} ${String(index).padStart(3, '0')}`;
      titles.push(title);
      for (let chapter = 1; chapter <= chapterCount; chapter++) {
        const folder = path.join(local, title, `Chapter ${chapter}`);
        await mkdir(folder, { recursive: true });
        await link(image, path.join(folder, '001.webp'));
      }
    }
  }
  return { titles, chapters: albumCount + seriesCount * chaptersPerSeries };
}

export async function benchmarkLargeLocal({ page, appOrigin, backend, rootDir, source, onDemand = false }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  const local = path.join(rootDir, 'local');
  const { titles, chapters } = await seedLargeLocal({ rootDir, source });

  async function coversOnDisk() {
    const covers = await Promise.all(titles.map(async (title) => {
      try { return (await stat(path.join(local, title, 'cover.jpg'))).isFile(); }
      catch (error) { if (error.code === 'ENOENT') return false; throw error; }
    }));
    return covers.filter(Boolean).length;
  }

  async function measure(open, count, beforeCover) {
    const round = (ms) => Math.round(ms);
    const start = performance.now();
    const result = page.waitForResponse((response) => response.url() === `${backend}/api/graphql`
      && response.request().postDataJSON()?.operationName === 'FetchSourceManga', { timeout: 90000 });
    const [response] = await Promise.all([result, open()]);
    assert.ok(response.ok(), 'The catalog request should succeed');
    const bytes = await response.body();
    const queryMs = round(response.request().timing().responseEnd);
    assert.ok(queryMs >= 0, 'Record a completed catalog response');
    const resultBody = JSON.parse(bytes);
    assert.ok(!resultBody.errors, JSON.stringify(resultBody.errors));
    const books = resultBody.data.fetchSourceManga.mangas;
    assert.equal(books.length, count);
    const title = books[0].title;
    const card = page.getByRole('link', { name: title, exact: true });
    await expect(card).toBeVisible({ timeout: 30000 });
    const firstTitleMs = round(performance.now() - start);
    await beforeCover?.();
    const cover = card.getByRole('img', { name: title, exact: true });
    await expect.poll(() => cover.evaluate((element) => element.naturalWidth && element.currentSrc), { timeout: 30000 }).toMatch(/^https?:/);
    const coverUrl = new URL(await cover.evaluate((element) => element.currentSrc));
    assert.equal(coverUrl.origin, backend);
    assert.ok(!coverUrl.pathname.endsWith('placeholder-cover.svg'), 'A real Local cover should decode');
    const firstCoverMs = round(performance.now() - start);
    await expect(page.getByRole('link', { name: catalogName })).toHaveCount(count);
    return { queryMs, firstTitleMs, firstCoverMs, titles: count, responseBytes: bytes.length };
  }

  const beforeBrowse = await coversOnDisk();
  assert.equal(beforeBrowse, 0);
  await page.goto(`${appOrigin}/library`);
  await page.getByRole('link', { name: 'Add books', exact: true }).click();
  const browse = page.getByRole('region', { name: 'localsourcelang sources', exact: true })
    .getByRole('link', { name: 'Browse Local source', exact: true });
  await expect(browse).toBeVisible();
  let atFirstTitle;
  let releaseImages;
  const gate = new Promise((resolve) => { releaseImages = resolve; });
  const coverRequests = (url) => url.origin === backend && /^\/api\/v1\/manga\/\d+\/thumbnail$/.test(url.pathname);
  const holdImages = async (route) => { await gate; await route.continue(); };
  if (onDemand) await page.route(coverRequests, holdImages);
  let initialBrowse;
  try {
    initialBrowse = await measure(() => browse.click(), titles.length, onDemand ? async () => {
      atFirstTitle = await coversOnDisk();
      assert.equal(atFirstTitle, 0, 'The catalog response must arrive before any thumbnail is derived');
      releaseImages();
    } : undefined);
  } finally {
    releaseImages();
    if (onDemand) await page.unroute(coverRequests, holdImages);
  }
  const afterBrowse = await coversOnDisk();
  if (onDemand) assert.ok(afterBrowse > 0 && afterBrowse < titles.length, 'The visible catalog should load covers without generating the entire shelf');
  const warmBrowse = [];
  for (let sample = 0; sample < 3; sample++) warmBrowse.push(await measure(() => page.reload({ waitUntil: 'domcontentloaded' }), titles.length));

  const search = page.getByRole('textbox', { name: 'Search manga in source', exact: true });
  await search.fill('Benchmark Series');
  const searchButton = page.getByRole('button', { name: 'Search', exact: true });
  const firstSearch = await measure(() => searchButton.click(), seriesCount);
  const warmSearch = [];
  for (let sample = 0; sample < 3; sample++) warmSearch.push(await measure(() => page.reload({ waitUntil: 'domcontentloaded' }), seriesCount));

  const result = {
    library: { albums: albumCount, series: seriesCount, chaptersPerSeries, chapters },
    covers: { beforeBrowse, atFirstTitle, afterBrowse, atEnd: await coversOnDisk() },
    initialBrowse, warmBrowse, firstSearch, warmSearch,
    conditions: 'Synthetic chapter folders and one shared original-art image. Initial Browse starts with no derived covers. The on-demand case releases thumbnail requests after checking the first title. Search runs after Browse. Warm samples reload the app and reissue the GraphQL request with the same running library.',
  };
  console.log(`Local catalog benchmark ${JSON.stringify(result)}`);
  return result;
}
