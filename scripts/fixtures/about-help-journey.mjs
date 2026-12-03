import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { expect } from '@playwright/test';
import { verifyReleaseLabels } from './notes-release-journey.mjs';
import { stopFixtureServer, waitForFixture } from './hosted-suwayomi.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';

const projectUrl = 'https://github.com/Yumekaz/Yomikura/';
const troubleshooting = projectUrl + 'blob/main/docs/TROUBLESHOOTING.md';
const releaseApi = 'https://api.github.com/repos/Suwayomi/Suwayomi-Server/releases/latest';

export async function verifyAboutHelp({ page, appOrigin, backend, source, desktop }) {
  const { version } = JSON.parse(await readFile(path.join(source, 'package.json'), 'utf8'));
  const { aboutServer } = await fixtureGraphql(backend, '{aboutServer{version platformInfo{os{name} jvm{javaVersion}}}}');
  const offer = (route) => route.fulfill({ json: { tag_name: 'v99.0.0' } });
  await page.route(releaseApi, offer);
  try {
    assert.equal((await verifyReleaseLabels(page, appOrigin, desktop)).version, version);
    await expect(page.getByText(`Running: ${aboutServer.version} · Latest stable: 99.0.0`, { exact: true })).toBeVisible({ timeout: 30000 });
    const { os, jvm } = aboutServer.platformInfo;
    const platform = page.getByText(`Server platform · ${os.name} · Java ${jvm.javaVersion}`, { exact: true });
    await expect(platform).toBeVisible();
    const help = page.getByRole('link', { name: 'Troubleshooting', exact: true });
    await expect(help).toHaveAttribute('href', troubleshooting);
    for (const [name, target] of [['Report a bug', 'issues/new?template=bug_report.yml'], ['Privacy', 'blob/main/PRIVACY.md']]) {
      await expect(page.getByRole('link', { name, exact: true })).toHaveAttribute('href', projectUrl + target);
    }
    if (desktop) {
      assert.equal(await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('plugin:app|version')), version);
      let visited = false;
      const browserDestination = createServer((request, response) => {
        if (request.url === '/fixture-troubleshooting') visited = true;
        response.writeHead(200, { 'content-type': 'text/html' }).end('<title>Fixture troubleshooting destination</title>');
      });
      browserDestination.listen(0, '127.0.0.1');
      await once(browserDestination, 'listening');
      try {
        // Keep the packaged Help anchor and exercise the actual Windows browser handoff.
        await help.evaluate((anchor, port) => { anchor.href = `http://127.0.0.1:${port}/fixture-troubleshooting`; }, browserDestination.address().port);
        await help.press('Enter');
        await waitForFixture('the installed Help link to reach the browser', () => visited, 30000);
      } finally {
        await help.evaluate((anchor, url) => { anchor.href = url; }, troubleshooting);
        await stopFixtureServer(browserDestination);
      }
    } else {
      const reply = (route) => route.fulfill({ contentType: 'text/html', body: '<title>Fixture troubleshooting destination</title>' });
      await page.context().route(troubleshooting, reply);
      try {
        const [popup] = await Promise.all([page.waitForEvent('popup'), help.press('Enter')]);
        await expect(popup).toHaveURL(troubleshooting);
        await popup.close();
      } finally {
        await page.context().unroute(troubleshooting, reply);
      }
    }
    await expect(page).toHaveURL(appOrigin + '/settings/about');

    const check = page.getByRole('button', { name: 'Check', exact: true });
    const connection = page.getByRole('link', { name: 'Open connection settings', exact: true });
    const graphql = backend + '/api/graphql';
    const unavailable = (route) => /\bRuntime(?:Info|Version)\b/.test(route.request().postDataJSON()?.query ?? '')
      ? route.abort('connectionrefused') : route.continue();
    const update = page.getByRole('status', { name: 'Server update', exact: true });
    await expect(update).toContainText('New Suwayomi release: v99.0.0');
    await page.route(graphql, unavailable);
    try {
      await check.click();
      await expect(page.getByText(/^Running: Unavailable/)).toBeVisible();
      await expect(platform).toHaveCount(0);
      await expect(update).toHaveCount(0);
      await expect(connection).toHaveAttribute('href', '/settings/connection');
      await expect(page.getByRole('button', { name: 'Save support report', exact: true })).toHaveCount(0);
      await page.getByRole('button', { name: 'Preview support report', exact: true }).click();
      const contents = page.getByLabel('Report contents', { exact: true });
      await expect(contents).toContainText('Connect to Suwayomi');
      const preview = await contents.textContent();
      const report = JSON.parse(preview);
      assert.equal(report.connection, 'error');
      assert.equal(report.yomikura, version);
      assert.equal(report.suwayomi, 'Unavailable');
      assert.ok(!preview.includes(backend));
      await page.getByRole('button', { name: 'Close report preview', exact: true }).click();
    } finally {
      await page.unroute(graphql, unavailable);
    }
    await check.click();
    await expect(platform).toBeVisible();
    await expect(update).toBeVisible();
    return { version, serverVersion: aboutServer.version, serverPlatform: os.name, javaVersion: jvm.javaVersion,
      troubleshootingHandoff: true, reportsUnavailableAfterFailure: true, reconnectLink: true, versionRecoversOnRetry: true };
  } finally {
    await page.unroute(releaseApi, offer);
  }
}
