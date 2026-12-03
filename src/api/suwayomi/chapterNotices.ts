import { createGraphqlClient } from "../graphql/client";
import { ChapterOrderBy, MangaJobStatus, SortOrder } from "../graphql/generated/graphql";
import { parseChapterTimestamp } from "../../features/manga/chapterDate";
import { useSettingsStore } from "../../stores/useSettingsStore";
import type { ProgressBackend } from "./backendIdentity";
import { assertLibrarySession } from "./librarySession";
import { isSelectedLibrary, libraryCheckStartedAt } from "./libraryUpdateState";

export const CHAPTER_NOTICE_CHANGED = "yomikura-chapter-notice-changed";
export const chapterNoticeKey = (backend: ProgressBackend) => `yomikura-chapter-notice-v1:${JSON.stringify([backend.key, backend.libraryId])}`;
type Notice = { checked: number; pending?: number };

export function chapterNotice(raw: string | null): Notice {
  try {
    const saved = JSON.parse(raw ?? "null") as Notice | null;
    const checked = libraryCheckStartedAt(saved?.checked) ?? 0;
    const pending = libraryCheckStartedAt(saved?.pending);
    return { checked, pending: pending && pending <= checked ? pending : undefined };
  } catch { return { checked: 0 }; }
}

export async function changeChapterNotice(key: string, update: (notice: Notice) => Notice) {
  const change = () => {
    const previous = chapterNotice(localStorage.getItem(key));
    const next = update(previous);
    if (next === previous) return;
    localStorage.setItem(key, JSON.stringify(next));
    window.dispatchEvent(new Event(CHAPTER_NOTICE_CHANGED));
  };
  await (navigator.locks ? navigator.locks.request(key, change) : change());
}

export async function checkChapterNotice(backend: ProgressBackend, start: number, signal: AbortSignal) {
  const sdk = createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId }, "live");
  const querySignal = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
  const { libraryUpdateStatus } = await sdk.GetLibraryUpdateResults(undefined, undefined, querySignal);
  if (libraryUpdateStatus.jobsInfo.isRunning) throw new Error("The library is still checking for chapters.");
  const ids = [...new Set(libraryUpdateStatus.mangaUpdates.filter((job) => job.status === MangaJobStatus.Complete).map((job) => job.manga.id))];
  // The check starts in milliseconds, but this API stores chapter discovery in seconds.
  const since = Math.floor(start / 1000);
  let found = false;
  for (let offset = 0; offset < ids.length && !found; offset += 100) {
    let after: unknown;
    const seen = new Set<unknown>();
    do {
      const { chapters } = await sdk.GetUpdates({
        filter: { inLibrary: { equalTo: true }, isRead: { equalTo: false }, mangaId: { in: ids.slice(offset, offset + 100) },
          fetchedAt: { greaterThanOrEqualTo: String(since) } },
        order: [{ by: ChapterOrderBy.FetchedAt, byType: SortOrder.Desc }, { by: ChapterOrderBy.Id, byType: SortOrder.Desc }],
        first: 100, after,
      }, undefined, querySignal);
      found = chapters.nodes.some((chapter) => {
        const discovered = parseChapterTimestamp(String(chapter.fetchedAt ?? ""));
        const added = parseChapterTimestamp(String(chapter.manga.inLibraryAt ?? ""));
        return !chapter.isRead && discovered !== null && added !== null && discovered >= since * 1000 && discovered > added;
      });
      if (found || !chapters.pageInfo.hasNextPage) break;
      after = chapters.pageInfo.endCursor;
      if (typeof after !== "string" || !after || seen.has(after)) throw new Error("New chapters could not be checked completely.");
      seen.add(after);
    } while (!found);
  }
  const status = await sdk.GetLibraryUpdateStatus(undefined, undefined, querySignal);
  const jobs = status.libraryUpdateStatus.jobsInfo;
  if (jobs.isRunning || !jobs.totalJobs || jobs.finishedJobs !== jobs.totalJobs || libraryCheckStartedAt(status.lastUpdateTimestamp.timestamp) !== start) {
    throw new Error("Library check results changed. Yomikura will use the newer check.");
  }
  await assertLibrarySession(backend.serverBaseUrl, backend.libraryId);
  querySignal.throwIfAborted();
  await changeChapterNotice(chapterNoticeKey(backend), (previous) => {
    if (querySignal.aborted || !isSelectedLibrary(backend) || !useSettingsStore.getState().experience.chapterNotices.enabled || previous.checked >= start) return previous;
    return { checked: start, pending: found ? start : previous.pending };
  });
  return found;
}
