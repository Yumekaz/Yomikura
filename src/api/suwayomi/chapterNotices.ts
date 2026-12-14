import type { UpdateScope } from "../../features/updates/updateScope";
import { createGraphqlClient } from "../graphql/client";
import { ChapterOrderBy, MangaJobStatus, SortOrder } from "../graphql/generated/graphql";
import { parseChapterTimestamp } from "../../features/manga/chapterDate";
import { useSettingsStore } from "../../stores/useSettingsStore";
import type { ProgressBackend } from "./backendIdentity";
import { assertLibrarySession } from "./librarySession";
import { isSelectedLibrary, libraryCheckStartedAt } from "./libraryUpdateState";

export const CHAPTER_NOTICE_CHANGED = "yomikura-chapter-notice-changed";
export const chapterNoticeKey = (backend: ProgressBackend, profile:string) => `yomikura-chapter-notice-v1:${JSON.stringify([backend.key, backend.libraryId, profile])}`;
type Candidate = { id:number; mangaId:number; time:number };
type Notice = { checked: number; pending?: number; candidates?:Candidate[] };

export function chapterNotice(raw: string | null): Notice {
  try {
    const saved = JSON.parse(raw ?? "null") as Notice | null;
    const checked = libraryCheckStartedAt(saved?.checked) ?? 0;
    const pending = libraryCheckStartedAt(saved?.pending);
    const candidates=Array.isArray(saved?.candidates) ? saved.candidates.filter(c=>
      Number.isSafeInteger(c?.id) && Number.isSafeInteger(c?.mangaId) && Number.isFinite(c?.time)).slice(0,100) : [];
    return {checked,pending:pending && pending<=checked ? pending : undefined,candidates};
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

export async function checkChapterNotice(backend: ProgressBackend, start: number, signal: AbortSignal, scope:UpdateScope) {
  const sdk = createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId }, "live");
  const querySignal = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
  const key=chapterNoticeKey(backend,scope.profile);
  const prior=chapterNotice(localStorage.getItem(key));
  await assertLibrarySession(backend.serverBaseUrl, backend.libraryId);
  await scope.verify(sdk,querySignal);
  const { libraryUpdateStatus } = await sdk.GetLibraryUpdateResults(undefined, undefined, querySignal);
  if (libraryUpdateStatus.jobsInfo.isRunning) throw new Error("The library is still checking for chapters.");
  const ids = [...new Set(libraryUpdateStatus.mangaUpdates.filter((job) => job.status === MangaJobStatus.Complete).map((job) => job.manga.id))];
  // The check starts in milliseconds, but this API stores chapter discovery in seconds.
  // A later empty check must not erase a discovery waiting out quiet hours.
  const carry=prior.pending ? prior.candidates??[] : [];
  const since=Math.floor(start/1000);
  const matches=new Map<number,Candidate>();
  const batches:{ids:number[]; previous:boolean}[]=[];
  for(let i=0;i<ids.length;i+=100)batches.push({ids:ids.slice(i,i+100),previous:false});
  if(carry.length)batches.push({ids:carry.map(c=>c.id),previous:true});
  for (const batch of batches) {
    if(matches.size>=100)break;
    let after: unknown;
    const seen = new Set<unknown>();
    do {
      const { chapters } = await sdk.GetUpdates({
        filter: { inLibrary: { equalTo: true }, isRead: { equalTo: false }, ...(batch.previous ? {id:{in:batch.ids}} : {mangaId:{in:batch.ids},fetchedAt:{greaterThanOrEqualTo:String(since)}}) },
        order: [{ by: ChapterOrderBy.FetchedAt, byType: SortOrder.Desc }, { by: ChapterOrderBy.Id, byType: SortOrder.Desc }],
        first: 100, after,
      }, undefined, querySignal);
      for(const chapter of chapters.nodes){
        const time=parseChapterTimestamp(String(chapter.fetchedAt??""));
        const added=parseChapterTimestamp(String(chapter.manga.inLibraryAt??""));
        if(chapter.isRead || !time || !added || time<=added || !scope.allows(chapter))continue;
        if(batch.previous ? !carry.some(c=>c.id===chapter.id && c.mangaId===chapter.mangaId && c.time===time)
           : time<since*1000 || !batch.ids.includes(chapter.mangaId))continue;
        matches.set(chapter.id,{id:chapter.id,mangaId:chapter.mangaId,time});
        if(matches.size>=100)break;
      }
      if(matches.size>=100 || !chapters.pageInfo.hasNextPage)break;
      after = chapters.pageInfo.endCursor;
      if (typeof after !== "string" || !after || seen.has(after)) throw new Error("New chapters could not be checked completely.");
      seen.add(after);
    } while (true);
  }
  const found=matches.size>0;
  const status = await sdk.GetLibraryUpdateStatus(undefined, undefined, querySignal);
  const jobs = status.libraryUpdateStatus.jobsInfo;
  if (jobs.isRunning || !jobs.totalJobs || jobs.finishedJobs !== jobs.totalJobs || libraryCheckStartedAt(status.lastUpdateTimestamp.timestamp) !== start) {
    throw new Error("Library check results changed. Yomikura will use the newer check.");
  }
  await assertLibrarySession(backend.serverBaseUrl, backend.libraryId);
  querySignal.throwIfAborted();
  await changeChapterNotice(key, (previous) => {
    const state=useSettingsStore.getState();
    if (!scope.sharedAllowed(false) || !scope.current() || state.connectionStatus!=="connected" || state.experience.incognito || state.experience.privacyCurtain) return previous;
    if (querySignal.aborted || !isSelectedLibrary(backend) || !useSettingsStore.getState().experience.chapterNotices.enabled || previous.checked > start || previous.checked === start && !previous.pending || prior.pending && previous.pending!==prior.pending) return previous;
    // Another window may have learned about more releases while this request was in flight.
    const saved=JSON.stringify(previous.candidates??[]);
    if(previous.checked===start && found && saved===JSON.stringify([...matches.values()])) return previous;
    if(previous.checked!==prior.checked || saved!==JSON.stringify(prior.candidates??[]))
      throw Error("Another window updated chapter notices. Check again.");
    return { checked:start, pending:found ? start : undefined, candidates:[...matches.values()] };
  });
  return {found};
}
