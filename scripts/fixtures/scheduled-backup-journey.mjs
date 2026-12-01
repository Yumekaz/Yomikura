import assert from 'node:assert/strict';
import { copyFile, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { expect } from '@playwright/test';
import { sha256, waitForFixture } from './hosted-suwayomi.mjs';

const title = 'Scheduled Backup Story';
const minute = 60000;
const lastRunEntry = /(<entry key="lastAutomatedBackup">)(\d+)(<\/entry>)/;

export async function verifyServerSchedule({ page, appOrigin, rootDir, source, server, hideReader, stopServer, restartServer }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  const chapter = path.join(rootDir, 'local', title, 'Chapter 01');
  await mkdir(chapter, { recursive: true });
  await copyFile(path.join(source, 'public', 'demo', 'paper-garden-page.webp'), path.join(chapter, '001.webp'));
  await page.goto(appOrigin + '/library');
  await page.getByRole('link', { name: 'Add books', exact: true }).click();
  await page.getByRole('link', { name: 'Browse Local source', exact: true }).click();
  await page.getByRole('link', { name: title, exact: true }).click({ timeout: 45000 });
  await page.getByRole('button', { name: 'Add to Library', exact: true }).click();
  await page.getByRole('button', { name: 'Save to library', exact: true }).click();
  await expect(page.getByRole('button', { name: 'In Library', exact: true })).toBeVisible();

  const prefs = path.join(rootDir, 'settings', 'server_util.xml');
  const archiveDir = path.join(rootDir, 'backups');
  const lastRun = async () => Number((await readFile(prefs, 'utf8')).match(lastRunEntry)?.[2] ?? 0);
  const files = async () => {
    const names = (await readdir(archiveDir)).filter((name) => /^org\.suwayomi\.tachidesk\.auto_.*\.tachibk$/.test(name));
    return new Map(await Promise.all(names.map(async (name) => [name, (await stat(path.join(archiveDir, name))).mtimeMs])));
  };
  const newArchive = async (before, since) => {
    if (await lastRun() < since) return undefined;
    const after = await files();
    const changed = [...after].filter(([name, modified]) => modified !== before.get(name));
    if (!changed.length) return undefined;
    assert.equal(changed.length, 1, 'A scheduled run should produce one backup');
    return { name: changed[0][0], bytes: await readFile(path.join(archiveDir, changed[0][0])) };
  };

  const dueAt = Math.ceil((Date.now() + 45000) / minute) * minute;
  const due = new Date(dueAt);
  const time = [due.getHours(), due.getMinutes()].map((part) => String(part).padStart(2, '0')).join(':');
  const result = await server.query(
    'mutation($input:SetSettingsInput!){setSettings(input:$input){settings{backupTime backupInterval}}}',
    { input: { settings: { backupTime: time, backupInterval: 1 } } },
  );
  assert.deepEqual(result.setSettings.settings, { backupTime: time, backupInterval: 1 });
  await waitForFixture('persisted server backup checkpoint', lastRun);
  const before = await files();
  await hideReader();
  assert.ok(Date.now() < dueAt, 'Close the reader before the scheduled backup minute');
  const scheduled = await waitForFixture('backup at the real scheduled time with the reader closed',
    () => newArchive(before, dueAt), dueAt - Date.now() + 60000);
  await validateServerArchive(server.origin, scheduled);

  await stopServer();
  const backupMarker = await readFile(prefs, 'utf8');
  assert.match(backupMarker, lastRunEntry);
  // Age the scheduler's actual persisted checkpoint in this disposable library.
  // The runner's clock and the underlying library contents stay intact.
  const overdue = Date.now() - 25 * 60 * minute;
  await writeFile(prefs, backupMarker.replace(lastRunEntry, (_, open, _value, close) => `${open}${overdue}${close}`));
  const beforeRestart = await files();
  const restartAt = Date.now();
  const restarted = await restartServer();
  const catchUp = await waitForFixture('automatic catch-up after a day of simulated downtime',
    () => newArchive(beforeRestart, restartAt), 60000);
  await validateServerArchive(restarted.origin, catchUp);
  return { scheduledArchiveSha256: sha256(scheduled.bytes), catchUpArchiveSha256: sha256(catchUp.bytes), time };
}

async function validateServerArchive(origin, { name, bytes }) {
  assert.ok(gunzipSync(bytes).includes(title), 'The scheduled file should contain the fixture title');
  const form = new FormData();
  form.append('operations', JSON.stringify({
    query: 'query($backup:Upload!){validateBackup(input:{backup:$backup}){missingSources{name} missingTrackers{name}}}',
    variables: { backup: null },
  }));
  form.append('map', JSON.stringify({ '0': ['variables.backup'] }));
  form.append('0', new Blob([bytes], { type: 'application/gzip' }), name);
  const response = await fetch(origin + '/api/graphql', { method: 'POST', body: form, signal: AbortSignal.timeout(15000) });
  const result = await response.json();
  assert.ok(response.ok && !result.errors, 'Suwayomi must validate the scheduled archive for restore');
  assert.deepEqual(result.data.validateBackup, { missingSources: [], missingTrackers: [] });
}

export async function verifyDeviceSchedule({ page, appOrigin, backend, twoTabs }) {
  const settings = appOrigin + '/settings/backup';
  const context = page.context();
  const route = backend + '/api/graphql';
  let exports = 0;
  let releaseExport;
  const holdExport = new Promise((resolve) => { releaseExport = resolve; });
  const observe = async (request) => {
    if (request.request().postData()?.includes('mutation CreateBackup')) {
      exports += 1;
      if (twoTabs && exports === 1) await holdExport;
    }
    await request.continue();
  };
  await page.goto(settings);
  await expect(page.getByText('No scheduled device backup yet', { exact: true })).toBeVisible();
  await context.route(route, observe);
  let second;
  try {
    const schedule = page.getByLabel('Device backup schedule', { exact: true });
    await schedule.click();
    await page.getByRole('option', { name: 'Every 12 hours', exact: true }).click();
    await expect(schedule).toHaveAttribute('data-value', '12');
    if (twoTabs) {
      second = await context.newPage();
      await second.goto(settings);
      await expect(second.getByLabel('Device backup schedule', { exact: true })).toHaveAttribute('data-value', '12');
      const lockName = `yomikura-scheduled-backup:${backend}`;
      await expect.poll(() => second.evaluate(async (name) =>
        (await navigator.locks.query()).pending.some((lock) => lock.name === name), lockName), { timeout: 15000 }).toBe(true);
      releaseExport();
      await expect(second.getByText(/^Last device backup:/)).toBeVisible({ timeout: 35000 });
    }
    await expect(page.getByText(/^Last device backup:/)).toBeVisible({ timeout: 35000 });
    await page.reload();
    await expect(page.getByText(/^Last device backup:/)).toBeVisible({ timeout: 35000 });
    await expect(page.getByRole('region', { name: 'Saved backups' }).getByText(/^Automatic ·/)).toHaveCount(1);
    assert.equal(exports, 1, 'Only one due export should create a verified device copy');
    return { exports, sharedBrowserTabs: twoTabs, verifiedDeviceStatus: true };
  } finally {
    releaseExport();
    await second?.close();
    await context.unroute(route, observe);
  }
}
