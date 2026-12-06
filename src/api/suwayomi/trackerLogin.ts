import { createGraphqlClient } from "../graphql/client";
import type { GetTrackersQuery } from "../graphql/generated/graphql";
import type { ProgressBackend } from "./backendIdentity";
import { assertTrackingBackend } from "./trackingActions";
import { useSettingsStore } from "../../stores/useSettingsStore";

export type TrackerAccount = GetTrackersQuery["trackers"]["nodes"][number];
export type TrackerReply = { nonce: string; trackerId: number; value?: string; denied?: boolean };

const authorizePages: Record<number, string> = {
  1: "https://myanimelist.net/v1/oauth2/authorize",
  2: "https://anilist.co/api/v2/oauth/authorize",
  4: "https://shikimori.io/oauth/authorize",
  5: "https://bgm.tv/oauth/authorize",
};
const loopback = (url: URL) => url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);

export function trackerLoginMethod(id: number) {
  if (id === 3 || id === 7) return "credentials";
  if (typeof authorizePages[id] === "string") return "oauth";
}

export function secureTrackerConnection(backend: ProgressBackend) {
  const url = new URL(backend.serverBaseUrl);
  return !backend.isDemo && !!backend.libraryId && (url.protocol === "https:" || loopback(url));
}

export function openTrackerAuthorization(id: number, authUrl: string | null, returnUrl: URL, nonce: string) {
  if (!authUrl || !/^[a-f0-9]{32}$/.test(nonce) || returnUrl.search || returnUrl.hash ||
    returnUrl.username || returnUrl.password || (returnUrl.protocol !== "https:" && !loopback(returnUrl))) {
    throw new Error("The tracker did not provide a supported sign-in address.");
  }
  const provider = new URL(authUrl);
  if (provider.origin + provider.pathname !== authorizePages[id] || provider.username || provider.password || provider.hash) {
    throw new Error("The tracker did not provide a supported sign-in address.");
  }
  const officialRelay = provider.searchParams.getAll("redirect_uri");
  if (officialRelay.length > 1 || officialRelay.length === 1 && officialRelay[0] !== "https://suwayomi.org/tracker-oauth") {
    throw new Error("The tracker’s return address is unsupported.");
  }
  // Appending a fragment marker makes the upstream relay put the result in
  // the fragment, even if the tracker supplied an authorization code.
  provider.searchParams.set("state", JSON.stringify({ trackerId: id, nonce, redirectUrl: returnUrl.href + "#", clientName: "Yomikura" }));
  return provider.href;
}

export function validateTrackerReply(reply: unknown, trackerId: number, nonce: string): TrackerReply | undefined {
  const result = reply as Partial<TrackerReply> | null;
  if (!result || result.nonce !== nonce || result.trackerId !== trackerId) return;
  if (result.denied === true) return { nonce, trackerId, denied: true };
  if (typeof result.value === "string" && result.value.length > 0 && result.value.length <= 8192 && !/[\s&#]/.test(result.value)) {
    return { nonce, trackerId, value: result.value };
  }
}

export function trackerSignIn(backend: ProgressBackend, profileId: string, signal: AbortSignal) {
  function assertSelected() {
    signal.throwIfAborted();
    assertTrackingBackend(backend);
    if (profileId !== useSettingsStore.getState().activeProfileId || !secureTrackerConnection(backend)) {
      throw new Error("Reconnect to the intended library over HTTPS or loopback before signing in.");
    }
  }
  function client() {
    assertSelected();
    return createGraphqlClient(backend.serverBaseUrl + "/api/graphql", {
      libraryId: backend.libraryId, signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
    }, "live");
  }
  function confirm(id: number, data: { isLoggedIn: boolean; tracker: { id: number; isLoggedIn: boolean; isTokenExpired: boolean } }) {
    assertSelected();
    if (!data.isLoggedIn || data.tracker.id !== id || !data.tracker.isLoggedIn || data.tracker.isTokenExpired) {
      throw new Error("Suwayomi could not confirm tracker sign-in.");
    }
  }
  return {
    async getAuthorization(account: TrackerAccount) {
      // Stock Suwayomi hides the OAuth URL while a tracker has credentials,
      // including expired ones. Release that session before requesting the URL.
      if (account.isLoggedIn && account.isTokenExpired && !account.authUrl) {
        const { logoutTracker } = await client().LogoutTracker({ input: { trackerId: account.id } });
        if (logoutTracker.tracker.id !== account.id || logoutTracker.tracker.isLoggedIn) throw new Error("Suwayomi could not end the expired tracker session.");
      }
      const { trackers } = await client().GetTrackers();
      assertSelected();
      return trackers.nodes.find((tracker) => tracker.id === account.id)?.authUrl ?? null;
    },
    async credentials(id: number, username: string, password: string) {
      if (trackerLoginMethod(id) !== "credentials") throw new Error("This tracker uses browser sign-in.");
      const { loginTrackerCredentials } = await client().LoginTrackerCredentials({ input: { trackerId: id, username, password } });
      confirm(id, loginTrackerCredentials);
    },
    async oauth(id: number, value: string) {
      const callbackUrl = "https://suwayomi.org/tracker-oauth?" + (id === 2 ? "access_token=" : "code=") + value;
      const { loginTrackerOAuth } = await client().LoginTrackerOAuth({ input: { trackerId: id, callbackUrl } });
      confirm(id, loginTrackerOAuth);
    },
  };
}
