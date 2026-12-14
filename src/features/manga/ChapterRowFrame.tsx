import { useSettingsStore } from "../../stores/useSettingsStore";
import { MoreHorizontal } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "../../hooks/useTranslation";
export function ChapterRowFrame({ name, selected, selecting, read, bookmarked, busy, onRead, onBookmark, onSelect, onSaveToDevice, onRemove, onClear, onRange, children }: { name: string; selected: boolean; selecting: boolean; read: boolean; bookmarked: boolean; busy: boolean; onRead: () => void; onBookmark: () => void; onSelect: () => void; onSaveToDevice?: () => void; onRemove?: () => void; onClear?: () => void; onRange?: (mode: "previous" | "next" | "below") => void; children: ReactNode }) {
  const { t } = useTranslation();
  const {swipeRight,swipeLeft} = useSettingsStore(s => s.experience.reader);
  const swipe = (dx:number) => dx > 0 ? swipeRight : swipeLeft;
  const root = useRef<HTMLDivElement>(null), menu = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false), [drag, setDrag] = useState(0);
  const [menuPosition, setMenuPosition] = useState<{ top: number; left: number } | null>(null);
  const start = useRef<{ x: number; y: number; id: number }>();
  const hold = useRef<number>();
  const stopHold = () => window.clearTimeout(hold.current);
  useEffect(() => stopHold, [busy, selecting]);
  const suppressClick = useRef(0);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node) && !menu.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside); return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  useLayoutEffect(() => {
    if (!open || selecting) return;
    const position = () => {
      if (!trigger.current || !menu.current) return;
      const anchor = trigger.current.getBoundingClientRect();
      const popup = menu.current.getBoundingClientRect();
      const margin = 8;
      const below = anchor.bottom + margin;
      const top = below + popup.height <= window.innerHeight - margin ? below : Math.max(margin, anchor.top - popup.height - margin);
      const left = Math.max(margin, Math.min(anchor.right - popup.width, window.innerWidth - popup.width - margin));
      setMenuPosition({ top, left });
    };
    position();
    // The initial popup is transparent rather than visibility:hidden so its
    // first action can receive focus before the positioned frame is painted.
    menu.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => { window.removeEventListener("resize", position); window.removeEventListener("scroll", position, true); };
  }, [open, selecting]);
  const close = () => { setOpen(false); trigger.current?.focus(); };
  return <div ref={root}
    onPointerDownCapture={event => {
      stopHold();
      if (!event.isPrimary) { start.current = undefined; setDrag(0); return; }
      if (event.pointerType !== "touch" || busy || selecting || (event.target as Element).closest("button,input")) return;
      hold.current = window.setTimeout(() => {
        start.current = undefined;
        suppressClick.current = Date.now() + 800;
        setOpen(true);
      }, 520);
    }}
    onPointerUpCapture={stopHold} onPointerCancelCapture={stopHold}
    onPointerMoveCapture={event => {
      const p = start.current;
      if (p && Math.hypot(p.x - event.clientX, p.y - event.clientY) > 10) stopHold();
    }} aria-busy={busy} className={`yomi-chapter-row ${selected ? "is-selected" : ""} ${open ? "has-open-menu" : ""}`} onContextMenu={(event) => { if (!selecting && !busy) { event.preventDefault(); stopHold(); start.current = undefined; setOpen(true); } }} onKeyDown={(event) => { if (!selecting && (event.key === "ContextMenu" || event.shiftKey && event.key === "F10")) { event.preventDefault(); setOpen(true); } }}
    onPointerDown={(event) => { if (event.isPrimary && event.pointerType === "touch" && !selecting && !busy && !(event.target as Element).closest("button,input")) start.current = { x: event.clientX, y: event.clientY, id: event.pointerId }; }}
    onPointerMove={(event) => { const initial = start.current; if (!initial || initial.id !== event.pointerId) return; const x = event.clientX - initial.x, y = event.clientY - initial.y; if (swipe(x) !== "off" && Math.abs(x) > 25 && Math.abs(x) > Math.abs(y) * 1.5) { event.currentTarget.setPointerCapture(event.pointerId); setDrag(Math.max(-100, Math.min(100, x))); } }}
    onPointerUp={(event) => { const initial = start.current; start.current = undefined; setDrag(0); if (!initial || initial.id !== event.pointerId) return; const x = event.clientX - initial.x, y = event.clientY - initial.y; if (Math.abs(x) >= 75 && Math.abs(x) > Math.abs(y) * 1.5) { suppressClick.current = Date.now() + 400; if (busy || selecting) return; const action = swipe(x); if (action === "read") onRead(); else if (action === "bookmark") onBookmark(); else if (action === "select") onSelect(); } }}
    onPointerCancel={() => { start.current = undefined; setDrag(0); }} onClickCapture={(event) => { if (Date.now() < suppressClick.current) { event.preventDefault(); event.stopPropagation(); } }}>
    {drag !== 0 && <span className={`yomi-chapter-swipe-hint ${swipe(drag) === "read" ? "is-read-action" : ""}`} aria-hidden="true">{t(swipe(drag) === "select" ? "chapter_select_one" : swipe(drag) === "read" ? read ? "mark_unread" : "mark_read" : bookmarked ? "chapter_remove_bookmark" : "bookmark_chapter")}</span>}
    <div className="yomi-chapter-row-body" style={drag ? { transform: `translateX(${drag}px)` } : undefined}>{children}</div>
    {!selecting && <button ref={trigger} type="button" disabled={busy} className="yomi-icon-button yomi-chapter-more" aria-label={t("chapter_actions_for", { chapter: name })} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><MoreHorizontal /></button>}
    {open && !selecting && createPortal(<div ref={menu} className="yomi-context-menu yomi-chapter-context-menu" style={menuPosition ? { top: menuPosition.top, left: menuPosition.left, maxHeight:"85dvh", overflowY:"auto" } : { top: 0, left: 0, opacity: 0, pointerEvents: "none" }} role="menu" aria-label={t("chapter_actions_for", { chapter: name })} onKeyDown={(event) => { const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")]; if (["ArrowDown", "ArrowUp", "Home", "End", "Escape"].includes(event.key)) { event.preventDefault(); event.stopPropagation(); if (event.key === "Escape") close(); else { const current = items.indexOf(document.activeElement as HTMLButtonElement); const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : (current + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length; items[next]?.focus(); } } }} onBlur={(event) => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node) && event.relatedTarget !== trigger.current) setOpen(false); }}>
      <button type="button" role="menuitem" disabled={busy} onClick={() => { close(); onRead(); }}>{t(read ? "mark_unread" : "mark_read")}</button>
      <button type="button" role="menuitem" disabled={busy} onClick={() => { close(); onBookmark(); }}>{t(bookmarked ? "chapter_remove_bookmark" : "bookmark_chapter")}</button>
      {onClear && <button type="button" role="menuitem" disabled={busy} onClick={() => { close(); onClear(); }}>Clear page progress</button>}
      {onRemove && <button type="button" role="menuitem" disabled={busy} onClick={() => { close(); onRemove(); }}>Remove downloads…</button>}
      {onRange && (["previous","next","below"] as const).map((mode,i) => <button type="button" role="menuitem" disabled={busy} key={mode}
        onClick={() => { close(); onRange(mode); }}>{["Select previous unread","Select next 10","Select from here down"][i]}</button>)}
      {onSaveToDevice && <button type="button" role="menuitem" disabled={busy} onClick={() => { close(); onSaveToDevice(); }}>{t("save_on_device")}</button>}
      <button type="button" role="menuitem" onClick={() => { setOpen(false); onSelect(); }}>{t("chapter_select_one")}</button>
    </div>, root.current?.closest(".yomi-privacy-content") ?? document.body)}
  </div>;
}
