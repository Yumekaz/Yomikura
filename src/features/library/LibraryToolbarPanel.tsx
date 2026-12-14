import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from "react";

interface Props {
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: ReactNode;
  children: ReactNode;
  panelClass?: string;
  tooltip?: string;
}

export function LibraryToolbarPanel({ label, open, onOpenChange, trigger, children, panelClass = "", tooltip }: Props) {
  const id = useId();
  const anchor = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const changeOpen = useRef(onOpenChange);
  changeOpen.current = onOpenChange;

  useLayoutEffect(() => {
    const element = panel.current;
    if (!element) return;
    element.inert = !open;
    if (open) element.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && !anchor.current?.contains(target) &&
          !target.closest(".yomi-select-popup,[data-radix-focus-guard]")) changeOpen.current(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);

  return <div ref={anchor} className="yomi-toolbar-anchor" onKeyDown={(event) => {
    if (!open || event.defaultPrevented || event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    button.current?.focus({ preventScroll: true });
    onOpenChange(false);
  }}>
    <button ref={button} type="button" className="yomi-toolbar-button" aria-label={label} data-tooltip={tooltip ?? ""}
      aria-controls={id} aria-expanded={open} onClick={() => onOpenChange(!open)}>
      {trigger}
    </button>
    <div ref={panel} id={id} role="region" aria-label={label} tabIndex={-1}
      className={"yomi-toolbar-panel " + panelClass} hidden={!open} aria-hidden={!open}>
      {children}
    </div>
  </div>;
}
