import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

const backend = "http://127.0.0.1:45672";
const marker = "a66b358b-fd45-4c21-ad76-232a7e0d7c79";
const title = "Saved before the upgrade";
const note = "A draft kept before the storage update.";
const chapter = { chapterId: 12, chapterName: "Chapter 1", chapterNumber: 1, mangaId: 42, mangaTitle: title, sourceOrder: 1, pageCount: 3 };
const pages = [0, 1, 2].map((index) => `${backend}/api/v1/manga/42/chapter/1/page/${index}`);
const artwork = pages.map((_, index) => `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="480"><rect width="320" height="480" fill="#31574e"/><text x="16" y="48">Page ${index + 1}</text></svg>`);
const key = JSON.stringify(["live", backend]);

test("closing old tabs unblocks the storage upgrade and resumes saved reading", async ({ page, context }) => {
  test.setTimeout(60_000);
  await context.route("**/hold-library-storage", (route) => route.fulfill({ contentType: "text/html", body: "<title>Earlier reading tab</title><body></body>" }));
  await context.route(`${backend}/**`, (route) => route.abort("connectionrefused"));
  const oldOffline = await context.newPage();
  const oldProgress = await context.newPage();
  await Promise.all([oldOffline.goto("/hold-library-storage"), oldProgress.goto("/hold-library-storage")]);

  await oldOffline.evaluate(async ({ backend, marker, title, key, chapter, pages, artwork, note }) => {
    localStorage.setItem("yomikura-settings", JSON.stringify({ state: {
      serverBaseUrl: backend, mockMode: false, connectionStatus: "disconnected", themeMode: "light",
      readerMode: "LTR", pageSpread: "SINGLE", autoDownloadCount: 0, pageTransition: "none",
    }, version: 0 }));
    localStorage.setItem("yomikura-library-sessions-v1", JSON.stringify({ [backend]: { marker } }));
    const cache = await caches.open("yomikura-page-cache");
    for (const [index, url] of pages.entries()) await cache.put(url, new Response(artwork[index], { headers: { "content-type": "image/svg+xml" } }));

    const opening = indexedDB.open("yomikura-offline", 3);
    opening.onupgradeneeded = () => {
      const chapters = opening.result.createObjectStore("chapters", { keyPath: "cacheKey" });
      for (const field of ["serverBaseUrl", "id", "mangaId"]) chapters.createIndex(field, field);
      const history = opening.result.createObjectStore("reading-history", { keyPath: "historyKey" });
      for (const field of ["serverBaseUrl", "readAt", "mangaId"]) history.createIndex(field, field);
    };
    const db = await new Promise<IDBDatabase>((resolve, reject) => { opening.onsuccess = () => resolve(opening.result); opening.onerror = () => reject(opening.error); });
    // Model a tab whose connection stays open after being asked to close.
    db.onversionchange = (event) => { document.body.dataset.upgrade = String(event.newVersion); };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("chapters", "readwrite");
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      tx.objectStore("chapters").put({
        cacheKey: `${backend}::${chapter.chapterId}::library:${marker}`, serverBaseUrl: backend, libraryId: marker,
        id: chapter.chapterId, name: chapter.chapterName, chapterNumber: chapter.chapterNumber, mangaId: chapter.mangaId, mangaTitle: title,
        sourceOrder: chapter.sourceOrder, pages, cachedUrls: pages, pageCount: pages.length,
        totalSizeBytes: artwork.join("").length, cachedAt: Date.now(), lastPageRead: 0, isRead: false,
      });
    });
    const noteOpen = indexedDB.open("yomikura-book-notes", 1);
    noteOpen.onupgradeneeded = () => noteOpen.result.createObjectStore("notes", { keyPath: "key" });
    const notes = await new Promise<IDBDatabase>((resolve, reject) => { noteOpen.onsuccess = () => resolve(noteOpen.result); noteOpen.onerror = () => reject(noteOpen.error); });
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = notes.transaction("notes", "readwrite");
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
        tx.objectStore("notes").put({ key: JSON.stringify([key, chapter.mangaId, title, marker]), value: note, base: "", pending: true, revision: "draft-before-upgrade" });
      });
    } finally { notes.close(); }
  }, { backend, marker, title, key, chapter, pages, artwork, note });
  await oldProgress.evaluate(async ({ backend, key, marker, chapter }) => {
    const opening = indexedDB.open("yomikura-progress", 1);
    opening.onupgradeneeded = () => {
      const heads = opening.result.createObjectStore("heads", { keyPath: "entityKey" });
      heads.createIndex("backend", "backend.key");
      const operations = opening.result.createObjectStore("operations", { keyPath: "sequence", autoIncrement: true });
      operations.createIndex("backend", "backend.key");
      operations.createIndex("entity", "entityKey");
      opening.result.createObjectStore("leases", { keyPath: "key" });
    };
    const db = await new Promise<IDBDatabase>((resolve, reject) => { opening.onsuccess = () => resolve(opening.result); opening.onerror = () => reject(opening.error); });
    db.onversionchange = (event) => { document.body.dataset.upgrade = String(event.newVersion); };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(["heads", "operations"], "readwrite");
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      const shared = { entityKey: JSON.stringify([key, chapter.chapterId]), backend: { key, serverBaseUrl: backend, isDemo: false, libraryId: marker },
        chapter, libraryId: marker, epoch: 0, sequence: 1, patch: { isRead: false, lastPageRead: 1 }, baseline: { isRead: false, lastPageRead: 0 } };
      tx.objectStore("heads").put({ ...shared, acknowledgedSequence: 0, hasActivity: true, hideHistory: false, updatedAt: Date.now(), dirtyFields: ["lastPageRead"], lastKind: "reading" });
      tx.objectStore("operations").put({ ...shared, kind: "reading", createdAt: Date.now(), status: "pending", fields: ["lastPageRead"] });
    });
  }, { backend, marker, key, chapter });

  await page.goto("/reader/12");
  // The browser reports real version changes on both earlier connections.
  await expect(oldProgress.locator("body")).toHaveAttribute("data-upgrade", "2");
  await expect(oldOffline.locator("body")).toHaveAttribute("data-upgrade", "4");
  const notice = page.getByRole("status", { name: "Saved data update" });
  await expect(notice).toContainText("Close your other Yomikura tabs or windows");
  await oldProgress.close();
  // The first upgrade finishing must not hide the second block.
  await expect.poll(() => page.evaluate(async () => (await indexedDB.databases()).find((db) => db.name === "yomikura-progress")?.version)).toBe(2);
  await expect(notice).toBeVisible();
  await oldOffline.close();
  await expect(notice).toHaveCount(0);

  await expect(page.getByText("2 of 3 pages", { exact: true })).toBeVisible({ timeout: 15_000 });
  const image = page.getByRole("region", { name: "Reading surface" }).getByRole("img", { name: "Page 2", exact: true });
  await expect(image).toHaveAttribute("src", /^blob:/);
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(320);
  expect(await page.evaluate(async (urls) => {
    const cache = await caches.open("yomikura-page-cache");
    return Promise.all(urls.map(async (url) => (await cache.match(url))?.text()));
  }, pages)).toEqual(artwork);
  await expect(page.locator("html")).toHaveClass(/light-theme/);
  const pending = await page.evaluate(async () => {
    const open = indexedDB.open("yomikura-progress", 2);
    const db = await new Promise<IDBDatabase>((resolve, reject) => { open.onsuccess = () => resolve(open.result); open.onerror = () => reject(open.error); });
    try {
      return await new Promise((resolve, reject) => {
        const operation = db.transaction("operations").objectStore("operations").get(1);
        operation.onsuccess = () => resolve(operation.result);
        operation.onerror = () => reject(operation.error);
      });
    } finally { db.close(); }
  });
  expect(pending).toMatchObject({ libraryId: marker, kind: "reading", chapter, patch: { isRead: false, lastPageRead: 1 } });

  await page.goto("/manga/42");
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "My notes", exact: true }).click();
  await expect(page.getByRole("textbox", { name: `A note for ${title}`, exact: true })).toHaveValue(note);
});
