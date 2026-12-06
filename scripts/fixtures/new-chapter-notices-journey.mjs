import assert from 'node:assert/strict';
import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { expect } from '@playwright/test';
import { addFixtureBooks, fixtureLocalBooks } from './library-recovery-journey.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';
import { waitForFixture } from './hosted-suwayomi.mjs';

async function localHour(page, hour) {
  const time = await page.evaluate((hour) => new Date(2026, 10, 25, hour, 0, 0).getTime(), hour);
  await page.clock.setFixedTime(new Date(time));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
}

export async function verifyNewChapterNotices({ page, appOrigin, backend, rootDir, source, away, desktop }) {
  const title = 'New chapter notices fixture';
  const book = (await fixtureLocalBooks({ page, backend, rootDir, source }, { [title]: ['Chapter 1'] })).get(title);
  await addFixtureBooks(backend, [book.id]);
  const sdk = (query, variables) => fixtureGraphql(backend, query, variables);
  await sdk('mutation{setSettings(input:{settings:{globalUpdateInterval:0,excludeNotStarted:false,excludeUnreadChapters:false,excludeCompleted:false}}){settings{globalUpdateInterval}}}');
  const status = async () => {
    const current = await sdk('{lastUpdateTimestamp{timestamp} libraryUpdateStatus{jobsInfo{isRunning totalJobs finishedJobs}}}');
    return { started: Number(current.lastUpdateTimestamp.timestamp), ...current.libraryUpdateStatus.jobsInfo };
  };
  const runCheck = async () => {
    const before = await status();
    await sdk('mutation{updateLibrary(input:{}){updateStatus{jobsInfo{isRunning}}}}');
    return waitForFixture('real Suwayomi update to settle', async () => {
      const current = await status();
      return current.started > before.started && !current.isRunning && current.totalJobs > 0 && current.finishedJobs === current.totalJobs && current.started;
    }, 30000);
  };
  const observed = (client) => client.evaluate(() => {
    const key = Object.keys(localStorage).find((value) => value.startsWith('yomikura-chapter-notice-v1:'));
    return key ? JSON.parse(localStorage.getItem(key)) : { checked: 0 };
  });
  const notice = (client) => client.getByRole('complementary', { name: 'New chapters', exact: true });
  const settings = `${appOrigin}/settings/library`;
  await page.goto(settings);
  const enabled = page.getByRole('checkbox', { name: 'New chapter notices', exact: true });
  await expect(enabled).not.toBeChecked();
  await enabled.check();
  await page.getByLabel('Quiet hours start', { exact: true }).fill('22:00');
  await page.getByLabel('Quiet hours end', { exact: true }).fill('07:00');
  await localHour(page, 23);

  const emptyCheck = await runCheck();
  await page.reload();
  await expect.poll(async () => (await observed(page)).checked, { timeout: 45000 }).toBe(emptyCheck);
  await expect(notice(page)).toHaveCount(0);
  assert.equal((await observed(page)).pending, undefined);
  let newCheck;
  page = await away(page, async () => {
    const chapter = path.join(rootDir, 'local', title, 'Chapter 2');
    await mkdir(chapter, { recursive: true });
    await copyFile(path.join(source, 'public/demo/paper-garden-page.webp'), path.join(chapter, '001.webp'));
    newCheck = await runCheck();
    const { manga } = await sdk('query($id:Int!){manga(id:$id){chapters{nodes{name isRead}}}}', { id: book.id });
    assert.ok(manga.chapters.nodes.some(({ name, isRead }) => name === 'Chapter 2' && !isRead));
  });
  await localHour(page, 23);
  if (!desktop) await page.addInitScript(() => {
    const connection = Object.assign(new EventTarget(), { saveData: true });
    Object.defineProperty(navigator, 'connection', { value: connection });
  });
  await page.goto(settings);
  if (!desktop) {
    await expect(page.getByText(/Last check started/).locator('time')).toHaveAttribute('datetime', new Date(newCheck).toISOString(), { timeout: 30000 });
    assert.equal((await observed(page)).checked, emptyCheck, 'Data Saver defers the notice lookup');
    await page.evaluate(() => {
      navigator.connection.saveData = false;
      navigator.connection.dispatchEvent(new Event('change'));
    });
  }
  await expect.poll(async () => (await observed(page)).pending, { timeout: 45000 }).toBe(newCheck);
  await expect(notice(page)).toHaveCount(0);
  await localHour(page, 8);
  await expect(notice(page)).toBeVisible({ timeout: 20000 });
  await expect(notice(page)).toContainText('Your library has new unread chapters.');
  await expect(notice(page)).not.toContainText(title);
  let sharedDismissal = false;
  if (!desktop) {
    const peer = await page.context().newPage();
    try {
      await localHour(peer, 8);
      await peer.goto(settings);
      await expect(notice(peer)).toBeVisible();
      await notice(peer).getByRole('button', { name: 'Dismiss new chapters notice', exact: true }).click();
      await expect(notice(page)).toHaveCount(0);
      sharedDismissal = true;
    } finally { await peer.close(); }
  } else {
    await notice(page).getByRole('link', { name: 'View updates', exact: true }).click();
    await expect(page).toHaveURL(appOrigin + '/updates');
  }
  await page.reload();
  await expect.poll(async () => (await observed(page)).checked).toBe(newCheck);
  await expect(notice(page)).toHaveCount(0);
  assert.equal((await observed(page)).pending, undefined);
  await page.clock.setFixedTime(new Date());
  return { page, evidence: { realCheckWithNoNewChapters: true, reportedUnreadChapter: true, caughtUpAfterReturn: true,
    overnightQuietHours: true, durableDismissal: true, sharedDismissal, dataSaverDeferral: !desktop } };
}
