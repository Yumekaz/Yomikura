import { chapterIdentityMatches, type ChapterProgressIdentity, type ProgressBackend } from "./backendIdentity";
import { rememberedLibrary } from "./librarySession";
import { assertDeviceDataAddress } from "./managedLibraryLocations";
import { openDeviceDatabase } from "./deviceDatabase";

export const PROGRESS_CHANGED_EVENT = "yomikura-progress-changed";
const DATABASE = "yomikura-progress";
export class AlreadyRecoveredProgress extends Error {}
export type ProgressPatch = { isRead: boolean; lastPageRead: number; isBookmarked?: boolean };
export type ProgressIntent = {
  libraryId?: string | null;
  /** Only explicit, confirmed conflict review may replace an older library's pending change. */
  demoMigration?:boolean;
  reviewedLibrary?: boolean;
  kind: "reading" | "explicit";
  chapter: ChapterProgressIdentity;
  patch: Partial<ProgressPatch>;
  baseline: { isRead: boolean; lastPageRead: number };
  epoch?: number;
  hideHistory?: boolean;
  cleanupTarget?: "device" | "server" | "both" | "none";
  deleteAfterAck?: boolean;
  expectedSequence?: number;
  recoveryKey?: string;
  recoveryBaseline?: { lastPageRead: number; isRead: boolean; isBookmarked: boolean; lastReadAt: string };
  trackCompletion?: boolean;
  trackingOrigin?: "reader"|"manual";
  trackingProfile?:string;
  duplicateOf?: { chapterId: number; epoch: number; sequence: number };
  coalescedReading?: boolean;
};
type StripHint = { epoch: number; page: number; fraction: number; sequence: number; revision: number; hash: string; stamp: number };
export interface ProgressHead {
  // Advances on external changes, never on acknowledgement of our own write.
  stripRevision?: number;
  stripInvalidatedAt?: number;
  stripHint?: StripHint;
  libraryId?: string | null;
  entityKey: string;
  backend: ProgressBackend;
  chapter: ChapterProgressIdentity;
  epoch: number;
  sequence: number;
  acknowledgedSequence: number;
  patch: ProgressPatch;
  baseline: { isRead: boolean; lastPageRead: number };
  lastAcknowledged?: { isRead: boolean; lastPageRead: number; lastReadAt?: number };
  hasActivity: boolean;
  hideHistory: boolean;
  updatedAt: number;
  activityAt?: number;
  dirtyFields: (keyof ProgressPatch)[];
  lastKind: ProgressIntent["kind"];
  serverRevision?: number;
  trackingDueSequence?: number;
  trackingProfile?:string;
  trackingOrigin?:"reader"|"manual";
  trackingHoldThrough?:number;
  trackingBindings?:string;
  trackingAcknowledgedSequence?: number;
  trackingAttempts?: number;
  trackingRetryAt?: number;
  trackingError?: string;
  trackingCancelledThrough?: number;
}
export interface ProgressOperation extends ProgressIntent {
  sequence: number;
  entityKey: string;
  backend: ProgressBackend;
  patch: ProgressPatch;
  epoch: number;
  createdAt: number;
  status: "pending" | "sending" | "blocked";
  error?: string;
  fields: (keyof ProgressPatch)[];
}
type Lease = { key: string; owner: string; expires: number; browserLock?: boolean };
const entityKey = (backend: ProgressBackend, chapterId: number) => JSON.stringify([backend.key, chapterId]);

export function progressChanged(backend: ProgressBackend, kind: "queued" | "changed" | "error" | "tracking" = "changed") {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(PROGRESS_CHANGED_EVENT, { detail: { backendKey: backend.key, kind } }));
}

function openProgressDB() {
  return openDeviceDatabase(DATABASE, 2, (db, oldVersion) => {
    if (oldVersion < 1) {
      const heads = db.createObjectStore("heads", { keyPath: "entityKey" });
      heads.createIndex("backend", "backend.key");
      const operations = db.createObjectStore("operations", { keyPath: "sequence", autoIncrement: true });
      operations.createIndex("backend", "backend.key");
      operations.createIndex("entity", "entityKey");
      db.createObjectStore("leases", { keyPath: "key" });
    }
    db.createObjectStore("recovered");
  });
}

function read<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
}

