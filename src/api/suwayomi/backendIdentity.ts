import { validateServerBaseUrl } from "../../config/server";
import { rememberedLibrary } from "./librarySession";
import type { CachedChapter } from "./offlineCache";

export interface ProgressBackend {
  key: string;
  serverBaseUrl: string;
  isDemo: boolean;
  libraryId?: string;
}

/** Capture the endpoint when an operation is created; never resolve it again from a profile ID. */
export function progressBackend(serverBaseUrl: string, isDemo = false): ProgressBackend {
  const validation = validateServerBaseUrl(serverBaseUrl);
  if (!validation.valid) throw new Error(validation.message);
  const server = validation.normalizedUrl.replace(/\/+$/, "");
  return { key: JSON.stringify([isDemo ? "demo" : "live", server]), serverBaseUrl: server, isDemo, libraryId: isDemo ? undefined : rememberedLibrary(server)?.marker };
}

/** Library and Downloads share this inventory. Insights shares only the invalidation prefix. */
export function libraryInventoryKey(server: string, demo: boolean, libraryId?: string, profileId?: string | null) {
  return ["library", server, demo, "inventory", libraryId, profileId] as const;
}

export interface ChapterProgressIdentity {
  chapterId: number;
  chapterName: string;
  chapterNumber: number;
  mangaId: number;
  mangaTitle: string;
  sourceOrder?: number;
  pageCount: number;
  localPath?: string;
}

export function cachedIdentity(chapter: CachedChapter): ChapterProgressIdentity {
  return { chapterId: chapter.id, chapterName: chapter.name, chapterNumber: chapter.chapterNumber, mangaId: chapter.mangaId,
    mangaTitle: chapter.mangaTitle, sourceOrder: chapter.sourceOrder, pageCount: chapter.pageCount, localPath: chapter.localPath };
}

export function progressChapterIdentity(chapter: { id: number; name: string; chapterNumber: number; mangaId: number;
  sourceOrder: number; pageCount: number; url?: string; localPath?: string; manga?: { title: string; sourceId?: unknown } | null }): ChapterProgressIdentity {
  const path = chapter.localPath ?? (String(chapter.manga?.sourceId) === "0" ? chapter.url : undefined);
  const localPath = path && path.length <= 2048 ? path : undefined;
  return { chapterId: chapter.id, chapterName: chapter.name, chapterNumber: chapter.chapterNumber, mangaId: chapter.mangaId,
    mangaTitle: chapter.manga?.title ?? "Unknown Manga", sourceOrder: chapter.sourceOrder, pageCount: chapter.pageCount, localPath };
}

export function chapterIdentityMatches(expected: ChapterProgressIdentity, actual: ChapterProgressIdentity) {
  if (expected.chapterId !== actual.chapterId || expected.mangaId !== actual.mangaId || expected.mangaTitle !== actual.mangaTitle ||
      expected.sourceOrder !== undefined && expected.sourceOrder !== actual.sourceOrder) return false;
  const sameMetadata = expected.chapterName === actual.chapterName && expected.chapterNumber === actual.chapterNumber;
  if (!expected.localPath || !actual.localPath) return sameMetadata;
  if (expected.localPath !== actual.localPath) return false;
  // Existing page URLs use source order. A metadata rename may reuse the
  // original pages only when their position and available page counts agree.
  return sameMetadata || expected.sourceOrder !== undefined && actual.sourceOrder === expected.sourceOrder &&
    expected.pageCount > 0 && actual.pageCount === expected.pageCount;
}
