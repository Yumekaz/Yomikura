/** Suggest only the page's own server. Detection never binds an identity,
 * follows redirects, probes LAN addresses or sends saved credentials. */
export async function detectHostedLibrary(signal: AbortSignal): Promise<string | undefined> {
  if (signal.aborted) return;
  const { origin, protocol } = window.location;
  if (protocol !== "https:" && protocol !== "http:") return;
  try {
    const response = await fetch(new URL("/api/graphql", origin), {
      method: "POST", credentials: "omit", redirect: "error", mode: "same-origin",
      cache: "no-store", referrerPolicy: "no-referrer", signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "query DetectHostedLibrary { aboutServer { name version } }" }),
    });
    if (!response.ok || !response.headers.get("content-type")?.includes("json")) return;
    const result = await response.json();
    const info = result?.data?.aboutServer;
    if (!result?.errors?.length && info?.name === "Suwayomi-Server" &&
        typeof info.version === "string" && info.version.trim()) return origin;
  } catch {
    // Standalone, protected and offline deployments keep the manual form.
  }
}