async function transaction<T>(stores: string[], mode: IDBTransactionMode, work: (tx: IDBTransaction) => Promise<T>): Promise<T> {
  const db = await openProgressDB();
  const tx = db.transaction(stores, mode);
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error ?? new Error("Progress storage transaction failed."));
  });
  try {
    const result = await work(tx);
    await done;
    return result;
  } catch (error) {
    try { tx.abort(); } catch { /* Already completed or aborted. */ }
    await done.catch(() => undefined);
    throw error;
  } finally { db.close(); }
}

export async function getProgressHead(backend: ProgressBackend, chapterId: number) {
  return transaction(["heads"], "readonly", (tx) => read<ProgressHead | undefined>(tx.objectStore("heads").get(entityKey(backend, chapterId))));
}

// A presentation-only update. Never queue, acknowledge, or mark a chapter read.
export async function writeStripHint(backend: ProgressBackend, chapterId: number, hint: StripHint, permitted: () => boolean) {
  await transaction(["heads"], "readwrite", async tx => {
    const store = tx.objectStore("heads");
    const head = await read<ProgressHead | undefined>(store.get(entityKey(backend, chapterId)));
    if (!head || !permitted() || (!backend.isDemo && !backend.libraryId) ||
        (head.libraryId ?? undefined) !== backend.libraryId || head.sequence !== hint.sequence || head.epoch !== hint.epoch ||
        (head.stripRevision ?? 0) !== hint.revision || head.patch.lastPageRead !== hint.page ||
        head.hideHistory || head.patch.isRead || (head.stripHint?.stamp ?? 0) >= hint.stamp) return;
    if (!backend.isDemo) assertDeviceDataAddress(backend.serverBaseUrl, backend.libraryId);
    store.put({ ...head, stripHint: hint });
  });
}

export async function getProgressHeads(backend: ProgressBackend, includeEarlier = false) {
  const marker = backend.isDemo ? undefined : Object.prototype.hasOwnProperty.call(backend, "libraryId") ? backend.libraryId : rememberedLibrary(backend.serverBaseUrl)?.marker;
  const heads = await transaction(["heads"], "readonly", (tx) => read<ProgressHead[]>(tx.objectStore("heads").index("backend").getAll(backend.key)));
  return includeEarlier ? heads : heads.filter((head) => (head.libraryId ?? undefined) === marker);
}
export async function getEarlierProgress(currentServer?: string) {
  const heads = await transaction(["heads"], "readonly", (tx) => read<ProgressHead[]>(tx.objectStore("heads").getAll()));
  const selected = currentServer ? new URL(currentServer).toString().replace(/\/+$/, "") : undefined;
  return heads.filter((head) => !head.backend.isDemo && (selected && head.backend.serverBaseUrl !== selected || head.backend.key.startsWith("earlier:") || head.libraryId !== rememberedLibrary(head.backend.serverBaseUrl)?.marker));
}

export function progressHeadVersion(head: ProgressHead | undefined) {
  return head ? `${head.sequence}:${head.acknowledgedSequence}:${head.epoch}:${head.serverRevision ?? 0}` : "none";
}

type ServerPosition = ProgressIntent["baseline"] & { lastReadAt?: number };

