import assert from 'node:assert/strict';
import { createReadStream } from 'node:fs';
import { once } from 'node:events';
import { mkdtemp, stat } from 'node:fs/promises';
import { createServer } from 'node:https';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { makeFixtureCertificate, stopFixtureServer, updateWindowsFixtureTrust } from './hosted-suwayomi.mjs';

export const stagedJarName = 'Suwayomi-Server-v2.4.2373-yomikura-staged.jar';

export async function startRuntimeDownload(runtime) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.equal(process.env.RUNNER_OS, 'Windows');
  const directory = await mkdtemp(path.join(process.env.RUNNER_TEMP, 'runtime-download-tls-'));
  const certificate = await makeFixtureCertificate(directory, 'localhost');
  const size = (await stat(runtime.jar)).size;
  const counts = { redirects: 0, altered: 0, verified: 0 };
  let serveVerified = false;
  const server = createServer({ key: certificate.key, cert: certificate.cert }, (request, response) => {
    if (request.method !== 'GET') { response.writeHead(405).end(); return; }
    if (request.url === `/releases/${stagedJarName}`) {
      counts.redirects++;
      response.writeHead(302, { location: `/assets/${stagedJarName}` }).end();
      return;
    }
    if (request.url !== `/assets/${stagedJarName}`) { response.writeHead(404).end(); return; }
    if (!serveVerified) {
      counts.altered++;
      response.writeHead(200, { 'content-type': 'application/java-archive' }).end('Invalid staging payload');
      return;
    }
    response.writeHead(200, { 'content-type': 'application/java-archive', 'content-length': size });
    void pipeline(createReadStream(runtime.jar), response).then(() => counts.verified++, () => response.destroy());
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
    counts,
    serveVerifiedBytes() { serveVerified = true; },
    async close() {
      try { await stopFixtureServer(server); }
      finally { await updateWindowsFixtureTrust(certificate.ca, 'remove'); }
    },
  };
}
