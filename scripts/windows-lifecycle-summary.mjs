/** Consolidate the runner's evidence without upgrading a missing test to PASS. */
import { readFile, writeFile, appendFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const statuses = new Set(['PASS', 'FAIL', 'BLOCKED', 'NOT RUN']);
const lanes = {
  Default: 'Default-drive install, registered removal and reinstall',
  Passive: 'Passive Setup and registered removal',
  Update: 'Silent and update mode on the same bytes',
  Volumes: 'Custom volume, locked files, low space and detached library',
  Recovery: 'Blocked final uninstall and recovery with the retained command',
  Legacy: 'Public v1.0.25 and reader state after registered removal and reinstall',
  Managed: 'Installed managed Suwayomi and registered removal',
  Native: 'Native process-interruption fixtures',
};
const packageCases = {
  Default: ['fresh-default', 'registered-uninstall', 'same-folder-reinstall', 'shortcut-and-registry', 'protected-files'],
  Passive: ['passive-install', 'passive-registered-uninstall', 'shortcut-and-registry', 'protected-files'],
  Update: ['silent-install', 'update-mode-same-bytes', 'registered-uninstall', 'shortcut-and-registry', 'protected-files'],
  Volumes: ['low-space-refusal', 'invalid-destination', 'busy-uninstall-refusal', 'custom-install', 'offline-library-during-removal', 'protected-files', 'same-folder-reinstall'],
  Recovery: ['fresh-default', 'blocked-final-removal', 'resume-pending-removal', 'shortcut-and-registry', 'protected-files', 'same-folder-reinstall'],
};
const outstanding = [
  ['Signed updater on exact bytes', 'Separate pinned Verify rehearsal on an approved staging artifact.'],
  ['Windows Settings and custom interactive installer', 'Needs an interactive disposable Windows desktop.'],
  ['Removable media and drive letter reassignment', 'The disposable VHD is a fixed virtual disk.'],
  ['Installed process interruption and VM power loss', 'Native fixture evidence is reported separately.'],
  ['Standard-user install and separately running Java', 'Requires a standard-user guest or an explicitly configured runner.'],
];

function matchingHashes(before, after) {
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object') return false;
  const entries = Object.entries(before);
  return entries.length > 0
    && entries.length === Object.keys(after).length
    && entries.every(([id, hash]) => /^[a-f0-9]{64}$/.test(hash ?? '') && after[id] === hash);
}

export async function readQualification(directory, source, digest) {
  const rows = [];
  for (const [lane, label] of Object.entries(lanes)) {
    const name = lane === 'Legacy' ? 'result.json' : 'report.json';
    let report;
    try {
      report = JSON.parse((await readFile(path.join(directory, 'q2-evidence-' + lane, name), 'utf8')).replace(/^\uFEFF/, ''));
      if (!report || typeof report !== 'object') throw new Error('Empty evidence.');
    } catch (error) {
      rows.push({ lane, label, status: error.code === 'ENOENT' ? 'BLOCKED' : 'FAIL', reason: 'No readable lane evidence.' });
      continue;
    }
    const reportSource = lane === 'Legacy' ? report.installer?.target?.commit : report.source;
    const reportDigest = lane === 'Legacy' ? report.installer?.target?.sha256 : report.installerSha256;
    const bound = /^[a-f0-9]{40}$/.test(source ?? '') && reportSource === source
      && (lane === 'Native' ? report.evidenceLayer === 'native-fixture'
        : /^[a-f0-9]{64}$/.test(digest ?? '') && reportDigest === digest);
    let status = statuses.has(report.result) ? report.result : 'FAIL';
    let reason = '';
    if (!bound) {
      status = 'FAIL';
      reason = 'Evidence identity is missing or mismatched.';
    } else if (status === 'PASS' && lane === 'Legacy' &&
      (report.reinstall?.status !== 'PASS' ||
        !/^[a-f0-9]{64}$/.test(report.reinstall.uninstallerSha256 ?? '') ||
        !matchingHashes(report.protectedUpgrade?.before, report.protectedUpgrade?.after) ||
        !matchingHashes(report.reinstall.beforeUninstall, report.reinstall.afterUninstall) ||
        !matchingHashes(report.reinstall.beforeUninstall, report.reinstall.afterReinstall))) {
      status = 'FAIL';
      reason = 'Upgrade or reinstall hashes are missing or changed.';
    } else if (status === 'PASS' && ['Managed', 'Native'].includes(lane) && report.exitCode !== 0) {
      status = 'FAIL';
      reason = 'The successful lane is missing a clean test process exit.';
    } else if (status === 'PASS' && packageCases[lane] &&
      (report.scenario !== lane || !Array.isArray(report.cases) ||
        report.cases.length !== packageCases[lane].length ||
        !packageCases[lane].every((id) => report.cases.some((item) => item?.id === id)) ||
        !Array.isArray(report.protectedFiles) || !report.protectedFiles.length)) {
      status = 'FAIL';
      reason = 'Installed-package evidence is missing case results or protected-file hashes.';
    } else if (Array.isArray(report.protectedFiles) && report.protectedFiles.some((file) =>
      !file || file.status !== 'PASS' || !/^[a-f0-9]{64}$/.test(file.before ?? '') || file.before !== file.after)) {
      status = 'FAIL';
      reason = 'Protected fixture hashes differ.';
    } else if (status === 'PASS' && Array.isArray(report.cases) && report.cases.some((item) => item?.status !== 'PASS')) {
      status = 'FAIL';
      reason = 'A required case was not successful.';
    }
    rows.push({ lane, label, status, reason });
  }
  const pending = outstanding.map(([label, reason]) => ({ label, status: 'NOT RUN', reason }));
  return { source, sha256: digest || null, decision: 'NO-GO', lanes: rows, pending };
}

async function main() {
  const report = await readQualification(
    process.argv[2], process.env.QUALIFICATION_SOURCE, process.env.QUALIFICATION_SHA256,
  );
  await writeFile('qualification-summary.json', JSON.stringify(report, null, 2) + '\n');
  const summary = [
    '## Windows lifecycle qualification',
    '',
    'Source ' + (report.source ?? 'unresolved'),
    'Installer SHA-256 ' + (report.sha256 ?? 'unresolved'),
    '',
    '| Scenario | Status | Evidence boundary |',
    '|---|---|---|',
    ...[...report.lanes, ...report.pending].map(({ label, status, reason }) => '| ' + label + ' | **' + status + '** | ' + reason + ' |'),
    '',
    '**NO-GO for complete lifecycle qualification from these lanes alone.**',
  ].join('\n') + '\n';
  process.stdout.write(summary);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
  if (report.lanes.some(({ status }) => status !== 'PASS')) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
