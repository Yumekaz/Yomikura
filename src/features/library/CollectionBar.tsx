import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Plus, X } from "lucide-react";
import { useModalFocus } from "../../hooks/useModalFocus";
import { useSettingsStore } from "../../stores/useSettingsStore";
import "./collectionBar.css";

export interface Shelf { id: string; name: string; group?: string; disabled?: boolean }
interface Props {
  views: Shelf[];
  active: string;
  counts: Record<string, number | undefined>;
  select: (id: string | null) => void;
}

export function CollectionBar({ views, active, counts, select }: Props) {
  const strip = useRef<HTMLDivElement>(null);
  const previous = useRef<string>();
  const drag = useRef<{x: number; left: number; moved: boolean}>();
  const reduced = useSettingsStore(state => state.reducedMotion);
  const index = views.findIndex(view => view.id === active);
  const size = views.length;
  const shift = (step: number) => select(views[(index + step + size) % size].id || null);
  const signature = JSON.stringify([views,counts]);

  useLayoutEffect(() => {
    const rail = strip.current!;
    const cycle = () => rail.children[1].getBoundingClientRect().width;
    const selected = rail.querySelector<HTMLElement>('[aria-pressed=true]');
    if (!selected) return;
    const center = (instant: boolean) => {
      const item = selected.getBoundingClientRect(), box = rail.getBoundingClientRect();
      const delta = item.left + item.width / 2 - box.left - box.width / 2;
      const width = cycle();
      if (!width) return;
      const short = rail.toggleAttribute("data-short", width <= rail.clientWidth);
      // Cross the first/last boundary by one tab, then rebase on the identical middle set.
      const distance = instant || short ? delta : delta - Math.round(delta / width) * width;
      rail.scrollBy({ left: distance, behavior: instant || reduced || matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    };
    center(previous.current !== signature);
    previous.current = signature;
    let last = cycle() + rail.clientWidth;
    const observer = new ResizeObserver(() => {
      const next = cycle() + rail.clientWidth;
      if (next !== last) { last = next; center(true); }
    });
    observer.observe(rail);
    observer.observe(rail.children[1]);
    let timer = 0;
    const settle = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (drag.current) return;
        const width = cycle();
        const step = Math.floor((rail.scrollLeft + rail.clientWidth / 2) / width) - 1;
        if (step && width > rail.clientWidth) rail.scrollLeft -= step * width;
      }, 120);
    };
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.deltaX || !event.deltaY) return;
      event.preventDefault();
      rail.scrollLeft += event.deltaY * (event.deltaMode ? 28 : 1);
    };
    rail.addEventListener("wheel", wheel, { passive: false });
    rail.addEventListener("scroll", settle);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      rail.removeEventListener("scroll", settle);
      rail.removeEventListener("wheel", wheel);
    };
  }, [active, signature, reduced]);

  useLayoutEffect(() => {
    const target = strip.current!.closest<HTMLElement>(".yomi-library-page")!;
    let start: Touch | undefined;
    function begin(e: TouchEvent) {
      start = e.touches.length === 1 && (e.target as Element).closest(".yomi-bookshelf,.yomi-surface") && !(e.target as Element).closest(".yomi-library-tools") ? e.touches[0] : undefined;
    }
    function end(e: TouchEvent) {
      const point = e.changedTouches[0];
      if (!start || !point || point.identifier !== start.identifier) return;
      const dx = start.clientX - point.clientX;
      if (Math.abs(dx) > Math.max(66, Math.abs(point.clientY - start.clientY) * 2)) shift(dx > 0 ? 1 : -1);
      start = undefined;
    }

    const cancel = () => { start = undefined; };
    target.addEventListener("touchcancel", cancel);
    target.addEventListener("touchstart", begin, { passive: true });
    target.addEventListener("touchend", end);
    return () => { target.removeEventListener("touchcancel", cancel); target.removeEventListener("touchstart", begin); target.removeEventListener("touchend", end); };
  });

  return <div className="yomi-shelf-collection">
    <button aria-label="Previous collection" data-tooltip="" onClick={() => shift(-1)}><ChevronDown /></button>
    <div className="collection-strip" ref={strip} role="group" aria-label="Library views"
      onKeyDown={e => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
        e.preventDefault();
        const next = e.key === "Home" ? 0 : e.key === "End" ? size - 1 : (index + (e.key === "ArrowRight" ? 1 : -1) + size) % size;
        (strip.current!.children[1].children[next] as HTMLElement).focus({preventScroll:true});
        select(views[next].id || null);
      }}
      onPointerDown={e => {
        if ((e.target as Element).closest('[aria-hidden=true]')) e.preventDefault();
        drag.current = e.pointerType === "mouse" && e.button === 0 ? {x:e.clientX, left:e.currentTarget.scrollLeft, moved:false} : undefined;
      }}
      onPointerMove={e => {
        const d = drag.current;
        if (!d || !e.buttons || Math.abs(e.clientX - d.x) < 5 && !d.moved) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        d.moved = true;
        e.currentTarget.scrollLeft = d.left + d.x - e.clientX;
      }}
      onPointerUp={() => { drag.current = undefined; }}
      onPointerCancel={() => { drag.current = undefined; }}>
      {[-1,0,1].map(copy => <div key={copy} aria-hidden={!!copy}>
        {views.map(({id,name}) => <button key={id} aria-label={name} data-tooltip={name}
          tabIndex={copy || (index < 0 ? id !== "" : id !== active) ? -1 : 0}
          data-current={active === id || undefined} aria-pressed={copy ? undefined : active === id} onClick={() => select(id || null)}>
          <span>{name}</span><small>{counts[id]}</small>
        </button>)}
      </div>)}
    </div>
    <button aria-label="Next collection" data-tooltip="" onClick={() => shift(1)}><ChevronDown /></button>
  </div>;
}