/** Only a fresh response with no pending local edits may replace an observed server baseline. */
export async function observeChapterProgress(backend: ProgressBackend, chapter: ChapterProgressIdentity, state: ServerPosition, expectedVersion?: string, beforePageLoad?: ServerPosition) {
  return transaction(["heads"], "readwrite", async (tx) => {
    if (!backend.isDemo) assertDeviceDataAddress(backend.serverBaseUrl, backend.libraryId);
    const store = tx.objectStore("heads");
    const head = await read<ProgressHead | undefined>(store.get(entityKey(backend, chapter.chapterId)));
    if (head && !backend.isDemo && head.libraryId !== rememberedLibrary(backend.serverBaseUrl)?.marker) return { head, stale: false };
    if (expectedVersion !== undefined && progressHeadVersion(head) !== expectedVersion) return { head, stale: true };
    if (!head || head.sequence > head.acknowledgedSequence) return { head, stale: false };
    const identityChanged = !chapterIdentityMatches(head.chapter, chapter);
    const acknowledgedReadAt = head.lastAcknowledged?.lastReadAt;
    // An immediate server stop can roll back a confirmed write. Compare the
    // server's own timestamps so a newer rewind or reset remains authoritative.
    // FetchChapterPages can intentionally roll back the position to an older
    // KOReader page. Require the live pre-load response to match our last
    // acknowledgment before accepting that change on the verified library.
    const confirmedPull = backend.libraryId === head.libraryId && beforePageLoad?.lastPageRead === head.patch.lastPageRead
      && beforePageLoad.isRead === head.patch.isRead && state.isRead === beforePageLoad.isRead
      && beforePageLoad.lastReadAt === acknowledgedReadAt;
    if (!identityChanged && head.libraryId && !confirmedPull && state.lastPageRead !== head.patch.lastPageRead &&
        state.lastReadAt !== undefined && acknowledgedReadAt !== undefined && state.lastReadAt < acknowledgedReadAt) {
      return { head, stale: true };
    }
    const changed = identityChanged || head.patch.isRead !== state.isRead || head.patch.lastPageRead !== state.lastPageRead;
    if (!changed) {
      // Retire only the device hint on a newer same-page observation. Fence
      // queued samples from the old session without changing progress or sync.
      if (acknowledgedReadAt !== undefined && state.lastReadAt !== undefined && state.lastReadAt > Math.max(acknowledgedReadAt, head.stripInvalidatedAt ?? 0)) {
        const next = { ...head, stripRevision: (head.stripRevision ?? 0) + 1, stripHint: undefined,
          stripInvalidatedAt: state.lastReadAt };
        store.put(next);
        return { head: next, stale: false };
      }
      return { head, stale: false };
    }
    const baseline = { isRead: state.isRead, lastPageRead: state.lastPageRead };
    const next: ProgressHead = { ...head, chapter, patch: { ...head.patch, ...baseline }, baseline, lastAcknowledged: state,
      epoch: head.epoch + (identityChanged || head.patch.isRead && !state.isRead ? 1 : 0),
      serverRevision: (head.serverRevision ?? 0) + 1,
      stripRevision: (head.stripRevision ?? 0) + 1, stripHint: undefined,
      ...(identityChanged ? { hasActivity: false, activityAt: undefined, hideHistory: true, dirtyFields: [] } : {}),
      ...(identityChanged || !state.isRead ? { trackingAcknowledgedSequence: head.trackingDueSequence ?? 0, trackingError: undefined } : {}),
    };
    store.put(next);
    return { head: next, stale: false };
  });
}

export async function setProgressHistoryHidden(backend: ProgressBackend, chapterId: number) {
  await transaction(["heads"], "readwrite", async (tx) => {
    if (!backend.isDemo) assertDeviceDataAddress(backend.serverBaseUrl, backend.libraryId);
    const store = tx.objectStore("heads");
    const head = await read<ProgressHead | undefined>(store.get(entityKey(backend, chapterId)));
    if (head) store.put({ ...head, hideHistory: true });
  });
  progressChanged(backend);
}

export async function getProgressOperations(backend: ProgressBackend) {
  return transaction(["operations"], "readonly", async (tx) => {
    const operations = await read<ProgressOperation[]>(tx.objectStore("operations").index("backend").getAll(backend.key));
    return operations.sort((a, b) => a.sequence - b.sequence);
  });
}

/** Attach a verified Local identity while the old chapter metadata is still available. */
export async function bindLegacyLocalProgress(backend: ProgressBackend, snapshot: ProgressHead, verified: ChapterProgressIdentity, stillSelected: () => boolean) {
  const libraryId = backend.libraryId;
  const localPath = verified.localPath;
  if (backend.isDemo || !libraryId || !localPath) return false;
  const matches = (saved: ChapterProgressIdentity) => (!saved.localPath || saved.localPath === localPath)
    && saved.chapterName === verified.chapterName && saved.chapterNumber === verified.chapterNumber
    && saved.sourceOrder !== undefined && saved.sourceOrder === verified.sourceOrder
    && saved.pageCount > 0 && saved.pageCount === verified.pageCount && chapterIdentityMatches(saved, verified);
  if (snapshot.chapter.localPath || !matches(snapshot.chapter)) return false;

  return transaction(["heads", "operations"], "readwrite", async (tx) => {
    const heads = tx.objectStore("heads"), operations = tx.objectStore("operations");
    const key = entityKey(backend, verified.chapterId);
    const head = await read<ProgressHead | undefined>(heads.get(key));
    if (!head || head.libraryId !== libraryId || head.backend.key !== backend.key || head.chapter.localPath
      || head.sequence <= head.acknowledgedSequence || progressHeadVersion(head) !== progressHeadVersion(snapshot) || !matches(head.chapter)) return false;
    const queued = await read<ProgressOperation[]>(operations.index("entity").getAll(key));
    if (!queued.some((operation) => operation.sequence === head.sequence)
      || queued.some((operation) => operation.libraryId !== libraryId || operation.backend.key !== backend.key || operation.status === "sending" || !matches(operation.chapter))
      || !stillSelected()) return false;
    assertDeviceDataAddress(backend.serverBaseUrl, libraryId);

    heads.put({ ...head, chapter: { ...head.chapter, localPath } });
    for (const operation of queued) operations.put({ ...operation, chapter: { ...operation.chapter, localPath } });
    return true;
  });
}

