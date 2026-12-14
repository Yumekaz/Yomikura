import { createGraphqlClient } from "../../api/graphql/client";
import { cachedIdentity, chapterIdentityMatches, progressChapterIdentity, type ChapterProgressIdentity, type ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { getProgressHead, type ProgressIntent, type ProgressPatch } from "../../api/suwayomi/progressStorage";
import { patchCachedChapterProgress } from "../../api/suwayomi/offlineCache";
import { supportsConditionalProgress } from "../../api/suwayomi/progressGuard";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";

export async function writeMigrationProgress(backend:ProgressBackend, expected:ChapterProgressIdentity,
  baseline:NonNullable<ProgressIntent["recoveryBaseline"]>, review:{check:()=>void;url?:string;scanlator?:string|null},
  patch:Partial<ProgressPatch>) {
  const id=expected.chapterId;
  const guard=review.check;
  if(!backend.libraryId)throw Error("Verify the library before copying chapters.");
  const sdk=createGraphqlClient(backend.serverBaseUrl+"/api/graphql",{libraryId:backend.libraryId,signal:AbortSignal.timeout(30000)},"live");
  const head=await getProgressHead(backend,id);
  const read=async()=>{
    guard();
    const row=(await sdk.GetChapter({id})).chapter;
    guard();
    if(!chapterIdentityMatches(expected,progressChapterIdentity(row)) || row.pageCount!==expected.pageCount ||
       (review.url && row.url!==review.url) || (row.scanlator??"")!==(review.scanlator??""))
      throw Error("The destination chapter changed. Refresh the mapping.");
    return row;
  };
  const checkHead=async()=>{
    const current=await getProgressHead(backend,id);
    if(current?.sequence!==head?.sequence || current && current.sequence>current.acknowledgedSequence)
      throw Error("Destination progress is still changing. Let it sync, then refresh the mapping.");
    guard();
  };
  await assertLibrarySession(backend.serverBaseUrl,backend.libraryId);
  const conditional=await supportsConditionalProgress(backend);
  const before=await read();
  if(before.isRead!==baseline.isRead || before.lastPageRead!==baseline.lastPageRead ||
     before.isBookmarked!==baseline.isBookmarked || String(before.lastReadAt??"")!==baseline.lastReadAt)
    throw Error("The destination position changed. Refresh the mapping.");
  await checkHead();
  guard();
  const expectedProgress=conditional && /^\d+$/.test(baseline.lastReadAt)?baseline:undefined;
  if(patch.lastPageRead!==undefined && !expectedProgress)throw Error("Server cannot guard page positions. Refresh the review.");
  try {
    await sdk.UpdateChapterProgress({input:{id,patch,...(expectedProgress && {expectedProgress})}});
  } catch { /* A readback below resolves a lost response without submitting twice. */ }
  const after=await read();
  const confirmed={isRead:patch.isRead??before.isRead,isBookmarked:patch.isBookmarked??before.isBookmarked,
    lastPageRead:patch.lastPageRead??before.lastPageRead};
  if(after.isRead!==confirmed.isRead || after.lastPageRead!==confirmed.lastPageRead || after.isBookmarked!==confirmed.isBookmarked)
    throw Error("The progress change has not been confirmed by Suwayomi. Review both entries.");
  await checkHead();
  await patchCachedChapterProgress(backend.serverBaseUrl,id,patch,false,backend.libraryId,copy=>
    chapterIdentityMatches(expected,cachedIdentity(copy)) && (!patch.lastPageRead || (copy.lastPageRead??0)<=patch.lastPageRead));
  return {acknowledged:true};
}
