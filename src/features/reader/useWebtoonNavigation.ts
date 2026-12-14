import { useCallback, useEffect, useRef, useState } from "react";

export type ReaderCursor = { chapterId: number; pageIndex: number };
type LoadState = "loading" | "ready" | "error" | "unmounted";
type Anchor = ReaderCursor & { element: HTMLDivElement };
const key = (chapterId: number, pageIndex: number) => `${chapterId}:${pageIndex}`;

/** Stable wrapper anchors survive image virtualization and retain the owning chapter. */
export function useWebtoonNavigation(enabled: boolean, onSelect: (cursor: ReaderCursor, ready: boolean, endVisible?: boolean, offset?: number, deliberate?: boolean) => void, bottomInset: number, canNavigate: (target: EventTarget) => boolean) {
  const anchors = useRef(new Map<string, Anchor>());
  const visible = useRef(new Set<string>());
  const states = useRef(new Map<string, LoadState>());
  const observer = useRef<IntersectionObserver>();
  const callback = useRef(onSelect); callback.current = onSelect;
  const enabledRef = useRef(enabled); enabledRef.current = enabled;
  const footer = useRef(bottomInset); footer.current = bottomInset;
  const active = useRef<ReaderCursor | null>(null);
  const fraction = useRef(0);
  const frame = useRef<number>();
  const jumpFrame = useRef<number>();
  const layoutVersion = useRef(0);
  const pending = useRef<(ReaderCursor & { fraction?: number; started: number; version: number; stable: number }) | null>(null);
  const [target, setTarget] = useState<ReaderCursor | null>(null);
  const [headerInset, setHeaderInset] = useState(80);
  const [headerHeight, setHeaderHeight] = useState(58);
  const inset = useRef(80);
  const headerObserver = useRef<ResizeObserver>();

  const focusLine = () => Math.min(window.innerHeight - footer.current - 20, inset.current + Math.min(120, Math.max(20, (window.innerHeight - inset.current - footer.current) / 4)));
  const intent = useRef(false);
  const scrolled = useRef(false);
  const chooseVisible = useCallback(() => {
    if (!enabledRef.current || pending.current) return;
    const line = focusLine();
    const nearby = new Set(visible.current);
    // Intersection entries may lag behind a just-applied jump or resize.
    if (active.current) nearby.add(key(active.current.chapterId, active.current.pageIndex));
    const candidates = [...nearby].map((id) => anchors.current.get(id)).filter((item): item is Anchor => !!item)
      .map((item) => ({ ...item, rect: item.element.getBoundingClientRect() })).filter((item) => item.rect.bottom > inset.current && item.rect.top < window.innerHeight - footer.current);
    // A tall page can still occupy almost the entire viewport when the
    // reading line falls in the gap just below it.
    const distance = (rect: DOMRect) => Math.max(rect.top - line, line - rect.bottom, 0);
    const selected = candidates.find((item) => item.rect.top <= line && item.rect.bottom > line)
      ?? candidates.sort((a, b) => distance(a.rect) - distance(b.rect))[0];
    if (!selected) return;
    active.current = { chapterId: selected.chapterId, pageIndex: selected.pageIndex };
    fraction.current = Math.max(0, Math.min(1, (line - selected.rect.top) / Math.max(1, selected.rect.height)));
    const moved = scrolled.current;
    scrolled.current = false;
    callback.current(active.current, states.current.get(key(selected.chapterId, selected.pageIndex)) === "ready", selected.rect.bottom <= window.innerHeight - footer.current + 2,
      moved && selected.rect.height > window.innerHeight ? fraction.current : undefined, moved && intent.current);
    if (moved) intent.current = false;
  }, []);
  const onLayout = useCallback(() => {
    layoutVersion.current += 1;
    cancelAnimationFrame(frame.current ?? 0);
    frame.current = requestAnimationFrame(chooseVisible);
  }, [chooseVisible]);
  useEffect(onLayout, [bottomInset, onLayout]);
  const onAnchor = useCallback((chapterId: number, pageIndex: number, element: HTMLDivElement | null) => {
    const id = key(chapterId, pageIndex);
    const old = anchors.current.get(id);
    if (old) observer.current?.unobserve(old.element);
    if (!element) { anchors.current.delete(id); visible.current.delete(id); return; }
    anchors.current.set(id, { chapterId, pageIndex, element });
    observer.current?.observe(element);
    onLayout();
  }, [onLayout]);

  const finish = useCallback(() => {
    pending.current = null; setTarget(null);
    cancelAnimationFrame(jumpFrame.current ?? 0);
    onLayout();
  }, [onLayout]);
  const jump = useCallback((chapterId: number, pageIndex: number, offset?: number) => {
    if (!enabledRef.current) return;
    cancelAnimationFrame(jumpFrame.current ?? 0);
    intent.current = false;
    const request = { chapterId, pageIndex, fraction: offset, started: performance.now(), version: layoutVersion.current, stable: 0 };
    pending.current = request; setTarget({ chapterId, pageIndex });
    active.current = { chapterId, pageIndex };
    fraction.current = offset ?? 0;
    const align = () => {
      if (pending.current !== request || !enabledRef.current) return;
      const anchor = anchors.current.get(key(chapterId, pageIndex));
      if (anchor) {
        const rect = anchor.element.getBoundingClientRect();
        // Scroll offsets are rounded to device pixels. Keep the reading line
        // just inside the requested page when retaining a position at its edge.
        const edge = Math.min(2, rect.height / 2);
        const placement = request.fraction === undefined ? -inset.current
          : Math.min(rect.height - edge, Math.max(edge, rect.height * request.fraction)) - focusLine();
        const desired = window.scrollY + rect.top + placement;
        if (Math.abs(window.scrollY - Math.max(0, desired)) > 1) window.scrollTo({ top: Math.max(0, desired), behavior: "instant" });
        const current = anchor.element.getBoundingClientRect();
        const state = states.current.get(key(chapterId, pageIndex));
        const bottom = window.innerHeight - footer.current;
        if (current.bottom > inset.current && current.top < bottom) callback.current({ chapterId, pageIndex }, state === "ready", current.bottom <= bottom + 2);
        const waitingBefore = [...anchors.current.values()].some((item) => states.current.get(key(item.chapterId, item.pageIndex)) === "loading"
          && !!(item.element.compareDocumentPosition(anchor.element) & Node.DOCUMENT_POSITION_FOLLOWING));
        // The wrapper may still have the previous width's placeholder height
        // while React commits the image layout after ResizeObserver runs.
        const content = anchor.element.firstElementChild;
        const resizing = state === "ready" && request.fraction !== undefined && content && (
          Math.abs(Math.max(100, content.getBoundingClientRect().height) - current.height)>1 ||
          [...content.querySelectorAll<HTMLElement>(".yomi-reader-image-viewport")].some(frame=>
            Math.abs(frame.offsetWidth - anchor.element.clientWidth)>1));
        request.stable = !resizing && request.version === layoutVersion.current ? request.stable + 1 : 0;
        request.version = layoutVersion.current;
        if ((state === "ready" || state === "error") && !waitingBefore && request.stable >= 2) { finish(); return; }
      }
      if (performance.now() - request.started > 12_000) { finish(); return; }
      jumpFrame.current = requestAnimationFrame(align);
    };
    jumpFrame.current = requestAnimationFrame(align);
  }, [finish]);
  const realign = useCallback(() => {
    const cursor = active.current;
    if (cursor && !pending.current) jump(cursor.chapterId, cursor.pageIndex, fraction.current);
  }, [jump]);

  const onImageState = useCallback((chapterId: number, pageIndex: number, state: LoadState) => {
    states.current.set(key(chapterId, pageIndex), state);
    onLayout();
  }, [onLayout]);
  const onHeaderRef = useCallback((element: HTMLDivElement | null) => {
    headerObserver.current?.disconnect();
    if (!element) return;
    const measure = () => {
      const height = Math.ceil(element.getBoundingClientRect().height);
      setHeaderHeight(height);
      const next = height + 8;
      if (next > inset.current) { inset.current = next; setHeaderInset(next); onLayout(); }
    };
    headerObserver.current = new ResizeObserver(measure); headerObserver.current.observe(element); measure();
  }, [onLayout]);

  useEffect(() => {
    if (!enabled) { finish(); return; }
    observer.current = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const id = key(Number((entry.target as HTMLElement).dataset.readerChapter), Number((entry.target as HTMLElement).dataset.readerPage));
        if (entry.isIntersecting) visible.current.add(id); else visible.current.delete(id);
      }
      onLayout();
    }, { threshold: 0 });
    for (const anchor of anchors.current.values()) observer.current.observe(anchor.element);
    const cancel = (event: Event) => {
      if (!event.target || !canNavigate(event.target)) return;
      if (event instanceof KeyboardEvent && !/^(Arrow(Up|Down)|Page(Up|Down)|Home|End| )$/.test(event.key)) return;
      if (event instanceof KeyboardEvent || event.type === "touchmove") intent.current = true;
      if (pending.current) finish();
    };
    const wheel = (event: WheelEvent) => {
      // Fixed bars outside the scrollable settings panel still pass vertical
      // wheel movement to the document.
      if (event.deltaY && !event.ctrlKey && event.target instanceof Element
        && !event.target.closest(".yomi-reader-panel,[role=listbox],[role=dialog]")) {
        intent.current = true;
        if (pending.current) finish();
      }
    };
    const onScroll = () => { scrolled.current = !pending.current; onLayout(); };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", realign);
    window.addEventListener("wheel", wheel, { passive: true });
    window.addEventListener("touchmove", cancel, { passive: true });
    window.addEventListener("touchstart", cancel, { passive: true });
    window.addEventListener("pointerdown", cancel, true);
    window.addEventListener("keydown", cancel, true);
    return () => {
      observer.current?.disconnect(); visible.current.clear();
      cancelAnimationFrame(frame.current ?? 0); cancelAnimationFrame(jumpFrame.current ?? 0);
      window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", realign);
      window.removeEventListener("touchmove", cancel);
      window.removeEventListener("wheel", wheel); window.removeEventListener("touchstart", cancel);
      window.removeEventListener("pointerdown", cancel, true); window.removeEventListener("keydown", cancel, true);
    };
  }, [enabled, finish, realign, onLayout, canNavigate]);
  useEffect(() => () => headerObserver.current?.disconnect(), []);
  return { jump, intent, realign, cancel: finish, target, onAnchor, onLayout, onImageState, onHeaderRef, headerInset, headerHeight };
}
