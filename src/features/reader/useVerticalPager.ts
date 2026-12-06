import { useEffect, useRef, type RefObject } from "react";

type Direction = -1 | 1;

export function atPageEdge(surface: HTMLDivElement, direction: Direction) {
  return direction < 0 ? surface.scrollTop <= 2 : surface.scrollTop + surface.clientHeight >= surface.scrollHeight - 2;
}

export function useVerticalPager(
  surface: RefObject<HTMLDivElement>,
  enabled: boolean,
  turn: (direction: Direction) => boolean,
  canNavigate: (target: EventTarget) => boolean,
  zoomed: boolean,
) {
  const current = useRef({ turn, zoomed });
  current.current = { turn, zoomed };
  useEffect(() => {
    const element = surface.current;
    if (!enabled || !element) return;

    let previousWheel = -Infinity;
    let turnedOnWheel = false;
    const wheel = (event: WheelEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey
        || !event.target || !canNavigate(event.target) || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      const time = performance.now();
      const newGesture = time - previousWheel > 160;
      previousWheel = time;
      if (newGesture) {
        const direction = event.deltaY > 0 ? 1 : -1;
        turnedOnWheel = atPageEdge(element, direction) && current.current.turn(direction);
      }
      if (turnedOnWheel) event.preventDefault();
    };

    let swipe: { x: number; y: number; atTop: boolean; atBottom: boolean } | undefined;
    const start = (event: TouchEvent) => {
      swipe = undefined;
      if (event.touches.length !== 1 || !event.target || !canNavigate(event.target) || current.current.zoomed) return;
      const { clientX: x, clientY: y } = event.touches[0];
      swipe = { x, y, atTop: atPageEdge(element, -1), atBottom: atPageEdge(element, 1) };
    };
    const end = (event: TouchEvent) => {
      const began = swipe;
      swipe = undefined;
      const touch = event.changedTouches[0];
      if (!began || !touch || event.touches.length || current.current.zoomed) return;
      const distance = began.y - touch.clientY;
      if (Math.abs(distance) < 48 || Math.abs(distance) < Math.abs(began.x - touch.clientX) * 1.2) return;
      if (distance > 0 ? began.atBottom : began.atTop) current.current.turn(distance > 0 ? 1 : -1);
    };
    const cancel = () => { swipe = undefined; };

    element.addEventListener("wheel", wheel, { passive: false });
    element.addEventListener("touchstart", start, { passive: true });
    element.addEventListener("touchend", end, { passive: true });
    element.addEventListener("touchcancel", cancel);
    return () => {
      element.removeEventListener("wheel", wheel);
      element.removeEventListener("touchstart", start);
      element.removeEventListener("touchend", end);
      element.removeEventListener("touchcancel", cancel);
    };
  }, [enabled, surface, canNavigate]);
}
