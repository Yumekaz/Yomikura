import { openReaderPagePreviews } from "./reader-controls.mjs";
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium, expect } from '@playwright/test';
import { fixtureGraphql } from './runtime-compatibility.mjs';
import { addFixtureBooks, fixtureChapter, fixtureLocalBooks } from './library-recovery-journey.mjs';
import { readerPageButton, selectReaderSetting } from './reader-benchmark.mjs';
import { waitForFixture } from './hosted-suwayomi.mjs';

const title = 'Fixture Tracker Journey';
const work = 'Original Fixture Edition';
const remoteId = '9007199254740993';

async function trackerFixture({ page, backend, appOrigin }, book) {
  const { trackers: { nodes } } = await fixtureGraphql(backend,
    '{trackers{nodes{id name icon isLoggedIn isTokenExpired authUrl scores statuses{name value} supportsPrivateTracking}}}');
  const ani = nodes.find(({ id }) => id === 2), mangaUpdates = nodes.find(({ id }) => id === 7);
  assert.equal(ani?.name, 'AniList');
  assert.equal(mangaUpdates?.name, 'MangaUpdates');
  assert.ok(ani.authUrl && !ani.isLoggedIn && !mangaUpdates.isLoggedIn);
  const providerUrl = ani.authUrl, credential = randomUUID(), authResponses = new Set();
  const counts = { oauth: 0, credentials: 0, expiryCleared: 0, remoteWrites: [] };
  let record, available = true;
  const query = 'query($first:Int!,$mangaId:Int!){chapters(condition:{mangaId:$mangaId,isRead:true},first:$first,order:[{by:CHAPTER_NUMBER,byType:DESC}]){nodes{chapterNumber}}}';
  const acknowledged = async () => (await fixtureGraphql(backend, query, { first: 1, mangaId: book.id })).chapters;
  const endpoint = backend + '/api/graphql';
  const change = async (route) => {
    const { operationName, variables = {} } = route.request().postDataJSON() ?? {};
    const input = variables.input ?? {};
    let data;
    switch (operationName) {
      case 'GetTrackers': data = { trackers: { nodes } }; break;
      case 'LoginTrackerCredentials':
        assert.equal(input.trackerId, mangaUpdates.id);
        assert.ok(input.username === 'fixture-reader' && input.password === credential, 'Only the disposable credentials reach this library');
        counts.credentials++;
        mangaUpdates.isLoggedIn = true;
        data = { loginTrackerCredentials: { isLoggedIn: true, tracker: mangaUpdates } };
        break;
      case 'LoginTrackerOAuth': {
        assert.equal(input.trackerId, ani.id);
        const url = new URL(input.callbackUrl);
        const approved = authResponses.delete(url.searchParams.get('access_token'));
        assert.ok(approved, 'Only the agreed fixture return reaches the tracker mutation');
        counts.oauth++;
        ani.isLoggedIn = true; ani.isTokenExpired = false; ani.authUrl = null;
        data = { loginTrackerOAuth: { isLoggedIn: true, tracker: ani } };
        break;
      }
      case 'LogoutTracker':
        if (input.trackerId !== ani.id) return route.continue();
        assert.ok(ani.isTokenExpired, 'The expired account must be the selected tracker');
        counts.expiryCleared++;
        ani.isLoggedIn = false; ani.isTokenExpired = false; ani.authUrl = providerUrl;
        data = { logoutTracker: { tracker: ani } };
        break;
      case 'GetMangaTrackers':
        if (variables.mangaId !== book.id) return route.continue();
        data = { trackers: { nodes }, manga: { id: book.id, title: book.title, trackRecords: { nodes: record ? [record] : [] } }, chapters: await acknowledged() };
        break;
      case 'SearchTracker': {
        assert.ok(ani.isLoggedIn && !ani.isTokenExpired);
        assert.equal(input.trackerId, ani.id);
        const fields = { trackerId: ani.id, coverUrl: '', totalChapters: 10, lastChapterRead: 0, trackingUrl: '', private: false, publishingType: 'Manga', publishingStatus: 'Ongoing', summary: 'A disposable provider response.' };
        data = { searchTracker: { trackSearches: [
          { ...fields, id: 2, remoteId: '2000', title: 'Different Fixture Edition' },
          { ...fields, id: 3, remoteId, title: work },
        ] } };
        break;
      }
      case 'BindTrackerWork':
        assert.equal(input.mangaId, book.id);
        assert.equal(input.trackerId, ani.id);
        assert.equal(input.remoteId, remoteId);
        record = { id: 1000 + book.id, mangaId: book.id, trackerId: ani.id, remoteId, title: work,
          lastChapterRead: 0, totalChapters: 10, score: 0, displayScore: '0', status: ani.statuses[0].value, private: input.private ?? false, remoteUrl: '' };
        data = { bindTrack: { trackRecord: record } };
        break;
      case 'RefreshTrackerRecord':
        assert.ok(record && input.recordId === record.id && ani.isLoggedIn && !ani.isTokenExpired);
        data = { fetchTrack: { trackRecord: record } };
        break;
      case 'UpdateTrack':
        assert.ok(record && input.recordId === record.id && ani.isLoggedIn && !ani.isTokenExpired);
        record.status = input.status;
        data = { updateTrack: { trackRecord: record } };
        break;
      case 'TrackProgress': {
        assert.equal(input.mangaId, book.id);
        assert.ok(record && ani.isLoggedIn && !ani.isTokenExpired, 'A signed-out tracker must receive no progress write');
        if (!available) return route.abort('failed');
        const highest = (await acknowledged()).nodes[0]?.chapterNumber;
        assert.ok(highest > record.lastChapterRead);
        record.lastChapterRead = highest;
        counts.remoteWrites.push(highest);
        data = { trackProgress: { trackRecords: [record] } };
        break;
      }
      default: return route.continue();
    }
    await route.fulfill({ json: { data }, headers: { 'access-control-allow-origin': new URL(appOrigin).origin } });
  };
  await page.route(endpoint, change);
  return {
    ani, counts, credential, providerUrl, authResponses, current: () => record, close: () => page.unroute(endpoint, change),
    pause: () => { available = false; }, reconnect: () => { available = true; },
    expire: () => { ani.isTokenExpired = true; },
  };
}

