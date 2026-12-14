import type { PageSpread } from "../../stores/useSettingsStore";
import { layoutDefaults, type PageLayout } from "../../stores/readerExperience";

// Hints never change a saved mode. Ambiguous tags keep the reader's selected default.
export function stripTags(tags?: readonly string[] | null) {
  const names = tags?.map(tag => tag.trim().toLowerCase().replace(/[ -]/g, "")) ?? [];
  return !names.some(tag => ["manga","comic","comics"].includes(tag)) &&
    names.some(tag => ["webtoon","longstrip","manhwa","manhua"].includes(tag));
}

export function pageLayout(settings: PageLayout, book?: Partial<PageLayout>): PageLayout {
  const value = { ...settings, ...book };
  return {
    continuous: value.continuous === true,
    isolateWide: value.isolateWide === true,
    swapPages: value.swapPages === true,
    gutter: Number.isFinite(value.gutter) ? Math.max(0,Math.min(48,value.gutter)) : layoutDefaults.gutter,
    stripWidth: value.stripWidth === 0 ? 0 : Number.isFinite(value.stripWidth)
      ? Math.max(240,Math.min(2400,value.stripWidth)) : layoutDefaults.stripWidth,
  };
}

// Pair in source order. Reversing a spread is presentation only.
export function spreadAt(page:number, size:number, mode:PageSpread, wide?:(i:number)=>boolean) {
  if (mode === "SINGLE" || !size) return {idxA:page, idxB:null, previous:page-1};
  let previous = -1;
  for (let i=0; i<size;) {
    const pair = !(i===0 && mode==="DOUBLE_COVER") && i+1<size && !wide?.(i) && !wide?.(i+1);
    if (page===i || pair && page===i+1) return {idxA:i,idxB:pair ? i+1 : null,previous};
    previous = i;
    i += pair ? 2 : 1;
  }
  return {idxA:page,idxB:null,previous};
}
