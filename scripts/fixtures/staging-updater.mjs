import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import path from 'node:path';
import { expect } from '@playwright/test';

export async function startStagingFeed(installer) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.equal(process.env.RUNNER_OS, 'Windows');
  const tls = path.join(process.env.RUNNER_TEMP, 'yomikura-test-feed');
  const { version } = JSON.parse(await readFile('package.json', 'utf8'));
  const [payload, signature, key, cert] = await Promise.all([
    readFile(installer), readFile(installer + '.sig', 'utf8'),
    readFile(path.join(tls, 'server.key')), readFile(path.join(tls, 'server.crt')),
  ]);
  assert.ok(signature.trim(), 'The exact candidate must have a Tauri updater signature');
  const bad = Buffer.from(payload);
  bad[bad.length - 1] ^= 1;
  let altered = true, payloadRequests = 0, manifestRequests = 0, mode = 'stable';
  const server = createServer({ key, cert }, (request, response) => {
    if (request.url === '/latest.json') {
      manifestRequests++;
      if (mode === 'unreachable') { response.destroy(); return; }
      const manifest = {
        version: mode === 'preview-version' ? `${version}-beta.1` : version,
        channel: mode === 'preview-channel' ? 'preview' : 'stable',
        platforms: { 'windows-x86_64': { url: 'https://127.0.0.1:9238/candidate-setup.exe', signature: signature.trim() } },
      };
      response.writeHead(200, { 'content-type': 'application/json' });
      return response.end(JSON.stringify(manifest));
    }
    if (request.url === '/candidate-setup.exe') {
      payloadRequests++;
      response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': payload.length });
      return response.end(altered ? bad : payload);
    }
    response.writeHead(404).end();
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(9238, '127.0.0.1', resolve); });
  return { server, version, setMode: (next) => { mode = next; }, serveSignedBytes: () => { altered = false; }, payloadRequests: () => payloadRequests, manifestRequests: () => manifestRequests };
}

export async function exerciseStagedFeed(page, feed, { origin, readerPath, unchanged, control }) {
  const checkSettings = () => page.getByRole('button', { name: 'Check for Updates', exact: true }).click();
  const refreshBanner = () => page.evaluate(() => window.dispatchEvent(new Event('yomikura-check-updates')));
  const banner = page.getByRole('button', { name: 'Update', exact: true });
  const install = page.getByRole('button', { name: 'Download & Relaunch Update', exact: true });
  const checkFailed = page.getByRole('alert').filter({ hasText: 'Updates could not be checked' });
  const current = page.getByRole('status').filter({ hasText: 'No newer stable release is available' });

  await page.goto(`${origin}/settings/about`);
  await checkSettings();
  await expect(banner).toBeVisible();
  await expect(install).toBeVisible();
  feed.setMode('unreachable');
  await refreshBanner();
  await checkSettings();
  await expect(checkFailed).toHaveCount(control ? 1 : 2, { timeout: 30000 });
  await expect(current).toHaveCount(0);
  if (control) {
    await expect(install).toBeVisible();
    await expect(banner).toBeVisible();
  } else {
    await expect(install).toHaveCount(0);
    await expect(banner).toHaveCount(0);
    await page.goto(`${origin}${readerPath}`);
    await expect(page.getByText('3 of 4 pages', { exact: true })).toBeVisible({ timeout: 60000 });
    await expect(page.locator('[id^="reader-page-"]').getByRole('img', { name: 'Page 3', exact: true })).toHaveCSS('opacity', '1');
    await page.goto(`${origin}/settings/about`);
    await expect(page.getByRole('button', { name: 'Retry update check', exact: true })).toBeVisible();
  }
  await unchanged();

  for (const mode of ['preview-version', 'preview-channel']) {
    feed.setMode(mode);
    const requests = feed.manifestRequests();
    if (!control && mode === 'preview-version') await page.getByRole('button', { name: 'Retry update check', exact: true }).click();
    else await refreshBanner();
    await checkSettings();
    await expect.poll(feed.manifestRequests).toBeGreaterThanOrEqual(requests + 2);
    if (control) {
      const version = mode === 'preview-version' ? `${feed.version}-beta.1` : feed.version;
      await expect(page.getByText(`Update Available: v${version}`, { exact: true })).toBeVisible();
      await expect(banner).toBeVisible();
    } else {
      await expect(current).toBeVisible();
      await expect(install).toHaveCount(0);
      await expect(banner).toHaveCount(0);
      await expect(checkFailed).toHaveCount(0);
    }
  }
  assert.equal(feed.payloadRequests(), 0);
  await unchanged();
  if (control) return;

  feed.setMode('stable');
  feed.serveSignedBytes();
  await refreshBanner();
  await checkSettings();
  await expect(banner).toBeVisible();
  await expect(page.getByText(`Update Available: v${feed.version}`, { exact: true })).toBeVisible();
  await expect(checkFailed).toHaveCount(0);
  await install.click({ timeout: 5000 }).catch((error) => { if (!page.isClosed()) throw error; });
}

export async function installStagedUpdate(page, feed, unchanged) {
  await page.goto('http://tauri.localhost/settings/about');
  await page.getByRole('button', { name: 'Check for Updates', exact: true }).click();
  await expect(page.getByText(`Update Available: v${feed.version}`, { exact: true })).toBeVisible({ timeout: 45000 });
  const install = page.getByRole('button', { name: 'Download & Relaunch Update', exact: true });
  await install.click();
  await expect(page.getByRole('alert').filter({ hasText: /unverified file|could not be verified/i })).toBeVisible({ timeout: 45000 });
  assert.equal(feed.payloadRequests(), 1);
  await unchanged();
  feed.serveSignedBytes();
  await install.click();
}
