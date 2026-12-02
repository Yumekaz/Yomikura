import assert from 'node:assert/strict';
import { createReadStream } from 'node:fs';
import { once } from 'node:events';
import { mkdtemp, stat } from 'node:fs/promises';
import { createServer } from 'node:https';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { makeFixtureCertificate, stopFixtureServer, updateWindowsFixtureTrust } from './hosted-suwayomi.mjs';

export const stagedJarName = 'Suwayomi-Server-v2.4.2373-yomikura-staged.jar';

export async function startRuntimeDownload(runtime, javaArchive) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.equal(process.env.RUNNER_OS, 'Windows');
  const directory = await mkdtemp(path.join(process.env.RUNNER_TEMP, 'runtime-download-tls-'));
  const certificate = await makeFixtureCertificate(directory, 'localhost');
  const jar = { file: runtime.jar, size: (await stat(runtime.jar)).size, mode: javaArchive ? 'hold' : 'altered',
    counts: { redirects: 0, altered: 0, verified: 0 } };
  const java = javaArchive ? { file: javaArchive, size: (await stat(javaArchive)).size, mode: 'hold',
    counts: { redirects: 0, altered: 0, verified: 0 } } : undefined;
  const assets = new Map([[stagedJarName, jar], ['java.zip', java]]);
  const sendVerified = (asset, response) => {
    void pipeline(createReadStream(asset.file), response).then(() => asset.counts.verified++, () => response.destroy());
  };
  const server = createServer({ key: certificate.key, cert: certificate.cert }, (request, response) => {
    if (request.method !== 'GET') { response.writeHead(405).end(); return; }
    const name = request.url.split('/').at(-1);
    const asset = assets.get(name);
    if (!asset) { response.writeHead(404).end(); return; }
    if (request.url === `/releases/${name}`) {
      asset.counts.redirects++;
      response.writeHead(302, { location: `/assets/${name}` }).end();
      return;
    }
    if (request.url !== `/assets/${name}`) { response.writeHead(404).end(); return; }
    if (asset.mode === 'altered') {
      asset.counts.altered++;
      response.writeHead(200, { 'content-type': 'application/octet-stream' }).end('Invalid staging payload');
      return;
    }
    response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': asset.size });
    if (asset.mode === 'hold') {
      asset.held = response;
      const chunk = createReadStream(asset.file, { end: 256 * 1024 - 1 });
      chunk.on('error', () => response.destroy());
      response.once('close', () => chunk.destroy());
      chunk.pipe(response, { end: false });
    } else if (asset.mode === 'pause') asset.held = response;
    else sendVerified(asset, response);
  });

  await updateWindowsFixtureTrust(certificate.ca, 'add');
  try {
    const ready = once(server, 'listening');
    server.listen(9449, '127.0.0.1');
    await ready;
  } catch (error) {
    await updateWindowsFixtureTrust(certificate.ca, 'remove');
    throw error;
  }
  return {
    counts: jar.counts,
    javaCounts: java?.counts,
    serveVerifiedBytes() { jar.mode = 'verified'; },
    pauseNext(name) {
      const asset = assets.get(name);
      assert.ok(asset);
      asset.held = undefined;
      asset.mode = 'pause';
    },
    waiting(name) {
      const asset = assets.get(name);
      return asset?.mode === 'pause' && asset.held && !asset.held.destroyed;
    },
    resume(name) {
      const asset = assets.get(name);
      assert.ok(asset?.mode === 'pause' && asset.held && !asset.held.destroyed);
      asset.mode = 'verified';
      sendVerified(asset, asset.held);
    },
    interrupt(name) {
      const asset = assets.get(name);
      assert.ok(asset?.held && !asset.held.destroyed, 'The transfer must be in progress before interrupting it');
      asset.mode = 'verified';
      asset.held.destroy();
    },
    async close() {
      try { await stopFixtureServer(server); }
      finally { await updateWindowsFixtureTrust(certificate.ca, 'remove'); }
    },
  };
}
