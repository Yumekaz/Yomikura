import { isTauri } from "../../stores/useSettingsStore";

export type ReaderWakeState = "off" | "active" | "unavailable";

export function keepReaderAwake(report: (state: ReaderWakeState) => void) {
  const desktop = isTauri();
  const owner = desktop ? crypto.randomUUID() : "";
  const nativeRequest = async (enabled: boolean) => {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("set_reader_keep_awake", { enabled, owner });
  };
  let active = true;
  let native = false;
  let screen: WakeLockSentinel | undefined;
  let pending = Promise.resolve();
  const visible = () => active && document.visibilityState === "visible";

  const release = async () => {
    const previous = screen;
    screen = undefined;
    if (native) {
      native = false;
      await nativeRequest(false).catch(() => undefined);
    }
    await previous?.release().catch(() => undefined);
  };

  const refresh = (renew = false) => {
    // Visibility changes, window focus and renewal can arrive together. Let a
    // pending acquire settle before applying the currently desired state.
    pending = pending.then(async () => {
      if (!visible()) {
        await release();
        if (active) report("off");
        return;
      }
      if (screen && !screen.released || native && !renew) return;
      try {
        if (desktop) {
          try {
            await nativeRequest(true);
            native = true;
          } catch {
            await release();
          }
        }
        if (!native) {
          screen = await navigator.wakeLock.request("screen");
          const held = screen;
          held.addEventListener?.("release", () => {
            if (screen === held && active) report(visible() ? "unavailable" : "off");
          }, { once: true });
        }
        if (visible()) report("active");
        else await release();
      } catch {
        if (active) report(visible() ? "unavailable" : "off");
      }
    });
  };

  const changed = () => refresh();
  const renewal = desktop ? window.setInterval(() => refresh(true), 25_000) : undefined;
  document.addEventListener("visibilitychange", changed);
  window.addEventListener("focus", changed);
  refresh();
  return () => {
    active = false;
    clearInterval(renewal);
    document.removeEventListener("visibilitychange", changed);
    window.removeEventListener("focus", changed);
    refresh();
  };
}
