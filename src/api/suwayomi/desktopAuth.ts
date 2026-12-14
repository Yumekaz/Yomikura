import { useSyncExternalStore } from "react";
import { validateServerBaseUrl } from "../../config/server";

type Session = { serverBaseUrl: string; sessionId: string };
type Reply = { status: number; contentType: string; bytes: number[]; sessionExpired?: boolean };
const expiredMessage = "This library connection has ended. Sign in again in Connection settings.";
let session: Session | undefined;
let generation = 0;
const listeners = new Set<() => void>();
export const subscribeDesktopAuth = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const notify = () => { generation++; listeners.forEach((listener) => listener()); };
export const currentAuthRevision = () => generation;
export const useDesktopAuthRevision = () => useSyncExternalStore(subscribeDesktopAuth, () => generation, () => 0);

const normalize = (value: string) => {
  const result = validateServerBaseUrl(value);
  return result.valid ? result.normalizedUrl.replace(/\/+$/, "") : "";
};

async function revoke(sessionId: string) {
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("clear_suwayomi_session", { sessionId });
}

export function clearDesktopAuth() {
  const prior = session;
  session = undefined;
  notify();
  if (prior) void revoke(prior.sessionId).catch(() => undefined);
}

let observing = false;
export async function signInToDesktop(profileId: string, address: string, username: string, password: string) {
  const { isTauri, useSettingsStore } = await import("../../stores/useSettingsStore");
  const base = normalize(address);
  const selected = () => {
    const current = useSettingsStore.getState();
    return !current.mockMode && profileId === current.activeProfileId && base === normalize(current.serverBaseUrl);
  };
  if (!isTauri() || !base.startsWith("https://") || !selected()) throw new Error("Select an HTTPS library profile first.");
  if (!observing) {
    observing = true;
    useSettingsStore.subscribe((next, previous) => {
      if (next.activeProfileId !== previous.activeProfileId || next.serverBaseUrl !== previous.serverBaseUrl || next.mockMode !== previous.mockMode) clearDesktopAuth();
    });
  }
  clearDesktopAuth();
  const attempt = generation;
  useSettingsStore.setState({ connectionStatus: "testing", errorMessage: "" });
  let sessionId: string;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    ({ sessionId } = await invoke<{ sessionId: string }>("sign_in_suwayomi", { serverBaseUrl: base, username, password }));
  } catch (error) {
    if (attempt !== generation || !selected()) return false;
    const message = typeof error === "string" ? error : "Suwayomi sign-in couldn’t be completed.";
    useSettingsStore.setState({ connectionStatus: "error", errorMessage: message });
    throw new Error(message);
  }
  if (attempt !== generation || !selected()) {
    await revoke(sessionId);
    return false;
  }
  const next = { serverBaseUrl: base, sessionId };
  session = next;
  const connected = await useSettingsStore.getState().testConnection();
  if (session !== next) return false;
  if (!connected) {
    clearDesktopAuth();
    throw new Error(useSettingsStore.getState().errorMessage || "The protected library could not be opened.");
  }
  notify();
  return true;
}

export function hasDesktopAuth(serverBaseUrl: string) {
  return session?.serverBaseUrl === normalize(serverBaseUrl);
}

function forRequest(url: string) {
  if (!session) return;
  try {
    const address = new URL(url);
    if (address.href.startsWith(session.serverBaseUrl + "/api/") && !address.hash) return session;
  } catch { /* Relative and non-server assets use their ordinary loader. */ }
}

export function isProtectedLibraryImage(url: string, serverBaseUrl: string) {
  return !!forRequest(url) && hasDesktopAuth(serverBaseUrl);
}

export function protectedResponse(url: string, serverBaseUrl: string, signal?: AbortSignal) {
  return isProtectedLibraryImage(url, serverBaseUrl) ? libraryFetch(url, { signal }) : undefined;
}

export async function protectedImage(url: string, serverBaseUrl: string, signal?: AbortSignal) {
  const response = await protectedResponse(url, serverBaseUrl, signal);
  if (!response) return;
  if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) throw new Error("Suwayomi did not return the requested image.");
  return response.blob();
}

/** Run protected requests via the native client and preserve normal fetch elsewhere. */
export async function libraryFetch(input: URL | RequestInfo, init?: RequestInit): Promise<Response> {
  const url = input instanceof Request ? input.url : String(input);
  const current = forRequest(url);
  if (!current) return fetch(input, init);
  const method = init?.method ?? "GET";
  const body = init?.body;
  if (input instanceof Request || (method !== "GET" && (method !== "POST" || typeof body !== "string"))) {
    throw new Error("Use your signed-in Suwayomi web interface to upload files.");
  }
  const { invoke } = await import("@tauri-apps/api/core");
  init?.signal?.throwIfAborted();
  if (current !== forRequest(url)) throw new DOMException("The selected library changed", "AbortError");
  const result = await invoke<Reply>("request_suwayomi", {
    sessionId: current.sessionId, serverBaseUrl: current.serverBaseUrl, url,
    body: typeof body === "string" ? body : null,
  });
  init?.signal?.throwIfAborted();
  if (current !== forRequest(url)) throw new DOMException("The selected library changed", "AbortError");
  if (result.sessionExpired) {
    const { useSettingsStore } = await import("../../stores/useSettingsStore");
    init?.signal?.throwIfAborted();
    if (current !== forRequest(url)) throw new DOMException("The selected library changed", "AbortError");
    clearDesktopAuth();
    useSettingsStore.setState({ connectionStatus: "error", errorMessage: expiredMessage });
    throw new Error(expiredMessage);
  }
  return new Response(result.bytes.length ? new Uint8Array(result.bytes) : null, {
    status: result.status,
    headers: { "content-type": result.contentType },
  });
}