export async function enqueueProgress(backend: ProgressBackend, intent: ProgressIntent) {
  const libraryId = backend.isDemo ? undefined : Object.prototype.hasOwnProperty.call(intent, "libraryId") ? intent.libraryId : rememberedLibrary(backend.serverBaseUrl)?.marker;
  const storeNames = ["heads", "operations", ...(intent.recoveryKey ? ["recovered"] : [])];
  const result = await transaction(storeNames, "readwrite", async (tx) => {
    if (!backend.isDemo) assertDeviceDataAddress(backend.serverBaseUrl, libraryId);
    const heads = tx.objectStore("heads");
    const operations = tx.objectStore("operations");
    const key = entityKey(backend, intent.chapter.chapterId);
    const previous = await read<ProgressHead | undefined>(heads.get(key));
    if (intent.recoveryKey) {
      if (await read(tx.objectStore("recovered").getKey(intent.recoveryKey))) throw new AlreadyRecoveredProgress("This recovered update was already queued for synchronization.");
      if (previous && previous.sequence > previous.acknowledgedSequence) return { head: previous, accepted: false, reason: "pending-progress" };
    }
    if (previous && previous.sequence > previous.acknowledgedSequence && (previous.libraryId ?? null) !== (libraryId ?? null) && !(intent.kind === "explicit" && intent.reviewedLibrary)) return { head: previous, accepted: false, reason: "identity" };
    if (previous && (previous.libraryId ?? null) !== (libraryId ?? null)) {
      const archivedKey = JSON.stringify(["earlier", previous.entityKey, previous.libraryId ?? "unverified", previous.sequence]);
      heads.put({ ...previous, entityKey: archivedKey, backend: { ...previous.backend, key: `earlier:${previous.backend.key}` } });
    }
    if (intent.duplicateOf) {
      const origin = await read<ProgressHead | undefined>(heads.get(entityKey(backend, intent.duplicateOf.chapterId)));
      if (!origin || !origin.patch.isRead || origin.epoch !== intent.duplicateOf.epoch || origin.chapter.mangaId !== intent.chapter.mangaId || origin.chapter.mangaTitle !== intent.chapter.mangaTitle || origin.chapter.chapterNumber !== intent.chapter.chapterNumber) return { head: previous!, accepted: false, reason: "origin" };
    }
    if (intent.expectedSequence !== undefined && (previous?.sequence ?? 0) !== intent.expectedSequence) return { head: previous!, accepted: false, reason: "changed" };
    const sameChapter = previous && (previous.libraryId ?? null) === (libraryId ?? null) && chapterIdentityMatches(previous.chapter, intent.chapter);
    const previousPending = !!previous && previous.sequence > previous.acknowledgedSequence;
    const identityTransition = !!previous && !sameChapter && !previousPending;
    // A late callback from a reader opened before reset/unread is obsolete.
    if (intent.kind === "reading" && previous && !sameChapter && previousPending) return { head: previous, accepted: false, reason: "identity" };
    if (intent.kind === "reading" && (intent.epoch ?? 0) !== (previous?.epoch ?? 0) + (identityTransition ? 1 : 0)) return { head: previous!, accepted: false, reason: "epoch" };
    const pending = sameChapter && previous.sequence > previous.acknowledgedSequence;
    // The demo has no server copy. Its acknowledged head still owns fields
    // omitted by the next intent. Keep outgoing fields limited to actual edits.
    const useSaved = sameChapter && (backend.isDemo || previousPending);
    const baseline = intent.baseline;
    const isRead = intent.kind === "explicit" ? intent.patch.isRead ?? (useSaved ? previous.patch.isRead : baseline.isRead)
      : !!intent.patch.isRead || (sameChapter ? previous.patch.isRead : baseline.isRead);
    const patch: ProgressPatch = {
      isRead,
      lastPageRead: Math.max(0, intent.patch.lastPageRead ?? (useSaved ? previous.patch.lastPageRead : baseline.lastPageRead)),
      ...(intent.patch.isBookmarked !== undefined ? { isBookmarked: intent.patch.isBookmarked } : useSaved && previous.patch.isBookmarked !== undefined ? { isBookmarked: previous.patch.isBookmarked } : {}),
    };
    const resetsReader = intent.kind === "explicit" && (intent.patch.isRead !== undefined || intent.patch.lastPageRead !== undefined);
    const epoch = (previous?.epoch ?? 0) + (resetsReader || identityTransition ? 1 : 0);
    if (intent.kind === "reading" && sameChapter && pending && previous.lastKind === "reading" && !previous.hideHistory && JSON.stringify(previous.patch) === JSON.stringify(patch)) return { head: previous, accepted: true };
    const older = await read<ProgressOperation[]>(operations.index("entity").getAll(key));
    for (const operation of older) {
      if (operation.status !== "sending" && !(intent.kind === "reading" && operation.kind === "explicit")) operations.delete(operation.sequence);
    }
    const createdAt = Date.now();
    const fields = [...new Set([...(Object.keys(intent.patch) as (keyof ProgressPatch)[]), ...(pending ? previous.dirtyFields ?? ["isRead", "lastPageRead"] as (keyof ProgressPatch)[] : [])])];
    // Bookmark-only edits may coalesce an unsent completion, but must retain
    // its tracker work without becoming a new read/reset fence themselves.
    const bookmarkOnly = intent.kind === "explicit" && !resetsReader && intent.patch.isBookmarked !== undefined;
    const trackCompletion = intent.trackCompletion || bookmarkOnly && patch.isRead && older.some((item) => item.epoch === epoch && (item.kind === "reading" && !item.duplicateOf || item.trackCompletion) && item.patch.isRead);
    const duplicateOf = intent.duplicateOf ?? (bookmarkOnly ? older.find((item) => item.epoch === epoch && item.duplicateOf)?.duplicateOf : undefined);
    const coalescedReading = bookmarkOnly && older.some((item) => item.epoch === epoch && (item.kind === "reading" || item.coalescedReading));
    const deleteAfterAck = (intent.kind === "reading" || coalescedReading) && patch.isRead && (
      intent.deleteAfterAck && !(sameChapter ? previous.patch.isRead : baseline.isRead)
      || older.some((item) => item.epoch === epoch && item.deleteAfterAck)
    );
    // Coalescing pending reads/bookmarks must never widen deletion permission.
    let cleanupTarget = intent.cleanupTarget;
    for (const prior of older) {
      if (prior.epoch !== epoch || !prior.patch.isRead || !prior.cleanupTarget) continue;
      if (!cleanupTarget || cleanupTarget==="both") cleanupTarget=prior.cleanupTarget;
      else if (prior.cleanupTarget!=="both" && prior.cleanupTarget!==cleanupTarget) cleanupTarget="none";
    }
    const priorCompletion = bookmarkOnly ? older.find(item=>item.epoch===epoch && item.patch.isRead && (item.trackCompletion || item.kind==="reading") && !item.duplicateOf) : undefined;
    const operation = { ...intent, trackingOrigin:priorCompletion?.trackingOrigin??intent.trackingOrigin,
      trackingProfile:priorCompletion?.trackingProfile??intent.trackingProfile, cleanupTarget, libraryId, duplicateOf, coalescedReading, trackCompletion, backend, entityKey: key, patch, epoch, createdAt, status: "pending", deleteAfterAck, fields };
    const sequence = Number(await read(operations.add(operation)));
    const head: ProgressHead = {
      entityKey: key, backend, libraryId, chapter: intent.chapter, epoch, sequence,
      acknowledgedSequence: previous?.acknowledgedSequence ?? 0, patch,
      baseline: sameChapter && pending ? previous.baseline : baseline,
      ...(sameChapter ? { lastAcknowledged: previous.lastAcknowledged } : {}),
      hasActivity: intent.kind === "reading" && !intent.duplicateOf || (sameChapter ? previous.hasActivity : false),
      hideHistory: intent.kind === "reading" && !intent.duplicateOf ? false : intent.hideHistory ?? (sameChapter ? previous.hideHistory : false),
      updatedAt: createdAt,
      activityAt: intent.kind === "reading" && !intent.duplicateOf ? createdAt : previous?.activityAt,
      dirtyFields: fields,
      lastKind: intent.kind,
      serverRevision: previous?.serverRevision ?? 0,
      trackingProfile: sameChapter ? previous.trackingProfile : undefined,
      trackingOrigin: sameChapter ? previous.trackingOrigin : undefined,
      trackingBindings:sameChapter ? previous.trackingBindings : undefined,
      trackingHoldThrough:sameChapter ? previous.trackingHoldThrough : undefined,
      trackingDueSequence: sameChapter ? previous.trackingDueSequence : undefined,
      trackingAcknowledgedSequence: sameChapter ? intent.kind === "explicit" && intent.patch.isRead === false ? previous.trackingDueSequence : previous.trackingAcknowledgedSequence : undefined,
      trackingAttempts: sameChapter ? previous.trackingAttempts : undefined,
      trackingRetryAt: sameChapter ? previous.trackingRetryAt : undefined,
      trackingError: sameChapter && !(intent.kind === "explicit" && intent.patch.isRead === false) ? previous.trackingError : undefined,
      trackingCancelledThrough: sameChapter ? previous.trackingCancelledThrough : undefined,
    };
    heads.put(head);
    if (intent.recoveryKey) await read(tx.objectStore("recovered").add(sequence, intent.recoveryKey));
    return { head, accepted: true };
  });
  progressChanged(backend, result.accepted ? "queued" : "changed");
  return result;
}