const tracker = (page, name) => page.getByRole('region', { name, exact: true });
const progressStatus = (page) => page.getByRole('status', { name: 'Progress synchronization', exact: true });
const settingsPath = '/settings/advanced#tracker-accounts';

async function finishChapter(page, appOrigin, chapter, backend) {
  await page.goto(appOrigin + '/reader/' + chapter.id);
  await openReaderPagePreviews(page);
  await readerPageButton(page, 3).click({ timeout: 20000 });
  await expect.poll(() => fixtureChapter(backend, chapter.id), { timeout: 20000 }).toMatchObject({ isRead: true, lastPageRead: 2 });
}

async function returnFromProvider(profile, destination, state, value) {
  const popup = await profile.newPage();
  const callback = new URL(destination);
  callback.hash = '?' + new URLSearchParams({ state: JSON.stringify(state), access_token: value }).toString();
  try {
    await popup.goto(callback.href);
    const status = popup.getByRole('status');
    await expect(status).toContainText(/see the sign-in result|no longer available/);
    assert.equal(new URL(popup.url()).hash, '', 'The browser must clear the response fragment');
    return (await status.textContent()).includes('see the sign-in result');
  } finally { await popup.close(); }
}

async function signIn(page, control, fixture, expired = false) {
  const account = tracker(page, 'AniList');
  await account.getByRole('button', { name: expired ? 'Sign in again' : 'Sign in', exact: true }).click();
  await account.getByRole('button', { name: expired ? 'Replace expired tracker session' : 'Prepare browser sign-in', exact: true }).click();
  const link = account.getByRole('link', { name: 'Continue to AniList', exact: true });
  await expect(link).toBeVisible({ timeout: 20000 });
  const provider = new URL(await link.getAttribute('href'));
  assert.equal(provider.origin, new URL(fixture.providerUrl).origin);
  const state = JSON.parse(provider.searchParams.get('state'));
  assert.equal(state.trackerId, 2);
  const value = randomUUID();
  fixture.authResponses.add(value);
  if (!expired) {
    assert.equal(await returnFromProvider(control, state.redirectUrl, { ...state, nonce: randomUUID().replaceAll('-', '') }, value), false);
    assert.equal(fixture.counts.oauth, 0);
  }
  assert.equal(await returnFromProvider(control, state.redirectUrl, state, value), true);
  await expect(account.getByText('Signed in', { exact: true })).toBeVisible();
}

