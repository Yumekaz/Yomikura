import { create } from "zustand";
import {
  cachedPageUrls, cleanupUnreferencedCachedPages, clearBackendCache, deleteCachedChapter, deleteDownloadJob,
  DownloadJobChangedError, getCachedChapter, getCachedChapters, getChapterCacheKey, getDownloadJobs, getStorageEstimate,
  normalizeCacheServerUrl, prepareDownloadCheckpoint, recordDownloadPage, releaseCachedPageClaims, reserveCachedPage,
  saveCachedChapter, saveDownloadJob, type CachedChapter, type CachedPageTiles, type DownloadJob, type VerifiedDownloadPage,
} from "../api/suwayomi/offlineCache";
import { isTauri, useSettingsStore } from "./useSettingsStore";
import { createGraphqlClient } from "../api/graphql/client";
import { cachedIdentity, chapterIdentityMatches, progressBackend, progressChapterIdentity, type ProgressBackend } from "../api/suwayomi/backendIdentity";
import { buildSuwayomiPageUrl, resolveBackendUrl } from "../api/suwayomi/pageUrls";
import { getProgressHead } from "../api/suwayomi/progressStorage";
import { DEFAULT_DOWNLOAD_EXPERIENCE } from "./downloadExperience";
import { allowDeviceDownload, connectionInformation, waitForDownloadNetwork } from "../api/suwayomi/networkPolicy";
import { validatePageBlob } from "../api/suwayomi/validatePageBlob";
import { splitTallImage } from "../api/suwayomi/tallImageTiles";
import { assertLibrarySession, rememberedLibrary, LIBRARY_SESSION_EVENT } from "../api/suwayomi/librarySession";
import { downloadChecksum, readVerifiedDownloadPage } from "../api/suwayomi/downloadCheckpoint";
import { protectedResponse } from "../api/suwayomi/desktopAuth";
import { desktopUpdateInProgress, closingOrResetting, pendingLibraryRestore } from "../api/suwayomi/restoreIdentity";

export interface DownloadProgress { pausing?:boolean; userPaused?: boolean; progress: number; total: number; status: "queued" | "downloading" | "error" | "success"; mangaTitle?: string; chapterName?: string; attempts?: number; error?: string; waitingForNetwork?: boolean; repair?: boolean }
interface DownloadState {
  cachedChapters: CachedChapter[]; cachedChapterIds: Set<number>; activeDownloads: Record<number, DownloadProgress>; downloadControllers: Record<number, AbortController>;
  storageUsage: number; storageQuota: number; recoveryError: string;
  loadCachedChapters: () => Promise<void>; restoreDownloadJobs: () => Promise<void>;
  downloadChapter: (chapterId: number, mangaTitle?: string, backend?: ProgressBackend) => Promise<void>;
  saveChapterToDevice: (chapterId: number, mangaTitle?: string, backend?: ProgressBackend, expected?: DownloadJob["expected"]) => Promise<void>;
  repairChapter: (chapterId: number, mangaTitle?: string, backend?: ProgressBackend) => Promise<void>;
  retryDownload: (chapterId: number, mangaTitle?: string, backend?: ProgressBackend) => Promise<void>;
  cancelDownload: (chapterId: number, backend?: ProgressBackend) => void;
  cancelAllDownloads: (backend?: ProgressBackend) => void;
  pauseDownload: (id:number, backend:ProgressBackend) => Promise<void>;
  resumeDownload: (id:number, backend:ProgressBackend) => Promise<void>;
  pauseForShutdown: (options?: { requireCheckpoint: boolean }) => Promise<void>;
  deleteChapter: (chapterId: number, backend?: ProgressBackend) => Promise<void>;
  clearAll: (backend?: ProgressBackend) => Promise<void>;
}
type StopReason = "hold" | "cancel" | "pause" | "retry";
type Entry = { expected?: DownloadJob["expected"]; key: string; storageKey: string; token: string; backend: ProgressBackend; chapterId: number; mangaTitle?: string; native: boolean; controller: AbortController;
  progress: DownloadProgress; running: boolean; reason?: StopReason; persist: Promise<void>; done: Promise<void>; settle: () => void; stopping?: Promise<void> };
