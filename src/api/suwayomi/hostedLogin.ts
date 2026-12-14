import { LibraryLoginDocument, LibraryLoginServerDocument, RenewLibraryLoginDocument, YomikuraProtectedLibraryDocument } from "../graphql/generated/graphql";

// The hosted page may sign in only to its own secure origin. Ordinary browser
// cookie and Basic connections continue using the browser's regular transport.
export function hostedLoginAllowed(base: string) {
  try {
    const url = new URL(base);
    return url.origin === location.origin && window.isSecureContext &&
      (url.protocol === "https:" || ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
  } catch { return false; }
}

const retry = "Suwayomi sign-in is temporarily unavailable. Check the connection and retry.";
const denied = (errors?: {message?: string}[]) => errors?.some(e =>
  /^(?:Exception while fetching data \([^\n]*\) : )?Unauthorized\s*$/im.test(e.message ?? ""));
const valid = (value: unknown): value is string => typeof value === "string" && value.length <= 16384 && /^[\w.-]+$/.test(value);

export async function hostedSignIn(base: string, username: string, password: string, active: () => boolean) {
  if (!hostedLoginAllowed(base)) throw Error("Open Yomikura on your HTTPS library server to use UI Login.");
  const endpoint = base + "/api/graphql";
  const check = () => {
    if (!active()) throw new DOMException("The selected library changed", "AbortError");
  };
  async function exchange(query: string, input?: object, access?: string) {
    check();
    const response = await fetch(endpoint, {
      method: "POST", mode: "same-origin", cache: "no-store", credentials: "omit", redirect: "error",
      referrerPolicy: "no-referrer", signal: AbortSignal.timeout(15000),
      headers: { "Content-Type": "application/json", Accept: "application/json",
        ...(access && { Authorization: "Bearer " + access }) },
      body: JSON.stringify({ query, operationName: /(?:query|mutation)\s+(\w+)/.exec(query)?.[1], variables: { input } }),
    }).catch(() => { throw Error(retry); });
    check();
    if (query === RenewLibraryLoginDocument && response.status === 401) return {errors:[{message:"Unauthorized"}]};
    if (!response.ok) throw Error(retry);
    const result = await response.json().catch(() => undefined);
    if (!result) throw Error(retry);
    return result;
  }
  const about = (await exchange(LibraryLoginServerDocument)).data?.aboutServer;
  if (about?.name !== "Suwayomi-Server" || !/^v?(?:2\.4\.2373|2\.3\.2243)$/.test(about.version))
    throw Error("UI Login needs a supported single-library Suwayomi version.");
  const probe = await exchange(YomikuraProtectedLibraryDocument);
  if (!denied(probe.errors) || probe.data?.categories)
    throw Error("This server did not request UI Login. Check the address and login mode.");
  const signed = await exchange(LibraryLoginDocument, {username, password});
  const pair = signed.data?.login;
  if (signed.errors?.length || !valid(pair?.accessToken) || !valid(pair?.refreshToken))
    throw Error("Sign-in was not confirmed. Check your server’s login mode, username and password.");
  const verified = await exchange(YomikuraProtectedLibraryDocument, undefined, pair.accessToken);
  if (verified.errors?.length || !Array.isArray(verified.data?.categories?.nodes)) throw Error(retry);
  check();
  return hostedRequests(endpoint, pair.accessToken, pair.refreshToken, exchange, check);
}

function hostedRequests(endpoint: string, access: string, refreshToken: string,
  exchange: (query: string, input: object) => Promise<any>, check: () => void) {
  let renewal: Promise<boolean> | undefined;
  async function renew() {
    const response = await exchange(RenewLibraryLoginDocument, {refreshToken});
    check();
    if (response.errors?.some((e: {message?: string}) => /unauthorized|expired|invalid token|signature verification|signature resulted invalid|token intended for different audience|cannot use access token/i.test(e.message ?? ""))) return false;
    const next = response.data?.refreshToken?.accessToken;
    if (response.errors?.length || !valid(next)) throw Error(retry);
    access = next;
    return true;
  }
  return async (url: string, init: RequestInit): Promise<Response | undefined> => {
    const post = init.method === "POST";
    if (post && new URL(url).href !== endpoint) throw Error("Only the selected library API can receive this request.");
    const send = async () => {
      check();
      const headers = new Headers(init.headers);
      headers.set("Authorization", "Bearer " + access);
      const response = await fetch(url, { ...init, headers, redirect:"error", credentials:"omit",
        cache:"no-store", mode:"same-origin", referrerPolicy:"no-referrer" });
      check();
      return response;
    };
    async function expired(response: Response) {
      if (response.status === 401) return true;
      if (!post || !response.ok) return false;
      const result = await response.clone().json().catch(() => undefined);
      return denied(result?.errors);
    }
    const prior = access;
    const response = await send();
    if (!await expired(response)) return response;
    check();
    if (access === prior) {
      renewal ??= renew().finally(() => { renewal = undefined; });
      if (!await renewal) return;
    }
    check();
    init.signal?.throwIfAborted();
    if (post) {
      if (init.body instanceof FormData) throw Error("Connection renewed. Review the backup again.");
      const query = JSON.parse(String(init.body))?.query;
      if (typeof query !== "string" || !/^\s*query\s/.test(query) || /\bmutation\b/.test(query))
        throw Error("Connection renewed. Review the change before trying again.");
    }
    const retried = await send();
    if (!await expired(retried)) return retried;
  };
}
