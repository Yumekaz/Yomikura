import assert from 'node:assert/strict';
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect } from '@playwright/test';
import { sha256, waitForFixture } from './hosted-suwayomi.mjs';
import { openLocalTitle } from './local-import-journey.mjs';

export async function verifyCustomCovers({ page, appOrigin, backend, rootDir, source, desktop, exportDirectory }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  const localTitle = 'Local Cover Fixture';
  const remoteTitle = 'Remote Cover Fixture';
  const remoteId = 987654;
  const local = path.join(rootDir, 'local', localTitle, 'Chapter 01');
  const original = path.join(source, 'public', 'demo', 'paper-garden-page.webp');
  const selected = path.join(source, 'public', 'demo', 'moonlit-courier-page.webp');
  const image = await readFile(selected);
  const selectedHash = sha256(image);
  await mkdir(local, { recursive: true });
  await copyFile(original, path.join(local, '001.webp'));
  const localRoute = new URL(await openLocalTitle(page, appOrigin, localTitle)).pathname;
  const add = page.getByRole('button', { name: 'Add to Library', exact: true });
  await add.click();
  const dialog = page.getByRole('dialog', { name: 'Add to library', exact: false });
  await dialog.getByRole('button', { name: 'Save to library', exact: true }).click();
  await expect(page.getByRole('button', { name: 'In Library', exact: true })).toBeVisible();

  const remoteImage = await readFile(original);
  let asleep = false;
  const api = (url) => url.href.startsWith(backend + '/api/');
  const apiRoute = async (route) => {
    if (asleep) return route.abort('connectionrefused');
    if (route.request().url().endsWith('/api/remote-cover-fixture.webp')) {
      return route.fulfill({ contentType: 'image/webp', body: remoteImage });
    }
    if (route.request().method() !== 'POST' || !route.request().url().endsWith('/api/graphql')) {
      return route.fallback();
    }
    const { operationName, variables } = route.request().postDataJSON();
    if (variables?.id === remoteId && operationName === 'GetMangaDetails') {
      return route.fulfill({ json: { data: { manga: {
        id: remoteId, title: remoteTitle, thumbnailUrl: '/api/remote-cover-fixture.webp', inLibrary: true,
        initialized: true, status: 'ONGOING', genre: [],
        source: { name: 'Remote fixture source' }, categories: { nodes: [] }, chapters: { nodes: [] },
      } } } });
    }
    if (variables?.input?.mangaId === remoteId && operationName === 'FetchChapters') {
      return route.fulfill({ json: { data: { fetchChapters: { chapters: [] } } } });
    }
    return route.fallback();
  };
  await page.route(api, apiRoute);
  const cover = () => page.locator('.yomi-manga-cover img');
  const pixels = async (input) => {
    const fixture = typeof input === 'string';
    const element = fixture ? new Image() : input;
    const url = fixture ? URL.createObjectURL(new Blob([
      Uint8Array.from(atob(input), (char) => char.charCodeAt(0)),
    ], { type: 'image/webp' })) : undefined;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 32;
    const context = canvas.getContext('2d');
    try {
      if (url) {
        element.src = url;
        await element.decode();
      }
      if (!element.complete || !element.naturalWidth || !element.currentSrc.startsWith('blob:')) return '';
      context.drawImage(element, 0, 0, 32, 32);
      const hash = await crypto.subtle.digest('SHA-256', context.getImageData(0, 0, 32, 32).data);
      return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
    } finally { if (url) URL.revokeObjectURL(url); }
  };
  // The Windows WebView allows decoded blob images but disallows fetching
  // their URLs. Compare their actual pixels and check original bytes on export.
  const expectedPixels = await page.evaluate(pixels, image.toString('base64'));
  assert.match(expectedPixels, /^[a-f0-9]{64}$/);
  const matches = (img) => expect.poll(() => img.evaluate(pixels)).toBe(expectedPixels);
  const preview = page.getByRole('dialog', { name: 'Cover preview', exact: true });
  const openPreview = async () => {
    await page.getByRole('button', { name: 'Preview cover', exact: true }).click();
    await expect(preview).toBeVisible();
  };
  const reset = () => preview.getByRole('button', { name: 'Restore original', exact: true });
  const exportCover = () => preview.getByRole('button', { name: 'Download cover', exact: true });
  const result = {};
  try {
    for (const [title, url] of [[localTitle, localRoute], [remoteTitle, `/manga/${remoteId}`]]) {
      await page.goto(appOrigin + url);
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
      await expect(cover()).toHaveAttribute('src', /\/api\//);
      const originalCover = await cover().getAttribute('src');
      await openPreview();
      await preview.getByLabel('Cover image', { exact: true }).setInputFiles(selected);
      await matches(cover());
      await expect(reset()).toBeVisible();
      await page.reload();
      await matches(cover());
      if (title === localTitle) {
        await page.getByRole('button', { name: 'Refresh book and chapters', exact: true }).click();
        await expect(page.getByText('Book details and chapters refreshed.', { exact: true })).toBeVisible();
        await matches(cover());
        await page.goto(appOrigin + '/library');
        const tile = page.getByRole('link', { name: title, exact: true }).locator('img');
        await matches(tile);
        await page.goto(appOrigin + url);
      }
      asleep = true;
      await page.reload();
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
      await matches(cover());
      await openPreview();
      let exported;
      if (desktop) {
        await exportCover().click();
        exported = await waitForFixture('cover export', () => readFile(path.join(exportDirectory, `${title} - Cover.webp`)).catch(() => undefined));
      } else {
        const [download] = await Promise.all([page.waitForEvent('download'), exportCover().click()]);
        assert.equal(download.suggestedFilename(), `${title} - Cover.webp`);
        exported = await readFile(await download.path());
      }
      assert.equal(sha256(exported), selectedHash);
      await reset().click();
      await expect(reset()).toHaveCount(0);
      asleep = false;
      await page.reload();
      const restored = new URL(originalCover, appOrigin);
      await expect.poll(async () => {
        const src = await cover().getAttribute('src');
        return src && new URL(src, appOrigin).pathname;
      }).toBe(restored.pathname);
      result[title === localTitle ? 'local' : 'remoteFixture'] = { retainedOnReload: true, offlineExportSha256: selectedHash, resetAfterReload: true };
    }
  } finally {
    asleep = false;
    await page.unroute(api, apiRoute);
  }
  return result;
}
