import { expect, test, type Page } from "@playwright/test";
import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import AxeBuilder from "@axe-core/playwright";
const backend = "http://127.0.0.1:45679";
let server: Server, origin: string, revision = "first", failNewAsset = false;
let shellPackage: string | undefined;
test.beforeAll(async () => {
  const dist = resolve(process.env.YOMIKURA_TEST_WEB_ROOT || "dist");
  server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url!, "http://localhost");
      const prefix = url.pathname.match(/^\/shelf\/(?:-archive\/)?/)?.[0];
      const pathname = prefix ? "/" + url.pathname.slice(prefix.length) : url.pathname;
      if (pathname.startsWith("/api/")) { response.writeHead(503); response.end(); return; }
      if (failNewAsset && revision !== "first" && /ReaderPage.*\.js$/.test(pathname)) { response.writeHead(503); response.end(); return; }
      const root = shellPackage ?? dist;
      const file = resolve(root, `.${pathname}`); if (file !== root && !file.startsWith(`${root}${sep}`)) { response.writeHead(403); response.end(); return; }
      const target = pathname === "/" || !extname(pathname) ? resolve(root, "index.html") : file;
      let bytes = await readFile(target);
      if (prefix && target === resolve(root,"index.html")) bytes = Buffer.from(bytes.toString().replace('<base href="/"', '<base href="'+prefix+'"'));
      if (pathname === "/sw.js" && !prefix && !shellPackage) bytes = Buffer.from(bytes.toString().replace(/(\bBUILD_ID\s*=\s*")([^"]+)"/, `$1$2-${revision}"`));
      const type: Record<string, string> = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };
      response.writeHead(200, { "content-type": type[extname(target)] ?? "application/octet-stream", "cache-control": "no-store" }); response.end(bytes);
    } catch { response.writeHead(404); response.end(); }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
test.afterAll(async () => { await new Promise<void>((resolve) => server.close(() => resolve())); });
test.beforeEach(() => { revision = "first"; failNewAsset = false; shellPackage = undefined; });
async function prepare(page: Page, light = false) {
  await page.addInitScript(({ backend, light }) => { if (!localStorage.getItem("yomikura-settings")) localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: { serverBaseUrl: backend, mockMode: false, connectionStatus: "disconnected", themeMode: light ? "light" : "dark", colorPalette: light ? "moonstone" : "ember", readerMode: "LTR", pageSpread: "SINGLE", autoDownloadCount: 0, autoDeleteReadChapters: false } })); }, { backend, light });
  await page.goto(`${origin}/settings/offline`);
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready); await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.evaluate(async ({ backend }) => {
    const request = indexedDB.open("yomikura-offline", 4); const db = await new Promise<IDBDatabase>((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    const url = `${backend}/api/v1/manga/42/chapter/1/page/0`; const image = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="600" height="900" fill="#31574e"/></svg>';
    await (await caches.open("yomikura-page-cache")).put(url, new Response(image, { headers: { "content-type": "image/svg+xml" } }));
    await (await caches.open("unrelated-fixture-cache")).put("/fixture", new Response("preserve"));
    try { await new Promise<void>((resolve, reject) => { const tx = db.transaction("chapters", "readwrite"); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.objectStore("chapters").put({ cacheKey: `${backend}::12`, serverBaseUrl: backend, isDemo: false, id: 12, name: "Offline PWA chapter", chapterNumber: 1, mangaId: 42, mangaTitle: "Offline PWA fixture", sourceOrder: 1, pageCount: 1, pages: [url], cachedUrls: [url], totalSizeBytes: image.length, cachedAt: Date.now(), isRead: true, lastPageRead: 0 }); }); } finally { db.close(); }
  }, { backend });
}

for (const light of [false, true]) test(`an unsaved latest chapter offers saved reading and readable recovery in ${light ? "light" : "dark"} mode`, async ({ page, context }) => {
  await prepare(page, light);
  await page.evaluate(async ({ backend }) => {
    const open = indexedDB.open("yomikura-offline", 4);
    const db = await new Promise<IDBDatabase>((resolve) => { open.onsuccess = () => resolve(open.result); });
    try { await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("reading-history", "readwrite"); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
      tx.objectStore("reading-history").put({ historyKey: `${backend}::13`, serverBaseUrl: backend, isDemo: false, chapterId: 13, chapterName: "Unsaved latest chapter", chapterNumber: 2, mangaId: 42, mangaTitle: "Offline PWA fixture", pageCount: 8, lastPageRead: 2, isRead: false, readAt: Date.now() });
    }); } finally { db.close(); }
  }, { backend });
  await context.setOffline(true);
  await page.goto(`${origin}/library`);
  const recent = page.getByRole("region", { name: "Continue reading", exact: true });
  await expect(recent.getByRole("heading", { name: "Last read", exact: true })).toBeVisible({ timeout: 15000 });
  await expect(recent).toContainText("Unsaved latest chapter");
  await expect(recent).toContainText("Page 3 of 8");
  await page.setViewportSize({ width: 430, height: 850 });
  await expect(recent.locator(".yomi-continue-availability")).toHaveCSS("white-space", "normal");
  expect(await page.locator("body").evaluate((element) => element.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(recent.getByRole("link", { name: "Continue reading", exact: true })).toHaveCount(0);
  await expect(recent.locator('a[href^="/reader/"]')).toHaveCount(0);
  await recent.getByRole("link", { name: "Read saved chapters", exact: true }).click();
  await expect(page.getByRole("link", { name: "Read", exact: true })).toBeVisible();

  await page.goto(`${origin}/reader/13`);
  const recovery = page.getByRole("alert");
  await expect(recovery).toContainText("Your library couldn’t be reached", { timeout: 15000 });
  await expect(recovery.getByRole("link", { name: "Read saved chapters", exact: true })).toHaveAttribute("href", "/downloads");
  await expect(recovery).not.toContainText("127.0.0.1");
  await expect(recovery).not.toContainText("CORS");
  expect((await new AxeBuilder({ page }).include("main").analyze()).violations).toEqual([]);
});
test("a never-visited reader deep link and lazy settings route work with all browser networking offline", async ({ page, context }) => {
  await prepare(page); await context.setOffline(true);
  await page.goto(`${origin}/reader/12`);
  const image = page.locator('[id^="reader-page-"]').getByRole("img", { name: "Page 1", exact: true });
  await expect(image).toHaveAttribute("src", /^blob:/, { timeout: 15000 }); await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(600);
  await page.goto(`${origin}/settings/reader`); await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await page.goto(`${origin}/library`); await expect(page.getByText("Offline PWA fixture", { exact: true })).toBeVisible({ timeout: 15000 });
  await page.getByRole("combobox", { name: "Collection", exact: true }).click();
  await expect(page.getByRole("option", { name: /^On server/ })).toBeDisabled();
  await page.keyboard.press("Escape");
  await context.setOffline(false);
});
test("incomplete shell updates leave the active generation and saved pages intact", async ({ page, context }) => {
  test.setTimeout(90000);
  await prepare(page);
  const oldName = await page.evaluate(async () => (await caches.keys()).find((key) => key.startsWith("yomikura-shell-"))!);
  revision = "second"; failNewAsset = true;
  await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())!.update(); });
  await expect.poll(() => page.evaluate(async () => !(await navigator.serviceWorker.getRegistration())!.installing)).toBe(true);
  expect(await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())!.waiting)).toBe(false);
  await context.setOffline(true); await page.goto(`${origin}/settings/reader`); await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible(); await context.setOffline(false);
  expect(await page.evaluate(async (name) => (await caches.keys()).includes(name), oldName)).toBe(true);
  failNewAsset = false; await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())!.update(); });
  await expect.poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())!.waiting)).toBe(true);
  await expect(page.getByText(/An app update is ready/)).toBeVisible();
  await page.close();
  const replacement = await context.newPage();
  await replacement.goto(`${origin}/settings/offline`, { waitUntil: "domcontentloaded", timeout: 15000 }); await replacement.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => replacement.evaluate(async () => (await caches.keys()).some((name) => name.startsWith("yomikura-shell-") && name.endsWith("-second")))).toBe(true);
  const names = await replacement.evaluate(() => caches.keys()); expect(names).toContain("yomikura-page-cache"); expect(names).toContain("unrelated-fixture-cache"); expect(names).not.toContain(oldName);
  await context.setOffline(true); await replacement.goto(`${origin}/reader/12`); await expect(replacement.locator('[id^="reader-page-"]').getByRole("img", { name: "Page 1", exact: true })).toHaveAttribute("src", /^blob:/, { timeout: 15000 });
});
test("switching offline inside the running app still queries device-backed routes", async ({ page, context }) => {
  await prepare(page); await context.setOffline(true);
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await expect(page.getByRole("link", { name: "Offline PWA fixture", exact: true })).toBeVisible({ timeout: 15000 });
  await page.getByRole("button", { name: "Reconnect to this server", exact: true }).click();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("yomikura-settings")!).state.serverBaseUrl)).toBe(backend);
  await page.getByRole("link", { name: "Offline PWA fixture", exact: true }).click();
  // prepare() completed this one-page chapter; replay remains available offline.
  await page.getByRole("link", { name: "Read again", exact: true }).click();
  await expect(page.locator('[id^="reader-page-"]').getByRole("img", { name: "Page 1", exact: true })).toHaveAttribute("src", /^blob:/, { timeout: 15000 });
});

test("a fresh browser installation has no waiting-update notice", async ({ page }) => {
  await page.goto(`${origin}/setup`);
  await expect(page.getByRole("heading", { name: "Your browser. Your reading room.", exact: true })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())!.update(); });
  expect(await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())!.waiting)).toBe(false);
  await expect(page.getByText(/An app update is ready/)).toHaveCount(0);
});

if (process.env.YOMIKURA_TEST_WEB_SHELL_UPDATES === "1") {
  const packages = resolve(process.env.YOMIKURA_TEST_WEB_VARIANTS || ".cache/web-shell-update/extracted");
  const versions = [
    { folder: "html", asset: "/index.html", marker: "html-updated" },
    { folder: "cover", asset: "/placeholder-cover.svg", marker: "cover-updated" },
  ];
  for (const { folder, asset, marker } of versions) {
    test(`asset-only deployment refreshes ${asset} and preserves the offline reader`, async ({ page, context }) => {
      test.setTimeout(65_000);
      shellPackage = resolve(packages, "baseline");
      await prepare(page);
      const shellNames = (tab: Page) => tab.evaluate(async () => (await caches.keys()).filter((name) => name.startsWith("yomikura-shell-")));
      const [previous] = await shellNames(page);
      expect(previous).toBeTruthy();
      const readAsset = (tab: Page) => tab.evaluate(async (url) => {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Shell asset returned ${response.status}`);
        return response.text();
      }, asset);
      const openReader = async (tab: Page) => {
        await tab.goto(`${origin}/reader/12`);
        const image = tab.locator('[id^="reader-page-"]').getByRole("img", { name: "Page 1", exact: true });
        await expect(image).toHaveAttribute("src", /^blob:/, { timeout: 12000 });
        await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(600);
      };
      const reader = await context.newPage();
      await openReader(reader);
      const original = await readAsset(reader);
      expect(original).not.toContain(marker);

      shellPackage = resolve(packages, folder);
      await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())!.update(); });
      await expect(page.getByText(/An app update is ready/)).toBeVisible({ timeout: 15000 });
      expect(await readAsset(reader)).toBe(original);
      await page.close();
      expect(await reader.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.waiting?.state)).toBe("installed");
      await reader.close();

      const reopened = await context.newPage();
      await reopened.goto(`${origin}/settings/offline`);
      await expect.poll(() => shellNames(reopened)).toEqual([expect.not.stringMatching(previous)]);
      await context.setOffline(true);
      try {
        await openReader(reopened);
        expect(await readAsset(reopened)).toContain(marker);
        if (folder === "html") await expect(reopened.locator('meta[name="yomikura-shell-probe"]')).toHaveAttribute("content", marker);
        expect(await reopened.evaluate(async () => (await caches.keys()).includes("unrelated-fixture-cache"))).toBe(true);
      } finally {
        await context.setOffline(false);
      }
    });
  }
}

