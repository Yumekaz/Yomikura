import {useChapterGroups} from "../../features/manga/useChapterGroups";
import {trackerChoices} from "./mangaMigration";
import { Link } from "react-router-dom";
import type { MigrationData, MigrationReview } from "./mangaMigration";

export function MigrationReviewPanel({ review, selected, onSelected, replace, onReplace, canReplace, onExecute, onRefresh, onSearch, data, onData, onShowEntry, approveLabel }: {
  review: MigrationReview; selected: Set<number>; onSelected: (selected: Set<number>) => void;
  replace: boolean; onReplace: (replace: boolean) => void; canReplace: boolean;
  onExecute: () => void; onRefresh: () => void; onSearch: () => void;
  data: MigrationData; onData: (data: MigrationData) => void;
  onShowEntry: () => void;
  approveLabel?: string;
}) {
  const {rows:shown,pager}=useChapterGroups(review.rows.map(row=>({...row,id:row.source.id})),String(review.target.id));
  const links=trackerChoices(review.source,review.target);
  const matches = review.rows.filter((row) => row.status === "matched").length;
  const unmatched = review.rows.filter((row) => row.status === "unmatched").length;
  const ambiguous = review.rows.filter((row) => row.status === "ambiguous").length;
  const unresolved=review.prior.some(row=>row.stage==="Removing original");
  const canCopy = !unresolved && (!review.prior.length || data.reconcile) && (data.chapters || data.categories) && (!data.chapters || matches > 0 && review.target.chapters.length > 0 && selected.size > 0);
  return <div className="space-y-4">
    <div><h3 className="text-sm font-semibold text-slate-100">Review: {review.source.title} → {review.target.title}</h3><p className="mt-2 text-sm text-slate-400">{matches} matched · {unmatched} unmatched · {ambiguous} ambiguous</p></div>
    <fieldset className="rounded-xl border border-white/10 p-4"><legend className="px-1 text-sm font-semibold text-slate-200">Select data to include</legend><div className="flex flex-wrap gap-6 text-sm text-slate-200"><label className="flex items-center gap-2"><input type="checkbox" checked={data.chapters} onChange={(event) => onData({ ...data, chapters: event.target.checked })} />Chapters</label><label className="flex items-center gap-2"><input type="checkbox" checked={data.categories} onChange={(event) => onData({ ...data, categories: event.target.checked })} />Categories</label></div><p className="mt-3 text-xs text-slate-400">Chapter data includes read status, bookmarks and safely matched reading positions. Categories are merged with the destination.</p></fieldset>
    {review.backend.libraryId && <fieldset className="space-y-3 rounded-xl border border-white/10 p-4 text-sm">
      <legend>Optional copies</legend>
      {review.layout && <label className="block"><input type="checkbox" checked={!!data.layout} onChange={e=>onData({...data,layout:e.target.checked})}/> Copy saved reader layout · {review.layout.readerMode??"Default mode"} (excludes automatic downloads)</label>}
      {!!review.deviceIds.length && data.chapters && <label className="block"><input type="checkbox" checked={!!data.device} onChange={e=>onData({...data,device:e.target.checked})}/> Queue fresh device copies of selected matches ({review.deviceIds.length} saved originals). Check Downloads separately.</label>}
      {!!links.length && <div className="space-y-1"><strong>Tracker links</strong>
        {links.map(({link,reason})=><p key={link.id}>{link.tracker.name} · {link.title} · {link.private?"Private · ":""}{reason || "Link on the destination first"}</p>)}
        {links.some(entry=>entry.reason!=="Already linked") && <p>Copy and keep the original. Review Tracking on the destination before replacing. No links are changed.</p>}
      </div>}
      <p className="text-xs text-slate-300">{review.source.chapters.filter(ch=>ch.isDownloaded).length} server downloads · {review.deviceIds.length} device copies. Original downloads and tracker links stay in place. Review any pending saves in Downloads.</p>
    </fieldset>}
    {!review.guarded && <p className="text-xs text-amber-200">This server cannot check for simultaneous edits. Partial page positions will stay on the original.</p>}
    <p className="text-xs text-slate-300">If KOReader Sync is enabled on your server, it can also receive copied reading progress.</p>
    {unresolved ? <p role="alert">An earlier removal is uncertain. Check both entries in Settings → Advanced → Migration recovery.</p>
      : !!review.prior.length && <div className="space-y-2 rounded-lg border border-amber-300/40 p-3 text-sm">
        <strong>Earlier transfer · {review.prior[0].stage}</strong>
        <p>Original {review.source.inLibrary?"in library":"outside library"} · Destination {review.target.inLibrary?"in library":"outside library"}</p>
        <p>{review.rows.filter(row=>row.target && !Object.keys(row.patch).length).length} matches need no chapter changes. Wait for any server activity to finish before retrying.</p>
        <label><input type="checkbox" checked={!!data.reconcile} onChange={e=>onData({...data,reconcile:e.target.checked})}/> I reviewed both entries and want to retry</label>
      </div>}
    {!canCopy && !review.prior.length && <p role="alert" className="text-sm text-amber-200">Choose data to include. Chapter transfers need at least one safely matched chapter; you can copy categories alone.</p>}
    {data.chapters && <div className="space-y-2" aria-label="Chapter mapping">
      {pager}
      {shown.map((row) => <div key={String(row.source.id)} className="rounded-lg border border-white/10 bg-ink-950/30 p-3 text-sm text-slate-300">
        <label className="flex items-start gap-3"><input type="checkbox" aria-label={`Copy ${row.source.name}`} disabled={row.status !== "matched"} checked={selected.has(Number(row.source.id))} onChange={(event) => {
          const next = new Set(selected); if (event.target.checked) next.add(Number(row.source.id)); else next.delete(Number(row.source.id)); onSelected(next);
        }} /><span>{row.source.name} → {row.target?.name ?? (row.status === "ambiguous" ? "Ambiguous match; no state will be copied" : "No match; no state will be copied")}</span></label>
        {(row.source.scanlator || row.target?.scanlator) && <small>{row.source.scanlator||"Unknown"} → {row.target?.scanlator||"Unknown"}</small>}
        {row.positionSkipped && <p className="mt-2 text-xs text-amber-200">Page position will stay unchanged because page counts differ or are unknown, translation groups differ, or the server cannot guard the position. Read status and bookmarks can still be copied.</p>}
      </div>)}
    </div>}
    <p className="text-xs text-slate-400">Existing destination completion and bookmarks are preserved. Existing destination settings and tracker links are kept. Notes are retained with both entries for recovery.</p>
    {review.notes.value && <details className="rounded-lg border border-white/10 p-3 text-sm text-slate-300"><summary>Notes to keep with the destination</summary><p className="mt-3 max-h-48 overflow-auto whitespace-pre-wrap">{review.notes.value}</p><p className="mt-2 text-xs text-slate-400">Existing notes and unsynced versions are preserved together. The original note stays with its book.</p></details>}
    <label className="flex items-center gap-3 text-sm text-slate-300"><input type="checkbox" checked={replace} disabled={!canReplace} onChange={(event) => onReplace(event.target.checked)} />Replace original in library</label>
    {!canReplace && <p className="text-xs text-slate-400">Replacement requires every chapter to match, selected reading data, original collections and compatible tracker links. You can copy the available selection and keep the original.</p>}
    <div className="flex flex-wrap gap-3"><button type="button" disabled={!canCopy} onClick={onExecute} className={`yomi-button ${replace ? "yomi-button-danger" : "yomi-button-primary"}`}>{approveLabel ?? (replace ? "Copy and replace original" : "Copy and keep original")}</button><Link to={`/manga/${review.source.id}`} onClick={onShowEntry} className="yomi-button yomi-button-secondary">Show entry</Link><button type="button" onClick={onRefresh} className="yomi-button yomi-button-secondary">Refresh mapping</button><button type="button" onClick={onSearch} className="yomi-button yomi-button-secondary">Choose another title</button></div>
  </div>;
}