/** Keep the acknowledged baseline, order and review rules of the original queued writes. */
export async function moveManagedProgress(from: string, to: string, marker: string) {
  const fromKey = JSON.stringify(["live", from]);
  const backend: ProgressBackend = { key: JSON.stringify(["live", to]), serverBaseUrl: to, isDemo: false, libraryId: marker };
  await transaction(["heads", "operations"], "readwrite", async (tx) => {
    const heads = tx.objectStore("heads");
    const operations = tx.objectStore("operations");
    for (const head of await read<ProgressHead[]>(heads.index("backend").getAll(fromKey))) {
      if (head.libraryId !== marker || head.backend.serverBaseUrl !== from || head.backend.isDemo) continue;
      const key = entityKey(backend, head.chapter.chapterId);
      const pending = await read<ProgressOperation[]>(operations.index("entity").getAll(head.entityKey));
      // Preserve a destination head or op from either library for explicit review.
      if (await read(heads.getKey(key)) !== undefined
        || await read(operations.index("entity").getKey(key)) !== undefined
        || pending.some((operation) => operation.libraryId !== marker || operation.backend.key !== fromKey)) continue;
      await read(heads.add({ ...head, backend, entityKey: key }));
      for (const operation of pending) {
        await read(operations.put({
          ...operation, backend, entityKey: key,
          status: operation.status === "sending" ? "pending" : operation.status,
        }));
      }
      await read(heads.delete(head.entityKey));
    }
  });
}

