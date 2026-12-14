import { validateServerBaseUrl } from "../../config/server";
import { libraryFetch } from "./desktopAuth";
import { YomikuraCreateLibraryIdentityDocument, YomikuraLibraryIdentityDocument } from "../graphql/generated/graphql";

export class RestoreReviewNeeded extends Error {}
export const LIBRARY_MARKER = "yomikura.library.identity.v1";
export type LibraryIdentity = { marker: string };
export const validLibraryMarker = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);

async function request(server: string, query: string, variables?: unknown, signal?: AbortSignal) {
  const validation = validateServerBaseUrl(server);
  if (!validation.valid) throw new Error(validation.message);
  const response = await libraryFetch(`${validation.normalizedUrl.replace(/\/+$/, "")}/api/graphql`, {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ query, variables, operationName: /(?:query|mutation)\s+(\w+)/.exec(query)?.[1] }), signal: signal ?? AbortSignal.timeout(10000),
  });
  if (signal && [502,503,504].includes(response.status))
    throw Object.assign(Error("The library is temporarily unavailable."), {response:{status:response.status}});
  if (response.status === 401) throw Error("Sign in to the selected library in Connection settings.");
  if (response.status === 403) throw Error("The server declined access. Check your library permissions.");
  const result = await response.json().catch(() => undefined);
  if (result?.errors?.some((e: {message?:string}) => /(?:^|: )Unauthorized$/im.test(e.message ?? "")))
    throw Error("Sign in to the selected library in Connection settings.");
  if (!response.ok || !result || result.errors?.length || !result.data) throw new Error("The library identity could not be verified. Check the connection and retry. Your saved copies are retained.");
  return result.data;
}
export async function readLibraryIdentity(server: string, signal?: AbortSignal): Promise<LibraryIdentity | undefined> {
  const result = await request(server, YomikuraLibraryIdentityDocument, undefined, signal);
  return parseLibraryIdentity(result);
}
export function parseLibraryIdentity(result: {metas?:{nodes?: unknown}}): LibraryIdentity | undefined {
  const nodes = result.metas?.nodes as { key: string; value: string }[] | undefined;
  if (!Array.isArray(nodes) || nodes.length > 1 || nodes.some((node) => node.key !== LIBRARY_MARKER || !validLibraryMarker(node.value))) throw new Error("The library returned invalid identity information. Your saved copies are retained.");
  return nodes[0] ? { marker: nodes[0].value } : undefined;
}
/** Suwayomi has no compare-and-set. Read back the value retained by the server. */
export async function establishLibraryIdentity(server: string, check?: () => void, read = () => readLibraryIdentity(server)): Promise<LibraryIdentity> {
  const existing = await read();
  check?.();
  if (existing) return existing;
  await request(server, YomikuraCreateLibraryIdentityDocument, { value: crypto.randomUUID() });
  check?.();
  const saved = await read();
  if (!saved) throw new Error("The library did not retain its identity. Your saved copies are unchanged.");
  return saved;
}
export async function verifyLibraryIdentity(server: string, expected: LibraryIdentity) {
  if ((await readLibraryIdentity(server))?.marker !== expected.marker) throw new Error("The library at this address changed during the operation. Reconnect and try again. Existing recovery copies are retained.");
}
/** Deliberate user action for restored/cloned libraries with a copied marker. */
export async function replaceLibraryIdentity(server: string, expected: LibraryIdentity | null, check?:()=>void) {
  if (expected) await verifyLibraryIdentity(server, expected);
  else if (await readLibraryIdentity(server)) {
    // An explicit review of an empty marker must not silently adopt a newly arrived value.
    throw new RestoreReviewNeeded("The library identity changed. Review the current library again.");
  }
  check?.();
  const replacement = { marker: crypto.randomUUID() };
  await request(server, YomikuraCreateLibraryIdentityDocument, { value: replacement.marker });
  await verifyLibraryIdentity(server, replacement);
  return replacement;
}
