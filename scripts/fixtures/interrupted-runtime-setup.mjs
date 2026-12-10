import assert from 'node:assert/strict';
import { mkdir, readdir, rmdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { expect } from '@playwright/test';
import { waitForFixture } from './hosted-suwayomi.mjs';
import { stagedJarName, startRuntimeDownload } from './runtime-download.mjs';

export async function verifyInterruptedRuntimeSetup({ page, setup, rootDir, pidFile, runtime }) {
  const javaArchive = path.join(process.env.RUNNER_TEMP, 'yomikura-setup-java', 'runtime.zip');
  const download = await startRuntimeDownload(runtime, javaArchive);
  const javaDir = path.join(rootDir, 'jre-21.0.13.1');
  const javaStaging = async () => (await readdir(rootDir)).filter((name) => name.startsWith('jre-21.0.13.1-setup-'));
  const jar = path.join(rootDir, stagedJarName);
  const jarPart = jar.replace(/\.jar$/, '.part');
  const absent = (file) => assert.rejects(stat(file), { code: 'ENOENT' });
  const downloadedBytes = async (file) => {
    const size = (await stat(file)).size;
    return size >= 128 * 1024 ? size : undefined;
  };
  const retry = page.getByRole('button', { name: 'Try again', exact: true });
  const banner = page.getByRole('heading', { name: 'Library', exact: true });
  try {
    await setup.click();
    const javaBytes = await waitForFixture('Java archive staged before the interrupted response', async () => {
      const [folder] = await javaStaging();
      return folder && downloadedBytes(path.join(rootDir, folder, 'jre.part'));
    });
    await absent(javaDir);
    await absent(jar);
    await absent(pidFile);
    assert.equal(download.counts.redirects, 0, 'The Java runtime must be verified before asking for Suwayomi');
    download.interrupt('java.zip');
    await expect(retry).toBeVisible({ timeout: 60000 });
    assert.deepEqual(await javaStaging(), []);
    await absent(javaDir);

    // Prevent the next attempt from writing a file at the actual staging path.
    // This directory is owned by the fixture and contains no user data.
    download.pauseNext('java.zip');
    await retry.click();
    const stage = await waitForFixture('Java transfer waiting to write', async () => {
      const [folder] = await javaStaging();
      return folder && download.waiting('java.zip') && folder;
    });
    await mkdir(path.join(rootDir, stage, 'jre.part'));
    download.resume('java.zip');
    await expect(retry).toBeVisible({ timeout: 60000 });
    await absent(javaDir);
    await absent(pidFile);
    assert.deepEqual(await javaStaging(), []);
    assert.equal(download.counts.redirects, 0);

    await retry.click();
    const jarBytes = await waitForFixture('Suwayomi staged after verified Java setup', () => downloadedBytes(jarPart));
    assert.ok((await stat(javaDir)).isDirectory());
    await absent(jar);
    await absent(pidFile);
    download.interrupt(stagedJarName);
    await expect(retry).toBeVisible({ timeout: 60000 });
    await absent(jarPart);
    await absent(jar);
    await absent(pidFile);

    download.pauseNext(stagedJarName);
    await retry.click();
    await waitForFixture('Suwayomi transfer waiting to write', () => download.waiting(stagedJarName));
    await mkdir(jarPart);
    download.resume(stagedJarName);
    await expect(retry).toBeVisible({ timeout: 60000 });
    await absent(jar);
    await absent(pidFile);
    assert.ok((await stat(javaDir)).isDirectory());
    await rmdir(jarPart);

    await retry.click();
    await page.getByRole("button", { name: "Open my reading room" }).click({ timeout: 180000 });
    await expect(banner).toBeVisible({ timeout: 180000 });
    assert.equal(download.javaCounts.redirects, 3);
    assert.equal(download.counts.redirects, 3);
    assert.deepEqual(await javaStaging(), []);
    await absent(jarPart);
    assert.ok((await stat(pidFile)).isFile());
    return { javaBytesBeforeDisconnect: javaBytes, jarBytesBeforeDisconnect: jarBytes,
      java: { ...download.javaCounts }, suwayomi: { ...download.counts }, partialFilesCleared: true, blockedWritesRecovered: true, reusedVerifiedJava: true };
  } finally { await download.close(); }
}
