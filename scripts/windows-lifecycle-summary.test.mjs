import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { readQualification } from './windows-lifecycle-summary.mjs';

const source = 'a'.repeat(40);
const digest = 'b'.repeat(64);
const fixtureHash = 'c'.repeat(64);
const required = [
  'fresh-default', 'registered-uninstall', 'same-folder-reinstall', 'shortcut-and-registry', 'protected-files',
];

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'yomikura-q2-summary-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return {
    root,
    async write(lane, result) {
      const dir = path.join(root, 'q2-evidence-' + lane);
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, lane === 'Legacy' ? 'result.json' : 'report.json'),
        JSON.stringify(result));
    },
  };
}

test('scope and exact artifact identity are retained even with only partial evidence', async (t) => {
  const { root, write } = await fixture(t);
  await write('Default', {
    result: 'PASS', source, installerSha256: digest, scenario: 'Default',
    cases: required.map((id) => ({ id, status: 'PASS' })),
    protectedFiles: [{ before: fixtureHash, after: fixtureHash, status: 'PASS' }],
  });
  await write('Native', { result: 'PASS', source, evidenceLayer: 'native-fixture', exitCode: 0 });
  const report = await readQualification(root, source, digest);
  assert.equal(report.lanes.find(({ lane }) => lane === 'Default').status, 'PASS');
  assert.equal(report.lanes.find(({ lane }) => lane === 'Native').status, 'PASS');
  assert.equal(report.lanes.find(({ lane }) => lane === 'Legacy').status, 'BLOCKED');
  assert.equal(report.decision, 'NO-GO');
});

test('rejects different installer bytes, changed fixtures, and incomplete removal proof', async (t) => {
  const { root, write } = await fixture(t);
  await write('Managed', { result: 'PASS', source, installerSha256: 'f'.repeat(64) });
  await write('Default', {
    result: 'PASS', source, installerSha256: digest, scenario: 'Default',
    cases: required.map((id) => ({ id, status: 'PASS' })),
    protectedFiles: [{ before: fixtureHash, after: 'd'.repeat(64), status: 'PASS' }],
  });
  await write('Legacy', {
    result: 'PASS',
    installer: { target: { commit: source, sha256: digest } },
    protectedUpgrade: { before: { book: fixtureHash }, after: { book: fixtureHash } },
    reinstall: {
      status: 'PASS', uninstallerSha256: digest,
      beforeUninstall: { book: fixtureHash }, afterUninstall: { book: fixtureHash },
      afterReinstall: { book: 'd'.repeat(64) },
    },
  });
  await write('Volumes', { result: 'BLOCKED', source, installerSha256: digest, scenario: 'Volumes' });
  const report = await readQualification(root, source, digest);
  for (const lane of ['Managed', 'Default', 'Legacy']) {
    assert.equal(report.lanes.find((row) => row.lane === lane).status, 'FAIL');
  }
  assert.equal(report.lanes.find(({ lane }) => lane === 'Volumes').status, 'BLOCKED');
});
