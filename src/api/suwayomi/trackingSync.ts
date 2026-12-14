import {trackerPolicy} from "./trackingPolicy";
import {currentAuthRevision} from "./desktopAuth";
import type { ProgressBackend } from "./backendIdentity";
import { reserveTrackingBindings, acquireTrackingLease, getPendingTracking, getProgressOperations, recordTrackingResult, type ProgressHead } from "./progressStorage";
import { TrackingActionError, assertTrackingBackend, pushLinkedTrackerProgress, trackingErrorMessage } from "./trackingActions";
import { TrackingBusyError, withTrackingLock } from "./trackingCoordination";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { rememberedLibrary, assertLibrarySession } from "./librarySession";

const inFlight = new Map<string, { promise: Promise<void>; rerun: boolean; force: boolean }>();
const current = (backend: ProgressBackend) => { try { assertTrackingBackend(backend); return true; } catch { return false; } };
async function drain(backend: ProgressBackend, force: boolean, profile:string, auth:number, immediate:boolean) {
  const enabled = (head?:ProgressHead) => {
    const state=useSettingsStore.getState();
    if(state.experience?.incognito || state.activeProfileId!==profile || currentAuthRevision()!==auth)return false;
    const policy=trackerPolicy(backend,state);
    if(!head)return force || policy.automaticProgress || policy.manualProgress;
    if((head.libraryId??null)!==(backend.libraryId??null) || head.trackingProfile && head.trackingProfile!==profile)return false;
    if((head.trackingDueSequence??0)<=(head.trackingHoldThrough??0))return false;
    return force || (head.trackingOrigin==="manual"?policy.manualProgress:policy.automaticProgress);
  };
  if (!enabled()) return;
  try {
    await withTrackingLock(backend, async (owner) => {
    const groups = new Map<string, ProgressHead[]>();
    for (const head of await getPendingTracking(backend)) {
      if (!enabled(head)) continue;
      const key = JSON.stringify([head.chapter.mangaId, head.chapter.mangaTitle]);
      groups.set(key, [...(groups.get(key) ?? []), head]);
    }
    for (const requests of groups.values()) {
      if (!force && !immediate && requests.every((head) => (head.trackingRetryAt ?? 0) > Date.now())) continue;
      if (!current(backend) || !enabled()) return;
      if (!await acquireTrackingLease(backend, owner)) return;
      const mangaId = requests[0].chapter.mangaId;
      const shouldProceed = async () => {
        if (!current(backend) || !enabled()) return false;
        const pending = await getPendingTracking(backend);
        if (!requests.every(request=>pending.some(head=>enabled(head) && head.entityKey===request.entityKey && head.trackingDueSequence===request.trackingDueSequence))) return false;
        const outstanding=await getProgressOperations(backend);
        return current(backend) && requests.every(enabled) && !outstanding.some(operation=>operation.chapter.mangaId===mangaId);
      };
      if (!await shouldProceed()) continue;
      try {
        if (!backend.isDemo) {
          const library = rememberedLibrary(backend.serverBaseUrl);
          if (requests.some((head) => !head.libraryId || library && head.libraryId !== library.marker)) throw new Error("Tracker updates belong to an earlier or unverified library. Reading data is retained for review.");
          await assertLibrarySession(backend.serverBaseUrl, requests[0].libraryId ?? undefined);
          const result = await pushLinkedTrackerProgress(backend, mangaId, { mangaTitle:requests[0].chapter.mangaTitle,shouldProceed,
            reserve:async signature=>{
              if(!await reserveTrackingBindings(backend,requests,owner,signature))
                throw new TrackingActionError("Linked work or pending progress changed. Review Tracking on the book before sending.");
            },ceiling:requests.reduce((max,head)=>Math.max(max,head.chapter.chapterNumber),0) });
          if (result.deferred) continue;
        }
        if (!current(backend) || !enabled()) return;
        await recordTrackingResult(backend, requests, owner);
      } catch (error) {
        if (!current(backend) || !enabled()) return;
        await recordTrackingResult(backend, requests, owner, trackingErrorMessage(error));
      }
    }
    });
  } catch (error) { if (!(error instanceof TrackingBusyError)) throw error; }
}

/** Independent retries never hold back acknowledged reading progress or retarget a profile. */
export function synchronizeTracking(backend: ProgressBackend, options: { force?: boolean; immediate?:boolean } = {}): Promise<void> {
  const profile=useSettingsStore.getState().activeProfileId, auth=currentAuthRevision();
  const key=JSON.stringify([backend.key,backend.libraryId,profile,auth]);
  const running = inFlight.get(key);
  if (running) { running.rerun = true; running.force ||= !!options.force; return running.promise; }
  const task = { promise: Promise.resolve(), rerun: false, force: !!options.force };
  const job = (async () => {
    do {
      task.rerun = false; const force = task.force; task.force = false;
      await drain(backend, force,profile,auth,!!options.immediate);
    } while (task.rerun && current(backend));
  })();
  task.promise = job; inFlight.set(key, task);
  void job.finally(() => { if (inFlight.get(key) === task) inFlight.delete(key); }).catch(() => undefined);
  return job;
}

export async function retryTrackingAfterSignIn(backend: ProgressBackend) {
  const { experience } = useSettingsStore.getState();
  if (current(backend) && !experience?.incognito) {
    await synchronizeTracking(backend,{immediate:true});
  }
}
