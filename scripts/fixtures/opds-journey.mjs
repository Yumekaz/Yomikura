import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect } from '@playwright/test';
import { sha256, startSuwayomi, stopSuwayomi, waitForFixture } from './hosted-suwayomi.mjs';
import { openLocalTitle } from './local-import-journey.mjs';

const exec = promisify(execFile);
const title = 'OPDS Library Story';
const chapter = 'Chapter 1';
const prefix = '/yomikura-opds';
const pathToCatalog = '/api/opds/v1.2';

async function seed(demo, root) {
  const chapterPath = path.join(root, 'local', title, chapter);
  await mkdir(chapterPath, { recursive: true });
  const names = ['paper-garden-page.webp', 'moonlit-courier-page.webp'];
  const hashes = [];
  for (const [index, name] of names.entries()) {
    const content = await readFile(path.join(demo, name));
    await writeFile(path.join(chapterPath, `00${index + 1}.webp`), content);
    hashes.push(sha256(content));
  }
  return hashes;
}

async function addBook(page, appOrigin) {
  await openLocalTitle(page, appOrigin, title);
  await page.getByRole('button', { name: 'Add to Library', exact: true }).click();
  await page.getByRole('button', { name: 'Save to library', exact: true }).click();
  await expect(page.getByRole('button', { name: 'In Library', exact: true })).toBeVisible();
  await expect(page.locator('a.yomi-chapter-content').filter({ has: page.getByText(chapter, { exact: true }) })).toBeVisible();
}

async function displayedCatalog(page, appOrigin, backend) {
  await page.goto(appOrigin + '/settings/advanced');
  const address = backend + pathToCatalog;
  const link = page.getByRole('link', { name: 'Open feed', exact: true });
  await expect(link).toHaveAttribute('href', address);
  await expect(page.getByText(address, { exact: true })).toBeVisible();
  return link.getAttribute('href');
}

async function runExternalReader({ source, desktop, address, hashes, username, password, verifyCover }) {
  const args = [path.join(source, 'scripts', 'fixtures', 'opds-journey.py'), address, title, chapter, ...hashes];
  if (username) args.push('--username', username, '--prefix', prefix);
  if (verifyCover) args.push('--verify-cover');
  const { stdout } = await exec(desktop ? 'python' : 'python3', args, {
    env: { ...process.env, YOMIKURA_OPDS_FIXTURE_PASSWORD: password ?? '' },
    timeout: 120000, windowsHide: true,
  });
  return JSON.parse(stdout);
}

