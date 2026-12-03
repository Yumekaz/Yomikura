import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { packageWebReader } from '../website/scripts/package-web-reader.mjs';
import { verifyReleaseSbom, writeReleaseSbom } from './release-sbom.mjs';

assert.equal(process.env.GITHUB_ACTIONS, 'true');
const source = process.cwd(), root = path.resolve('.cache/candidate-web');
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
await mkdir(root, { recursive: true });
const archive = path.join(root, `Yomikura-web-${version}.zip`);
const commit = process.env.YOMIKURA_TESTED_COMMIT || process.env.GITHUB_SHA;
let digest;
const inventory = path.basename(archive) + '.spdx.json';
let sbom;
if (process.env.YOMIKURA_TESTED_COMMIT) {
  const built = JSON.parse(await readFile(path.join(root, 'build.json'), 'utf8'));
  const file = await readFile(archive);
  assert.equal(built.commit, commit);
  assert.equal(built.version, version);
  assert.equal(built.sha256, createHash('sha256').update(file).digest('hex'));
  assert.equal(built.bytes, file.length);
  digest = { sha256: built.sha256, bytes: built.bytes };
  if (built.sbom) {
    assert.equal(built.sbom, inventory);
    sbom = inventory;
  }
} else {
  digest = await packageWebReader({ source, webRoot: path.resolve('dist'), destination: archive, version, reader: { commit } });
  await writeReleaseSbom({ source, artifact: archive, kind: 'web', commit });
  sbom = inventory;
}
if (sbom) await verifyReleaseSbom(archive, commit);
const webRoot = path.join(root, 'extracted');
await promisify(execFile)('python3', ['-m', 'zipfile', '-e', archive, webRoot]);
await stat(path.join(webRoot, 'index.html'));
await writeFile(path.join(root, 'build.json'), JSON.stringify({ source, webRoot, version, commit, ...digest, sbom }, null, 2));
