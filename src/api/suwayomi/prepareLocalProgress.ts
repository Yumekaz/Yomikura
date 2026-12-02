import { createGraphqlClient } from "../graphql/client";
import { progressChapterIdentity, type ProgressBackend } from "./backendIdentity";
import { assertLibrarySession } from "./librarySession";
import { bindLegacyLocalProgress, getProgressHeads } from "./progressStorage";
import { isCurrentProgressBackend } from "./progressSync";

export async function prepareLocalProgress(backend: ProgressBackend) {
  const stillSelected = () => isCurrentProgressBackend(backend);
  const assertSelected = () => {
    if (!stillSelected()) throw new Error("The selected library changed. Open that library before preparing its progress.");
  };
  if (backend.isDemo || !backend.libraryId) throw new Error("Reconnect to the library before preparing its progress.");
  assertSelected();
  await assertLibrarySession(backend.serverBaseUrl, backend.libraryId);
  const heads = await getProgressHeads(backend);
  let prepared = 0;
  let needsReview = 0;

  for (const head of heads) {
    if (head.sequence <= head.acknowledgedSequence || head.chapter.localPath) continue;
    assertSelected();
    const sdk = createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, {
      libraryId: backend.libraryId, signal: AbortSignal.timeout(15_000),
    }, "live");
    const result = await sdk.GetChapter({ id: head.chapter.chapterId }).catch(() => undefined);
    const chapter = result?.chapter;
    if (chapter?.manga.sourceId != null && String(chapter.manga.sourceId) !== "0") continue;
    if (!chapter) { needsReview++; continue; }

    await assertLibrarySession(backend.serverBaseUrl, backend.libraryId);
    assertSelected();
    if (await bindLegacyLocalProgress(backend, head, progressChapterIdentity(chapter), stillSelected)) prepared++;
    else needsReview++;
  }
  assertSelected();
  return { prepared, needsReview };
}