const targetFor = (target?: ProgressBackend) => {
  if (target) return target;
  const settings = useSettingsStore.getState(); return progressBackend(settings.serverBaseUrl, settings.mockMode);
};
const backendScope = (target: ProgressBackend) => JSON.stringify([target.key, target.libraryId ?? null]);
// Automatic recovery must not claim a job until its library is ready again.
function canRestoreJobs(backend: ProgressBackend) {
  if (desktopUpdateInProgress() || closingOrResetting()) return false;
  if (backend.isDemo) return true;
  try {
    return useSettingsStore.getState().connectionStatus === "connected" && !pendingLibraryRestore(backend.serverBaseUrl);
  } catch { return false; } // Keep the durable job intact if the restore journal is unreadable.
}
const currentKey = () => { try { return backendScope(targetFor()); } catch { return ""; } };
const jobKey = (target: ProgressBackend, id: number) => JSON.stringify([backendScope(target), id]);
let nativeCore: Promise<typeof import("@tauri-apps/api/core")> | undefined;

export function canSaveBrowserChapters() {
  return globalThis.isSecureContext === true && !!globalThis.crypto?.subtle &&
    typeof caches !== "undefined" && typeof indexedDB !== "undefined";
}

async function fetchCachedPage(url: string, entry: Entry): Promise<Response> {
  if (entry.controller.signal.aborted) throw new DOMException("Download cancelled", "AbortError");
  if (!entry.native || entry.backend.isDemo) return fetch(url, { mode: "cors", signal: entry.controller.signal });
  const protectedPage = await protectedResponse(url, entry.backend.serverBaseUrl, entry.controller.signal);
  if (protectedPage) return protectedPage;
  const { invoke } = await (nativeCore ??= import("@tauri-apps/api/core"));
  const page = await invoke<{ bytes: number[]; contentType: string }>("fetch_local_page", { url, serverBaseUrl: entry.backend.serverBaseUrl });
  if (entry.controller.signal.aborted) throw new DOMException("Download cancelled", "AbortError");
  return new Response(new Uint8Array(page.bytes), { headers: { "content-type": page.contentType } });
}

function attemptPageUrl(networkUrl: string, index: number, entry: Entry) {
  const url = new URL(networkUrl);
  url.hash = "";
  url.searchParams.set("__yomi_cache_attempt", entry.token);
  url.searchParams.set("__yomi_cache_owner", entry.backend.key);
  url.searchParams.set("__yomi_cache_page", String(index));
  if (entry.backend.libraryId) url.searchParams.set("__yomi_cache_library", entry.backend.libraryId);
  return url;
}

