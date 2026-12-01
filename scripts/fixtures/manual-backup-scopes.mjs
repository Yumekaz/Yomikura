import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { expect } from '@playwright/test';
import { sha256, startSuwayomi, stopSuwayomi, waitForFixture } from './hosted-suwayomi.mjs';

const metadataKey = 'yomikura.backup-scope-fixture';
const metadataValue = 'fixture-client-metadata-value';
const serverSettings = {
  maxSourcesInParallel: 7,
  flareSolverrUrl: 'http://backup-settings-fixture.example.invalid:8191',
  socksProxyPassword: 'backup-fixture-excluded-password',
};

async function readSettings(query) {
  return (await query('{ settings { maxSourcesInParallel flareSolverrUrl socksProxyPassword } }')).settings;
}

async function readClientMetadata(query) {
  return (await query('{ metas { nodes { key value } } }')).metas.nodes.find(({ key }) => key === metadataKey)?.value;
}

async function readLibrary(query) {
  const data = await query(`{
    categories { nodes { id name } }
    mangas(filter: { inLibrary: { equalTo: true } }) {
      nodes {
        title sourceId
        categories { nodes { name } }
        chapters { nodes { name isRead lastPageRead lastReadAt isBookmarked } }
        trackRecords { nodes { trackerId remoteId libraryId lastChapterRead totalChapters status } }
      }
    }
  }`);
  return {
    collections: data.categories.nodes.filter(({ id }) => id !== 0).map(({ name }) => name).sort(),
    books: data.mangas.nodes.map(({ categories, chapters, trackRecords, ...book }) => ({
      ...book, collections: categories.nodes.map(({ name }) => name).sort(),
      chapters: chapters.nodes.sort((a, b) => a.name.localeCompare(b.name)),
      trackers: trackRecords.nodes.sort((a, b) => a.trackerId - b.trackerId),
    })).sort((a, b) => a.title.localeCompare(b.title)),
  };
}

async function requestGraphql(server, body, contentType) {
  const response = await fetch(server + '/api/graphql', {
    method: 'POST', body, headers: contentType ? { 'content-type': contentType } : undefined,
    signal: AbortSignal.timeout(10000),
  });
  const result = await response.json();
  assert.ok(response.ok && result.data && !result.errors, 'The disposable restore server did not accept the backup request');
  return result.data;
}

async function restoreIntoCleanLibrary({ java, jar }, archive, name, expected, host) {
  assert.ok(process.env.RUNNER_TEMP);
  const rootDir = await mkdtemp(path.join(process.env.RUNNER_TEMP, 'manual-backup-restore-'));
  const reservation = createServer();
  await new Promise((resolve, reject) => reservation.once('error', reject).listen(0, '127.0.0.1', resolve));
  const port = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));
  const server = `http://127.0.0.1:${port}`;
  const query = (query, variables) => requestGraphql(server, JSON.stringify({ query, variables }), 'application/json');
  const child = startSuwayomi(jar, { java, rootDir, port, webUIEnabled: false });
  let spawnError;
  child.once('error', (error) => { spawnError = error; });
  try {
    await waitForFixture('clean Suwayomi backup restore server', async () =>
      !spawnError && (await query('{ aboutServer { version } }')).aboutServer.version);
    const before = await readSettings(query);
    assert.deepEqual(await readLibrary(query), { collections: [], books: [] });
    assert.equal(await readClientMetadata(query), undefined);
    assert.notEqual(before.flareSolverrUrl, serverSettings.flareSolverrUrl);
    assert.notEqual(before.maxSourcesInParallel, serverSettings.maxSourcesInParallel);

    const form = new FormData();
    // Enable both restore sections to test whether each exported archive carries their data.
    form.append('operations', JSON.stringify({
      query: `mutation Restore($backup: Upload!) {
        restoreBackup(input: { backup: $backup, flags: { includeClientData: true, includeServerSettings: true } }) { id }
      }`,
      variables: { backup: null },
    }));
    form.append('map', JSON.stringify({ '0': ['variables.backup'] }));
    form.append('0', new Blob([archive], { type: 'application/gzip' }), name);
    const { restoreBackup: { id } } = await requestGraphql(server, form);
    assert.ok(id, 'The clean server returned no restore job ID');
    await waitForFixture('completed clean backup restore', async () =>
      (await query('query($id:String!){restoreStatus(id:$id){state}}', { id })).restoreStatus?.state === 'SUCCESS', 45000);

    // The pinned server exports its built-in Default row and recreates it as a regular
    // collection on an empty library. Check this exact extra row and every book membership.
    await assert.deepEqual(await readLibrary(query), { ...expected, collections: ['Default', ...expected.collections].sort() });
    assert.equal(await readClientMetadata(query), host ? metadataValue : undefined);
    const restored = await readSettings(query);
    assert.equal(restored.maxSourcesInParallel, host ? serverSettings.maxSourcesInParallel : before.maxSourcesInParallel);
    assert.ok(restored.flareSolverrUrl === (host ? serverSettings.flareSolverrUrl : before.flareSolverrUrl), 'Server URL did not match the export scope');
    assert.ok(restored.socksProxyPassword === before.socksProxyPassword, 'An excluded server credential was restored');
  } finally {
    if (!spawnError) await stopSuwayomi(child);
  }
}