export async function acquireProgressLease(backend: ProgressBackend, owner: string, exclusiveBrowserLock: boolean | "recover-browser" = false) {
  return transaction(["leases"], "readwrite", async (tx) => {
    const store = tx.objectStore("leases");
    const lease = await read<Lease | undefined>(store.get(backend.key));
    // A granted Web Lock proves the previous tab/process no longer owns the worker.
    // Cleanup can recover its own lock-backed leases after a reload while
    // allowing a client from an older build to finish a live cleanup.
    const canRecover = exclusiveBrowserLock === true || exclusiveBrowserLock === "recover-browser" && lease?.browserLock;
    if (!canRecover && lease && lease.owner !== owner && lease.expires > Date.now()) return false;
    store.put({ key: backend.key, owner, expires: Date.now() + 60_000, browserLock: !!exclusiveBrowserLock });
    return true;
  });
}

export async function releaseProgressLease(backend: ProgressBackend, owner: string) {
  await transaction(["leases"], "readwrite", async (tx) => {
    const store = tx.objectStore("leases");
    if ((await read<Lease | undefined>(store.get(backend.key)))?.owner === owner) store.delete(backend.key);
  });
}

export async function markProgressOperation(operation: ProgressOperation, owner: string, status: ProgressOperation["status"], error?: string) {
  return transaction(["operations", "leases"], "readwrite", async (tx) => {
    const lease = await read<Lease | undefined>(tx.objectStore("leases").get(operation.backend.key));
    if (lease?.owner !== owner || lease.expires <= Date.now()) return false;
    const existing = await read<ProgressOperation | undefined>(tx.objectStore("operations").get(operation.sequence));
    if (!existing || existing.entityKey !== operation.entityKey) return false;
    tx.objectStore("operations").put({ ...existing, status, error });
    return true;
  });
}