/** The registry owns all profiles; the public numeric maps project only the selected backend. */
export function createDownloadStore() {
  const preferences = () => useSettingsStore.getState().experience?.downloads ?? DEFAULT_DOWNLOAD_EXPERIENCE;
  const networkAllowed = (entry: Entry) => entry.backend.isDemo || allowDeviceDownload(preferences());
  const networkGate = (entry: Entry) => waitForDownloadNetwork(() => networkAllowed(entry), (changed) => useSettingsStore.subscribe(changed), entry.controller.signal);
  const entries = new Map<string, Entry>(); const queue: Entry[] = [];
  const restored = new Set<string>(); const restoring = new Map<string, Promise<void>>();
  let paused = false, runningJobs = 0, cacheLoadRevision = 0, lifecycleRevision = 0;
  const failedPauses = new Map<string,unknown>();
  let publish = () => {}; let pump = () => {}; let stop: (entry: Entry, reason: StopReason) => Promise<void>;
  const pause = () => {
    paused = true;
    lifecycleRevision += 1;
    restored.clear();
    restoring.clear();
    const work = [...entries.values()].filter(entry => entry.progress.status !== "error" && !entry.progress.userPaused);
    return Promise.all(work.map(entry => stop(entry,"pause").catch(error => {
      if (entries.get(entry.key) === entry) failedPauses.set(entry.key,error);
    }))).then(() => undefined);
  };
  const store = create<DownloadState>((set, get) => {
    publish = () => {
      const key = currentKey(); const activeDownloads: Record<number, DownloadProgress> = {}; const downloadControllers: Record<number, AbortController> = {};
      for (const entry of entries.values()) if (backendScope(entry.backend) === key && (!entry.reason || entry.reason==="hold")) {
        activeDownloads[entry.chapterId] = { ...entry.progress, pausing:entry.reason==="hold", waitingForNetwork: !entry.progress.userPaused && entry.progress.status !== "error" && !networkAllowed(entry) };
        if (entry.progress.status !== "error") downloadControllers[entry.chapterId] = entry.controller;
      }
      set({ activeDownloads, downloadControllers });
    };
    const update = (entry: Entry, patch: Partial<DownloadProgress>) => { if (entries.get(entry.key) === entry) { entry.progress = { ...entry.progress, ...patch }; publish(); } };
    const persist = (entry: Entry, status: "queued" | "downloading" | "failed", claim?: { resumeFrom?: string; resumePaused?: string }) => {
      const job = { expected:entry.expected, userPaused: entry.reason === "hold" && status === "failed", serverBaseUrl: entry.backend.serverBaseUrl, isDemo: entry.backend.isDemo, libraryId: entry.backend.libraryId, chapterId: entry.chapterId, mangaTitle: entry.mangaTitle, chapterName: entry.progress.chapterName, repair: entry.progress.repair, status, progress: entry.progress.progress, total: entry.progress.total, attempts: entry.progress.attempts ?? 0, error: entry.progress.error, updatedAt: Date.now() };
      const saved = entry.persist.catch(() => undefined).then(() => saveDownloadJob(job, { token: entry.token, claim: !!claim, resumeFrom: claim?.resumeFrom, resumePaused:claim?.resumePaused }));
      entry.persist = saved;
      return saved;
    };
    const remove = (entry: Entry) => { if (entries.get(entry.key) === entry) entries.delete(entry.key); publish(); };
    const check = (entry: Entry) => { if (entry.controller.signal.aborted || entries.get(entry.key) !== entry || !entry.backend.isDemo && entry.backend.libraryId !== rememberedLibrary(entry.backend.serverBaseUrl)?.marker) throw new DOMException("Download cancelled", "AbortError"); };
    const run = async (entry: Entry) => {
      entry.running = true;
      const created: string[] = [], cachedUrls: string[] = [], pageTiles: CachedPageTiles[] = [];
      const { backend, chapterId, storageKey, token } = entry;
      const signal = entry.controller.signal;
      try {
        check(entry); await networkGate(entry); check(entry); update(entry, { status: "downloading", attempts: (entry.progress.attempts ?? 0) + 1, error: undefined }); await persist(entry, "downloading"); check(entry);
        if (!backend.isDemo) await assertLibrarySession(backend.serverBaseUrl, backend.libraryId);
        const original = entry.progress.repair ? await getCachedChapter(backend.serverBaseUrl, chapterId, backend.isDemo, backend.libraryId ?? "") : undefined;
        if (entry.progress.repair && !original) throw new Error("This chapter is no longer saved on this device.");
        const sdk = createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { signal, libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live");
        const details = (await sdk.GetChapter({ id: chapterId })).chapter; check(entry);
        if (!details || details.id !== chapterId) throw new Error("The requested chapter metadata could not be confirmed.");
        const wanted=entry.expected;
        if (wanted && (wanted.mangaId!==details.mangaId || entry.mangaTitle!==details.manga.title ||
            wanted.chapterUrl && wanted.chapterUrl!==details.url || wanted.name!==details.name || wanted.chapterNumber!==details.chapterNumber ||
            wanted.sourceOrder!==undefined && wanted.sourceOrder!==details.sourceOrder ||
            (wanted.scanlator??"")!==(details.scanlator??"") || wanted.unread && details.isRead ||
            wanted.sourceId!==undefined && String(details.manga.sourceId)!==wanted.sourceId))
          throw Error("The chapter or reading state changed. Cancel and review this book.");
        entry.mangaTitle = details.manga?.title || entry.mangaTitle;
        update(entry, { mangaTitle: entry.mangaTitle, chapterName: details.name });
        await persist(entry, "downloading"); check(entry);
        const pages = (await sdk.FetchChapterPages({ input: { chapterId } })).fetchChapterPages?.pages ?? []; check(entry);
        if (!pages.length) throw new Error("No pages were returned for this chapter.");
        const mangaTitle = entry.mangaTitle || "Unknown Manga";
        const identity = { ...progressChapterIdentity(details), mangaTitle, pageCount: pages.length };
        if (original && (original.pageCount !== identity.pageCount || original.sourceOrder !== identity.sourceOrder || !chapterIdentityMatches(cachedIdentity(original), identity))) {
          throw new Error("The chapter has changed at its source. The saved copy was kept.");
        }
        const networkUrls = pages.map((page, index) => backend.isDemo ? resolveBackendUrl(backend.serverBaseUrl, page) : buildSuwayomiPageUrl({ serverBaseUrl: backend.serverBaseUrl, mangaId: details.mangaId, chapterSourceOrder: details.sourceOrder, pageIndex: index }));
        update(entry, { total: pages.length });
        await persist(entry, "downloading"); check(entry);
        // A legacy live queue can still save full chapters when no library marker has been established.
        const resumable = !!globalThis.crypto?.subtle && (backend.isDemo || !!backend.libraryId);
        if (original && !resumable) throw new Error("Reconnect the verified library in a secure window before repairing its saved chapters.");
        let savedPages: Awaited<ReturnType<typeof prepareDownloadCheckpoint>> | undefined;
        let manifest: string | undefined;
        const verified: Record<number, VerifiedDownloadPage> = {};
        if (resumable) {
          // Demo timestamps are generated for display each time its metadata is read.
          const uploadDate = backend.isDemo ? "" : String(details.uploadDate ?? "");
          manifest = await downloadChecksum(new TextEncoder().encode(JSON.stringify([identity, uploadDate, details.scanlator, pages])));
          if (!backend.isDemo) await assertLibrarySession(backend.serverBaseUrl, backend.libraryId);
          check(entry);
          savedPages = await prepareDownloadCheckpoint(storageKey, token, manifest);
        }
        const cache = await caches.open("yomikura-page-cache");
        const originalPages = original?.downloadCheckpoint?.manifest === manifest && manifest ? original?.downloadCheckpoint?.pages : undefined;
        let totalSizeBytes = 0;
        const writePage = async (index: number) => {
          check(entry);
          const url = networkUrls[index], storageUrl = attemptPageUrl(url, index, entry);
          const completed = originalPages?.[index];
          const prior = savedPages?.[index] ?? (completed?.url === original?.cachedUrls[index] ? completed : undefined);
          let blob = prior ? await readVerifiedDownloadPage(cache, prior) : undefined;
          check(entry);
          if (prior && blob) {
            cachedUrls[index] = prior.url;
            verified[index] = prior;
            if (!savedPages?.[index]) await recordDownloadPage(storageKey, token, index, prior);
          } else {
            if (prior) await recordDownloadPage(storageKey, token, index);
            await networkGate(entry);
            check(entry);
            const response = await fetchCachedPage(url, entry);
            check(entry);
            if (response.status===401 || response.status===403) throw Error("Access denied. Reconnect or check your account permissions before retrying.");
            if (!response.ok) throw new Error(`Chapter page could not be downloaded (HTTP ${response.status}).`);
            blob = await response.blob();
            await validatePageBlob(blob, signal);
            const checksum = savedPages ? await downloadChecksum(await blob.arrayBuffer()) : undefined;
            if (checksum && !backend.isDemo) await assertLibrarySession(backend.serverBaseUrl, backend.libraryId);
            check(entry);
            const headers = new Headers(response.headers);
            if (!headers.has("content-type")) headers.set("content-type", blob.type || "image/jpeg");
            const cachedUrl = storageUrl.toString();
            reserveCachedPage(cachedUrl, token);
            created.push(cachedUrl);
            await cache.put(cachedUrl, new Response(blob, { headers }));
            check(entry);
            if (checksum) {
              verified[index] = { url: cachedUrl, size: blob.size, checksum };
              await recordDownloadPage(storageKey, token, index, verified[index]);
            }
            cachedUrls[index] = cachedUrl;
          }
          totalSizeBytes += blob.size;
          if (!preferences().splitTallImages) return;
          const tileUrls: string[] = [];
          try {
            const split = await splitTallImage(blob, signal);
            check(entry);
            if (!split) return;
            const tiles: CachedPageTiles["tiles"] = [];
            let tileSize = 0;
            for (const [part, tile] of split.tiles.entries()) {
              const address = new URL(storageUrl);
              address.searchParams.set("__yomi_tile", String(part));
              const tileUrl = address.toString();
              reserveCachedPage(tileUrl, token);
              created.push(tileUrl);
              tileUrls.push(tileUrl);
              await cache.put(tileUrl, new Response(tile.blob, { headers: { "content-type": "image/png" } }));
              check(entry);
              tileSize += tile.blob.size;
              tiles.push({ url: tileUrl, height: tile.height });
            }
            pageTiles.push({ index, width: split.width, height: split.height, tiles });
            totalSizeBytes += tileSize;
          } catch {
            releaseCachedPageClaims(token, tileUrls);
            await cleanupUnreferencedCachedPages(tileUrls).catch(() => undefined);
            check(entry); // Optional tiling may fail while the verified original remains usable.
          }
        };
        let nextIndex = 0, completed = 0, failure: unknown;
        const pageWorker = async () => { while (nextIndex < pages.length && failure === undefined) {
          const index = nextIndex++;
          try {
            await writePage(index);
            completed += 1;
            update(entry, { progress: completed });
            if (completed === pages.length || completed % 5 === 0) await persist(entry, "downloading");
          } catch (error) { if (failure === undefined) failure = error; entry.controller.abort(); }
        } };
        const pageLimit = Math.min(preferences().pageConcurrency, pages.length);
        await Promise.allSettled(Array.from({ length: pageLimit }, pageWorker));
        if (failure !== undefined) throw failure;
        if (completed !== pages.length) throw new Error("Not every page was saved. Retry this chapter.");
        await entry.persist;
        check(entry);
        if (!backend.isDemo) await assertLibrarySession(backend.serverBaseUrl, backend.libraryId);
        const head = await getProgressHead(backend, chapterId).catch(() => undefined);
        const progress = head && (head.libraryId ?? undefined) === backend.libraryId && chapterIdentityMatches(head.chapter, identity) ? head.patch : details;
        const previous = await getCachedChapter(backend.serverBaseUrl, chapterId, backend.isDemo, backend.libraryId ?? ""); check(entry);
        await saveCachedChapter({ cacheKey: storageKey, serverBaseUrl: backend.serverBaseUrl, isDemo: backend.isDemo, libraryId: backend.libraryId,
          id: details.id, name: details.name, chapterNumber: details.chapterNumber, mangaId: details.mangaId, mangaTitle, sourceOrder: details.sourceOrder, localPath: identity.localPath,
          isBookmarked: progress.isBookmarked ?? details.isBookmarked, scanlator: details.scanlator, uploadDate: String(details.uploadDate ?? ""),
          pageCount: pages.length, pages, networkUrls, cachedUrls, pageTiles: pageTiles.sort((a, b) => a.index - b.index), totalSizeBytes, cachedAt: Date.now(), isRead: progress.isRead, lastPageRead: Math.max(0, Math.min(progress.lastPageRead, pages.length - 1)),
          downloadCheckpoint: manifest ? { manifest, pages: verified } : undefined,
        }, signal, token, original ?? undefined);
        if (previous) await cleanupUnreferencedCachedPages(cachedPageUrls(previous)).catch(() => undefined);
        if (!entry.reason) remove(entry);
        await get().loadCachedChapters();
      } catch (error) {
        if (error instanceof DownloadJobChangedError && !entry.reason) remove(entry);
        else if (!entry.reason) {
          const message = error instanceof Error && error.name === "QuotaExceededError"
            ? "Device storage is full. Free up space, then retry this chapter."
            : error instanceof Error ? error.message : "Chapter download failed.";
          update(entry, { status: "error", error: message });
          await persist(entry, "failed").catch((failure) => {
            if (failure instanceof DownloadJobChangedError) remove(entry);
            else update(entry, { error: "Download stopped, but its retry status could not be saved. Check device storage before retrying." });
          });
        }
      } finally {
        releaseCachedPageClaims(token);
        await cleanupUnreferencedCachedPages(created).catch(() => undefined);
        entry.running = false; entry.settle(); publish();
      }
    };
    pump = () => {
      if (paused) return;
      const limit = useSettingsStore.getState().downloadConcurrency;
      while (runningJobs < limit && queue.length) {
        const index = queue.findIndex((entry) => networkAllowed(entry)); if (index < 0) { publish(); break; }
        const [entry] = queue.splice(index, 1); if (entry.reason || entries.get(entry.key) !== entry) continue;
        runningJobs += 1;
        void run(entry).finally(() => { runningJobs -= 1; pump(); }).catch(() => undefined);
      }
    };
    stop = (entry, reason) => {
      if (entry.stopping) {
        if (reason === "cancel" && entry.reason==="hold") return entry.stopping.then(()=>stop(entry,"cancel"));
        return entry.stopping;
      }
      entry.reason = reason; entry.controller.abort(); const index = queue.indexOf(entry); if (index >= 0) queue.splice(index, 1); publish();
      const stopping = (async () => {
        // Commit the hold before waiting on a stalled network or Cache.put.
        if (reason === "hold") {
          try { await persist(entry, "failed"); }
          catch (error) { if (error instanceof DownloadJobChangedError) { remove(entry); return; } throw error; }
        }
        await entry.persist.catch(() => undefined); if (!entry.running) entry.settle(); await entry.done;
        if (reason === "hold") {
          entry.stopping = undefined;
          entry.reason = undefined;
          update(entry,{status:"queued", userPaused:true, error:undefined});
          return;
        }
        if (reason === "pause") await persist(entry, "queued").catch((error) => { if (!(error instanceof DownloadJobChangedError)) throw error; });
        else if (reason === "cancel") await deleteDownloadJob(entry.backend.serverBaseUrl, entry.chapterId, entry.backend.isDemo, entry.backend.libraryId ?? "",entry.token==="restored-error" ? undefined : entry.token);
        if (reason === "cancel" || reason === "pause") failedPauses.delete(entry.key);
        remove(entry);
      })();
      entry.stopping = stopping;
      void stopping.catch(() => { entry.stopping = undefined; entry.reason = undefined; update(entry, { status: "error", error: "Download stopped, but its saved queue state could not be updated. Check storage and retry." }); });
      return stopping;
    };
    const enqueueDeviceCopy = async (id: number, title?: string, provided?: ProgressBackend, restoredJob?: DownloadJob, expectedLifecycle?: number, repair = false, resumePaused?: string, expected?: DownloadJob["expected"]) => {
      if (closingOrResetting()) throw new Error("Device downloads are paused while closing or resetting Yomikura.");
      if (desktopUpdateInProgress()) throw new Error("Let the Yomikura update finish before starting a device download.");
      if (!Number.isSafeInteger(id) || id < 0) throw new Error("Choose a valid chapter to download.");
      const backend = targetFor(provided); const native = isTauri();
      const key = jobKey(backend, id); const existing = entries.get(key);
      expected ??= existing?.expected ?? restoredJob?.expected;
      repair ||= !!(existing?.progress.repair || restoredJob?.repair);
      if (!native && !backend.isDemo) {
        if (!canSaveBrowserChapters()) throw new Error("Open Yomikura over HTTPS or localhost in a browser that supports offline storage.");
        if (!backend.libraryId) throw new Error("Reconnect to verify this library before saving pages on this device.");
      }
      if (repair && !backend.isDemo && !backend.libraryId) throw new Error("Reconnect to your library before repairing this download.");
      let attempts = restoredJob?.attempts ?? 0, chapterName = restoredJob?.chapterName;
      if (existing) {
        if (existing.reason==="hold") throw Error("Pause in progress. Check Downloads.");
        if (existing.stopping) await existing.stopping;
        else if (existing.progress.userPaused && !resumePaused) throw Error("Paused on this device. Resume in Downloads.");
        else if (existing.progress.status !== "error" && !resumePaused) return;
        else {
          attempts = existing.progress.attempts ?? 0;
          chapterName = existing.progress.chapterName;
          title ??= existing.mangaTitle;
          await stop(existing, "retry");
        }
        if (entries.has(key)) return;
      }
      if (expectedLifecycle !== undefined && ((restoredJob && !canRestoreJobs(backend)) || expectedLifecycle !== lifecycleRevision || currentKey() !== backendScope(backend))) return;
      if (closingOrResetting()) throw new Error("Device downloads are paused while closing or resetting Yomikura.");
      if (desktopUpdateInProgress()) throw new Error("Let the Yomikura update finish before starting a device download.");
      let settle!: () => void; const done = new Promise<void>((resolve) => { settle = resolve; });
      const storageKey = getChapterCacheKey(backend.serverBaseUrl, id, backend.isDemo, backend.libraryId ?? "");
      const entry: Entry = { expected, key, storageKey, token: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`, backend, chapterId: id, mangaTitle: title, native,
        controller: new AbortController(), progress: { progress: 0, total: 0, status: "queued", attempts, mangaTitle: title, chapterName, repair }, running: false, persist: Promise.resolve(), done, settle };
      entries.set(key, entry); entry.persist = persist(entry, "queued", { resumeFrom: restoredJob?.jobKey, resumePaused }); publish();
      try {
        await entry.persist;
        // A durable retry resolves only this job’s earlier checkpoint failure.
        if (entries.get(entry.key) === entry) failedPauses.delete(entry.key);
      }
      catch (error) {
        entry.settle();
        if (error instanceof DownloadJobChangedError) { remove(entry); if (expectedLifecycle === undefined || resumePaused) throw Error("Download changed in another window. Refresh Downloads."); return; }
        update(entry, { status: "error", error: "The download could not be retained on this device. Check storage before retrying." });
        throw error;
      }
      if (entry.reason || entry.controller.signal.aborted) { entry.settle(); return; }
      paused = false; queue.push(entry); pump();
    };
    const stopBackend = async (backend: ProgressBackend) => {
      const results = await Promise.allSettled([...entries.values()].filter((entry) => backendScope(entry.backend) === backendScope(backend)).map((entry) => stop(entry, "cancel")));
      const error = results.find((result): result is PromiseRejectedResult => result.status === "rejected"); if (error) throw error.reason;
    };
    return {
      cachedChapters: [], cachedChapterIds: new Set(), activeDownloads: {}, downloadControllers: {}, storageUsage: 0, storageQuota: 0, recoveryError: "",
      loadCachedChapters: async () => {
        const revision = ++cacheLoadRevision; let backend: ProgressBackend;
        try { backend = targetFor(); } catch { set({ cachedChapters: [], cachedChapterIds: new Set() }); return; }
        const chapters = await getCachedChapters(backend.serverBaseUrl, backend.isDemo, backend.libraryId ?? ""); const estimate = await getStorageEstimate();
        if (revision !== cacheLoadRevision || currentKey() !== backendScope(backend)) return;
        set({ cachedChapters: chapters, cachedChapterIds: new Set(chapters.map((chapter) => chapter.id)), storageUsage: estimate.usage, storageQuota: estimate.quota });
      },
      restoreDownloadJobs: async () => {
        let backend: ProgressBackend; try { backend = targetFor(); } catch { return; }
        if (!canRestoreJobs(backend)) return;
        const scope = backendScope(backend);
        paused = false; publish(); const lifecycle = lifecycleRevision;
        if (restoring.has(scope)) return restoring.get(scope)!;
        if (restored.has(scope)) { pump(); return; }
        const restore = (async () => {
          try {
            for (const job of await getDownloadJobs(backend.serverBaseUrl, backend.isDemo, backend.libraryId ?? "")) {
              if (!isTauri() && !backend.isDemo && (!canSaveBrowserChapters() || !backend.libraryId)) continue;
              if (!canRestoreJobs(backend) || currentKey() !== scope || lifecycle !== lifecycleRevision) return;
              if (entries.has(jobKey(backend, job.chapterId))) {
                const existing = entries.get(jobKey(backend, job.chapterId))!;
                if (existing.stopping) await existing.stopping; else continue;
                if (!canRestoreJobs(backend) || currentKey() !== scope || lifecycle !== lifecycleRevision) return;
              }
              if (job.status === "failed") {
                let settle!: () => void; const done = new Promise<void>((resolve) => { settle = resolve; }); settle();
                entries.set(jobKey(backend, job.chapterId), { expected:job.expected, key: jobKey(backend, job.chapterId), storageKey: job.jobKey, token: job.attempt ?? "restored-error", backend, chapterId: job.chapterId, mangaTitle: job.mangaTitle, native: isTauri(), controller: new AbortController(),
                  progress: { progress: job.progress, total: job.total, attempts: job.attempts, mangaTitle: job.mangaTitle, chapterName: job.chapterName, repair: job.repair, status: job.userPaused ? "queued" : "error", userPaused:job.userPaused, error: job.userPaused ? undefined : job.error || "Download was interrupted." }, running: false, persist: Promise.resolve(), done, settle }); publish();
              } else await enqueueDeviceCopy(job.chapterId, job.mangaTitle, backend, job, lifecycle);
            }
            if (canRestoreJobs(backend) && currentKey() === scope && lifecycle === lifecycleRevision && !paused) { restored.add(scope); set({ recoveryError: "" }); }
          } catch { if (currentKey() === scope && lifecycle === lifecycleRevision) set({ recoveryError: "Saved download jobs could not be restored. Check device storage and retry." }); }
        })();
        restoring.set(scope, restore); try { await restore; } finally { if (restoring.get(scope) === restore) restoring.delete(scope); }
      },
      downloadChapter: async (id, title, provided) => {
        const backend = targetFor(provided);
        if (isTauri() || backend.isDemo) return enqueueDeviceCopy(id, title, backend);
        if (!Number.isSafeInteger(id) || id < 0) throw new Error("Choose a valid chapter to download.");
        await createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, "live").EnqueueChapterDownload({ input: { id } });
      },
      saveChapterToDevice: (id, title, backend, expected) => enqueueDeviceCopy(id,title,backend,undefined,undefined,false,undefined,expected),
      repairChapter: (id, title, backend) => enqueueDeviceCopy(id, title, backend, undefined, undefined, true),
      retryDownload: (id, title, backend) => enqueueDeviceCopy(id, title, backend),
      cancelDownload: (id, provided) => { const backend = targetFor(provided); const entry = entries.get(jobKey(backend, id)); if (entry) void stop(entry, "cancel").catch(() => undefined); else void deleteDownloadJob(backend.serverBaseUrl, id, backend.isDemo, backend.libraryId ?? "").catch(() => undefined); },
      cancelAllDownloads: (provided) => { void stopBackend(targetFor(provided)).catch(() => undefined); },
      pauseDownload: async (id,backend) => {
        const entry=entries.get(jobKey(backend,id));
        if (!entry || entry.reason || entry.progress.userPaused || entry.progress.status==="error" || currentKey() !== backendScope(backend)) return;
        await stop(entry,"hold");
      },
      resumeDownload: async (id,backend) => {
        const entry=entries.get(jobKey(backend,id));
        if (!entry?.progress.userPaused || entry.stopping || currentKey() !== backendScope(backend)) return;
        if (!canRestoreJobs(backend)) throw new Error("Reconnect to your library and finish any restore before resuming downloads.");
        await enqueueDeviceCopy(id,entry.mangaTitle,backend,undefined,lifecycleRevision,!!entry.progress.repair,entry.token);
      },
      pauseForShutdown: async (options) => {
        await pause();
        if (options?.requireCheckpoint && failedPauses.size) throw failedPauses.values().next().value;
      },
      deleteChapter: async (id, provided) => { const backend = targetFor(provided); const entry = entries.get(jobKey(backend, id)); if (entry) await stop(entry, "cancel"); else await deleteDownloadJob(backend.serverBaseUrl, id, backend.isDemo, backend.libraryId ?? ""); await deleteCachedChapter(backend.serverBaseUrl, id, backend.isDemo, backend.libraryId ?? ""); await get().loadCachedChapters(); },
      clearAll: async (provided) => { const backend = targetFor(provided); await stopBackend(backend); await clearBackendCache(backend.serverBaseUrl, backend.isDemo, backend.libraryId ?? ""); await get().loadCachedChapters(); },
    };
  });
  const unsubscribe = useSettingsStore.subscribe((next, previous) => {
    let nextKey = "", previousKey = "";
    try { nextKey = backendScope(progressBackend(next.serverBaseUrl, next.mockMode)); } catch { /* Incomplete connection input. */ }
    try { previousKey = backendScope(progressBackend(previous.serverBaseUrl, previous.mockMode)); } catch { /* Incomplete connection input. */ }
    if (nextKey !== previousKey) {
      cacheLoadRevision += 1; store.setState({ cachedChapters: [], cachedChapterIds: new Set(), recoveryError: "" }); publish();
      if (nextKey) void store.getState().loadCachedChapters().catch(() => undefined);
    }
    if (next.downloadConcurrency !== previous.downloadConcurrency || next.experience?.downloads !== previous.experience?.downloads) { publish(); pump(); }
  });
  const connection = connectionInformation(); const networkChanged = () => { publish(); pump(); };
  const libraryChanged = (event: Event) => {
    const settings = useSettingsStore.getState(), server = (event as CustomEvent<string>).detail;
    if (settings.mockMode || typeof server === "string" && server !== normalizeCacheServerUrl(settings.serverBaseUrl)) return;
    cacheLoadRevision += 1; store.getState().pauseForShutdown();
    store.setState({ cachedChapters: [], cachedChapterIds: new Set(), recoveryError: "" });
    void store.getState().loadCachedChapters().catch(() => undefined);
  };
  connection?.addEventListener?.("change", networkChanged); if (typeof window !== "undefined") { window.addEventListener("online", networkChanged); window.addEventListener("offline", networkChanged); window.addEventListener(LIBRARY_SESSION_EVENT, libraryChanged); }
  return Object.assign(store, { dispose: async () => { await pause(); unsubscribe(); connection?.removeEventListener?.("change", networkChanged); if (typeof window !== "undefined") { window.removeEventListener("online", networkChanged); window.removeEventListener("offline", networkChanged); window.removeEventListener(LIBRARY_SESSION_EVENT, libraryChanged); } } });
}
export const useDownloadStore = createDownloadStore();
