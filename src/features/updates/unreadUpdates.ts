import type { UpdateScope } from "./updateScope";
import { createGraphqlClient, type SuwayomiSdk } from "../../api/graphql/client";
import { ChapterOrderBy, SortOrder } from "../../api/graphql/generated/graphql";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";
import { isLibraryDiscovery, nextUpdatePage, updateTimestamp, type UpdateCursor } from "./updateFeed";

export const RECENT_UPDATE_DAYS = 30;
export const UNREAD_BADGE_LIMIT = 100;
export const recentUpdateCutoff = (now = Date.now()) => now - RECENT_UPDATE_DAYS * 86_400_000;
export const recentlyDiscovered = (chapter: { fetchedAt?: unknown; manga: { inLibraryAt?: unknown } }, since: number) =>
  (updateTimestamp(chapter, "discovered") ?? 0) >= since && isLibraryDiscovery(chapter);

export async function countUnreadUpdates(sdk: Pick<SuwayomiSdk, "GetUpdates">, since: number, signal: AbortSignal, scope?: UpdateScope) {
  const found = new Set<number>();
  let cursor: UpdateCursor | undefined = { after: undefined, seen: [] };
  while (cursor && found.size < UNREAD_BADGE_LIMIT) {
    const { chapters } = await sdk.GetUpdates({
      filter: { inLibrary: { equalTo: true }, isRead: { equalTo: false }, fetchedAt: { greaterThanOrEqualTo: String(Math.floor(since / 1000)) } },
      order: [{ by: ChapterOrderBy.FetchedAt, byType: SortOrder.Desc }, { by: ChapterOrderBy.Id, byType: SortOrder.Desc }],
      first: 100, after: cursor.after,
    }, undefined, signal);
    for (const chapter of chapters.nodes) if ((!scope || scope.allows(chapter)) && !chapter.isRead && recentlyDiscovered(chapter, since)) found.add(chapter.id);
    cursor = nextUpdatePage(chapters.pageInfo, cursor);
  }
  return Math.min(found.size, UNREAD_BADGE_LIMIT);
}

export async function readUnreadUpdates(backend: ProgressBackend, signal: AbortSignal, scope: UpdateScope) {
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
  await assertLibrarySession(backend.serverBaseUrl, backend.libraryId);
  bounded.throwIfAborted();
  const sdk = createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId }, "live");
  await scope.verify(sdk,bounded);
  const count = await countUnreadUpdates(sdk, recentUpdateCutoff(), bounded, scope);
  await assertLibrarySession(backend.serverBaseUrl, backend.libraryId);
  if (bounded.aborted || !scope.current() || !isSelectedLibrary(backend)) throw new Error("The selected library changed.");
  return count;
}
