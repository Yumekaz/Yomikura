import {buildSuwayomiPageUrl} from "../../api/suwayomi/pageUrls";
import { createGraphqlClient, type SuwayomiSdk } from "../../api/graphql/client";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { chapterIdentityMatches } from "../../api/suwayomi/backendIdentity";
import { getCachedChapter } from "../../api/suwayomi/offlineCache";
import { cachedIdentity, progressChapterIdentity, projectChapterProgress } from "../../api/suwayomi/progressSync";
import { getProgressHead, progressHeadVersion } from "../../api/suwayomi/progressStorage";

type LiveChapterDetails = Awaited<ReturnType<SuwayomiSdk["GetChapter"]>>["chapter"];
type ChapterDetails = Omit<LiveChapterDetails, "url" | "realUrl" | "manga"> & {
  url?: string; realUrl?: string | null; localPath?: string; manga: { title: string; sourceId?: unknown; genre?: readonly string[] | null };
};
export type ReaderChapterDetails = Awaited<ReturnType<typeof loadReaderChapterDetails>>;
export type ReaderChapter = {
  progressLibraryId?: string | null;
  stripHint?: NonNullable<import("../../api/suwayomi/progressStorage").ProgressHead["stripHint"]>;
  remoteTime?: number;
  koConnected?:boolean;
  syncedPosition?: boolean;
  syncConflict?: { deviceName: string; pageIndex: number };
  id: number; name: string; chapterNumber: number; mangaId: number; mangaTitle: string;
  localPath?: string;
  sourceUrl?: string | null;
  uploadDate?: string | number | null;
  sourceOrder: number; pages: string[]; isRead: boolean; isBookmarked: boolean; lastPageRead: number;
  progressEpoch: number; progressBaseline: { isRead: boolean; lastPageRead: number };
};

