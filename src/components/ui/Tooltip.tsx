import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const hoverDelay = 350;
const viewportGutter = 8;
const hiddenAnchor = "[inert], [aria-hidden='true']";

function anchorFor(target: EventTarget | null) {
  return target instanceof Element ? target.closest<HTMLElement>("[data-tooltip]") : null;
}

function positionTooltip(anchor: HTMLElement, tooltip: HTMLElement, bounds: DOMRect) {
  const { clientWidth, clientHeight } = document.documentElement;
  const { offsetWidth: width, offsetHeight: height } = tooltip;
  // A vertical reader rail has another control directly above and below.
  const rail = anchor.closest(".yomi-reader-rail");
  const vertical = rail && getComputedStyle(rail).display === "grid";
  const right = (vertical || anchor.dataset.tooltipSide === "right") && bounds.right + width <= clientWidth - viewportGutter;
  const leftSide = vertical && !right && bounds.left >= width + viewportGutter;
  const above = bounds.top - height >= viewportGutter || bounds.top > clientHeight - bounds.bottom;
  const left = right ? bounds.right : leftSide ? bounds.left - width : bounds.left + (bounds.width - width) / 2;
  const top = right || leftSide ? bounds.top + (bounds.height - height) / 2 : above ? bounds.top - height : bounds.bottom;
  tooltip.style.left = Math.max(viewportGutter, Math.min(left, clientWidth - width - viewportGutter)) + "px";
  tooltip.style.top = Math.max(viewportGutter, Math.min(top, clientHeight - height - viewportGutter)) + "px";
}

function tooltipText(anchor: HTMLElement) {
  const text = anchor.dataset.tooltip;
  return (text === "" ? anchor.getAttribute("aria-label") : text)?.trim();
}

export type TooltipTrigger = "focus" | "pointer";
type VisibleTooltip = { anchor: HTMLElement; text: string };

/** One shared tooltip for elements with a data-tooltip attribute, including links and disabled buttons. */
export default function Tooltip({ initialTrigger }: { initialTrigger: TooltipTrigger }) {
  const id = useId();
  const layer = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState<VisibleTooltip | null>(null);

  useEffect(() => {
    let hovered: HTMLElement | null = null;
    let focused: HTMLElement | null = null;
    let timer: number | undefined;

    const show = (anchor: HTMLElement | null, delay = 0) => {
      window.clearTimeout(timer);
      const open = () => {
        const text = anchor && tooltipText(anchor);
        setVisible(anchor?.isConnected && !anchor.closest(hiddenAnchor) && text ? { anchor, text } : null);
      };
      if (anchor && delay) {
        setVisible(current => current?.anchor === anchor ? current : null);
        timer = window.setTimeout(open, delay);
      } else open();
    };

    const isTooltip = (target: EventTarget | null) => target instanceof Node && layer.current?.contains(target);
    const enter = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const anchor = anchorFor(event.target);
      if (!anchor || anchor === hovered || anchor === anchorFor(event.relatedTarget)) return;
      hovered = anchor;
      show(anchor, hoverDelay);
    };
    const leave = (event: PointerEvent) => {
      if (event.pointerType === "touch" || !hovered) return;
      if (anchorFor(event.target) !== hovered && !isTooltip(event.target)) return;
      if (anchorFor(event.relatedTarget) === hovered || isTooltip(event.relatedTarget)) return;
      hovered = null;
      show(focused);
    };
    const focus = (event: FocusEvent) => {
      const anchor = anchorFor(event.target);
      if (!anchor || !(event.target instanceof Element) || !event.target.matches(":focus-visible")) return;
      focused = anchor;
      show(anchor);
    };
    const blur = (event: FocusEvent) => {
      if (!focused || anchorFor(event.target) !== focused || anchorFor(event.relatedTarget) === focused) return;
      focused = null;
      show(hovered, hoverDelay);
    };
    const dismiss = () => {
      hovered = null;
      focused = null;
      show(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
    };
    const events = [
      ["pointerover", enter],
      ["pointerout", leave],
      ["pointerdown", dismiss],
      ["focusin", focus],
      ["focusout", blur],
      ["keydown", escape],
    ] as const;
    for (const [name, listener] of events) document.addEventListener(name, listener as EventListener, true);
    window.addEventListener("blur", dismiss);
    if (initialTrigger === "focus" && document.activeElement?.matches(":focus-visible")) {
      focused = anchorFor(document.activeElement);
      show(focused);
    } else if (initialTrigger === "pointer") {
      hovered = document.querySelector<HTMLElement>("[data-tooltip]:hover");
      show(hovered, hoverDelay);
    }
    return () => {
      window.clearTimeout(timer);
      for (const [name, listener] of events) document.removeEventListener(name, listener as EventListener, true);
      window.removeEventListener("blur", dismiss);
    };
  }, [initialTrigger]);

  useLayoutEffect(() => {
    const tooltip = layer.current;
    if (!visible || !tooltip) return;
    const { anchor } = visible;
    const existing = anchor.getAttribute("aria-describedby");
    anchor.setAttribute("aria-describedby", [existing, id].filter(Boolean).join(" "));

    let frame = 0;
    const position = () => {
      frame = 0;
      const bounds = anchor.getBoundingClientRect();
      if (!anchor.isConnected || anchor.closest(hiddenAnchor) || !bounds.width || !bounds.height ||
          bounds.bottom <= 0 || bounds.top >= window.innerHeight || bounds.right <= 0 || bounds.left >= window.innerWidth) {
        setVisible(null);
        return;
      }
      positionTooltip(anchor, tooltip, bounds);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(position); };
    position();
    const resize = new ResizeObserver(schedule);
    resize.observe(anchor);
    resize.observe(tooltip);
    const change = new MutationObserver(() => {
      const text = tooltipText(anchor);
      setVisible(text ? { anchor, text } : null);
    });
    change.observe(anchor, { attributes: true, attributeFilter: ["data-tooltip", "aria-label"] });
    window.addEventListener("scroll", schedule, { passive: true, capture: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      change.disconnect();
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      const descriptions = (anchor.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(value => value && value !== id);
      if (descriptions.length) anchor.setAttribute("aria-describedby", descriptions.join(" "));
      else anchor.removeAttribute("aria-describedby");
    };
  }, [id, visible]);

  if (!visible) return null;
  const container = visible.anchor.closest("dialog[open]") ?? document.fullscreenElement ?? document.body;
  return createPortal(
    <div ref={layer} id={id} role="tooltip" className="yomi-tooltip">
      <span>{visible.text}</span>
    </div>,
    container,
  );
}
