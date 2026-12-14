import { useEffect, useRef, useState } from "react";
import { useSettingsStore } from "../../stores/useSettingsStore";
export function ReaderRefreshFlash({ enabled, position }: { enabled: boolean; position: string }) {
  const reducedMotion = useSettingsStore((state) => state.reducedMotion);
  const { flashEvery, flashDuration, darkFlash } = useSettingsStore(state => state.experience.reader);
  const turns = useRef(0);
  const previous = useRef(position), lastFlash = useRef(0); const [visible, setVisible] = useState(false);
  useEffect(() => { turns.current = 0; }, [enabled, flashEvery, reducedMotion]);
  useEffect(() => {
    setVisible(false);
    if (previous.current === position) return;
    previous.current = position;
    if (!enabled || reducedMotion || document.visibilityState !== "visible"
      || window.matchMedia("(prefers-reduced-motion: reduce)").matches || ++turns.current < flashEvery) return;
    turns.current = 0;
    if (Date.now() - lastFlash.current < 750) return;
    lastFlash.current = Date.now();
    setVisible(true);
    const timer = setTimeout(() => setVisible(false), flashDuration);
    return () => clearTimeout(timer);
  }, [enabled, position, reducedMotion, flashEvery, flashDuration]);
  return visible ? <div className="yomi-reader-eink-refresh" style={darkFlash ? {background:"#000"} : undefined} aria-hidden="true" /> : null;
}