export function CollectionPicker({views, active, counts, select, manage}: Props & {manage?: () => void}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const close = () => { setOpen(false); setQuery(""); };
  const modal = useModalFocus(open, close, input);
  useLayoutEffect(() => {
    if (open) modal.ref.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:"nearest"});
  }, [open, active, modal.ref]);
  const results = views.filter(v => v.name.toLowerCase().includes(query.trim().toLowerCase()));
  const current = views.find(v => v.id === active);
  return <>
    <button className="shelf-picker" role="combobox" aria-label="Collection" aria-haspopup="dialog" aria-expanded={open}
      aria-controls={open ? "collection-menu" : undefined} data-value={active} onClick={() => setOpen(true)}
      onKeyDown={e => { if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); } }}>
      <i aria-hidden="true" /><span>Collections</span><ChevronDown /><span className="sr-only">{current?.name}</span>
    </button>
    {open && createPortal(<div className="collection-shade" onClick={e => { if (e.target === e.currentTarget) close(); }}>
      <div {...modal} id="collection-menu" role="dialog" aria-modal="true" aria-label="Collections" className="collection-menu"
        onKeyDown={e => {
          modal.onKeyDown(e);
          if (e.defaultPrevented || !["ArrowDown","ArrowUp","Home","End","Enter"].includes(e.key)) return;
          const options = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role=option]:enabled'));
          const pos = options.indexOf(e.target as HTMLButtonElement);
          if (pos < 0 && e.target !== input.current) return;
          if (e.key === "Enter") { if (pos < 0) { e.preventDefault(); options[0]?.click(); } return; }
          if (pos < 0 && query && (e.key === "Home" || e.key === "End")) return;
          e.preventDefault();
          const from = pos < 0 ? options.findIndex(el => el.dataset.value === active) : pos;
          const n = options.length;
          options[e.key === "Home" ? 0 : e.key === "End" ? n-1 : (from + (e.key === "ArrowUp" ? -1 : 1) + n) % n]?.focus();
        }}>
        <header><h2>Collections</h2><button aria-label="Close collections" onClick={close}><X /></button></header>
        <input ref={input} value={query} onChange={e => setQuery(e.target.value)} type="search" className="yomi-field" placeholder="Find a collection…" aria-label="Find a collection" />
        <div role="listbox" aria-label="Collection">
          {[...new Set(results.map(v=>v.group))].map(group => <div role="group" aria-label={group ?? "Library"} key={group ?? ""}>
            {group && <h3>{group}</h3>}
            {results.filter(v=>v.group===group).map(v=><button key={v.id} role="option" data-value={v.id} aria-label={v.name}
              disabled={v.disabled} aria-selected={active===v.id} onClick={() => { close(); select(v.id || null); }}>
              {v.name}<span>{counts[v.id]}</span>
            </button>)}
          </div>)}
          {!results.length && <p>No matching collections</p>}
        </div>
        {manage && <button className="shelf-create" onClick={() => { close(); manage(); }}><Plus />New collection</button>}
      </div>
    </div>,document.body)}
  </>;
}
