import { useSyncExternalStore } from "react";
import { validateServerBaseUrl } from "../../config/server";

type Session = { serverBaseUrl: string; sessionId?: string; hosted?: Awaited<ReturnType<typeof import('./hostedLogin').hostedSignIn>> };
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
  if (prior?.sessionId) void revoke(prior.sessionId).catch(() => undefined);
}

let observing = false;
export async function signInToDesktop(profileId: string, address: string, username: string, password: string, uiLoginMode = false) {
  const { isTauri, useSettingsStore } = await import("../../stores/useSettingsStore");
  const base = normalize(address);
  const selected = () => {
    const current = useSettingsStore.getState();
    return !current.mockMode && profileId === current.activeProfileId && base === normalize(current.serverBaseUrl);
  };
  if (!base || !selected() || (isTauri() ? !base.startsWith("https://") : !uiLoginMode)) throw new Error("Select an HTTPS library profile first.");
  if (!observing) {
    observing = true;
    useSettingsStore.subscribe((next, previous) => {
      if (next.activeProfileId !== previous.activeProfileId || next.serverBaseUrl !== previous.serverBaseUrl || next.mockMode !== previous.mockMode) clearDesktopAuth();
    });
  }
  clearDesktopAuth();
  const attempt = generation;
  useSettingsStore.setState({ connectionStatus: "testing", errorMessage: "" });
  const next: Session = { serverBaseUrl: base };
  try {
    if (isTauri()) {
      const { invoke } = await import("@tauri-apps/api/core");
      if (attempt !== generation || !selected()) return false;
      const result = await invoke<{ sessionId: string }>("sign_in_suwayomi", {
        serverBaseUrl: base, username, password, ...(uiLoginMode && { uiLoginMode }),
      });
      next.sessionId = result.sessionId;
    } else {
      const { hostedSignIn } = await import("./hostedLogin");
      next.hosted = await hostedSignIn(base, username, password,
        () => selected() && (session === next || attempt === generation));
    }
  } catch (error) {
    if (attempt !== generation || !selected()) return false;
    const message = typeof error === "string" ? error : !isTauri() && error instanceof Error ? error.message : "Suwayomi sign-in couldn’t be completed.";
    useSettingsStore.setState({ connectionStatus: "error", errorMessage: message });
    throw new Error(message);
  }
  if (attempt !== generation || !selected()) {
    if (next.sessionId) await revoke(next.sessionId);
    return false;
  }

  session = next;
  const connected = await useSettingsStore.getState().testConnection();
  if (session !== next) return false;
  if (!connected) {
    // A pending restore intentionally blocks normal connection and writes.
    // Keep the verified login so the recovery panel can read the job status.
    if (useSettingsStore.getState().errorMessage?.startsWith("A restore needs confirmation.")) {
      notify();
      return false;
    }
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

/** Use only the session bound to this API. Other endpoints keep their ordinary transport. */
export async function libraryFetch(input: URL | RequestInfo, init?: RequestInit): Promise<Response> {
  const url = input instanceof Request ? input.url : String(input);
  const current = forRequest(url);
  if (!current) return fetch(input, init);
  const method = init?.method ?? "GET";
  const body = init?.body;
  const archive = method === "POST" && body instanceof FormData && url === current.serverBaseUrl + "/api/graphql";
  if (input instanceof Request || (!archive && method !== "GET" && (method !== "POST" || typeof body !== "string"))) {
    throw new Error("Use your signed-in Suwayomi web interface to upload files.");
  }
  init?.signal?.throwIfAborted();
  if (current !== forRequest(url)) throw new DOMException("The selected library changed", "AbortError");
  let result: Reply;
  if (current.hosted) {
    const response = await current.hosted(url, init ?? {});
    if (current !== forRequest(url)) throw new DOMException("The selected library changed", "AbortError");
    if (response) {
      init?.signal?.throwIfAborted();
      return response;
    }
    result = {status:401, contentType:"application/json", bytes:[], sessionExpired:true};
  } else {
    const {invoke} = await import("@tauri-apps/api/core");
    init?.signal?.throwIfAborted();
    if (current !== forRequest(url)) throw new DOMException("The selected library changed", "AbortError");
    if (archive && body instanceof FormData) {
      const { sendNativeArchive } = await import("./backupUpload");
      result = await sendNativeArchive(body,current.serverBaseUrl,current.sessionId!,() => {
        init?.signal?.throwIfAborted();
        if (current !== forRequest(url)) throw new DOMException("The selected library changed","AbortError");
      });
    } else result = await invoke<Reply>("request_suwayomi", {
      sessionId: current.sessionId, serverBaseUrl: current.serverBaseUrl, url,
      body: typeof body === "string" ? body : null,
    });
  }
  // A cancelled image can still be the first notification that the native
  // session ended. Only the original session may consume this response.
  if (current !== forRequest(url)) throw new DOMException("The selected library changed", "AbortError");
  if (result.sessionExpired) {
    const { useSettingsStore } = await import("../../stores/useSettingsStore");
    if (current !== forRequest(url)) throw new DOMException("The selected library changed", "AbortError");
    clearDesktopAuth();
    useSettingsStore.setState({ connectionStatus: "error", errorMessage: expiredMessage });
    init?.signal?.throwIfAborted();
    throw new Error(expiredMessage);
  }
  init?.signal?.throwIfAborted();
  return new Response(result.bytes.length ? new Uint8Array(result.bytes) : null, {
    status: result.status,
    headers: { "content-type": result.contentType },
  });
}
