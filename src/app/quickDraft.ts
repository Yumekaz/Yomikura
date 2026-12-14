import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { useSettingsStore } from "../stores/useSettingsStore";
import { progressBackend } from "../api/suwayomi/backendIdentity";

// The history entry gets only an opaque token. Back, reload and a different
// profile must never replay a search term into an unrelated search field.
let pending: { token: number; owner: string; text: string } | undefined;
let sequence = 0;
export function quickOwner() {
  const { activeProfileId, serverBaseUrl, mockMode } = useSettingsStore.getState();
  try {
    const backend = progressBackend(serverBaseUrl, mockMode);
    return JSON.stringify([activeProfileId, backend.key, backend.libraryId]);
  } catch { return ""; }
}
export function stageQuickDraft(text: string, owner: string) {
  pending = { text, owner, token: ++sequence };
  return { quickDraft: sequence };
}

export function useQuickDraft(apply: (text: string) => void) {
  const { state } = useLocation();
  useEffect(() => {
    if (!pending || pending.token !== state?.quickDraft) return;
    const draft = pending;
    pending = undefined;
    if (draft.owner && draft.owner === quickOwner()) apply(draft.text);
  }, [state, apply]);
}
