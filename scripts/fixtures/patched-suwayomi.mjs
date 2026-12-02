import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const upstream = '9f8cc818b5df6d0e7e10e0de415903635d2c04de';
export const managedJarName = 'Suwayomi-Server-v2.4.2373.jar';

export async function digestFile(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

export async function patchedSuwayomi() {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.ok(path.isAbsolute(process.env.RUNNER_TEMP || ''));
  const directory = path.join(process.env.RUNNER_TEMP, 'local-metadata-runtime');
  const manifest = JSON.parse(await readFile(path.join(directory, 'runtime.json'), 'utf8'));
  assert.equal(manifest.upstream, upstream);
  assert.match(manifest.sha256, /^[a-f0-9]{64}$/);
  assert.equal(manifest.patchSha256, await digestFile(new URL('../../patches/suwayomi/local-chapter-comicinfo.patch', import.meta.url)));
  assert.equal(manifest.opdsPatchSha256, await digestFile(new URL('../../patches/suwayomi/opds-subpath.patch', import.meta.url)));
  assert.equal(manifest.coversPatchSha256, await digestFile(new URL('../../patches/suwayomi/local-covers-on-demand.patch', import.meta.url)));
  assert.equal(manifest.queuePatchSha256, await digestFile(new URL('../../patches/suwayomi/download-queue-order.patch', import.meta.url)));
  assert.equal(manifest.progressPatchSha256, await digestFile(new URL('../../patches/suwayomi/conditional-chapter-progress.patch', import.meta.url)));
  assert.equal(manifest.downloadRecoveryPatchSha256, await digestFile(new URL('../../patches/suwayomi/interrupted-download-pages.patch', import.meta.url)));
  const jar = path.join(directory, managedJarName);
  assert.equal(await digestFile(jar), manifest.sha256);
  return { ...manifest, jar };
}