test("activating a parent subpath preserves a nested deployment's lazy routes offline",async({page,context})=>{
  test.setTimeout(90000);
  await context.addInitScript(()=>localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{mockMode:true}})));
  const child="/shelf/-archive/", parent="/shelf/";
  await page.goto(origin+child+"library");
  await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
  const prefix="yomikura-subpath-"+encodeURIComponent(child)+"-";
  const cache=await page.evaluate(async prefix=>(await caches.keys()).find(key=>key.startsWith(prefix)),prefix);
  expect(cache).toBeTruthy();
  const old="yomikura-subpath-"+encodeURIComponent(parent)+"-0123456789abcdef1234";
  await page.evaluate(async name=>{await caches.open(name);},old);
  const other=await context.newPage();
  await other.goto(origin+parent+"library");
  await other.evaluate(async()=>{await navigator.serviceWorker.ready;});
  await expect.poll(()=>other.evaluate(async name=>(await caches.keys()).includes(name),old)).toBe(false);
  expect(await page.evaluate(()=>caches.keys())).toContain(cache);
  await context.setOffline(true);
  await page.goto(origin+child+"settings/reader");
  await expect(page.locator("#reader-reading-mode")).toBeVisible();
  await other.goto(origin+parent+"settings/appearance");
  await expect(other.locator("#nav-start")).toBeVisible();
});
