import { supportsConditionalProgress } from "../../api/suwayomi/progressGuard";
import { currentAuthRevision } from "../../api/suwayomi/desktopAuth";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";
import { mangaReaderSettingsKey } from "../../stores/mangaReaderSettings";
import type { MangaOverride } from "../../stores/useSettingsStore";
import { migrationChanged, migrationScope, receiptsFor, startReceipt,withMigrationLock,type Receipt } from "./migrationJournal";
import { getCachedChaptersForManga } from "../../api/suwayomi/offlineCache";
import { createGraphqlClient } from "../../api/graphql/client";
import type { GetMigrationChaptersQuery, GetMigrationMangaQuery } from "../../api/graphql/generated/graphql";
import { chapterIdentityMatches, progressBackend, type ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { getProgressHeads } from "../../api/suwayomi/progressStorage";
import { progressChapterIdentity, synchronizeProgress, writeChapterProgress } from "../../api/suwayomi/progressSync";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { hasChapterState, reviewChapterMigration, runWithConcurrency, type ChapterMapping } from "./chapterMigration";
import { copyMigrationNotes, loadMigrationNotes, verifyMigrationSourceNote, type MigrationNotes } from "./noteMigration";

export type MigrationTitle = GetMigrationMangaQuery["manga"] & { chapters: GetMigrationChaptersQuery["chapters"]["nodes"] };
export type MigrationReview = { prior:Receipt[]; guarded:boolean; profile:string; auth:number; layout?:MangaOverride; deviceIds:number[]; backend: ProgressBackend; source: MigrationTitle; target: MigrationTitle; rows: ChapterMapping[]; notes: MigrationNotes };
export type MigrationResult = { requested?:number; mode: "copy" | "replace"; selected: number; targetId: number; originalId: number };
export type MigrationData = { reconcile?:boolean; layout?:boolean; device?:boolean; chapters: boolean; categories: boolean };
export type ReviewedMigration = { review: MigrationReview; selected: ReadonlySet<number>; mode: "copy" | "replace"; data: MigrationData };
export const DEFAULT_MIGRATION_DATA: MigrationData = { chapters: true, categories: true };
export class MigrationError extends Error {
  constructor(message: string, public original: "unchanged" | "unknown" = "unchanged") { super(message); this.name = "MigrationError"; }
}

function assertBackend(backend: ProgressBackend, review?: Pick<MigrationReview,"profile"|"auth">) {
  const settings = useSettingsStore.getState();
  const current = progressBackend(settings.serverBaseUrl, settings.mockMode);
  if (current.key !== backend.key || current.libraryId !== backend.libraryId || review && (settings.activeProfileId!==review.profile || currentAuthRevision()!==review.auth)) throw new MigrationError("The selected server changed or its library was replaced. Reopen the migration review on the intended library.");
}
const sdkFor = (backend: ProgressBackend) => createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live");

async function loadTitle(backend: ProgressBackend, id: number, includePending = true): Promise<MigrationTitle> {
  assertBackend(backend);
  const sdk = sdkFor(backend);
  const { manga } = await sdk.GetMigrationManga({ id });
  assertBackend(backend);
  if (!manga || manga.id !== id) throw new MigrationError("The title record changed. Refresh the titles before migrating.");
  const chapters: MigrationTitle["chapters"] = [];
  let after: unknown;
  let total: number | undefined;
  const cursors = new Set<string>();
  const ids = new Set<number>();
  do {
    const page = (await sdk.GetMigrationChapters({ mangaId: id, after })).chapters;
    assertBackend(backend);
    if (!page || total !== undefined && total !== page.totalCount) throw new MigrationError("The chapter list changed during loading. Refresh the migration review.");
    total = page.totalCount;
    for (const chapter of page.nodes) {
      if (chapter.mangaId !== id || ids.has(chapter.id)) throw new MigrationError("The chapter list could not be loaded consistently. Refresh the migration review.");
      ids.add(chapter.id); chapters.push(chapter);
    }
    if (!page.pageInfo.hasNextPage) break;
    const cursor = page.pageInfo.endCursor;
    if (!page.nodes.length || typeof cursor !== "string" || !cursor || cursors.has(cursor)) throw new MigrationError("The server did not provide a usable next chapter page. The complete mapping must be loaded before migration.");
    cursors.add(cursor); after = cursor;
  } while (true);
  if (chapters.length !== total) throw new MigrationError("The chapter list is incomplete. Refresh it before migration.");
  const heads = new Map((await getProgressHeads(backend)).filter(head=>backend.isDemo || includePending && head.sequence>head.acknowledgedSequence).map(head=>[head.chapter.chapterId,head]));
  assertBackend(backend);
  for (const chapter of chapters) {
    const pending = heads.get(chapter.id);
    if (!pending) continue;
    if (!chapterIdentityMatches(pending.chapter, progressChapterIdentity({ ...chapter, manga: { title: manga.title } }))) throw new MigrationError("Pending progress belongs to a changed chapter record. Resolve it before migrating this title.");
    Object.assign(chapter, pending.patch);
  }
  return { ...manga, chapters };
}

function structure(title: MigrationTitle) {
  return JSON.stringify([title.id, title.title, title.sourceId, title.url, [...title.chapters].sort((a, b) => a.id - b.id)
    .map((chapter) => [chapter.id, chapter.mangaId, chapter.name, chapter.chapterNumber, chapter.sourceOrder, chapter.pageCount, chapter.scanlator, chapter.url])]);
}
function snapshot(title: MigrationTitle) {
  return JSON.stringify([structure(title), title.inLibrary, title.trackRecords?.nodes, title.categories.nodes.map((node) => node.id).sort((a, b) => a - b),
    [...title.chapters].sort((a, b) => a.id - b.id).map((chapter) => [chapter.id, chapter.isRead, chapter.isBookmarked, chapter.lastPageRead])]);
}

function readerLayout(backend:ProgressBackend, id:number) {
  const stored=useSettingsStore.getState().mangaSettingsOverrides?.[mangaReaderSettingsKey(backend,id)];
  if(!stored)return;
  const {autoDownloadCount:_ignore,savedFor:_owner,...layout}=stored;
  return Object.keys(layout).length ? layout : undefined;
}

export function trackerChoices(source:MigrationTitle,target:MigrationTitle) {
  const links=source.trackRecords?.nodes??[];
  return links.map(link=>{
    const existing=target.trackRecords?.nodes.find(row=>row.trackerId===link.trackerId);
    const invalid=link.mangaId!==source.id || !/^[1-9]\d*$/.test(String(link.remoteId)) ||
      links.filter(row=>row.trackerId===link.trackerId).length!==1 ||
      (target.trackRecords?.nodes.filter(row=>row.trackerId===link.trackerId).length??0)>1;
    const reason=invalid ? "Check tracker identity" : existing ? String(existing.remoteId)===String(link.remoteId) && existing.private===link.private && existing.mangaId===target.id ? "Already linked" : "Destination link kept" :
      !link.tracker.isLoggedIn || link.tracker.isTokenExpired ? "Sign in first" :
      "";
    return {link,reason};
  });
}

export async function prepareMangaMigration(backend: ProgressBackend, sourceId: number, targetId: number, options: { expectedSourceTitle?: string; expectedTargetTitle?:string; expectedTargetSource?: string; expectedOrigin?:string } = {}): Promise<MigrationReview> {
  if (!Number.isSafeInteger(sourceId) || !Number.isSafeInteger(targetId) || sourceId < 0 || targetId < 0 || sourceId === targetId) throw new MigrationError("Choose a different title as the migration destination.");
  assertBackend(backend);
  const owner={profile:useSettingsStore.getState().activeProfileId,auth:currentAuthRevision()};
  if(backend.libraryId && !backend.isDemo) await assertLibrarySession(backend.serverBaseUrl,backend.libraryId);
  assertBackend(backend,owner);
  // Capture receipt versions before reading either book. A new or changed
  // attempt after this point must force a new review.
  const prior=(await receiptsFor(migrationScope(backend,owner.profile))).filter(row=>row.source===sourceId && row.target===targetId);
  assertBackend(backend,owner);
  const refreshed = await sdkFor(backend).RefreshMigrationTarget({ input: { id: targetId, fetchManga: true, fetchChapters: true } });
  assertBackend(backend);
  if (refreshed.fetchMangaAndChapters?.manga.id !== targetId) throw new MigrationError("The destination chapters could not be refreshed. No library membership was changed.");
  const source = await loadTitle(backend, sourceId);
  const target = await loadTitle(backend, targetId);
  if (options.expectedSourceTitle !== undefined && source.title !== options.expectedSourceTitle) throw new MigrationError("The original title changed. Reopen its details before migrating.");
  if (options.expectedTargetSource !== undefined && String(target.sourceId) !== options.expectedTargetSource) throw new MigrationError("The destination no longer belongs to the selected source. Choose it again.");
  if(options.expectedTargetTitle && options.expectedTargetTitle!==target.title || options.expectedOrigin && String(source.sourceId)!==options.expectedOrigin)
    throw new MigrationError("The chosen edition changed. Search again.");
  const notes = await loadMigrationNotes(backend, source, target);
  const copies=backend.libraryId ? await getCachedChaptersForManga(backend.serverBaseUrl,source.id,backend.isDemo,backend.libraryId) : [];
  const originals=new Map(source.chapters.map(ch=>[ch.id,ch]));
  const deviceIds=copies.filter(c=>{
    const ch=originals.get(c.id);
    return ch && c.mangaTitle===source.title && ch.sourceOrder===c.sourceOrder && ch.name===c.name &&
      ch.chapterNumber===c.chapterNumber && (ch.scanlator??"")===(c.scanlator??"");
  }).map(c=>c.id);
  const overrides=useSettingsStore.getState().mangaSettingsOverrides;
  const layout=backend.libraryId && overrides?.[mangaReaderSettingsKey(backend,source.id)]?.savedFor===backend.libraryId &&
    !overrides[mangaReaderSettingsKey(backend,target.id)] ? readerLayout(backend,source.id) : undefined;
  assertBackend(backend,owner);
  const guarded=backend.isDemo || await supportsConditionalProgress(backend).catch(()=>false);
  assertBackend(backend,owner);
  const rows=mapChapters(source,target,guarded);
  return { ...owner,prior,guarded,layout,deviceIds,backend, source, target, notes, rows };
}

function mapChapters(source:MigrationTitle,target:MigrationTitle,guarded:boolean){
  const rows=reviewChapterMigration(source.chapters,target.chapters);
  const byId=new Map(target.chapters.map(ch=>[ch.id,ch]));
  for(const row of rows) {
    if(row.patch.lastPageRead===undefined || !row.target)continue;
    const updated=byId.get(Number(row.target.id))?.lastReadAt;
    if(!guarded || !/^\d+$/.test(String(updated??""))) {
      delete row.patch.lastPageRead;
      if(!row.source.isRead)row.positionSkipped=true;
    }
  }
  return rows;
}

export function canReplaceMigration(review: MigrationReview, selected: ReadonlySet<number>, data: MigrationData = DEFAULT_MIGRATION_DATA) {
  if (trackerChoices(review.source,review.target).some(item=>item.reason!=="Already linked"))return false;
  if (!data.categories && review.source.categories.nodes.some(c=>c.id>0))return false;
  if (!data.chapters) return review.source.inLibrary && review.rows.length>0 && review.rows.every(row=>row.status==="matched") && !review.source.chapters.some(hasChapterState);
  return review.source.inLibrary && review.rows.length > 0 && review.target.chapters.length > 0
    && review.rows.every((row) => row.status === "matched" && !row.positionSkipped && (!hasChapterState(row.source) || selected.has(Number(row.source.id))));
}

function verifySelection(review: MigrationReview, selected: ReadonlySet<number>) {
  const matches = review.rows.filter((row) => row.status === "matched");
  if (!review.source.chapters.length || !review.target.chapters.length || !matches.length) throw new MigrationError("There are no safely matched chapters to migrate. Choose another destination or refresh its chapters.");
  const safeIds=new Set(matches.map(row=>Number(row.source.id)));
  if ([...selected].some((id) => !safeIds.has(id))) throw new MigrationError("The selected chapter mapping is no longer valid. Review it again.");
  if (!selected.size) throw new MigrationError("Select at least one matched chapter to copy.");
}

export async function executeMangaMigration(review: MigrationReview, selected: ReadonlySet<number>, mode: "copy" | "replace", data: MigrationData = DEFAULT_MIGRATION_DATA): Promise<MigrationResult> {
  try {return await withMigrationLock(review.backend,()=>executeLocked(review,selected,mode,data));}
  finally {if(typeof window!=="undefined")window.dispatchEvent(new Event(migrationChanged));}
}

async function executeLocked(review:MigrationReview, selected:ReadonlySet<number>, mode:"copy"|"replace", data:MigrationData):Promise<MigrationResult>{
  const { backend } = review;
  const guard=()=>assertBackend(backend,review);
  if(!backend.isDemo && !backend.libraryId)throw new MigrationError("Verify this library before migrating.");
  if (!data.chapters && !data.categories) throw new MigrationError("Choose chapters or categories to include in the transfer.");
  if (data.chapters) verifySelection(review, selected);
  if (mode === "replace" && !canReplaceMigration(review, selected, data)) throw new MigrationError("Replacement requires a complete, unambiguous mapping and every saved chapter state selected. Copy while keeping the original instead.");
  let removalStarted = false;
  try {
    guard();
    if(!backend.isDemo && backend.libraryId) await assertLibrarySession(backend.serverBaseUrl,backend.libraryId);
    guard();
    const sdk = sdkFor(backend);
    await synchronizeProgress(backend);
    guard();
    const source = await loadTitle(backend, review.source.id);
    const target = await loadTitle(backend, review.target.id);
    if (snapshot(source) !== snapshot(review.source) || structure(target) !== structure(review.target) ||
        review.target.inLibrary && !target.inLibrary ||
        JSON.stringify(target.trackRecords)!==JSON.stringify(review.target.trackRecords)) throw new MigrationError("The titles or original progress changed after the review. Refresh the mapping before copying.");
    const rows = data.chapters ? mapChapters(source,target,review.guarded).filter((row) => selected.has(Number(row.source.id))) : [];
    if (mode === "replace" && !canReplaceMigration({ ...review, source, target, rows: mapChapters(source,target,review.guarded) }, selected, data)) throw new MigrationError("The complete original state can no longer be transferred. Refresh the review.");
    guard();
    if (JSON.stringify(await loadMigrationNotes(backend,source,target))!==JSON.stringify(review.notes))
      throw new MigrationError("Book notes changed after review. Refresh the mapping.");
    guard();
    const checkLayout=()=>{
      if(data.layout && (!review.layout || useSettingsStore.getState().mangaSettingsOverrides?.[mangaReaderSettingsKey(backend,source.id)]?.savedFor!==backend.libraryId || useSettingsStore.getState().mangaSettingsOverrides?.[mangaReaderSettingsKey(backend,target.id)] || JSON.stringify(readerLayout(backend,source.id))!==JSON.stringify(review.layout)))
        throw new MigrationError("Reader choices changed. Refresh the mapping.");
    };
    checkLayout();
    if(review.prior.length && (snapshot(review.target)!==snapshot(target) || !data.reconcile))
      throw new MigrationError("Check the current destination and confirm the earlier transfer before retrying.");
    const receipt=await startReceipt(review,mode,rows.length,data.reconcile);
    guard();
    if (!target.inLibrary) {
      const added = await sdk.ToggleMangaLibrary({ input: { id: target.id, patch: { inLibrary: true } } });
      guard();
      if (added.updateManga?.manga?.id!==target.id || !added.updateManga.manga.inLibrary) throw new MigrationError("The destination was not confirmed in the library.");
      const membership=(await sdk.GetMigrationManga({id:target.id})).manga;
      guard();
      if(!membership.inLibrary || membership.id!==target.id || membership.url!==target.url || membership.sourceId!==target.sourceId || membership.title!==target.title)
        throw new MigrationError("The server did not retain the selected destination.");
    }
    await receipt.stage("Copying chapters");
    const targets=new Map(target.chapters.map(c=>[c.id,c]));
    await runWithConcurrency(rows.filter((row) => Object.keys(row.patch).length > 0), async (row) => {
      guard();
      const destination = targets.get(Number(row.target!.id))!;
      await writeChapterProgress(backend, destination.id, row.patch, { requireAcknowledgment: true,
        migration:{check:guard,url:destination.url,scanlator:destination.scanlator},
        recoveryBaseline:{isRead:destination.isRead,isBookmarked:destination.isBookmarked,lastPageRead:destination.lastPageRead,lastReadAt:String(destination.lastReadAt??"")},
        fallback: progressChapterIdentity({ ...destination, manga: { title: target.title,sourceId:target.sourceId } }),
      });
      guard();
    }, 2);
    const categories = data.categories ? source.categories.nodes.map((node) => node.id).filter((id) => id > 0) : [];
    await receipt.stage("Copying collections");
    if (categories.length) {
      guard();
      await sdk.UpdateMangaCategories({ input: { id: target.id, patch: { addToCategories: categories } } });
      guard();
    }
    const copied = await loadTitle(backend, target.id, false);
    if (structure(copied) !== structure(target)) throw new MigrationError("The destination chapters changed during copying. Refresh the review before replacing the original.");
    if (!copied.inLibrary || [...categories,...target.categories.nodes.map(c=>c.id).filter(id=>id>0)].some((id) => !copied.categories.nodes.some((node) => node.id === id))) throw new MigrationError("The destination library membership or categories could not be verified. The copy can be retried.");
    if(JSON.stringify(target.trackRecords)!==JSON.stringify(copied.trackRecords))
      throw new MigrationError("Destination tracker links changed. Review both books.");
    const copiedById=new Map(copied.chapters.map(c=>[c.id,c]));
    for (const row of rows) {
      const chapter = copiedById.get(Number(row.target!.id));
      const positionRequired = row.source.lastPageRead > 0 && !row.source.isRead && !row.positionSkipped;
      const original=targets.get(Number(row.target!.id))!;
      if (!chapter || original.isRead && !chapter.isRead || original.isBookmarked && !chapter.isBookmarked ||
        !chapter.isRead && original.lastPageRead>chapter.lastPageRead || row.source.isRead && !chapter.isRead || row.source.isBookmarked && !chapter.isBookmarked
        || positionRequired && !chapter.isRead && (!Number.isSafeInteger(chapter.lastPageRead) || chapter.lastPageRead >= chapter.pageCount || chapter.lastPageRead < row.source.lastPageRead)) throw new MigrationError("Some copied chapter state was not confirmed. The copy can be retried.");
    }
    await receipt.stage("Copying notes"); guard();
    await copyMigrationNotes(backend, source, target, review.notes, () => guard());
    await receipt.stage("Copying extras"); guard();
    const {copyExtras}=await import("./migrationExtras");
    const requested=await copyExtras(review,data,rows,guard);
    checkLayout();
    if(data.layout) {
      useSettingsStore.getState().setMangaOverride(target.id,review.layout!,backend);
      if(JSON.stringify(readerLayout(backend,target.id))!==JSON.stringify(review.layout))
        throw new MigrationError("Reader settings were not confirmed.");
    }
    await receipt.stage("Verifying copy"); guard();
    if (mode === "replace") {
      await verifyMigrationSourceNote(backend, source, review.notes); guard();
      const current = await loadTitle(backend, source.id);
      if (snapshot(current) !== snapshot(source)) throw new MigrationError("The original progress changed during copying. Keep the original and refresh the review.");
      guard();
      const verified=await loadTitle(backend,target.id,false);
      guard();
      if(snapshot(verified)!==snapshot(copied))
        throw new MigrationError("The destination changed during copying. Check both entries.");

      const finalNotes=await loadMigrationNotes(backend,source,target);
      if(finalNotes.target.remote!==review.notes.value || finalNotes.target.local?.pending ||
         JSON.stringify(finalNotes.source)!==JSON.stringify(review.notes.source))
        throw new MigrationError("Notes changed during copying. Keep both entries.");
      if (!backend.isDemo && backend.libraryId) await assertLibrarySession(backend.serverBaseUrl,backend.libraryId);
      guard();
      await receipt.stage("Removing original"); guard();
      removalStarted = true;
      let removalAcknowledged=false;
      try {
        const removed = await sdk.ToggleMangaLibrary({ input: { id: source.id, patch: { inLibrary: false } } });
        if (removed.updateManga?.manga?.id !== source.id || removed.updateManga.manga.inLibrary !== false) throw Error();
        removalAcknowledged=true;
      } catch { /* Even a rejected response can follow a committed write. */ }
      {
        // A lost response can follow a successful mutation. Do not claim the original was kept.
        guard();
        const confirmed = await sdk.GetMigrationManga({ id: source.id }).catch(() => undefined);
        guard();
        if (!confirmed || confirmed.manga.id !== source.id || confirmed.manga.title!==source.title ||
            confirmed.manga.sourceId!==source.sourceId || confirmed.manga.url!==source.url ||
            typeof confirmed.manga.inLibrary!=="boolean")throw Error("Original membership is uncertain. Check Migration recovery.");
        if(!backend.isDemo && backend.libraryId)await assertLibrarySession(backend.serverBaseUrl,backend.libraryId);
        if (confirmed.manga.inLibrary) {
          if(!removalAcknowledged)throw Error("The removal response was lost. Check both entries later in Migration recovery before retrying.");
          await receipt.finish(); removalStarted = false;
          throw new MigrationError("The copy was verified, but the original is still in the library. Refresh the mapping to retry replacement.");
        }
      }
    }
    guard(); await receipt.finish();
    return { mode, requested, selected: rows.length, targetId: target.id, originalId: source.id };
  } catch (error) {
    if (error instanceof MigrationError && !removalStarted) throw error;
    throw new MigrationError(error instanceof Error ? error.message : "The migration could not be completed.", removalStarted ? "unknown" : "unchanged");
  }
}
