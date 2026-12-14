import { MoreHorizontal } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

export function HistoryRowMenu({ title, children }: { title: string; children: (close: () => void) => ReactNode }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const close = () => { setOpen(false); trigger.current?.focus(); };

  useLayoutEffect(() => {
    if (!open || !trigger.current || !menu.current) return;
    const button = trigger.current;
    const popup = menu.current;
    const position = () => {
      const { top, right, bottom } = button.getBoundingClientRect();
      const { width, height } = popup.getBoundingClientRect();
      popup.style.top = `${bottom + height + 16 <= window.innerHeight ? bottom + 8 : Math.max(8, top - height - 8)}px`;
      popup.style.left = `${Math.max(8, Math.min(right - width, window.innerWidth - width - 8))}px`;
    };
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !popup.contains(event.target) && !button.contains(event.target)) setOpen(false);
    };
    position();
    popup.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    document.addEventListener("pointerdown", dismiss);
    window.addEventListener("scroll", position, true);
    window.addEventListener("resize", position);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      window.removeEventListener("scroll", position, true);
      window.removeEventListener("resize", position);
    };
  }, [open]);

  const label = `History actions for ${title}`;
  return <>
    <button ref={trigger} type="button" className="yomi-icon-button" aria-label={label} aria-haspopup="menu" aria-expanded={open}
      onClick={() => open ? close() : setOpen(true)}
      onKeyDown={(event) => {
        if (["ArrowDown", "ContextMenu"].includes(event.key) || event.shiftKey && event.key === "F10") {
          event.preventDefault();
          setOpen(true);
        }
      }}><MoreHorizontal aria-hidden="true" /></button>
    {open && createPortal(<div ref={menu} className="yomi-context-menu yomi-chapter-context-menu" role="menu" aria-label={label}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget) && event.relatedTarget !== trigger.current) setOpen(false); }}
      onKeyDown={(event) => {
        if (event.key === "Tab") { close(); return; }
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); return; }
        if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const entries = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)')];
        const index = entries.indexOf(document.activeElement as HTMLElement);
        const next = event.key === "Home" ? 0 : event.key === "End" ? entries.length - 1 : (index + (event.key === "ArrowDown" ? 1 : -1) + entries.length) % entries.length;
        entries[next]?.focus();
      }}>{children(close)}</div>, trigger.current?.closest(".yomi-privacy-content") ?? document.body)}
  </>;
}