export async function verifyTrackerAccounts(fixture) {
  const { page, appOrigin, backend, desktop } = fixture;
  const books = await fixtureLocalBooks(fixture, { [title]: ['Chapter 1', 'Chapter 2'] });
  const book = books.get(title), [first, second] = [...book.chapters].sort((a, b) => a.chapterNumber - b.chapterNumber);
  await addFixtureBooks(backend, [book.id]);
  const trackerState = await trackerFixture(fixture, book);
  let browser;
  try {
    const control = desktop ? (browser = await chromium.launch({ channel: 'msedge' }), await browser.newContext()) : page.context();
    await page.goto(appOrigin + settingsPath);
    await signIn(page, control, trackerState);
    const credentials = tracker(page, 'MangaUpdates');
    await credentials.getByRole('button', { name: 'Sign in', exact: true }).click();
    await credentials.getByLabel('Tracker username or email').fill('fixture-reader');
    await credentials.getByLabel('Tracker password').fill(trackerState.credential);
    await credentials.getByRole('button', { name: 'Connect MangaUpdates', exact: true }).click();
    await expect(credentials.getByText('Signed in', { exact: true })).toBeVisible();

    const bookUrl = appOrigin + '/manga/' + book.id;
    await page.goto(bookUrl);
    const card = tracker(page, 'AniList');
    await card.getByRole('button', { name: 'Link AniList' }).click();
    await card.getByRole('textbox', { name: 'Search tracker works' }).fill('Fixture Edition');
    await card.getByRole('button', { name: 'Search tracker', exact: true }).click();
    await expect(card.getByRole('button', { name: /^Different Fixture Edition/ })).toBeVisible();
    await card.getByRole('button', { name: /^Original Fixture Edition/ }).click();
    await card.getByRole('button', { name: 'Link selected work' }).click();
    await expect(card.getByText('Linked', { exact: true })).toBeVisible();
    assert.equal(trackerState.current().remoteId, remoteId);
    const changedStatus = trackerState.ani.statuses[1].name;
    await card.getByRole('button', { name: 'Edit', exact: true }).click();
    await selectReaderSetting(page, 'Tracker status', changedStatus);
    await card.getByRole('button', { name: 'Save tracker changes' }).click();
    await expect(card.getByRole('button', { name: 'Edit', exact: true })).toBeVisible();
    await expect(card.getByText(changedStatus, { exact: true })).toBeVisible();
    assert.equal(trackerState.current().status, trackerState.ani.statuses[1].value);

    await page.goto(appOrigin + '/settings/reader');
    await selectReaderSetting(page, 'Reading mode', 'Left to right');
    trackerState.pause();
    await finishChapter(page, appOrigin, first, backend);
    await expect(progressStatus(page)).toContainText('Tracker sync pending', { timeout: 25000 });
    assert.equal(trackerState.current().lastChapterRead, 0);
    trackerState.reconnect();
    await progressStatus(page).getByRole('button', { name: 'Retry sync' }).click();
    await expect.poll(() => trackerState.current().lastChapterRead).toBe(1);
    await expect(progressStatus(page)).toHaveCount(0);

    trackerState.expire();
    await finishChapter(page, appOrigin, second, backend);
    await expect(progressStatus(page)).toContainText('Sign in to the linked trackers', { timeout: 25000 });
    assert.equal(trackerState.current().lastChapterRead, 1);
    await page.goto(bookUrl);
    await card.getByRole('link', { name: 'Sign in again' }).click();
    await expect(tracker(page, 'AniList').getByText('Sign-in expired', { exact: true })).toBeVisible();
    await signIn(page, control, trackerState, true);
    await waitForFixture('saved reading progress to resume after tracker sign-in', () => trackerState.current().lastChapterRead === 2, 20000);
    await page.goto(bookUrl);
    await expect(card.getByText(work, { exact: true })).toBeVisible();
    await expect(card.getByText('2 / 10', { exact: true })).toBeVisible();
    await expect(progressStatus(page)).toHaveCount(0);
    assert.deepEqual(trackerState.counts, { oauth: 2, credentials: 1, expiryCleared: 1, remoteWrites: [1, 2] });
    const persisted = await page.evaluate(() => Object.values(localStorage).join('\n') + Object.values(sessionStorage).join('\n'));
    assert.ok(!persisted.includes(trackerState.credential), 'The credential must stay out of browser storage');
    return { provider: 'fixture', selectedEditionVerified: true, statusEditVerified: true, wrongAttemptRejected: true,
      browserReturn: desktop ? 'windows-loopback' : 'same-origin', ...trackerState.counts };
  } finally {
    await trackerState.close();
    await browser?.close();
  }
}
