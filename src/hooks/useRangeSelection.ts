import { useRef, useState } from "react";

export function useRangeSelection<T extends string | number>(ids: readonly T[], view: string) {
  const [selected, setSelected] = useState<Set<T>>(() => new Set());
  const anchor = useRef<{ id: T; view: string }>();
  const visible = ids.filter((id) => selected.has(id));
  const allVisible = ids.length > 0 && visible.length === ids.length;

  const toggle = (id: T, extend = false) => {
    const previous = anchor.current;
    anchor.current = { id, view };
    setSelected((current) => {
      const next = new Set(current);
      if (extend) {
        const start = previous?.view === view && current.has(previous.id) ? ids.indexOf(previous.id) : -1;
        const end = ids.indexOf(id);
        if (start < 0 || end < 0) next.add(id);
        else for (const item of ids.slice(Math.min(start, end), Math.max(start, end) + 1)) next.add(item);
      } else if (!next.delete(id)) next.add(id);
      return next;
    });
  };

  const toggleVisible = () => {
    anchor.current = undefined;
    setSelected((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (allVisible) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  };

  const remove = (applied: T[]) => {
    anchor.current = undefined;
    const appliedIds = new Set(applied);
    setSelected((current) => new Set([...current].filter((id) => !appliedIds.has(id))));
  };

  const clear = () => {
    anchor.current = undefined;
    setSelected(new Set());
  };

  const replaceVisible = (range: readonly T[]) => {
    anchor.current = undefined;
    const shown = new Set(ids);
    setSelected(current => new Set([...current].filter(id => !shown.has(id)).concat(range.filter(id => shown.has(id)))));
  };
  return { selected, visible, allVisible, toggle, toggleVisible, remove, clear, replaceVisible };
}

export function rangeKey(event: React.KeyboardEvent) {
  if (!event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || ![" ", "Enter"].includes(event.key)) return false;
  event.preventDefault();
  return !event.repeat;
}
