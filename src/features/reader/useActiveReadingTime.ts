import { useEffect } from "react";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { rememberedLibrary } from "../../api/suwayomi/librarySession";
import {
  readingTimeEnabled, readingTimeScope, recordReadingTime, READING_HEARTBEAT_MS, READING_IDLE_MS, useReadingTimeEnabled,
} from "../insights/readingTime";

export function useActiveReadingTime(backend: ProgressBackend, readable: boolean, incognito: boolean) {
  const enabled = useReadingTimeEnabled();
  const scope = readingTimeScope(backend);
  useEffect(() => {
    if (!enabled || !scope || !readable || incognito) return;
    const now = () => performance.timeOrigin + performance.now();
    const focused = () => document.visibilityState === "visible" && document.hasFocus();
    const sameLibrary = () => {
      try { return rememberedLibrary(backend.serverBaseUrl)?.marker === backend.libraryId; }
      catch { return false; }
    };
    let cursor = now();
    let activeUntil = focused() ? cursor + READING_IDLE_MS : cursor;
    const checkpoint = () => {
      const point = now();
      const end = Math.min(point, activeUntil);
      // After system sleep or a suspended tab, count at most one missed heartbeat.
      const start = Math.max(cursor, point - 2 * READING_HEARTBEAT_MS);
      cursor = point;
      if (end > start && sameLibrary()) void recordReadingTime(scope, start, end).catch(() => undefined);
    };
    const resume = () => {
      cursor = now();
      activeUntil = focused() && readingTimeEnabled() ? cursor + READING_IDLE_MS : cursor;
    };
    const pause = () => { checkpoint(); activeUntil = cursor; };
    const activity = (event: Event) => {
      if (event.isTrusted && focused() && readingTimeEnabled()) {
        const point = now();
        if (point > activeUntil) checkpoint();
        activeUntil = point + READING_IDLE_MS;
      }
    };
    const visibility = () => { if (focused()) resume(); else pause(); };
    const timer = window.setInterval(() => {
      if (focused() && readingTimeEnabled()) checkpoint();
      else pause();
    }, READING_HEARTBEAT_MS);
    const interactions = ["keydown", "pointerdown", "wheel", "touchmove"];
    for (const event of interactions) window.addEventListener(event, activity, { passive: true });
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("focus", resume);
    window.addEventListener("blur", pause);
    window.addEventListener("pagehide", pause);
    window.addEventListener("pageshow", visibility);
    return () => {
      pause();
      window.clearInterval(timer);
      for (const event of interactions) window.removeEventListener(event, activity);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("focus", resume);
      window.removeEventListener("blur", pause);
      window.removeEventListener("pagehide", pause);
      window.removeEventListener("pageshow", visibility);
    };
  }, [backend.libraryId, backend.serverBaseUrl, enabled, incognito, readable, scope]);
}
