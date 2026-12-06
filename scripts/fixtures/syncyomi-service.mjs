import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';
import { promisify } from 'node:util';
import { sha256, stopSuwayomi, waitForFixture } from './hosted-suwayomi.mjs';

const run = promisify(execFile);
const version = '1.7.4';
const releases = {
  win32: { suffix: 'windows_x86_64.zip', sha: 'a9113951e9e20ebce286f0d11077baf5a505b04434a2366327bdb3c3a11561f2', binary: 'syncyomi.exe' },
  linux: { suffix: 'linux_x86_64.tar.gz', sha: '1dc4b3d8c81f934b07fb432f7f56805589db6eaddb941945bf9ba90c8644fd9f', binary: 'syncyomi' },
};

export async function startSyncYomiFixture(evidenceDir) {
  const release = releases[process.platform];
  assert.ok(release && process.arch === 'x64', 'SyncYomi fixture requires a supported runner');
  const root = await mkdtemp(path.join(evidenceDir, 'syncyomi-'));
  const name = 'syncyomi_' + version + '_' + release.suffix;
  const archive = process.env.YOMIKURA_SYNCYOMI_ARCHIVE || path.join(root, name);
  if (!process.env.YOMIKURA_SYNCYOMI_ARCHIVE) {
    const response = await fetch('https://github.com/SyncYomi/SyncYomi/releases/download/v' + version + '/' + name, { signal: AbortSignal.timeout(90000) });
    assert.ok(response.ok, 'The pinned SyncYomi release is unavailable');
    await writeFile(archive, new Uint8Array(await response.arrayBuffer()));
  }
  assert.equal(sha256(await readFile(archive)), release.sha, 'SyncYomi release checksum differs');
  await run('tar', ['-xf', archive, '-C', root, release.binary], { windowsHide: true, timeout: 20000 });

  const holder = createServer().listen(0, '127.0.0.1');
  await once(holder, 'listening');
  const { port } = holder.address();
  await new Promise((resolve, reject) => holder.close((error) => error ? reject(error) : resolve()));
  const address = 'http://127.0.0.1:' + port;
  await writeFile(path.join(root, 'config.toml'), 'host = "127.0.0.1"\nport = ' + port + '\ncheckForUpdates = false\ndatabaseType = "sqlite"\n');
  const service = spawn(path.join(root, release.binary), ['--config', root], { cwd: root, windowsHide: true, stdio: 'ignore' });
  const close = () => stopSuwayomi(service);
  const request = (endpoint, init) => fetch(address + '/api/' + endpoint, { signal: AbortSignal.timeout(8000), redirect: 'error', ...init });
  const post = (endpoint, body, headers) => request(endpoint, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
  const account = { username: 'sync-fixture', password: randomUUID() };
  try {
    await waitForFixture('the disposable SyncYomi installer to come online', async () => (await request('auth/onboard')).status === 204);
    const setup = await post('auth/onboard', account);
    assert.equal(setup.status, 204, 'SyncYomi fixture onboarding failed');
    const login = await post('auth/login', account);
    assert.equal(login.status, 204, 'SyncYomi fixture sign-in failed');
    const session = login.headers.getSetCookie().find((value) => value.startsWith('user_session='))?.split(';', 1)[0];
    assert.ok(session, 'The fixture login did not start a session');
    const stored = await post('keys', { name: 'Two disposable libraries', scopes: [] }, { cookie: session });
    assert.equal(stored.status, 201, 'The disposable SyncYomi key could not be created');
    const { key: apiKey } = await stored.json();
    assert.equal(typeof apiKey, 'string', 'The fixture must return its issued key');
    const capabilities = await request('sync/v2/capabilities', { headers: { 'X-API-Token': apiKey } });
    assert.equal(capabilities.status, 200, 'The disposable key must authorize the SyncYomi v2 client');
    return { address, apiKey, version, close };
  } catch (error) {
    await close();
    throw error;
  }
}
