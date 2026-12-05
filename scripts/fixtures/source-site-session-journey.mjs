import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { chromium, expect } from '@playwright/test';
import { compileExtensionUpdateFixtures } from './extension-update-journey.mjs';
import { stopFixtureServer, waitForFixture } from './hosted-suwayomi.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';
import { installFixtureExtension } from './runtime-extension-library.mjs';
import { addProfile, startLibrary } from './shared-library-journey.mjs';

async function startReadingSite(source) {
  const passcode = randomBytes(8).toString('hex');
  const sessions = new Set();
  let visits = 0, logins = 0, imageRequests = 0;
  const originals = await Promise.all(['paper-garden-page.webp', 'moonlit-courier-page.webp', 'paper-garden-page.webp']
    .map((name) => readFile(path.join(source, 'public/demo', name))));
  const html = (response, title, body) => response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
    .end('<!doctype html><title>' + title + '</title>' + body);
  const site = createServer(async (request, response) => {
    const signedIn = (request.headers.cookie ?? '').split(';').some((part) => {
      const cookie = part.trim();
      return cookie.startsWith('reading_session=') && sessions.has(cookie.slice('reading_session='.length));
    });
    if (request.url === '/' && request.method === 'GET') {
      visits++;
      return signedIn ? html(response, 'Fixture source signed in', '<h1>Fixture source signed in</h1>')
        : html(response, 'Fixture source sign-in', '<h1>Fixture source sign-in</h1><form action="/login" method="post">' +
          '<input autofocus aria-label="Test passcode" type="password" name="passcode" style="position:absolute;top:76px;left:20px;width:240px;height:32px">' +
          '<button style="position:absolute;top:126px;left:20px">Sign in</button></form>');
    }
    if (request.url === '/login' && request.method === 'POST') {
      const chunks = [];
      let size = 0;
      try {
        for await (const chunk of request) {
          size += chunk.length;
          if (size > 4096) return response.writeHead(413).end();
          chunks.push(chunk);
        }
        const input = new URLSearchParams(Buffer.concat(chunks).toString());
        if (input.get('passcode') !== passcode) return response.writeHead(401).end('Try the test passcode again');
        const session = randomUUID();
        sessions.add(session);
        logins++;
        return response.writeHead(303, { location: '/', 'set-cookie': 'reading_session=' + session + '; Path=/; HttpOnly; SameSite=Lax' }).end();
      } catch { return response.writeHead(400).end(); }
    }
    if (!signedIn) return response.writeHead(401, { 'cache-control': 'no-store' }).end('Source account sign-in required');
    if (request.url === '/members/catalog' || request.url === '/members/chapter') return response.writeHead(204).end();
    const number = /^\/page\/([1-3])\.webp$/.exec(request.url)?.[1];
    if (!number) return response.writeHead(404).end();
    imageRequests++;
    const bytes = originals[Number(number) - 1];
    return response.writeHead(200, { 'content-type': 'image/webp', 'content-length': bytes.length, 'cache-control': 'no-store' }).end(bytes);
  }).listen(0, '127.0.0.1');
  await once(site, 'listening');
  return {
    origin: 'http://127.0.0.1:' + site.address().port, passcode, visits: () => visits, logins: () => logins,
    pageRequests: () => imageRequests, expire: () => sessions.clear(), close: () => stopFixtureServer(site),
  };
}

const sourceError = (page) => page.getByText('The source denied this request', { exact: true });
const signInLink = (page) => page.getByRole('link', { name: 'Sign in to source', exact: true });

async function openSignIn(page, context, backend, site, desktop) {
  const link = signInLink(page);
  const expected = backend + '/api/v1/webview#' + encodeURIComponent(site.origin + '/');
  await expect(link).toHaveAttribute('href', expected, { timeout: 20000 });
  if (desktop) {
    // The packaged app hands external URLs to Windows. Open that exact address
    // in the runner's controlled browser for the keyboard and cookie checks.
    const popup = await context.newPage();
    await popup.goto(expected);
    return popup;
  }
  const [popup] = await Promise.all([page.waitForEvent('popup'), link.click()]);
  await popup.waitForLoadState('domcontentloaded');
  assert.equal(popup.url(), expected);
  return popup;
}

async function waitForSite(popup) {
  const title = popup.locator('#title');
  await waitForFixture('the source login form to appear in the server WebView', async () => {
    if (await title.getByText('Fixture source sign-in', { exact: true }).count()) return true;
    if (/Connection Idle Timeout|disconnected/i.test(await popup.locator('#status').textContent() ?? '')) await popup.reload();
    return (await title.textContent())?.includes('Fixture source sign-in');
  }, 200000);
}

