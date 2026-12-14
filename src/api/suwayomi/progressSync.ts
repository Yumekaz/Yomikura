import {trackerPolicy} from "./trackingPolicy";
import { createGraphqlClient } from "../graphql/client";
import type { UpdateChapterProgressMutation } from "../graphql/generated/graphql";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { cachedIdentity, chapterIdentityMatches, progressBackend, progressChapterIdentity, type ChapterProgressIdentity, type ProgressBackend } from "./backendIdentity";
import { getCachedChapter, getReadingHistory, hideReadingHistoryItem, patchCachedChapterProgress, recordReadingActivity } from "./offlineCache";
import { acknowledgeProgress, acquireProgressLease, enqueueProgress, getProgressHead, getProgressHeads, getProgressOperations, markProgressOperation, observeChapterProgress, progressChanged, releaseProgressLease, type ProgressHead, type ProgressIntent, type ProgressOperation, type ProgressPatch } from "./progressStorage";
import { queueDownloadCleanup, runDownloadCleanup } from "./downloadCleanup";
import { duplicateOriginValid, queueDuplicateReads } from "./duplicateRead";
import { assertLibrarySession, rememberedLibrary } from "./librarySession";

const PROGRESS_CONFLICT = "Reading progress changed on the server. Compare the two positions before syncing.";

type RemoteChapter = { id: number; name: string; chapterNumber: number; mangaId: number; sourceOrder: number; pageCount: number; isRead: boolean; lastPageRead: number; lastReadAt?: unknown;
  url?: string; localPath?: string; manga?: { title: string; sourceId?: unknown } | null };

function serverReadTimestamp(value: unknown): number | undefined {
  if (typeof value !== "number" && (typeof value !== "string" || !/^\d+$/.test(value))) return undefined;
  const timestamp = Number(value);
  return Number.isSafeInteger(timestamp) && timestamp >= 0 ? timestamp : undefined;
}

// Prevent an older outbox item from resolving a KOReader choice behind the prompt.
const reviews = new Map<string, number>();
const reviewKey = (backend: ProgressBackend, id: number) => JSON.stringify([backend.key, backend.libraryId, id]);
export function holdChapterSync(backend: ProgressBackend, id: number) {
  const key = reviewKey(backend, id);
  reviews.set(key, (reviews.get(key) ?? 0) + 1);
  // Other windows share this outbox. Shared review locks can coexist, and
  // the browser releases them if a tab disappears without running cleanup.
  let unlock: (() => void) | undefined;
  if (navigator.locks) {
    const held = new Promise<void>(resolve => { unlock = resolve; });
    void navigator.locks.request("yomikura-review:" + key, { mode: "shared" }, () => held)
      .catch(() => undefined);
  }
  return () => {
    unlock?.();
    const remaining = (reviews.get(key) ?? 1) - 1;
    if (remaining) reviews.set(key, remaining);
    else reviews.delete(key);
  };
}

const inFlight = new Map<string, { promise: Promise<void>; rerun: boolean; libraryId?: string }>();

export function isCurrentProgressBackend(backend: ProgressBackend) {
  try {
    const settings = useSettingsStore.getState();
    const current = progressBackend(settings.serverBaseUrl, settings.mockMode);
    return current.key === backend.key && current.libraryId === backend.libraryId;
  } catch { return false; }
}

export { cachedIdentity, progressChapterIdentity } from "./backendIdentity";