async function fixturePort() {
  const reservation = createServer().listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const { port } = reservation.address();
  await new Promise((resolve, reject) => reservation.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function connectWeb(page, base) {
  await page.goto(base + '/setup');
  await page.getByLabel('Your Suwayomi address', { exact: true }).fill(base);
  await page.getByRole('button', { name: 'Connect my library', exact: true }).click();
  await expect(page.getByText('Your library is connected. Next, choose your sources below.', { exact: true })).toBeVisible();
}

async function switchDesktopProfile(page, appOrigin, base) {
  await page.goto(appOrigin + '/settings/connection');
  await page.getByRole('button', { name: 'Add Server Profile', exact: true }).click();
  await page.getByLabel('Profile Name', { exact: true }).fill('Prefixed OPDS fixture');
  await page.getByLabel('Server URL', { exact: true }).fill(base);
  await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Delete Prefixed OPDS fixture profile', exact: true })).toBeVisible();
}

async function seedProtectedLibrary(server, auth) {
  async function graphql(query, variables) {
    const response = await fetch(server + '/api/graphql', {
      method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(12000),
    });
    const body = await response.json();
    assert.ok(response.ok && body.data && !body.errors?.length, JSON.stringify(body.errors ?? response.status));
    return body.data;
  }
  const { fetchSourceManga } = await graphql(`
    mutation { fetchSourceManga(input:{ source:"0", page:1, type:POPULAR }) { mangas { id title } } }
  `);
  const book = fetchSourceManga.mangas.find((item) => item.title === title);
  assert.ok(book, 'The protected fixture catalog contains its Local book');
  const { fetchChapters } = await graphql(`
    mutation($mangaId:Int!) { fetchChapters(input:{ mangaId:$mangaId }) { chapters { name } } }
  `, { mangaId: book.id });
  assert.ok(fetchChapters.chapters.some((item) => item.name === chapter));
  const { updateManga } = await graphql(`
    mutation($id:Int!) { updateManga(input:{ id:$id, patch:{ inLibrary:true } }) { manga { inLibrary } } }
  `, { id: book.id });
  assert.equal(updateManga.manga.inLibrary, true);
}

export async function verifyOpdsJourney({ page, appOrigin, backend, rootDir, source, desktop, jar, java, patched = false, verifyCover = false }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.match(backend, /^http:\/\/127\.0\.0\.1:\d+$/);
  const demo = path.join(source, 'public', 'demo');
  const hashes = await seed(demo, rootDir);
  await addBook(page, appOrigin);
  const address = await displayedCatalog(page, appOrigin, backend);
  const root = await runExternalReader({ source, desktop, address, hashes, verifyCover });
  assert.equal(root.outcome, 'PASS', 'The independent reader must stream both pages from the root catalog');

  const directory = await mkdtemp(path.join(process.env.RUNNER_TEMP, 'opds-subpath-'));
  const isolatedLibrary = path.join(directory, 'library');
  const tmp = path.join(directory, 'javatmp');
  await mkdir(tmp, { recursive: true });
  await seed(demo, isolatedLibrary);
  const customWeb = path.join(isolatedLibrary, 'webUI');
  if (desktop) {
    await mkdir(customWeb);
    await writeFile(path.join(customWeb, 'index.html'), '<!doctype html><html lang="en"><title>OPDS fixture</title></html>');
  } else {
    await cp(path.join(rootDir, 'webUI'), customWeb, { recursive: true });
  }
  const port = await fixturePort();
  const origin = `http://127.0.0.1:${port}`;
  const base = origin + prefix;
  const username = 'opds-fixture';
  const password = randomUUID();
  const basic = 'Basic ' + Buffer.from(`${username}:${password}`).toString('base64');
  const child = startSuwayomi(jar, {
    rootDir: isolatedLibrary, port, java, webUISubpath: prefix, webUIFlavor: 'CUSTOM',
    authMode: 'BASIC_AUTH', authUsername: username, authPassword: password,
    opdsEnablePageReadProgress: false, opdsSkipChapterMetadataFeed: false,
  }, [`-Djava.io.tmpdir=${tmp}`]);
  let context;
  try {
    await waitForFixture('the protected prefixed OPDS catalog', async () => {
      const response = await fetch(base + pathToCatalog, {
        headers: { Authorization: basic },
        signal: AbortSignal.timeout(1500), redirect: 'manual',
      });
      return response.ok && response.headers.get('Content-Type')?.includes('opds-catalog');
    }, 120000);
    const unprefixedApi = await fetch(origin + '/api/graphql', {
      method: 'POST', headers: { Authorization: basic, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: '{ aboutServer { version } }' }), redirect: 'manual',
    });
    assert.ok(!unprefixedApi.ok || !unprefixedApi.headers.get('Content-Type')?.includes('application/json'),
      'The test server must not expose an alias for its root API');
    let prefixedAddress;
    if (desktop) {
      await seedProtectedLibrary(base, basic);
      await switchDesktopProfile(page, appOrigin, base);
      prefixedAddress = await displayedCatalog(page, appOrigin, base);
    } else {
      context = await page.context().browser().newContext({ serviceWorkers: 'block' });
      // Some prefixed Suwayomi builds return 404 instead of a Basic challenge.
      // Send the fixture credential only to this origin and this application.
      await context.route(`${base}/**`, (route) => route.continue({
        headers: { ...route.request().headers(), Authorization: basic },
      }));
      const mounted = await context.newPage();
      await connectWeb(mounted, base);
      await addBook(mounted, base);
      prefixedAddress = await displayedCatalog(mounted, base, base);
    }
    const subpath = await runExternalReader({ source, desktop, address: prefixedAddress, hashes, username, password, verifyCover });
    if (patched) assert.equal(subpath.outcome, 'PASS', 'The patched backend must serve all emitted links below the subpath');
    else assert.ok(['PASS', 'BLOCKED_UPSTREAM'].includes(subpath.outcome));
    return { client: 'opds-client 1.1.1', root, subpath };
  } finally {
    await context?.close();
    await stopSuwayomi(child);
  }
}