async function submitPasscode(popup, site) {
  await waitForSite(popup);
  const before = site.logins();
  await popup.locator('#inputtrap').click({ position: { x: 75, y: 86 } });
  await popup.keyboard.type(site.passcode, { delay: 45 });
  await popup.keyboard.press('Enter');
  await waitForFixture('the fixture website to accept the WebView login', () => site.logins() > before, 15000);
  await expect(popup.locator('#title')).toContainText('Fixture source signed in', { timeout: 12000 });
  await popup.close();
}

export async function verifySourceSiteSessions({ page, appOrigin, source, stockJar, evidenceDir, java, desktop, webViewRuntime }) {
  const site = await startReadingSite(source);
  const options = {
    evidenceDir, stockJar, java, javaOptions: ['-Dyomikura.fixture.requireSourceSignIn=true',
      ...(process.platform === 'win32' ? ['-Djavax.net.ssl.trustStoreType=Windows-ROOT', '-Djavax.net.ssl.trustStore=NONE'] : [])],
  };
  let primary, secondary, browser, popup;
  try {
    const artifacts = await compileExtensionUpdateFixtures({ evidenceDir, source, jar: stockJar,
      javaHome: process.env.JAVA_HOME, mediaOrigin: site.origin });
    primary = await startLibrary({ ...options, webViewRuntime, config: { kcefEnabled: true } });
    secondary = await startLibrary(options);
    const archive = path.join(artifacts, 'alpha-1.jar');
    const sourceId = await installFixtureExtension(primary.backend, archive);
    assert.equal(await installFixtureExtension(secondary.backend, archive), sourceId);
    if (desktop) browser = await chromium.launch({ channel: 'msedge' });
    const context = desktop ? await browser.newContext({ viewport: { width: 1280, height: 800 } }) : page.context();
    const catalog = appOrigin + '/browse/' + sourceId + '?query=Migration';
    const book = page.getByRole('link', { name: 'Migration Story', exact: true });

    await addProfile(page, appOrigin, 'Source sign-in fixture', primary.backend);
    await page.goto(catalog);
    await expect(sourceError(page)).toBeVisible({ timeout: 20000 });
    await waitForFixture('Suwayomi to prepare the WebView runtime', async () =>
      (await stat(path.join(primary.rootDir, 'bin', 'kcef', 'release'))).isFile(), 210000);
    let windowsHandoff;
    if (desktop) {
      const before = site.visits();
      await signInLink(page).click();
      windowsHandoff = await waitForFixture('the Windows browser to open the source in Suwayomi', () =>
        site.visits() > before, 20000).catch(() => false);
    }
    popup = await openSignIn(page, context, primary.backend, site, desktop);
    await waitForSite(popup);
    await popup.close();
    await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await expect(sourceError(page)).toBeVisible();
    assert.equal(site.logins(), 0, 'Closing the login window must leave the source signed out');

    popup = await openSignIn(page, context, primary.backend, site, desktop);
    await submitPasscode(popup, site);
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await expect(book).toBeVisible({ timeout: 20000 });
    await expect(page).toHaveURL(catalog);
    await expect(page.getByRole('textbox', { name: 'Search manga in source' })).toHaveValue('Migration');
    const mangaId = Number((await book.getAttribute('href')).split('/').at(-1));
    const { fetchChapters } = await fixtureGraphql(primary.backend, 'mutation($id:Int!){fetchChapters(input:{mangaId:$id}){chapters{id}}}', { id: mangaId });
    assert.ok(fetchChapters.chapters[0].id);

    site.expire();
    const reader = appOrigin + '/reader/' + fetchChapters.chapters[0].id;
    await page.goto(reader);
    await expect(sourceError(page)).toBeVisible({ timeout: 20000 });
    popup = await openSignIn(page, context, primary.backend, site, desktop);
    await submitPasscode(popup, site);
    await page.getByRole('button', { name: 'Retry reader', exact: true }).click();
    const picture = page.getByRole('region', { name: 'Reading surface', exact: true }).getByRole('img', { name: 'Page 1', exact: true });
    await expect(picture).toHaveCSS('opacity', '1', { timeout: 25000 });
    assert.ok(site.pageRequests() > 0);
    await expect(page).toHaveURL(reader);

    await addProfile(page, appOrigin, 'Separate source fixture', secondary.backend);
    await page.goto(catalog);
    await expect(sourceError(page)).toBeVisible({ timeout: 20000 });
    await expect(page.getByText('Source sign-in requires Suwayomi’s WebView to be enabled.', { exact: true })).toBeVisible();
    await expect(signInLink(page)).toHaveCount(0);
    await expect(book).toHaveCount(0);
    return { cancelledSafely: true, sameCatalogAndSearch: true, expiredChapterRecovered: true,
      separateLibrarySession: true, disabledWebViewExplained: true, windowsHandoff,
      signIns: site.logins(), readingPageRequests: site.pageRequests() };
  } finally {
    if (popup && !popup.isClosed()) await popup.close().catch(() => {});
    await browser?.close();
    await Promise.all([primary?.stop(), secondary?.stop()]);
    await site.close();
  }
}
