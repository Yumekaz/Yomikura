import { useEffect, useRef, useState } from "react";
import { useSettingsStore } from "../../stores/useSettingsStore";
export function ReaderRefreshFlash({ enabled, position }: { enabled: boolean; position: string }) {
  const reducedMotion = useSettingsStore((state) => state.reducedMotion);
  const previous = useRef(position), lastFlash = useRef(0); const [visible, setVisible] = useState(false);
  useEffect(() => {
    setVisible(false);
    if (previous.current === position) return;
    previous.current = position;
    if (!enabled || reducedMotion || document.visibilityState !== "visible"
      || window.matchMedia("(prefers-reduced-motion: reduce)").matches || Date.now() - lastFlash.current < 750) return;
    lastFlash.current = Date.now();
    setVisible(true);
    const timer = setTimeout(() => setVisible(false), 90);
    return () => clearTimeout(timer);
  }, [enabled, position, reducedMotion]);
  return visible ? <div className="yomi-reader-eink-refresh" aria-hidden="true" /> : null;
}
