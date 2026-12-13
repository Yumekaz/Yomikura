import { useState } from "react";
import { ThemedSelect } from "../../components/ui/ThemedSelect";

// Only bound the rendered rows. Filter the complete catalog before paging.
export function useChapterGroups<T extends { id: number | string }>(
  chapters: readonly T[], scope: string, activeId?: number, disabled = false,
) {
  const [choice, choose] = useState({ scope: "", index: 0 });
  const size = chapters.length > 1000 ? 200 : Math.max(1, chapters.length);
  const count = Math.ceil(chapters.length / size);
  const initial = activeId == null ? 0 : Math.floor(chapters.findIndex(item => Number(item.id) === activeId) / size);
  const index = Math.max(0, Math.min(count - 1, choice.scope === scope ? choice.index : initial));
  const start = index * size;
  const change = (index: number) => choose({ scope, index });
  const pager = count > 1 && <div role="group" aria-label="Chapter ranges" className="flex items-center gap-2">
    <button type="button" className="yomi-icon-button" disabled={disabled || index === 0} aria-label="Previous range" onClick={() => change(index - 1)}>←</button>
    <ThemedSelect className="yomi-field" aria-label="Chapter range" value={String(index)} onValueChange={value => change(Number(value))} disabled={disabled}>
      {Array.from({ length: count }, (_, i) => <option key={i} value={i}>{i * size + 1}–{Math.min(chapters.length, (i + 1) * size)} of {chapters.length}</option>)}
    </ThemedSelect>
    <button type="button" className="yomi-icon-button" disabled={disabled || index === count - 1} aria-label="Next range" onClick={() => change(index + 1)}>→</button>
  </div>;
  return { index, pager, rows: count > 1 ? chapters.slice(start, start + size) : chapters };
}