export async function acknowledgeProgress(operation: ProgressOperation, owner: string, acknowledged: ProgressPatch, serverReadAt?: number) {
  return transaction(["heads", "operations", "leases"], "readwrite", async (tx) => {
    const lease = await read<Lease | undefined>(tx.objectStore("leases").get(operation.backend.key));
    if (lease?.owner !== owner || lease.expires <= Date.now()) return false;
    const head = await read<ProgressHead | undefined>(tx.objectStore("heads").get(operation.entityKey));
    if (!head) return false;
    if (operation.sequence > head.acknowledgedSequence) {
      const isLatest = head.sequence === operation.sequence;
      const completed = (operation.kind === "reading" && !operation.duplicateOf || operation.trackCompletion) && acknowledged.isRead && head.patch.isRead && operation.epoch === head.epoch
        && operation.sequence > (head.trackingCancelledThrough ?? 0) && !(head.lastAcknowledged?.isRead ?? head.baseline.isRead) && Number.isFinite(operation.chapter.chapterNumber) && operation.chapter.chapterNumber > 0;
      tx.objectStore("heads").put({ ...head, acknowledgedSequence: operation.sequence,
        lastAcknowledged: { ...acknowledged, lastReadAt: serverReadAt },
        serverRevision: (head.serverRevision ?? 0) + 1,
        ...(isLatest ? { patch: acknowledged } : {}),
        ...(completed ? { trackingBindings:undefined, trackingDueSequence: operation.sequence,trackingProfile:operation.trackingProfile,trackingOrigin:operation.trackingOrigin,
          trackingAttempts: 0, trackingRetryAt: 0, trackingError:operation.sequence<=(head.trackingHoldThrough??0)?"Review the tracker link or manual edit before syncing.":undefined } : {}),
      });
    }
    const older = await read<ProgressOperation[]>(tx.objectStore("operations").index("entity").getAll(operation.entityKey));
    for (const item of older) if (item.sequence <= operation.sequence) tx.objectStore("operations").delete(item.sequence);
    return true;
  });
}

export async function retryBlockedProgress(backend: ProgressBackend) {
  await transaction(["operations"], "readwrite", async (tx) => {
    const store = tx.objectStore("operations");
    const operations = await read<ProgressOperation[]>(store.index("backend").getAll(backend.key));
    for (const item of operations) if (item.status === "blocked") store.put({ ...item, status: "pending", error: undefined });
  });
  progressChanged(backend, "queued");
}

