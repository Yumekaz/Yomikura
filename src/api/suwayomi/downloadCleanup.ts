import { createGraphqlClient } from "../graphql/client";
import { fetchReadingChapters } from "../library/fetchReadingChapters";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { DEFAULT_DOWNLOAD_EXPERIENCE, type DownloadExperience } from "../../stores/downloadExperience";
import { cachedIdentity, chapterIdentityMatches, progressBackend, type ChapterProgressIdentity, type ProgressBackend } from "./backendIdentity";
import { acquireProgressLease, getProgressHead, releaseProgressLease } from "./progressStorage";
import { deleteCachedChapter, getCachedChapter } from "./offlineCache";
import { CLEANUP_CHANGED, cleanupJobKey, getCleanupJobs, isCurrentCleanupJob, removeCleanupJob, saveCleanupJob, type CleanupJob } from "./cleanupStorage";
import { rememberedLibrary, assertLibrarySession } from "./librarySession";
export { CLEANUP_CHANGED } from "./cleanupStorage";
const inFlight = new Map<string, { promise: Promise<void>; rerun: boolean }>();
const changed = () => { if (typeof window !== "undefined") window.dispatchEvent(new Event(CLEANUP_CHANGED)); };
const preferences = () => useSettingsStore.getState().experience?.downloads ?? DEFAULT_DOWNLOAD_EXPERIENCE;
const enabled = (job: CleanupJob) => job.kind === "automatic" ? useSettingsStore.getState().autoDeleteReadChapters : preferences().removeAfterMarkedRead;
const selected = (backend: ProgressBackend) => {
  try {
    const value = useSettingsStore.getState(), current = progressBackend(value.serverBaseUrl, value.mockMode);
    return current.key === backend.key && current.libraryId === backend.libraryId;
  } catch { return false; }
};
export function cleanupProtection(preferences: DownloadExperience, backend: ProgressBackend, context: { isRead: boolean; isBookmarked?: boolean; categoryIds?: number[] }, localBookmark = false): string | undefined {
  if (!context.isRead) return "unread";
  if (preferences.keepBookmarked && (context.isBookmarked !== false || localBookmark)) return "bookmark";
  const excluded = preferences.excludedCategories[backend.key] ?? [];
  if (excluded.length && (!context.categoryIds || excluded.some((id) => context.categoryIds!.includes(id) || id === 0 && context.categoryIds!.length === 0))) return "collection";
}
export async function queueDownloadCleanup(backend: ProgressBackend, chapter: ChapterProgressIdentity, epoch: number, sequence: number, kind: CleanupJob["kind"], requested?: CleanupJob["target"]) {
  const settings = useSettingsStore.getState();
  if (kind === "automatic" ? !settings.autoDeleteReadChapters : !preferences().removeAfterMarkedRead) return;
  const policy = preferences().cleanupTarget ?? "both";
  if (requested && requested!=="both" && policy!=="both" && requested!==policy) return;
  await saveCleanupJob({ target: policy==="both" ? requested??"both" : policy, key: cleanupJobKey(backend, chapter.chapterId), backend, chapter, epoch, sequence, completedAt: Date.now(), kind }); changed();
}
async function currentHead(job: CleanupJob) {
  const head = await getProgressHead(job.backend, job.chapter.chapterId);
  return head && head.epoch === job.epoch && head.patch.isRead && head.acknowledgedSequence >= job.sequence && chapterIdentityMatches(job.chapter, head.chapter) ? head : undefined;
}
async function drain(backend: ProgressBackend, browserLock = false) {
  const lease = { ...backend, key: `${backend.key}:download-cleanup` }, owner = crypto.randomUUID();
  const acquire = () => acquireProgressLease(lease, owner, browserLock ? "recover-browser" : false);
  if (!selected(backend) || !await acquire()) return false;
  const sdk = createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live");
  const lists = new Map<number, Awaited<ReturnType<typeof fetchReadingChapters>>>();
  const readContext = async (id: number) => (await sdk.GetCleanupChapterContext({ id }, undefined, AbortSignal.timeout(15_000))).chapter;
  const readCopy = (id: number) => getCachedChapter(backend.serverBaseUrl, id, backend.isDemo, backend.libraryId ?? "");
  let retryConfirmation = false;
  function protectedChapter(job: CleanupJob, policy: DownloadExperience, context: Awaited<ReturnType<typeof readContext>>, head: NonNullable<Awaited<ReturnType<typeof currentHead>>>, copy: Awaited<ReturnType<typeof readCopy>>) {
    const identity = { chapterId: context.id, chapterName: context.name, chapterNumber: context.chapterNumber, sourceOrder: context.sourceOrder, pageCount: context.pageCount, mangaId: context.mangaId, mangaTitle: context.manga?.title ?? "" };
    return !chapterIdentityMatches(job.chapter, identity)
      || copy && !chapterIdentityMatches(job.chapter, cachedIdentity(copy))
      || cleanupProtection(policy, backend, {
        isRead: backend.isDemo ? head.patch.isRead : context.isRead,
        isBookmarked: context.isBookmarked,
        categoryIds: context.manga?.categories?.nodes.map(({ id }) => id),
      }, copy?.isBookmarked || head.patch.isBookmarked);
  }
  try {
    for (const job of await getCleanupJobs(backend)) {
      if (!selected(backend)) return false;
      if (!backend.isDemo && (!job.backend.libraryId || job.backend.libraryId !== rememberedLibrary(backend.serverBaseUrl)?.marker)) continue;
      const policy = preferences();
      if (!enabled(job)) { await removeCleanupJob(job); continue; }
      if (!await currentHead(job)) { await removeCleanupJob(job); continue; }
      if (Date.now() < job.completedAt + policy.cleanupDelayHours * 3600000) continue;
      try {
        if (!backend.isDemo) await assertLibrarySession(backend.serverBaseUrl, job.backend.libraryId);
        let context = await readContext(job.chapter.chapterId);
        const [cached, head] = await Promise.all([readCopy(context.id), currentHead(job)]);
        if (!head || protectedChapter(job, policy, context, head, cached)) { await removeCleanupJob(job); continue; }
        if (policy.keepRecentChapters > 0 && job.kind === "automatic") {
          let chapters = lists.get(context.mangaId); if (!chapters) { chapters = await fetchReadingChapters(sdk, context.mangaId, AbortSignal.timeout(15_000)); lists.set(context.mangaId, chapters); }
          const later = new Set(chapters.filter((chapter) => chapter.isRead && (chapter.chapterNumber >= 0 && context.chapterNumber >= 0 ? chapter.chapterNumber > context.chapterNumber : chapter.sourceOrder > context.sourceOrder)).map((chapter) => chapter.chapterNumber >= 0 ? `number:${chapter.chapterNumber}` : `id:${chapter.id}`));
          if (later.size < policy.keepRecentChapters) continue;
          // Reading the full list can take several requests. Check for a
          // bookmark or collection change made while those requests ran.
          context = await readContext(job.chapter.chapterId);
        }
        const [lastHead, lastCopy] = await Promise.all([currentHead(job), readCopy(context.id)]);
        if (!selected(backend) || !lastHead || !await isCurrentCleanupJob(job) || !await acquire()) continue;
        if (!enabled(job)) { await removeCleanupJob(job); continue; }
        if (preferences() !== policy) continue;
        if (protectedChapter(job, policy, context, lastHead, lastCopy)) { await removeCleanupJob(job); continue; }
        // Changing policy can narrow but never broaden an already queued removal.
        const server=job.target!=="device" && policy.cleanupTarget!=="device";
        const device=job.target!=="server" && policy.cleanupTarget!=="server";
        if (server && context.isDownloaded && !job.chapter.localPath && String(context.manga?.sourceId)!=="0") {
          const result = await sdk.DeleteDownloadedChapter({ input: { id: context.id } }, undefined, AbortSignal.timeout(15_000));
          if (result.deleteDownloadedChapter?.chapters.id !== context.id) continue;
          if (!backend.isDemo) await assertLibrarySession(backend.serverBaseUrl, backend.libraryId);
          context = await readContext(job.chapter.chapterId);
          // Suwayomi can remove the files while leaving their download flag set.
          // Retain the device copy until a guarded retry confirms the removal.
          if (context.isDownloaded) { retryConfirmation = true; continue; }
        }
        // A server-side change made during removal can still protect the device copy.
        if (device && lastCopy) {
          if (!backend.isDemo) await assertLibrarySession(backend.serverBaseUrl, backend.libraryId);
          const [after, copy] = await Promise.all([currentHead(job), readCopy(context.id)]);
          if (copy && copy.cachedAt===lastCopy.cachedAt && copy.cachedAt<=job.completedAt && copy.isRead!==false && !copy.pinned && after && await isCurrentCleanupJob(job) && selected(backend) && enabled(job) && preferences() === policy &&
            !protectedChapter(job, policy, context, after, copy)) {
            await deleteCachedChapter(backend.serverBaseUrl, context.id, backend.isDemo, backend.libraryId ?? "", {
              expected:lastCopy, automatic:true, check:()=>{
                if (!selected(backend) || !enabled(job) || preferences() !== policy) throw Error("Cleanup policy changed.");
              },
            });
          }
        }
        await removeCleanupJob(job); changed();
      } catch { /* Retain files and the durable job until metadata/storage can be checked again. */ }
    }
  } finally { await releaseProgressLease(lease, owner); }
  return retryConfirmation;
}
export function runDownloadCleanup(backend: ProgressBackend): Promise<void> {
  const scope = JSON.stringify([backend.key, backend.libraryId]);
  const current = inFlight.get(scope);
  if (current) { current.rerun = true; return current.promise; }
  const job = { promise: Promise.resolve(), rerun: false };
  job.promise = (async () => {
    let retryAvailable = true;
    do {
      job.rerun = false;
      const retry = globalThis.navigator?.locks
        ? await navigator.locks.request(`yomikura-cleanup:${backend.key}`, () => drain(backend, true))
        : await drain(backend);
      if (retry && retryAvailable) { retryAvailable = false; job.rerun = true; }
    } while (job.rerun && selected(backend));
  })().finally(() => { if (inFlight.get(scope) === job) inFlight.delete(scope); });
  inFlight.set(scope, job);
  return job.promise;
}
