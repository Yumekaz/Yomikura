import assert from 'node:assert/strict';
import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium, expect } from '@playwright/test';
import { openLocalTitle } from './local-import-journey.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';

const progressStatus = (page) => page.getByRole('status', { name: 'Progress synchronization', exact: true });

async function openPagedReader(page, origin, id) {
  await page.goto(origin + '/reader/' + id);
  const layout = page.getByRole('button', { name: 'Layout', exact: true });
  await layout.click();
  await page.getByRole('combobox', { name: 'Reading mode', exact: true }).click();
  await page.getByRole('option', { name: 'Left to right', exact: true }).click();
  await layout.click();
  await expect(page.getByText('1 of 4 pages', { exact: true })).toBeVisible();
  await expect(page.locator('[id^="reader-page-"]').getByRole('img', { name: 'Page 1', exact: true })).toHaveCSS('opacity', '1');
}

export async function verifyCrossDeviceProgress({ page, appOrigin, backend, rootDir, source, connectWeb, conditional }) {
  const title = 'Cross Device Progress Fixture';
  const chapterName = conditional ? 'Chapter 2' : 'Chapter 1';
  const folder = path.join(rootDir, 'local', title, chapterName);
  await mkdir(folder, { recursive: true });
  for (let index = 1; index <= 4; index++) {
    await copyFile(path.join(source, 'public/demo/paper-garden-page.webp'), path.join(folder, '00' + index + '.webp'));
  }
  const bookUrl = await openLocalTitle(page, appOrigin, title);
  const chapter = page.locator('a.yomi-chapter-content').filter({ has: page.getByText(chapterName, { exact: true }) });
  await expect(chapter).toHaveAttribute('href', /\/reader\/\d+$/, { timeout: 30000 });
  const id = Number((await chapter.getAttribute('href')).split('/').at(-1));
  const remote = async () => (await fixtureGraphql(backend, 'query($id:Int!){chapter(id:$id){isRead lastPageRead lastReadAt}}', { id })).chapter;
  const browser = await chromium.launch();
  const other = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 1200, height: 900 } });
  let holdRequest = false, releaseWrite, seen;
  const writeGate = new Promise((resolve) => { releaseWrite = resolve; });
  const endpoint = backend + '/api/graphql';
  const intercept = async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const request = route.request().postDataJSON();
    const input = request.variables?.input;
    if (!conditional && holdRequest) return route.abort('failed');
    if (request.operationName === 'UpdateChapterProgress' && input?.id === id && input.patch?.lastPageRead === 1) {
      if (conditional && holdRequest) {
        holdRequest = false;
        seen = input.expectedProgress ?? {};
        await writeGate;
      }
    }
    return route.continue();
  };
  await page.route(endpoint, intercept);
  try {
    await connectWeb(other);
    await openPagedReader(page, appOrigin, id);
    await openPagedReader(other, backend, id);
    await expect(progressStatus(other)).toHaveCount(0);
    holdRequest = true;
    await page.getByRole('button', { name: 'Go to page 2', exact: true }).click();
    await expect(page.getByText('2 of 4 pages', { exact: true })).toBeVisible();
    if (conditional) {
      await expect.poll(() => !!seen, { timeout: 15000 }).toBe(true);
      assert.equal(seen?.lastPageRead, 0, 'The installed client must send the original server snapshot');
    } else {
      await expect(progressStatus(page)).toContainText(/1 pending/, { timeout: 20000 });
      assert.equal((await remote()).lastPageRead, 0);
    }

    await other.getByRole('button', { name: 'Go to page 3', exact: true }).click();
    await expect(other.getByText('3 of 4 pages', { exact: true })).toBeVisible();
    await expect.poll(async () => (await remote()).lastPageRead, { timeout: 20000 }).toBe(2);
    const committed = await remote();
    const refused = conditional ? page.waitForResponse((response) => {
      if (response.url() !== endpoint || response.request().method() !== 'POST') return false;
      return response.request().postDataJSON()?.variables?.input?.expectedProgress?.lastPageRead === 0;
    }, { timeout: 20000 }) : null;
    holdRequest = false;
    releaseWrite();
    if (refused) {
      const response = await (await refused).json();
      assert.equal(response.errors, undefined);
      assert.equal(response.data?.updateChapter, null);
      await expect(progressStatus(page)).toContainText('Reading progress changed on the server', { timeout: 20000 });
    }
    await page.goto(appOrigin + '/history');
    await expect(progressStatus(page)).toContainText('Reading progress changed on the server', { timeout: 30000 });
    assert.deepEqual(await remote(), committed, 'The older queued write must leave the newer position untouched');
    const keepServer = 'Keep server progress';
    await progressStatus(page).getByRole('button', { name: keepServer, exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: keepServer, exact: true }).click();
    await expect(progressStatus(page)).toHaveCount(0, { timeout: 30000 });
    assert.deepEqual(await remote(), committed, 'Keeping server progress must preserve the saved timestamp as well');
    await page.goto(bookUrl);
    await chapter.click();
    await expect(page.getByText('3 of 4 pages', { exact: true })).toBeVisible();
    return { companion: 'independent profile using the exact web ZIP', serverPage: 3, retainedDevicePage: 2,
      resolutionPreservedTimestamp: true, atomicRaceChecked: conditional };
  } finally {
    releaseWrite();
    await page.unroute(endpoint, intercept).catch(() => undefined);
    await browser.close();
  }
}