export async function verifyManualBackupScopes({ page, appOrigin, graphql, runtime }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  await graphql('mutation($input:SetSettingsInput!){setSettings(input:$input){settings{maxSourcesInParallel}}}', {
    input: { settings: { ...serverSettings, socksProxyEnabled: false, flareSolverrEnabled: false } },
  });
  await graphql('mutation($key:String!,$value:String!){setGlobalMeta(input:{meta:{key:$key,value:$value}}){meta{key}}}', {
    key: metadataKey, value: metadataValue,
  });
  const configured = await readSettings(graphql);
  assert.ok(Object.entries(serverSettings).every(([key, value]) => configured[key] === value), 'Could not seed the dummy server settings');
  assert.equal(await readClientMetadata(graphql), metadataValue);
  const expected = await readLibrary(graphql);
  assert.equal(expected.books.length, 2);
  assert.ok(expected.books.some(({ chapters, trackers }) => trackers.length && chapters.some((chapter) => chapter.isBookmarked && chapter.lastReadAt)));

  await page.goto(appOrigin + '/settings/backup');
  const includeHost = page.getByRole('checkbox', { name: 'Include server settings and client metadata', exact: true });
  const create = page.getByRole('button', { name: 'Create & Download Backup', exact: true });
  const saved = page.getByRole('region', { name: 'Saved backups' });
  const results = [];
  for (const scope of ['library', 'host']) {
    const host = scope === 'host';
    await expect(includeHost).toBeEnabled();
    await expect(includeHost).not.toBeChecked();
    if (host) await includeHost.check();
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), create.click()]);
    const name = download.suggestedFilename();
    assert.match(name, new RegExp(`^yomikura-${scope}-.*\\.tachibk$`));
    const archive = await readFile(await download.path());
    await expect(saved.getByText(name, { exact: true })).toBeVisible();
    await expect(includeHost).not.toBeChecked();
    const serialized = gunzipSync(archive);
    assert.equal(serialized.includes(serverSettings.flareSolverrUrl), host, 'The server URL must appear only in the host archive');
    assert.equal(serialized.includes(metadataValue), host, 'Client metadata must appear only in the host archive');
    assert.ok(!serialized.includes(serverSettings.socksProxyPassword), 'The excluded server credential must never appear in an exported archive');
    await restoreIntoCleanLibrary(runtime, archive, name, expected, host);
    results.push({ scope, archiveSha256: sha256(archive), cleanRestore: 'PASS', serverSettings: host, clientMetadata: host });
  }
  return {
    archives: results,
    excludedCredential: 'Absent from both exports and fresh restores',
    restoredDefaultCollection: 'Suwayomi created one additional empty Default collection',
  };
}
