import { useCallback, useEffect, useState } from "react";
import { isTauri } from "../../stores/useSettingsStore";
import type { ReaderExperience } from "../../stores/readerExperience";
import type { ReaderWakeState } from "./readerWake";
const fullscreenReaders = new Set<symbol>();
let enteredFullscreen = false;
const restoreFullscreenIfUnused = () => { queueMicrotask(() => { if (fullscreenReaders.size || !enteredFullscreen) return; enteredFullscreen = false; if (isTauri()) void import("@tauri-apps/api/window").then(({ getCurrentWindow }) => getCurrentWindow().setFullscreen(false)).catch(() => undefined); else if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined); }); };

export function useReaderDisplay(preferences: ReaderExperience, setControlsVisible: (visible: boolean) => void) {
  const [fullscreen, setFullscreen] = useState(false), [wakeState, setWakeState] = useState<ReaderWakeState>("off");
  const [fullscreenFailed, setFullscreenFailed] = useState(false);
  const toggleFullscreen = useCallback(async () => {
    setFullscreenFailed(false);
    try {
      if (isTauri()) { const window = (await import("@tauri-apps/api/window")).getCurrentWindow(); const previous = await window.isFullscreen(); await window.setFullscreen(!previous); enteredFullscreen = !previous; setFullscreen(!previous); restoreFullscreenIfUnused(); }
      else if (document.fullscreenElement) { await document.exitFullscreen(); enteredFullscreen = false; }
      else { await document.documentElement.requestFullscreen(); enteredFullscreen = true; }
    } catch { setFullscreenFailed(true); }
  }, []);
  useEffect(() => {
    const owner = Symbol(); fullscreenReaders.add(owner);
    const changed = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", changed);
    let active = true;
    if (isTauri()) void (async () => {
      const window = (await import("@tauri-apps/api/window")).getCurrentWindow(); const previous = await window.isFullscreen();
      if (!active) return;
      if (preferences.autoFullscreen && !previous) { await window.setFullscreen(true); enteredFullscreen = true; restoreFullscreenIfUnused(); }
      if (active) setFullscreen(previous || preferences.autoFullscreen);
    })().catch(() => { if (active && preferences.autoFullscreen) setFullscreenFailed(true); });
    else changed();
    return () => { active = false; fullscreenReaders.delete(owner); document.removeEventListener("fullscreenchange", changed); restoreFullscreenIfUnused(); };
  }, [preferences.autoFullscreen]);
  useEffect(() => {
    if (!preferences.keepAwake) { setWakeState("off"); return; }
    let active = true;
    let stop: (() => void) | undefined;
    void import("./readerWake").then(({ keepReaderAwake }) => {
      if (active) stop = keepReaderAwake(setWakeState);
    }).catch(() => { if (active) setWakeState("unavailable"); });
    return () => { active = false; stop?.(); };
  }, [preferences.keepAwake]);
  useEffect(() => {
    if (preferences.hideControlsOnScroll === "off") return;
    let previous = window.scrollY, travelled = 0;
    const threshold = preferences.hideControlsOnScroll === "high" ? 24 : preferences.hideControlsOnScroll === "medium" ? 70 : 150;
    const scroll = () => { const current = window.scrollY; travelled += Math.abs(current - previous); previous = current; if (travelled >= threshold) { setControlsVisible(false); travelled = 0; } };
    window.addEventListener("scroll", scroll, { passive: true }); return () => window.removeEventListener("scroll", scroll);
  }, [preferences.hideControlsOnScroll, setControlsVisible]);
  return { fullscreen, fullscreenFailed, toggleFullscreen, wakeState };
}
