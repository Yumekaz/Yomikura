import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, stat } from 'node:fs/promises';
import path from 'node:path';
import { expect } from '@playwright/test';
import { checkOperations, readOperations, readSuwayomiSchema } from './suwayomi-schema.mjs';
import { downloadSuwayomi, startSuwayomi, stopSuwayomi, waitForFixture } from './hosted-suwayomi.mjs';
import { hashDisplayedPage, openLocalTitle } from './local-import-journey.mjs';
import { digestFile } from './patched-suwayomi.mjs';

export const olderRuntime = {
  label: 'older-official',
  version: '2.3.2243',
  sha256: '821141b32e170d4a02d3cbdfed577ed8f07bd22383ff5f4132ebb5ae40e98dd5',
};
export const stockRuntime = {
  label: 'stock-current',
  version: '2.4.2373',
  sha256: 'dd05d523cc785b7acf90c9feac0bc84c53d5fb3af5ab2a33653646e2076e5217',
};

export async function fixtureGraphql(base, query, variables, timeoutMs = 10000) {
  assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
  const response = await fetch(base + '/api/graphql', {
    method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({ query, variables }),
  });
  const payload = await response.json();
  assert.ok(response.ok && payload.data && !payload.errors?.length, JSON.stringify(payload.errors ?? response.status));
  return payload.data;
}

async function verifyOperations(backend, source, older) {
  const results = checkOperations(await readSuwayomiSchema(backend), await readOperations(path.join(source, 'src/api/graphql')));
  const failures = Object.entries(results).filter(([, errors]) => errors.length);
  if (older) {
    assert.equal(failures.length, 1, JSON.stringify(failures));
    assert.equal(failures[0][0], 'RuntimeInfo');
    assert.match(failures[0][1][0], /Cannot query field "platformInfo"/);
  } else assert.deepEqual(failures, []);
  return { passed: Object.keys(results).length - failures.length, optionalFallbacks: failures.map(([name]) => name) };
}

export async function verifyRuntimeCompatibility({ page, appOrigin, backend, rootDir, source, runtime }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  const older = runtime.label === olderRuntime.label;
  const { aboutServer } = await fixtureGraphql(backend, '{ aboutServer { version } }');
  assert.equal(aboutServer.version.replace(/^v/, ''), runtime.version);
  const contract = await verifyOperations(backend, source, older);
  const releaseRequest = 'https://api.github.com/repos/Suwayomi/Suwayomi-Server/releases/latest';
  await page.route(releaseRequest, (route) => route.fulfill({ status: 503, json: {} }));
  try {
    await page.goto(appOrigin + '/settings/about');
    await expect(page.getByText(new RegExp(`Running: v?${runtime.version.replaceAll('.', '\\.')}\\b`))).toBeVisible({ timeout: 30000 });
    await expect(page.getByText('The latest Suwayomi release couldn’t be checked.', { exact: true })).toBeVisible();
    if (older) await expect(page.getByText('Server platform details require a newer Suwayomi version.', { exact: true })).toBeVisible();
    else await expect(page.getByText(/Server platform · .* · Java /)).toBeVisible();
  } finally { await page.unroute(releaseRequest); }

  await page.goto(appOrigin + '/settings/connection');
  await page.getByRole('button', { name: 'Test Connection', exact: true }).click();
  await expect(page.getByText('Connected Successfully', { exact: true })).toBeVisible({ timeout: 30000 });
  const title = 'Runtime Compatibility Story';
  const chapter = path.join(rootDir, 'local', title, 'Chapter 1');
  await mkdir(chapter, { recursive: true });
  const original = path.join(source, 'public', 'demo', 'paper-garden-page.webp');
  await copyFile(original, path.join(chapter, '001.webp'));
  await copyFile(path.join(source, 'public', 'demo', 'moonlit-courier-page.webp'), path.join(chapter, '002.webp'));
  await openLocalTitle(page, appOrigin, title);
  await page.getByRole('button', { name: 'Add to Library', exact: true }).click();
  await page.getByRole('button', { name: 'Save to library', exact: true }).click();
  await expect(page.getByRole('button', { name: 'In Library', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Resume', exact: true }).first().click();
  const pageSha256 = await hashDisplayedPage(page, backend, 1);
  assert.equal(pageSha256, await digestFile(original));
  const result = { runtime: runtime.label, version: aboutServer.version, jarSha256: runtime.sha256, contract, pageSha256, connectedAfterOptionalFailure: true };
  if (runtime.label === stockRuntime.label) {
    const { verifyRangeSelection } = await import('./range-selection-journey.mjs');
    result.rangeSelection = await verifyRangeSelection({ page, appOrigin, backend, rootDir, source });
  }
  return result;
}

export async function verifyWindowsCompatibility({ page, appOrigin, backend, rootDir, source, stockJar, patched, java }) {
  const stock = await verifyRuntimeCompatibility({ page, appOrigin, backend, rootDir, source, runtime: { ...stockRuntime, sha256: await digestFile(stockJar) } });
  const runtimes = [
    { ...stockRuntime, label: 'patched-current', sha256: patched.sha256, jar: patched.jar },
    { ...olderRuntime, jar: await downloadSuwayomi(process.env.RUNNER_TEMP, olderRuntime) },
  ];
  const results = [stock];
  for (const runtime of runtimes) {
    const rootDir = await mkdtemp(path.join(process.env.RUNNER_TEMP, 'runtime-version-'));
    const temp = path.join(rootDir, 'tmp');
    await mkdir(temp);
    const reservation = createServer().listen(0, '127.0.0.1');
    await once(reservation, 'listening');
    const { port } = reservation.address();
    await new Promise((resolve, reject) => reservation.close((error) => error ? reject(error) : resolve()));
    const address = `http://127.0.0.1:${port}`;
    const child = startSuwayomi(runtime.jar, { rootDir, java, port, webUIEnabled: false, systemTrayEnabled: false }, [`-Djava.io.tmpdir=${temp}`]);
    let startupError;
    child.once('error', (error) => { startupError = error; });
    try {
      await waitForFixture('disposable compatibility server', async () => {
        if (startupError || child.exitCode !== null) throw startupError ?? new Error('The compatibility server exited.');
        return (await fixtureGraphql(address, '{ aboutServer { version } }')).aboutServer.version;
      }, 90000);
      await page.goto(appOrigin + '/settings/connection');
      await page.getByRole('button', { name: 'Add Server Profile', exact: true }).click();
      await page.getByLabel('Profile Name', { exact: true }).fill(runtime.label);
      await page.getByLabel('Server URL', { exact: true }).fill(address);
      await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
      await expect(page.getByRole('button', { name: `Delete ${runtime.label} profile`, exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Test Connection', exact: true }).click();
      await expect(page.getByText('Connected Successfully', { exact: true })).toBeVisible({ timeout: 30000 });
      results.push(await verifyRuntimeCompatibility({ page, appOrigin, backend: address, rootDir, source, runtime }));
    } finally { if (!startupError) await stopSuwayomi(child); }
  }
  return results;
}