function client(backend: ProgressBackend) {
  return createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { signal: AbortSignal.timeout(15_000), libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live");
}

async function mirrorProgress(head: ProgressHead) {
  const { backend, chapter, patch } = head;
  const fields = head.dirtyFields ?? ["isRead", "lastPageRead"];
  await patchCachedChapterProgress(backend.serverBaseUrl, chapter.chapterId, {
    ...(fields.includes("lastPageRead") ? { lastPageRead: patch.lastPageRead } : {}), ...(fields.includes("isRead") ? { isRead: patch.isRead } : {}),
    ...(fields.includes("isBookmarked") ? { isBookmarked: patch.isBookmarked } : {}),
  }, backend.isDemo, head.libraryId ?? "", (cached) => chapterIdentityMatches(chapter, cachedIdentity(cached)));
  // Cached chapters have mode-specific keys; legacy history still shares URL/ID keys.
  if (backend.isDemo || !fields.includes("isRead") && !fields.includes("lastPageRead")) return;
  const existing = (await getReadingHistory(backend.serverBaseUrl, head.libraryId ?? "")).find((item) => item.chapterId === chapter.chapterId && !!item.isDemo === backend.isDemo);
  if (!head.hasActivity && !existing) return;
  const event = { libraryId: head.libraryId ?? undefined, chapterId: chapter.chapterId, chapterName: chapter.chapterName, chapterNumber: chapter.chapterNumber, mangaId: chapter.mangaId, mangaTitle: chapter.mangaTitle, lastPageRead: patch.lastPageRead, pageCount: chapter.pageCount, isRead: patch.isRead, isDemo: backend.isDemo, readAt: head.activityAt ?? existing?.readAt, isHidden: head.hideHistory };
  if (head.hideHistory) await hideReadingHistoryItem(event, backend.serverBaseUrl);
  else await recordReadingActivity(backend.serverBaseUrl, event);
}

/** The outbox/head transaction is authoritative; legacy caches are derived views. */
export async function saveProgressIntent(backend: ProgressBackend, intent: ProgressIntent) {
  if (intent.kind === "reading" && useSettingsStore.getState().experience?.incognito) return { accepted: false as const, reason: "incognito" };
  if (!intent.reviewedLibrary && backend.libraryId !== rememberedLibrary(backend.serverBaseUrl)?.marker && !backend.isDemo) return { accepted: false as const, reason: "identity" };
  const downloads = useSettingsStore.getState().experience?.downloads;
  const cleanupTarget = intent.recoveryKey || intent.kind==="explicit" && intent.patch.isRead && !downloads?.removeAfterMarkedRead
    ? "none" : downloads?.cleanupTarget ?? "both";
  const result = await enqueueProgress(backend, {...intent,cleanupTarget,
    ...(intent.kind==="reading" ? {trackingOrigin:"reader" as const,trackingProfile:useSettingsStore.getState().activeProfileId}: {})});
  if (result.accepted) {
    await mirrorProgress(result.head).catch((error) => console.warn("Progress is retained; its cached view could not be refreshed.", error));
    progressChanged(backend, "queued");
  }
  return result;
}

type ObservedPosition = Pick<RemoteChapter, "isRead" | "lastPageRead" | "lastReadAt">;

export async function projectChapterProgress<T extends RemoteChapter>(backend: ProgressBackend, chapter: T, options: {
  offline?: boolean; observedVersion?: string; beforePageLoad?: ObservedPosition;
} = {}) {
  const baseline = (position: ObservedPosition) => ({
    isRead: position.isRead, lastPageRead: position.lastPageRead, lastReadAt: serverReadTimestamp(position.lastReadAt),
  });
  const observation = options.offline || backend.isDemo ? { head: await getProgressHead(backend, chapter.id).catch(() => undefined), stale: false }
    : await observeChapterProgress(backend, progressChapterIdentity(chapter), baseline(chapter), options.observedVersion,
      options.beforePageLoad && baseline(options.beforePageLoad)).catch(() => ({ head: undefined, stale: false }));
  const head = observation.head;
  const libraryId = backend.isDemo ? undefined : backend.libraryId ?? null;
  const matches = head && (head.libraryId ?? null) === (libraryId ?? null) && chapterIdentityMatches(head.chapter, progressChapterIdentity(chapter));
  if (observation.stale && head && !matches) throw new Error("The chapter changed while loading. Retry the reader.");
  const pending = head && (backend.isDemo || options.offline || observation.stale || head.sequence > head.acknowledgedSequence) && matches;
  return { ...chapter, ...(pending ? { isRead: backend.isDemo || options.offline || head.dirtyFields?.includes("isRead") || observation.stale ? head.patch.isRead : chapter.isRead, lastPageRead: backend.isDemo || options.offline || head.dirtyFields?.includes("lastPageRead") || observation.stale && head.sequence <= head.acknowledgedSequence ? head.patch.lastPageRead : chapter.lastPageRead,
    ...(head.patch.isBookmarked !== undefined ? { isBookmarked: head.patch.isBookmarked } : {}) } : {}), progressEpoch: (head?.epoch ?? 0) + (head && (head.libraryId ?? null) !== (libraryId ?? null) && head.sequence <= head.acknowledgedSequence ? 1 : 0),
    progressBaseline: pending ? head.lastAcknowledged ?? head.baseline : { isRead: chapter.isRead, lastPageRead: chapter.lastPageRead }, progressLibraryId: libraryId,
  };
}

function sameState(a: { isRead: boolean; lastPageRead: number } | undefined, b: { isRead: boolean; lastPageRead: number } | undefined) {
  return !!a && !!b && a.isRead === b.isRead && a.lastPageRead === b.lastPageRead;
}

async function sendOperation(backend: ProgressBackend, operation: ProgressOperation, owner: string) {
  if (!await markProgressOperation(operation, owner, "sending")) return;
  const selectedLibrary = rememberedLibrary(backend.serverBaseUrl);
  if (!operation.libraryId || selectedLibrary && operation.libraryId !== selectedLibrary.marker) {
    await markProgressOperation(operation, owner, "blocked", "This update belongs to an earlier or unverified library. It is kept on this device for review.");
    progressChanged(backend, "error"); return;
  }
  await assertLibrarySession(backend.serverBaseUrl, operation.libraryId ?? undefined);
  const sdk = client(backend);
  const remote = (await sdk.GetChapter({ id: operation.chapter.chapterId })).chapter;
  if (!chapterIdentityMatches(operation.chapter, progressChapterIdentity(remote))) {
    await markProgressOperation(operation, owner, "blocked", "This chapter no longer matches its saved copy. Open the chapter and review its progress before trying again.");
    progressChanged(backend, "error");
    return;
  }
  if (!isCurrentProgressBackend(backend)) {
    await markProgressOperation(operation, owner, "pending");
    return;
  }
  const head = await getProgressHead(backend, operation.chapter.chapterId);
  const state = { isRead: remote.isRead, lastPageRead: remote.lastPageRead };
  const reviewed = operation.recoveryBaseline;
  if (reviewed && (!sameState(state, reviewed) || !!remote.isBookmarked !== reviewed.isBookmarked || String(remote.lastReadAt ?? "") !== reviewed.lastReadAt)) {
    await markProgressOperation(operation, owner, "blocked", PROGRESS_CONFLICT);
    progressChanged(backend, "error");
    return;
  }
  const cancelledDuplicate = !await duplicateOriginValid(operation);
  const requestedFields = (operation.fields ?? ["isRead", "lastPageRead"]).filter((field) => !cancelledDuplicate || field === "isBookmarked");
  if (cancelledDuplicate && !requestedFields.length) {
    await acknowledgeProgress(operation, owner, { ...operation.patch, ...state });
    progressChanged(backend);
    return;
  }
  // A bookmark can share an outbox record with an automatic position update.
  const automatic = !cancelledDuplicate && (operation.kind === "reading" || !!operation.duplicateOf || operation.coalescedReading === true);
  const baseline = head?.lastAcknowledged ?? head?.baseline ?? operation.baseline;
  if (automatic && !sameState(state, operation.patch) && !sameState(state, baseline)) {
    await markProgressOperation(operation, owner, "blocked", PROGRESS_CONFLICT);
    progressChanged(backend, "error");
    return;
  }
  const patch = Object.fromEntries(requestedFields.map((field) => [field, operation.patch[field]])) as Partial<ProgressPatch>;
  if (automatic) patch.isRead = operation.patch.isRead || remote.isRead;
  let acknowledged: NonNullable<UpdateChapterProgressMutation["updateChapter"]>["chapter"] | undefined = remote;
  // Visiting a chapter can record activity even if its page did not change.
  const acceptCurrent = operation.reviewedLibrary && Object.entries(patch).every(([field, value]) => remote[field as keyof ProgressPatch] === value);
  if (!acceptCurrent) {
    const readAtBefore = serverReadTimestamp(remote.lastReadAt);
    const guard = (automatic || reviewed) && readAtBefore !== undefined ? await import("./progressGuard") : undefined;
    const expectedProgress = guard && await guard.supportsConditionalProgress(backend)
      ? { ...state, isBookmarked: !!remote.isBookmarked, lastReadAt: String(readAtBefore) } : undefined;
    if (!isCurrentProgressBackend(backend) || reviews.has(reviewKey(backend, operation.chapter.chapterId))) {
      await markProgressOperation(operation, owner, "pending");
      return;
    }
    const input = { id: operation.chapter.chapterId, patch, ...(expectedProgress && { expectedProgress }) };
    try {
      const publish = () => sdk.UpdateChapterProgress({ input });
      const key = reviewKey(backend, operation.chapter.chapterId);
      const response = navigator.locks
        ? await navigator.locks.request("yomikura-review:" + key, { ifAvailable: true }, lock =>
          lock && !reviews.has(key) && isCurrentProgressBackend(backend) ? publish() : undefined)
        : await publish();
      if (!response) {
        await markProgressOperation(operation, owner, "pending");
        return "reviewing";
      }
      acknowledged = response.updateChapter?.chapter;
    } catch (error) {
      if (!expectedProgress || !guard?.rejectedConditionalInput(backend, error)) throw error;
      // A runtime downgrade rejected the input before writing. Read fresh state before retrying.
      await markProgressOperation(operation, owner, "pending");
      return;
    }
    if (expectedProgress && !acknowledged) {
      await markProgressOperation(operation, owner, "blocked", PROGRESS_CONFLICT);
      progressChanged(backend, "error");
      return;
    }
  }
  if (!acknowledged || acknowledged.id !== operation.chapter.chapterId || (patch.lastPageRead !== undefined && acknowledged.lastPageRead !== patch.lastPageRead) || (patch.isRead !== undefined && acknowledged.isRead !== patch.isRead) || (patch.isBookmarked !== undefined && acknowledged.isBookmarked !== patch.isBookmarked)) {
    throw new Error("Suwayomi did not confirm the saved progress.");
  }
  if (!operation.recoveryKey && !operation.reviewedLibrary && acknowledged.isRead && (!remote.isRead || !operation.baseline.isRead)) await queueDuplicateReads(backend, operation, client(backend));
  const readAt = serverReadTimestamp(acknowledged.lastReadAt);
  const sameAcknowledgedPage = head?.lastAcknowledged?.lastPageRead === acknowledged.lastPageRead && head?.lastAcknowledged?.lastReadAt === readAt;
  const confirmedReadAt = patch.lastPageRead !== undefined || sameAcknowledgedPage ? readAt || undefined : undefined;
  if (!await acknowledgeProgress(operation, owner, { ...operation.patch, isRead: acknowledged.isRead, lastPageRead: acknowledged.lastPageRead }, confirmedReadAt)) return;
  if (isCurrentProgressBackend(backend)) useSettingsStore.setState({ connectionStatus: "connected", errorMessage: "" });
  progressChanged(backend);
  const latest = await getProgressHead(backend, operation.chapter.chapterId);
  if (latest) await mirrorProgress(latest).catch(() => undefined);
  const manualCleanup = !automatic && !operation.reviewedLibrary && !operation.duplicateOf && operation.kind === "explicit" && (operation.fields ?? ["isRead", "lastPageRead"]).includes("isRead") && operation.patch.isRead && useSettingsStore.getState().experience?.downloads?.removeAfterMarkedRead;
  if (!operation.recoveryKey && operation.cleanupTarget !== "none" && (operation.deleteAfterAck || manualCleanup) && latest?.epoch === operation.epoch && latest.patch.isRead && isCurrentProgressBackend(backend)) {
    try {
      await queueDownloadCleanup(backend, operation.chapter, operation.epoch, operation.sequence, operation.deleteAfterAck ? "automatic" : "manual", operation.cleanupTarget);
      void runDownloadCleanup(backend).catch(() => undefined);
    } catch { console.warn("Download cleanup could not be queued."); }
  }
}

async function drain(backend: ProgressBackend, exclusiveBrowserLock = false) {
  const owner = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
  if (!await acquireProgressLease(backend, owner, exclusiveBrowserLock)) return;
  const renew = window.setInterval(() => { void acquireProgressLease(backend, owner).catch(() => undefined); }, 10_000);
  try {
    const held = new Set<number>();
    while (isCurrentProgressBackend(backend)) {
      const operation = (await getProgressOperations(backend)).find((item) => item.status !== "blocked" && !held.has(item.chapter.chapterId) && !reviews.has(reviewKey(backend, item.chapter.chapterId)));
      if (!operation) break;
      if (backend.isDemo) {
        const valid = await duplicateOriginValid(operation);
        if (valid && !operation.demoMigration) await queueDuplicateReads(backend, operation, client(backend));
        await acknowledgeProgress(operation, owner, valid ? operation.patch : { ...operation.patch, ...operation.baseline });
        progressChanged(backend);
      } else {
        try {
          if (await sendOperation(backend, operation, owner) === "reviewing") held.add(operation.chapter.chapterId);
        }
        catch {
          await markProgressOperation(operation, owner, "pending", "Saved on this device. Waiting to synchronize with Suwayomi.");
          progressChanged(backend, "error");
          return;
        }
      }
      if (!await acquireProgressLease(backend, owner)) return;
    }
  } finally {
    window.clearInterval(renew);
    await releaseProgressLease(backend, owner);
  }
}

export function synchronizeProgress(backend: ProgressBackend): Promise<void> {
  const running = inFlight.get(backend.key);
  if (running && running.libraryId !== backend.libraryId) return running.promise.catch(() => undefined).then(() => isCurrentProgressBackend(backend) ? synchronizeProgress(backend) : undefined);
  if (running) { running.rerun = true; return running.promise; }
  const task = { promise: Promise.resolve(), rerun: false, libraryId: backend.libraryId };
  const job = (async () => {
    do {
      task.rerun = false;
      if (navigator.locks) await navigator.locks.request(`yomikura-progress:${backend.key}`, () => drain(backend, true));
      else await drain(backend);
    } while (task.rerun && isCurrentProgressBackend(backend));
  })();
  task.promise = job;
  inFlight.set(backend.key, task);
  void job.finally(() => { if (inFlight.get(backend.key) === task) inFlight.delete(backend.key); }).catch(() => undefined);
  return job;
}

export async function writeChapterProgress(backend: ProgressBackend, chapterId: number, patch: Partial<ProgressPatch>, options: { requireAcknowledgment?: boolean; hideHistory?: boolean; fallback?: ChapterProgressIdentity; migration?: { check:()=>void; url?:string; scanlator?:string|null }; recoveryBaseline?: ProgressIntent["recoveryBaseline"] } = {}) {
  const settings=useSettingsStore.getState();
  const profile = settings.activeProfileId;
  const manual = patch.isRead===true && !options.migration && !options.hideHistory && !backend.isDemo && !!backend.libraryId &&
    !settings.experience?.incognito && trackerPolicy(backend,settings).manualProgress;
  // Live transfers are explicitly reviewed. An uncertain result must not be
  // replayed by background reading sync or trigger reading-only side effects.
  if(options.migration && !backend.isDemo) {
    if(!options.fallback || !options.recoveryBaseline)throw Error("Review chapter identity first.");
    const {writeMigrationProgress}=await import("../../components/source/migrationProgress");
    return writeMigrationProgress(backend,options.fallback,options.recoveryBaseline,options.migration,patch);
  }
  let chapter: ChapterProgressIdentity;
  let baseline: ProgressIntent["baseline"];
  const cached = await getCachedChapter(backend.serverBaseUrl, chapterId, backend.isDemo, backend.libraryId ?? "");
  const candidateHead = await getProgressHead(backend, chapterId);
  const existingHead = candidateHead && (candidateHead.libraryId ?? undefined) === (backend.libraryId ?? rememberedLibrary(backend.serverBaseUrl)?.marker) ? candidateHead : undefined;
  const known = options.fallback ?? (cached ? cachedIdentity(cached) : existingHead?.chapter);
  if (known) {
    chapter = known;
    baseline = existingHead?.lastAcknowledged ?? existingHead?.baseline ?? { isRead: cached?.isRead ?? false, lastPageRead: cached?.lastPageRead ?? 0 };
  } else try {
    const remote = (await client(backend).GetChapter({ id: chapterId })).chapter;
    chapter = progressChapterIdentity(remote);
    baseline = { isRead: remote.isRead, lastPageRead: remote.lastPageRead };
  } catch {
    const cached = await getCachedChapter(backend.serverBaseUrl, chapterId, backend.isDemo, backend.libraryId ?? "");
    const head = await getProgressHead(backend, chapterId);
    const fallback = cached ? cachedIdentity(cached) : options.fallback ?? head?.chapter;
    if (!fallback) throw new Error("The chapter could not be identified. Open or save it before changing progress offline.");
    chapter = fallback;
    baseline = head?.lastAcknowledged ?? head?.baseline ?? { isRead: cached?.isRead ?? false, lastPageRead: cached?.lastPageRead ?? 0 };
  }
  if (profile !== useSettingsStore.getState().activeProfileId) throw new Error("Profile changed. Review progress again.");
  const saved = await saveProgressIntent(backend, { kind: "explicit", chapter, baseline, patch,
    ...(manual ? {trackCompletion:true,trackingOrigin:"manual" as const,trackingProfile:profile}:{}), ...(options.migration && {demoMigration:true}), hideHistory: options.hideHistory });
  if (!saved.accepted || !("head" in saved)) throw new Error("The chapter changed while saving. Review its current state and try again.");
  const { head } = saved;
  await synchronizeProgress(backend);
  const acknowledged = (await getProgressHead(backend, chapterId))!.acknowledgedSequence >= head.sequence;
  if (!acknowledged && options.requireAcknowledgment) throw new Error("The progress change is saved on this device but has not been confirmed by Suwayomi. The operation was paused before removing the original title.");
  return { acknowledged };
}

export async function getPendingHistory(backend: ProgressBackend) {
  return (await getProgressHeads(backend)).filter((head) => head.sequence > head.acknowledgedSequence);
}

export async function resolveProgressConflict(backend: ProgressBackend, chapterId: number, useSaved: boolean, expectedSequence?: number) {
  const settings = useSettingsStore.getState(), current = progressBackend(settings.serverBaseUrl, settings.mockMode);
  if (current.key !== backend.key) throw new Error("The selected library changed. Reopen this progress review for the intended library.");
  // This is the user's explicit review of earlier data against the current library.
  backend = current;
  if (!backend.isDemo) await assertLibrarySession(backend.serverBaseUrl, backend.libraryId);
  const head = await getProgressHead(backend, chapterId);
  if (!head || head.sequence <= head.acknowledgedSequence) return;
  if (expectedSequence !== undefined && head.sequence !== expectedSequence) throw new Error("Progress changed while you were reviewing it. Review the current change and try again.");
  const remote = (await client(backend).GetChapter({ id: chapterId })).chapter;
  if (useSaved && !chapterIdentityMatches(head.chapter, progressChapterIdentity(remote))) throw new Error("This saved change belongs to a different chapter. Keep the server's progress instead.");
  const baseline = { isRead: remote.isRead, lastPageRead: remote.lastPageRead };
  const recoveryBaseline = { ...baseline, isBookmarked: !!remote.isBookmarked, lastReadAt: String(remote.lastReadAt ?? "") };
  // Reviewing a position in a replacement library never transfers tracker consent.
  const prior = useSaved && backend.libraryId && head.libraryId === backend.libraryId
    ? (await getProgressOperations(backend)).find(op => op.sequence === head.sequence && op.libraryId === backend.libraryId)
    : undefined;
  if (settings.activeProfileId !== useSettingsStore.getState().activeProfileId || !isCurrentProgressBackend(backend))
    throw new Error("Profile or library changed. Review progress again.");
  const saved = await saveProgressIntent(backend, { kind: "explicit", reviewedLibrary: true, chapter: progressChapterIdentity(remote), baseline, expectedSequence: head.sequence,
    recoveryBaseline, patch: useSaved ? head.patch : { ...baseline, ...(head.dirtyFields?.includes("isBookmarked") && { isBookmarked: remote.isBookmarked }) }, hideHistory: useSaved && head.hideHistory,
    ...(prior?.trackingProfile && prior.trackingProfile === settings.activeProfileId && prior.trackingOrigin &&
      !prior.duplicateOf && (prior.kind === "reading" || prior.trackCompletion) && head.patch.isRead && !head.baseline.isRead &&
      prior.sequence > Math.max(head.trackingHoldThrough ?? 0, head.trackingCancelledThrough ?? 0) &&
      { trackCompletion: true, trackingProfile: prior.trackingProfile, trackingOrigin: prior.trackingOrigin }),
  });
  if (!saved.accepted) throw new Error("Progress changed while you were reviewing it. Review the current change and try again.");
  await synchronizeProgress(backend);
}

export async function readProgressHistory(backend: ProgressBackend) {
  const events = await getReadingHistory(backend.serverBaseUrl, backend.libraryId ?? "");
  const heads = await getProgressHeads(backend);
  for (const head of heads) {
    if (!backend.isDemo && rememberedLibrary(backend.serverBaseUrl) && head.libraryId !== rememberedLibrary(backend.serverBaseUrl)?.marker) continue;
    if (!(backend.isDemo && head.hasActivity) && head.dirtyFields?.length && !head.dirtyFields.some((field) => field === "isRead" || field === "lastPageRead")) continue;
    const index = events.findIndex((event) => !event.hideMangaBefore && event.chapterId === head.chapter.chapterId && (event.isDemo ?? event.mangaTitle.startsWith("[Demo]")) === backend.isDemo);
    if (head.sequence <= head.acknowledgedSequence && index >= 0 && !head.hideHistory && (head.activityAt ?? 0) < events[index].readAt) continue;
    if (!head.hasActivity && index < 0 && !head.hideHistory) continue;
    const event = { ...(index >= 0 ? events[index] : {}), historyKey: head.entityKey, serverBaseUrl: backend.serverBaseUrl,
      chapterId: head.chapter.chapterId, chapterName: head.chapter.chapterName, chapterNumber: head.chapter.chapterNumber,
      mangaId: head.chapter.mangaId, mangaTitle: head.chapter.mangaTitle, pageCount: head.chapter.pageCount,
      lastPageRead: head.patch.lastPageRead, isRead: head.patch.isRead, isDemo: backend.isDemo, isHidden: head.hideHistory,
      readAt: head.activityAt ?? (index >= 0 ? events[index].readAt : head.updatedAt),
    };
    if (index >= 0) events[index] = event; else events.push(event);
  }
  return events;
}
