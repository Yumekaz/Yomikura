import { createGraphqlClient, type SuwayomiSdk } from "../../api/graphql/client";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { chapterIdentityMatches } from "../../api/suwayomi/backendIdentity";
import { getCachedChapter } from "../../api/suwayomi/offlineCache";
import { cachedIdentity, progressChapterIdentity, projectChapterProgress } from "../../api/suwayomi/progressSync";
import { getProgressHead, progressHeadVersion } from "../../api/suwayomi/progressStorage";

type LiveChapterDetails = Awaited<ReturnType<SuwayomiSdk["GetChapter"]>>["chapter"];
type ChapterDetails = Omit<LiveChapterDetails, "url" | "realUrl" | "manga"> & {
  url?: string; realUrl?: string | null; localPath?: string; manga: { title: string; sourceId?: unknown };
};
export type ReaderChapterDetails = Awaited<ReturnType<typeof loadReaderChapterDetails>>;
export type ReaderChapter = {
  progressLibraryId?: string | null;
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
  try { details = (await client(backend, signal).GetChapter({ id })).chapter; }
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
  return projectChapterProgress(backend, details, { offline, observedVersion });
}

export async function loadReaderChapterPages(backend: ProgressBackend, id: number, details: ReaderChapterDetails, signal?: AbortSignal) {
  let failure: unknown;
  try {
    const pages = (await client(backend, signal).FetchChapterPages({ input: { chapterId: id } })).fetchChapterPages?.pages ?? [];
    if (pages.length) return pages;
  } catch (error) { if (signal?.aborted) throw error; failure = error; }
  const cached = await getCachedChapter(backend.serverBaseUrl, id, backend.isDemo, backend.libraryId ?? "");
  if (cached?.pages.length && chapterIdentityMatches(progressChapterIdentity(details), cachedIdentity(cached))) return cached.pages;
  if (failure) throw failure;
  return [];
}

export function readerChapter(details: ReaderChapterDetails, pages: string[]): ReaderChapter {
  const uploadDate = typeof details.uploadDate === "string" || typeof details.uploadDate === "number" ? details.uploadDate : undefined;
  return { id: details.id, name: details.name, chapterNumber: details.chapterNumber, mangaId: details.mangaId,
    mangaTitle: details.manga?.title ?? "Unknown Manga", sourceOrder: details.sourceOrder, pages, uploadDate, localPath: progressChapterIdentity(details).localPath,
    isRead: details.isRead, isBookmarked: details.isBookmarked, sourceUrl: details.realUrl,
    lastPageRead: Math.max(0, Math.min(details.lastPageRead, pages.length - 1)),
    progressEpoch: details.progressEpoch, progressBaseline: details.progressBaseline, progressLibraryId: details.progressLibraryId,
  };
}

export async function loadReaderChapter(backend: ProgressBackend, id: number, signal?: AbortSignal) {
  const details = await loadReaderChapterDetails(backend, id, signal);
  const pages = await loadReaderChapterPages(backend, id, details, signal);
  if (!pages.length) throw new Error("Suwayomi did not return pages for the next chapter.");
  return readerChapter(details, pages);
}
