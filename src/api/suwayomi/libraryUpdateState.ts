import { progressBackend, type ProgressBackend } from "./backendIdentity";
import { useSettingsStore } from "../../stores/useSettingsStore";
export function isSelectedLibrary(backend: ProgressBackend) {
  try { const state = useSettingsStore.getState(), current = progressBackend(state.serverBaseUrl, state.mockMode); return current.key === backend.key && current.libraryId === backend.libraryId; } catch { return false; }
}
export function libraryCheckStartedAt(timestamp: unknown) {
  if (typeof timestamp !== "string" && typeof timestamp !== "number") return undefined;
  const value = Number(timestamp);
  return Number.isSafeInteger(value) && value > 0 && value <= 8.64e15 ? value : undefined;
}