const client = (backend: ProgressBackend, signal?: AbortSignal) => createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { signal, libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live");

export async function loadReaderChapterDetails(backend: ProgressBackend, id: number, signal?: AbortSignal) {
  const observedVersion = progressHeadVersion(await getProgressHead(backend, id).catch(() => undefined));
  let details: ChapterDetails;
  let offline = false;
  let beforePageLoad: ChapterDetails | undefined;
  try {
    const live = await client(backend, signal).GetChapter({ id, checkKoReader: !backend.isDemo });
    details = live.chapter;
    if (live.koSyncStatus?.isLoggedIn) beforePageLoad = details;
  }
  catch (error) {
    if (signal?.aborted) throw error;
    const cached = await getCachedChapter(backend.serverBaseUrl, id, backend.isDemo, backend.libraryId ?? "");
    if (!cached) throw error;
    details = { id: cached.id, name: cached.name, chapterNumber: cached.chapterNumber, isRead: cached.isRead ?? false,
      isBookmarked: cached.isBookmarked ?? false, scanlator: cached.scanlator ?? null, uploadDate: cached.uploadDate ?? null,
      lastPageRead: cached.lastPageRead ?? 0, lastReadAt: undefined, pageCount: cached.pageCount, sourceOrder: cached.sourceOrder, mangaId: cached.mangaId,
      manga: { title: cached.mangaTitle }, localPath: cached.localPath,
    };
    offline = true;
  }
  const saved = await projectChapterProgress(backend, details, { offline, observedVersion });
  return { ...saved, beforePageLoad, offline };
}

export async function loadReaderChapterPages(backend: ProgressBackend, id: number, details: ReaderChapterDetails, signal?: AbortSignal, incognito=false) {
  // FetchChapterPages may apply a KOReader pull inside Suwayomi. Never invoke
  // that mutation in Incognito. Account state may change after loading details.
  // Preserve unsent edits until the previous position is reconciled.
  const pending = !incognito && details.beforePageLoad ? await getProgressHead(backend, id) : undefined;
  if(!backend.isDemo && (incognito || pending && pending.sequence > pending.acknowledgedSequence)) {
    const copy=await getCachedChapter(backend.serverBaseUrl,id,false,backend.libraryId??"");
    signal?.throwIfAborted();
    if(copy?.pages.length && chapterIdentityMatches(progressChapterIdentity(details),cachedIdentity(copy)))return readerChapter(details,copy.pages);
    if(!details.offline && Number.isSafeInteger(details.pageCount) && details.pageCount>0 && details.pageCount<=100000) {
      return readerChapter(details,Array.from({length:details.pageCount},(_,pageIndex)=>buildSuwayomiPageUrl({
        serverBaseUrl:backend.serverBaseUrl,mangaId:details.mangaId,chapterSourceOrder:details.sourceOrder,pageIndex,
      })));
    }
    throw Error(!incognito ? "Resolve pending reading progress before opening this chapter." : "Save this chapter first to open it privately without a KOReader sync.");
  }
  let failure: unknown;
  try {
    const observedVersion = progressHeadVersion(await getProgressHead(backend, id).catch(() => undefined));
    const result = (await client(backend, signal).FetchChapterPages({ input: { chapterId: id } })).fetchChapterPages;
    signal?.throwIfAborted();
    if (result?.pages.length) {
      const server = result.chapter;
      if (!server || backend.isDemo) return readerChapter(details, result.pages);
      if (server.id !== id || server.mangaId !== details.mangaId || server.sourceOrder !== details.sourceOrder) {
        throw new Error("The chapter changed while loading its pages. Reopen the reader.");
      }
      // Suwayomi can pull KOReader progress while resolving the images. Use
      // that observation, while still honoring newer or pending local writes.
      const fresh = await projectChapterProgress(backend, { ...details, ...server }, { observedVersion, beforePageLoad: details.beforePageLoad });
      const reader = readerChapter(fresh, result.pages);
      reader.koConnected=!!details.beforePageLoad;
      const conflict = result.syncConflict;
      if (conflict && Number.isInteger(conflict.remotePage) && conflict.remotePage >= 0
        && conflict.remotePage < reader.pages.length && conflict.remotePage !== reader.lastPageRead) {
        reader.syncConflict = { pageIndex: conflict.remotePage, deviceName: conflict.deviceName.trim().slice(0, 80) || "KOReader" };
      }
      reader.syncedPosition = server.lastPageRead !== details.progressBaseline.lastPageRead
        && fresh.lastPageRead === server.lastPageRead;
      return reader;
    }
  } catch (error) { if (signal?.aborted) throw error; failure = error; }
  const cached = await getCachedChapter(backend.serverBaseUrl, id, backend.isDemo, backend.libraryId ?? "");
  if (cached?.pages.length && chapterIdentityMatches(progressChapterIdentity(details), cachedIdentity(cached))) return readerChapter(details, cached.pages);
  if (failure) throw failure;
  return readerChapter(details, []);
}

function readerChapter(details: ReaderChapterDetails, pages: string[]): ReaderChapter {
  const uploadDate = typeof details.uploadDate === "string" || typeof details.uploadDate === "number" ? details.uploadDate : undefined;
  return { koConnected:!!details.beforePageLoad,remoteTime: details.lastReadAt == null ? undefined : Number(details.lastReadAt), id: details.id, name: details.name, chapterNumber: details.chapterNumber, mangaId: details.mangaId,
    mangaTitle: details.manga?.title ?? "Unknown Manga", sourceOrder: details.sourceOrder, pages, uploadDate, localPath: progressChapterIdentity(details).localPath,
    isRead: details.isRead, isBookmarked: details.isBookmarked, sourceUrl: details.realUrl,
    lastPageRead: Math.max(0, Math.min(details.lastPageRead, pages.length - 1)),
    progressEpoch: details.progressEpoch, progressBaseline: details.progressBaseline, progressLibraryId: details.progressLibraryId,
  };
}

export async function loadReaderChapter(backend: ProgressBackend, id: number, signal?: AbortSignal, incognito=false) {
  const details = await loadReaderChapterDetails(backend, id, signal);
  const chapter = await loadReaderChapterPages(backend, id, details, signal, incognito);
  if (!chapter.pages.length) throw new Error("Suwayomi did not return pages for the next chapter.");
  return chapter;
}
