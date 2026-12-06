import type { QueryClient } from "@tanstack/react-query";
import { patchCachedChapterProgress } from "./offlineCache";

/** Chapter mutations affect the stored details, library, reader and history views. */
export async function invalidateChapterState(client: QueryClient) {
  await Promise.all(["chapter", "manga", "library", "library-bookmarks", "library-insights", "updates", "history"].map((key) =>
    client.invalidateQueries({ queryKey: [key] }),
  ));
}

/** Explicit read/unread actions must also apply to a device's saved copy. */
export async function applyCachedChapterReadPatch(
  serverBaseUrl: string,
  chapterId: number,
  patch: { isRead?: boolean; lastPageRead?: number },
) {
  if (patch.isRead === undefined && patch.lastPageRead === undefined) return;
  await patchCachedChapterProgress(serverBaseUrl, chapterId, {
    ...(patch.isRead !== undefined ? { isRead: patch.isRead } : {}),
    ...(patch.lastPageRead !== undefined ? { lastPageRead: patch.lastPageRead } : {}),
  });
}
