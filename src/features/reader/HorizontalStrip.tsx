import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { ReaderChapter } from "./readerChapter";

type Props = {
  chapters: ReaderChapter[];
  chapterId: number;
  page: number;
  rtl: boolean;
  gap: number;
  preload: number;
  zoom: number;
  blocked: boolean;
  render: (owner: ReaderChapter, index: number) => ReactNode;
  select: (chapterId: number, index: number) => boolean;
};

// Equal tracks keep the cursor stable while artwork decodes. Leave half a
// viewport at each end so even the first and last pages can be centered.
export default function HorizontalStrip({ chapters, chapterId, page, rtl, gap, preload, zoom, blocked, render, select }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: innerWidth, height: innerHeight });
  const drag = useRef<{ id: number; x: number; start: number }>();
  const moved = useRef(false);
  const inputUntil = useRef(0);
  const allowScroll = () => { inputUntil.current = Date.now()+500; };
  const selected = useRef<number>();
  const direction = rtl ? -1 : 1;
  const width = Math.min(size.width, Math.ceil(size.height * .76));
  const step = width + gap;
  const margin = (size.width - width) / 2;
  const visible = Math.ceil(margin / step);
  let total = 0, center = 0;
  const starts = chapters.map(chapter => {
    const start = total;
    if (chapter.id === chapterId) center = start + page;
    total += chapter.pages.length;
    return start;
  });
  const chapterAt = (index: number) => {
    let i = starts.length - 1;
    while (i > 0 && index < starts[i]) i--;
    return { owner: chapters[i], index: index - starts[i] };
  };
  useLayoutEffect(() => {
    const node = root.current!;
    const observer = new ResizeObserver(() => {
      if (node.clientWidth && node.clientHeight) setSize({ width: node.clientWidth, height: node.clientHeight });
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const lastStep = useRef(0);
  useLayoutEffect(() => {
    const node = root.current!;
    if (selected.current !== center || lastStep.current !== direction * step) {
      inputUntil.current = 0;
      node.scrollLeft = direction * center * step;
      lastStep.current = direction * step;
      selected.current = center;
    }
  }, [center, direction, step, size.width]);

  useLayoutEffect(() => {
    const node = root.current!;
    const wheel = (event: WheelEvent) => {
      if (blocked || zoom > 1 || event.ctrlKey || event.metaKey || event.shiftKey || event.deltaX || !event.deltaY) return;
      const delta = direction * event.deltaY * (event.deltaMode === 1 ? 20 : event.deltaMode === 2 ? step : 1);
      const before = node.scrollLeft;
      node.scrollLeft += delta;
      if (node.scrollLeft !== before) event.preventDefault();
    };
    node.addEventListener("wheel", wheel, { passive: false });
    return () => node.removeEventListener("wheel", wheel);
  }, [direction, step, blocked, zoom]);

  const tiles: ReactNode[] = [];
  for (let i=Math.max(0, center-visible-Math.min(preload,1)); i<=Math.min(total-1,center+visible+Math.min(3,preload)); i++) {
    const item = chapterAt(i);
    tiles.push(<div key={item.owner.id + ":" + item.index} dir="ltr"
      data-flow-chapter={item.owner.id} data-flow-page={item.index}
      style={{position:"absolute", top:0, width, [rtl ? "right" : "left"]:margin+i*step}}>
      {render(item.owner,item.index)}
    </div>);
  }
  return <div ref={root} dir={rtl ? "rtl" : "ltr"} data-horizontal-strip=""
    style={{ width:"100%", height:"100dvh", overflowX:"auto", overflowY:"hidden",
      overscrollBehaviorX:"contain", scrollbarWidth:"none", overflowAnchor:"none", cursor:zoom>1?"zoom-out":"grab" }}
    onFocusCapture={()=>{inputUntil.current=0;}}
    onKeyDownCapture={()=>{inputUntil.current=0;}}
    onWheelCapture={event=>{ if (!event.ctrlKey && !event.metaKey) allowScroll(); }}
    onTouchMove={event=>{ if(event.touches.length===1) allowScroll(); }}
    onScroll={event => {
      const node = event.currentTarget;
      if (node.clientWidth !== size.width || node.clientHeight !== size.height) return;
      const index = Math.min(total-1,Math.max(0,Math.round(direction * node.scrollLeft / step)));
      if (blocked || zoom>1 || document.hidden || !document.hasFocus() || Date.now() > inputUntil.current) { node.scrollLeft = direction*center*step; return; }
      allowScroll();
      if (index === selected.current) return;
      const item = chapterAt(index);
      if (select(item.owner.id, item.index)) selected.current = index;
      else node.scrollLeft = direction * center * step;
    }}
    onPointerDown={event => {
      moved.current = false;
      if (blocked || zoom > 1 || event.button || event.pointerType !== "mouse" || (event.target as Element).closest("button,a")) return;
      drag.current = { id:event.pointerId, x:event.clientX, start:event.currentTarget.scrollLeft };
    }}
    onPointerMove={event => {
      const start = drag.current;
      if (!start || event.pointerId !== start.id || !event.buttons) return;
      if (!moved.current && Math.abs(event.clientX-start.x)<6) return;
      allowScroll();
      moved.current = true;
      event.currentTarget.setPointerCapture(start.id);
      event.currentTarget.scrollLeft = start.start + start.x - event.clientX;
    }}
    onPointerUp={()=>{drag.current=undefined;}} onPointerCancel={()=>{drag.current=undefined;}}
    onClickCapture={event=>{ if(moved.current){ event.preventDefault(); event.stopPropagation(); moved.current=false; } }}>
    <div style={{position:"relative",width:size.width+Math.max(0,total-1)*step,height:"100%"}}>{tiles}</div>
  </div>;
}