const trackingLeaseKey = (backend: ProgressBackend) => JSON.stringify(["tracking", backend.key]);
export async function acquireTrackingLease(backend: ProgressBackend, owner: string, exclusiveBrowserLock = false) {
  return transaction(["leases"], "readwrite", async (tx) => {
    const store = tx.objectStore("leases"); const key = trackingLeaseKey(backend);
    const lease = await read<Lease | undefined>(store.get(key));
    if (!exclusiveBrowserLock && lease && lease.owner !== owner && lease.expires > Date.now()) return false;
    store.put({ key, owner, expires: Date.now() + 60_000 }); return true;
  });
}
export async function releaseTrackingLease(backend: ProgressBackend, owner: string) {
  await transaction(["leases"], "readwrite", async (tx) => {
    const store = tx.objectStore("leases"); const key = trackingLeaseKey(backend);
    if ((await read<Lease | undefined>(store.get(key)))?.owner === owner) store.delete(key);
  });
}
export async function getPendingTracking(backend: ProgressBackend) {
  return (await getProgressHeads(backend, true)).filter((head) => (head.trackingDueSequence ?? 0) > (head.trackingAcknowledgedSequence ?? 0));
}
/** Persist the exact remote work set on the first attempt, before any provider update. */
export async function reserveTrackingBindings(backend:ProgressBackend, requests:ProgressHead[],owner:string,bindings:string) {
  return transaction(["heads","leases"],"readwrite",async tx=>{
    const lease=await read<Lease|undefined>(tx.objectStore("leases").get(trackingLeaseKey(backend)));
    if(lease?.owner!==owner || lease.expires<=Date.now())return false;
    const store=tx.objectStore("heads");
    const rows:ProgressHead[]=[];
    for(const request of requests) {
      const head=await read<ProgressHead|undefined>(store.get(request.entityKey));
      if(!head || head.trackingDueSequence!==request.trackingDueSequence ||
          (head.libraryId??null)!==(backend.libraryId??null) || head.trackingProfile!==request.trackingProfile ||
          !chapterIdentityMatches(head.chapter,request.chapter) ||
          (head.trackingDueSequence??0)<=Math.max(head.trackingHoldThrough??0,head.trackingAcknowledgedSequence??0))return false;
      if(head.trackingBindings && head.trackingBindings!==bindings)return false;
      rows.push(head);
    }
    for(const head of rows)if(!head.trackingBindings)store.put({...head,trackingBindings:bindings});
    return true;
  });
}
export async function recordTrackingResult(backend: ProgressBackend, requests: ProgressHead[], owner: string, error?: string) {
  await transaction(["heads", "leases"], "readwrite", async (tx) => {
    const lease = await read<Lease | undefined>(tx.objectStore("leases").get(trackingLeaseKey(backend)));
    if (lease?.owner !== owner || lease.expires <= Date.now()) return;
    const store = tx.objectStore("heads");
    for (const request of requests) {
      const head = await read<ProgressHead | undefined>(store.get(request.entityKey));
      if (!head || (head.libraryId??null)!==(backend.libraryId??null) || !chapterIdentityMatches(head.chapter, request.chapter)) continue;
      if (!error) store.put({ ...head, trackingAcknowledgedSequence: Math.max(head.trackingAcknowledgedSequence ?? 0, request.trackingDueSequence ?? 0),
        ...(head.trackingDueSequence === request.trackingDueSequence ? { trackingAttempts: 0, trackingRetryAt: 0, trackingError: undefined } : {}),
      });
      else if (head.trackingDueSequence === request.trackingDueSequence && (head.trackingDueSequence ?? 0) > (head.trackingAcknowledgedSequence ?? 0)) {
        const attempts = (head.trackingAttempts ?? 0) + 1;
        store.put({ ...head, trackingAttempts: attempts, trackingError: error, trackingRetryAt: Date.now() + Math.min(900_000, 15_000 * 2 ** Math.min(attempts - 1, 6)) });
      }
    }
  });
  progressChanged(backend, "tracking");
}
export async function dismissTracking(backend: ProgressBackend, requests: ProgressHead[]) {
  await transaction(["heads"], "readwrite", async (tx) => {
    const store = tx.objectStore("heads"); const current: ProgressHead[] = [];
    for (const request of requests) {
      const head = await read<ProgressHead | undefined>(store.get(request.entityKey));
      if (!head || (head.libraryId??null)!==(backend.libraryId??null) || head.trackingProfile!==request.trackingProfile || head.backend.key !== backend.key || !chapterIdentityMatches(head.chapter, request.chapter) || head.trackingDueSequence !== request.trackingDueSequence) throw new Error("Tracker progress changed while you were reviewing it. Review the current retry before dismissing it.");
      current.push(head);
    }
    for (const head of current) store.put({ ...head, trackingAcknowledgedSequence: head.trackingDueSequence, trackingError: undefined, trackingRetryAt: 0 });
  });
  progressChanged(backend, "tracking");
}

/** A manual tracker position edit takes precedence over reading intents already present at that time. */
export async function suppressEarlierTracking(backend: ProgressBackend, requests: ProgressHead[], stage=false, guard?: () => void, profile?: string) {
  await transaction(["heads","operations"], "readwrite", async (tx) => {
    const store = tx.objectStore("heads");
    for (const request of requests) {
      const head = await read<ProgressHead | undefined>(store.get(request.entityKey));
      if (!head || head.backend.key !== backend.key || !chapterIdentityMatches(head.chapter, request.chapter)) continue;
      if((head.libraryId??null)!==(backend.libraryId??null))continue;
      if (profile) {
        if (head.trackingProfile && head.trackingProfile !== profile) continue;
        const ops = await read<ProgressOperation[]>(tx.objectStore("operations").index("entity").getAll(head.entityKey));
        if (ops.some(op => op.sequence <= request.sequence && op.trackingProfile && op.trackingProfile !== profile)) continue;
      }
      guard?.();
      if(stage){
        store.put({...head,trackingHoldThrough:Math.max(head.trackingHoldThrough??0,request.sequence),
          ...(head.trackingDueSequence && head.trackingDueSequence<=request.sequence ? {trackingError:"Review the tracker link or manual edit before syncing."}:{})});
        continue;
      }
      const through = Math.max(head.trackingCancelledThrough ?? 0, request.sequence);
      store.put({ ...head, trackingCancelledThrough: through,
        ...((head.trackingDueSequence ?? 0) <= through ? { trackingAcknowledgedSequence: head.trackingDueSequence, trackingError: undefined, trackingRetryAt: 0 } : {}),
      });
    }
  });
  progressChanged(backend, "tracking");
}
