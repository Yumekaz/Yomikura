import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { expect } from "@playwright/test";
import { savedChapter } from "./download-repair-journey.mjs";
import { addFixtureBooks, fixtureChapter, fixtureLocalBooks } from "./library-recovery-journey.mjs";
import { fixtureGraphql } from "./runtime-compatibility.mjs";

const title = "Reset fixture story";
const settings = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("yomikura-settings") ?? "{}").state);
const openMore = (page) => page.getByRole("navigation", { name: "Mobile navigation", exact: true })
  .getByRole("button", { name: "More", exact: true });
const moreDialog = (page) => page.getByRole("dialog", { name: "More destinations", exact: true });

export async function verifyCompactNavigation({ page, appOrigin, desktop }) {
  const original = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 640 });
  try {
    await page.goto(appOrigin + "/library");
    const nav = page.getByRole("navigation", { name: "Mobile navigation", exact: true });
    await expect(nav.getByRole("link", { name: "Library", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(nav.getByRole("link")).toHaveCount(4);
    const bounds = await nav.getByRole("link").evaluateAll((links) => links.map((link) => {
      const { width, height } = link.getBoundingClientRect();
      return { width, height };
    }));
    assert.ok(bounds.every(({ width, height }) => width >= 44 && height >= 44));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const more = openMore(page);
    await more.press("Enter");
    const menu = moreDialog(page);
    await expect(menu.getByRole("button", { name: "Close", exact: true })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(menu.getByRole("link", { name: "Settings", exact: true })).toBeFocused();
    await menu.getByRole("link", { name: "History", exact: true }).press("Enter");
    await expect(page).toHaveURL(/\/history$/);
    await expect(menu).toHaveCount(0);
    await expect(page.getByRole("heading", { name: /^(History|No reading history yet)$/ }).first()).toBeVisible();
    await more.press("Enter");
    await expect(menu.getByRole("link", { name: "History", exact: true })).toHaveAttribute("aria-current", "page");
    await page.keyboard.press("Escape");
    await expect(more).toBeFocused();

    const before = await settings(page);
    await page.goto(appOrigin + "/settings/connection");
    await page.getByRole("button", { name: "Add Server Profile", exact: true }).click();
    await page.getByRole("textbox", { name: "Profile Name", exact: true }).fill("Compact reading profile");
    await page.getByRole("textbox", { name: "Server URL", exact: true }).fill(before.serverBaseUrl);
    await page.getByRole("button", { name: "Save Profile", exact: true }).click();
    await expect.poll(async () => (await settings(page)).activeProfileId).not.toBe(before.activeProfileId);
    await more.press("Enter");
    const switcher = menu.getByRole("combobox", { name: "Server profile", exact: true });
    await expect(switcher).toHaveText("Compact reading profile");
    await switcher.press("Enter");
    const previous = before.profiles.find(({ id }) => id === before.activeProfileId);
    assert.ok(previous);
    await menu.getByRole("option", { name: previous.name, exact: true }).click();
    await expect.poll(async () => (await settings(page)).activeProfileId).toBe(previous.id);
    await expect(menu).toHaveCount(0);
    await expect(more).toBeFocused();
    await more.press("Enter");
    await expect(switcher).toHaveText(previous.name);
    await page.keyboard.press("Escape");
    await expect(more).toBeFocused();
    return { width: 320, platform: desktop ? "WebView2" : "Chromium", destinations: 7, profileSwitch: true, focusReturned: true };
  } finally {
    await page.setViewportSize(original ?? { width: 1280, height: 900 });
  }
}

async function confirmReset(page, action, confirmations) {
  await page.getByRole("button", { name: action, exact: true }).click();
  for (const [heading, button] of confirmations) {
    await page.getByRole("alertdialog", { name: heading, exact: true }).getByRole("button", { name: button, exact: true }).click();
  }
}

const wipeConfirmations = [["Wipe Yomikura-managed data?", "Continue"], ["Wipe and restart?", "Wipe and restart"]];

export async function connectedFixtureAddress(page) {
  let address;
  await expect.poll(async () => {
    const current = await settings(page);
    if (current?.connectionStatus !== "connected") return false;
    try {
      await fixtureGraphql(current.serverBaseUrl, "{aboutServer{version}}");
      address = current.serverBaseUrl;
      return true;
    } catch {
      return false;
    }
  }, { timeout: 60000 }).toBe(true);
  return address;
}

async function reconnect({ page, appOrigin, desktop, backend }) {
  if (desktop) {
    await page.getByRole("button", { name: "Skip to library setup" }).click();
    const setup = page.getByRole("button", { name: "Set up my library", exact: true });
    await setup.click({ timeout: 30000 });
    await page.getByRole("button", { name: "Open my reading room" }).click({ timeout: 90000 });
    await expect(page.getByRole("link", { name: title, exact: true }).first()).toBeVisible({ timeout: 90000 });
    return connectedFixtureAddress(page);
  }
  await expect(page).toHaveURL(/\/setup$/);
  await page.getByLabel("Your Suwayomi address", { exact: true }).fill(backend);
  await page.getByRole("button", { name: "Connect my library", exact: true }).click();
  await expect(page.getByText("Your library is connected. Next, choose your sources below.", { exact: true })).toBeVisible();
  await page.goto(appOrigin + "/library");
  await expect(page.getByRole("link", { name: title, exact: true }).first()).toBeVisible();
  return backend;
}

export async function verifyPreservingResets({ page, appOrigin, backend, rootDir, source, desktop }) {
  const books = await fixtureLocalBooks({ backend, rootDir, source }, { [title]: ["Chapter 1"] });
  const book = books.get(title), chapter = book.chapters[0];
  await addFixtureBooks(backend, [book.id]);
  await fixtureGraphql(backend, "mutation($id:Int!){fetchChapterPages(input:{chapterId:$id}){pages}}", { id: chapter.id });
  await fixtureGraphql(backend, "mutation($id:Int!){updateChapter(input:{id:$id,patch:{isBookmarked:true,lastPageRead:1}}){chapter{id}}}", { id: chapter.id });
  const originalProgress = await fixtureChapter(backend, chapter.id);
  await page.goto(appOrigin + "/manga/" + book.id);
  const save = desktop ? "Save Chapter 1 for offline reading" : "Save Chapter 1 on this device";
  await page.getByRole("button", { name: save, exact: true }).click();
  await expect(page.getByRole("button", { name: "Remove offline download of Chapter 1", exact: true })).toBeVisible({ timeout: 60000 });
  const original = await savedChapter(page, { id: chapter.id, backend });
  assert.ok(original?.hashes.length && original.hashes.every(Boolean));
  await page.goto(appOrigin + "/settings/appearance");
  await page.getByRole("button", { name: "Light", exact: true }).click();
  const before = await settings(page);
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  for (const [action, confirmations, theme] of [
    ["Reset onboarding", [["Run setup again?", "Reset setup"]], "light"],
    ["Reset settings", [["Reset all settings?", "Continue"], ["Final confirmation", "Reset settings"]], "dark"],
  ]) {
    await page.goto(appOrigin + "/settings/advanced");
    await confirmReset(page, action, confirmations);
    if (desktop) await expect(page.getByRole("button", { name: "Skip to library setup", exact: true })).toBeVisible();
    else await expect(page).toHaveURL(/\/setup$/);
    const after = await settings(page);
    assert.equal(after.themeMode, theme);
    if (action === "Reset onboarding") assert.deepEqual(after.profiles, before.profiles);
    backend = await reconnect({ page, appOrigin, desktop, backend });
    assert.deepEqual(await fixtureChapter(backend, chapter.id), originalProgress);
    const retained = await savedChapter(page, { id: chapter.id, backend });
    assert.deepEqual(retained?.hashes, original.hashes);
    await page.goto(appOrigin + "/reader/" + chapter.id);
    const artwork = page.getByRole("region", { name: "Reading surface", exact: true }).getByRole("img", { name: "Page 2", exact: true });
    await expect(artwork).toHaveAttribute("src", /^blob:/, { timeout: 25000 });
    await expect.poll(() => artwork.evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
  }
  assert.deepEqual(pageErrors, [], "Resetting must keep the setup interface usable without a server address");
  return { backend, chapterId: chapter.id, evidence: { setupRetainedProfiles: true, settingsReturnedToDefaults: true,
    serverProgressAndBookmarkRetained: true, offlineChapterReopened: true, savedPageHashes: original.hashes } };
}

export async function verifyNativeWipe({ page, appOrigin, saved, sentinels, holdFile, restartAfter }) {
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.env.RUNNER_OS, "Windows");
  const { backend, chapterId } = saved;
  await page.goto(appOrigin + "/settings/advanced");
  await page.getByRole("button", { name: "Wipe and restart", exact: true }).click();
  await page.getByRole("alertdialog", { name: "Wipe Yomikura-managed data?", exact: true })
    .getByRole("button", { name: "Cancel", exact: true }).click();
  assert.deepEqual((await savedChapter(page, { id: chapterId, backend })).hashes, saved.evidence.savedPageHashes);

  await holdFile(async () => {
    await confirmReset(page, "Wipe and restart", wipeConfirmations);
    await expect(page.getByText(/Close anything using/)).toBeVisible({ timeout: 15000 });
    for (const file of [...sentinels.deleted, ...sentinels.retained]) assert.equal(await readFile(file, "utf8"), "reset sentinel");
    assert.deepEqual((await savedChapter(page, { id: chapterId, backend })).hashes, saved.evidence.savedPageHashes);
  });

  const current = await restartAfter(() => confirmReset(page, "Wipe and restart", wipeConfirmations));
  await expect(current.getByRole("button", { name: "Skip to library setup", exact: true })).toBeVisible({ timeout: 45000 });
  assert.equal(await current.evaluate(async () => {
    if (await caches.has("yomikura-page-cache")) {
      const cache = await caches.open("yomikura-page-cache");
      if ((await cache.keys()).length) return false;
    }
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("yomikura-offline");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      if (!db.objectStoreNames.contains("chapters")) return true;
      return await new Promise((resolve, reject) => {
        const count = db.transaction("chapters").objectStore("chapters").count();
        count.onsuccess = () => resolve(count.result === 0);
        count.onerror = () => reject(count.error);
      });
    } finally { db.close(); }
  }), true);
  for (const file of sentinels.deleted) await assert.rejects(access(file), { code: "ENOENT" });
  for (const file of sentinels.retained) assert.equal(await readFile(file, "utf8"), "reset sentinel");
  return { cancelledWithoutChange: true, blockedWipeKeptData: true, defaultLibraryRemoved: true,
    deviceCopiesCleared: true, customStorageAndAdjacentFilesRetained: true };
}
