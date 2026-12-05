import assert from 'node:assert/strict';
import { expect } from '@playwright/test';

const searchPath = '/browse/search';
const sharedTitle = 'Lantern & 星 + Library';
const editedTitle = 'Reading Controls Fixture';
const draftNotice = 'Review the title, then choose Search.';
const emptyNotice = 'No title was received. Enter or paste a title to search.';
const searchField = page => page.getByRole('textbox', { name: 'Search manga title globally', exact: true });

function observeQueries(page) {
  const queries = [];
  const listener = request => {
    if (request.method() !== 'POST' || !request.url().endsWith('/api/graphql')) return;
    try {
      const input = request.postDataJSON()?.variables?.input;
      if (input?.type === 'SEARCH' && input.query) queries.push(input.query);
    } catch { /* Other backend calls can use a different request body. */ }
  };
  page.on('request', listener);
  return { queries, stop: () => page.off('request', listener) };
}

async function checkDraft(page, origin, expected = sharedTitle) {
  await expect(page).toHaveURL(origin + searchPath);
  await expect(searchField(page)).toHaveValue(expected);
  await expect(searchField(page)).toBeFocused();
  await expect(page.getByRole('status').filter({ hasText: expected ? draftNotice : emptyNotice })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sources: All', exact: true })).toBeVisible();
}

async function submitEditedTitle(page, origin, queries) {
  assert.deepEqual(queries, [], 'The copied or shared title must remain a draft');
  await searchField(page).fill(editedTitle);
  await searchField(page).press('Enter');
  await expect(page).toHaveURL(url => url.pathname === new URL(origin + searchPath).pathname && url.searchParams.get('q') === editedTitle);
  await expect.poll(() => queries.includes(editedTitle)).toBe(true);
  assert.ok(queries.every(query => query === editedTitle));
}

export async function verifyWindowsSharedTitle({ page, origin, ps, tray }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.equal(process.env.RUNNER_OS, 'Windows');
  await page.goto(origin + '/library');
  const { queries, stop } = observeQueries(page);
  const fromTray = async () => {
    const { hiddenWindowHandle } = await tray({ hideOnly: true });
    assert.ok(hiddenWindowHandle);
    await tray({ showOnly: true, hiddenWindowHandle, destination: 'Search copied title' });
  };
  try {
    await ps('Set-Clipboard -Value $env:YOMIKURA_FIXTURE_COPIED_TITLE', { YOMIKURA_FIXTURE_COPIED_TITLE: sharedTitle });
    await fromTray();
    await checkDraft(page, origin);
    await ps('Set-Clipboard -Value $env:YOMIKURA_FIXTURE_COPIED_TITLE', { YOMIKURA_FIXTURE_COPIED_TITLE: 'Second copied title' });
    await fromTray();
    await checkDraft(page, origin, 'Second copied title');
    await submitEditedTitle(page, origin, queries);
    return { fromNativeTray: true, unicodePreserved: true, replacedExistingDraft: true, waitedForSubmit: true, submittedEditedTitle: true };
  } finally { stop(); }
}

async function sendShare(page, action, fields) {
  const post = page.waitForRequest(request => request.method() === 'POST' && request.url() === action);
  await page.evaluate(({ target, values }) => {
    const form = document.createElement('form');
    form.method = 'POST';
    form.action = target;
    for (const [name, value] of Object.entries(values)) {
      const input = document.createElement('input');
      input.name = name;
      input.value = value;
      form.append(input);
    }
    document.body.append(form);
    form.requestSubmit();
  }, { target: action, values: fields });
  await post;
}

export async function verifyWebSharedTitle(page, origin, { installed = true } = {}) {
  if (installed) assert.equal(process.env.GITHUB_ACTIONS, 'true');
  const context = page.context();
  await page.goto(origin + '/library');
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 45000 }).toBe(true);
  const cdp = await context.newCDPSession(page);
  const { url: manifestUrl, data, manifest, errors } = await cdp.send('Page.getAppManifest');
  assert.ok(!errors.some(error => error.critical));
  const current = new URL(manifest.startUrl, manifestUrl).href;
  const manifestId = new URL(manifest.id ?? current, manifestUrl).href;
  const share = manifest.shareTarget;
  assert.ok(share, 'Chromium accepted the share target');
  assert.match(share.method, /^k?post$/i);
  const published = JSON.parse(data).share_target;
  assert.equal(published.method, 'POST');
  assert.equal(published.enctype, 'application/x-www-form-urlencoded');
  const action = new URL(share.action, manifestUrl).href;
  assert.equal(action, origin + '/open-title');
  const { title, text } = published.params;
  assert.equal(title, 'title');
  assert.equal(text, 'text');

  let client = page;
  let stop;
  if (installed) await cdp.send('PWA.install', { manifestId, installUrlOrBundleUrl: origin + '/library' });
  try {
    if (installed) {
      await cdp.send('PWA.changeAppUserSettings', { manifestId, displayMode: 'standalone' });
      const open = context.waitForEvent('page');
      await cdp.send('PWA.launch', { manifestId, url: origin + '/library' });
      client = await open;
      await expect.poll(() => client.evaluate(() => matchMedia('(display-mode: standalone)').matches)).toBe(true);
    }
    await client.bringToFront();
    await expect.poll(() => client.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    const observed = observeQueries(client);
    stop = observed.stop;
    const deliveries = [];
    const record = frame => {
      if (frame !== client.mainFrame()) return;
      const url = new URL(frame.url());
      if (url.pathname.endsWith('/open-title') && url.hash) deliveries.push(url.href);
    };
    client.on('framenavigated', record);
    await sendShare(client, action, { [title]: 'Book title', [text]: sharedTitle });
    await checkDraft(client, origin);
    assert.deepEqual(observed.queries, []);
    assert.ok(deliveries.length, 'The share redirect used a one-time token');
    assert.ok(deliveries.every(url => !decodeURIComponent(url).includes(sharedTitle)));
    await client.goto(deliveries[0]);
    await checkDraft(client, origin, '');
    assert.deepEqual(observed.queries, []);
    await sendShare(client, action, { [text]: 'https://example.invalid/a-book' });
    await checkDraft(client, origin, '');
    await sendShare(client, action, { [title]: sharedTitle });
    await checkDraft(client, origin);
    await submitEditedTitle(client, origin, observed.queries);
    return { parsedByChromium: true, installed, postThroughWorker: true, oneTimeDraft: true, noTextInUrl: true,
      urlOnlyOpenedEmptySearch: true, waitedForSubmit: true, submittedEditedTitle: true };
  } finally {
    stop?.();
    if (client !== page) await client.close().catch(() => undefined);
    if (installed) await cdp.send('PWA.uninstall', { manifestId });
    await cdp.detach();
  }
}
