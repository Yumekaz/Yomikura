import type { MigrationReview, MigrationData } from "./mangaMigration";
import type { ChapterMapping } from "./chapterMigration";
export async function copyExtras(review:MigrationReview,data:MigrationData,rows:ChapterMapping[],guard:()=>void) {
  const {target,backend}=review;
  if(!data.device)return 0;
  if(!backend.libraryId || backend.isDemo)throw Error("Reconnect to verify the library before requesting downloads.");
  let requested=0;
  if (data.device) {
    const {useDownloadStore}=await import("../../stores/useDownloadStore");
    const {getCachedChaptersForManga}=await import("../../api/suwayomi/offlineCache");
    const copies=await getCachedChaptersForManga(backend.serverBaseUrl,target.id,false,backend.libraryId);
    const alreadySaved=new Set(copies.map(row=>row.id));
    const wanted=new Set(review.deviceIds);
    const chapters=new Map(target.chapters.map(ch=>[ch.id,ch]));
    for(const row of rows) {
      if(!row.target || !wanted.has(+row.source.id))continue;
      const chapter=chapters.get(+row.target.id)!;
      guard();
      const store=useDownloadStore.getState();
      if(alreadySaved.has(chapter.id)||store.activeDownloads[chapter.id])continue;
      await store.saveChapterToDevice(chapter.id,target.title,backend,{
        addOnly:true,mangaId:target.id,chapterUrl:chapter.url,sourceId:String(target.sourceId),name:chapter.name,sourceOrder:chapter.sourceOrder,
        chapterNumber:chapter.chapterNumber,scanlator:chapter.scanlator,unread:false,
      });
      requested++;
    }
  }
  guard();
  return requested;
}
