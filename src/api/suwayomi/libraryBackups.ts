import {backupFlags} from "./backupFlags";
import { validateServerBaseUrl } from "../../config/server";
import { resolveBackendUrl } from "./pageUrls";
import { establishLibraryIdentity, verifyLibraryIdentity } from "./libraryIdentity";
import { libraryFetch } from "./desktopAuth";
import type { CreateBackupInput } from "../graphql/generated/graphql";
import {
  LibraryBackupError, MAX_LIBRARY_BACKUP_BYTES, readLibraryBackup, saveLibraryBackup,
  validateLibraryBackupBytes, type BackupPurpose, type LibraryBackup, type ManualBackupScope,
} from "./backupStorage";

type BackupSdk = { CreateBackup(input: { input: CreateBackupInput }): Promise<{ createBackup?: { url?: string | null } | null }> };

export async function createLibraryBackup(
  sdk: BackupSdk,
  serverBaseUrl: string,
  purpose: BackupPurpose,
  options: { check?:()=>void; expectedMarker?:string; scope?: ManualBackupScope; fetch?: typeof fetch; save?: typeof saveLibraryBackup } = {},
): Promise<LibraryBackup> {
  const validation = validateServerBaseUrl(serverBaseUrl);
  if (!validation.valid) throw new LibraryBackupError(validation.message);
  const check = options.check ?? (()=>{});
  check();
  const identity = options.expectedMarker ? {marker:options.expectedMarker} : await establishLibraryIdentity(validation.normalizedUrl).catch((error) => { throw new LibraryBackupError(error instanceof Error ? error.message : "The library identity could not be verified.", { cause: error }); });
  if (options.expectedMarker) await verifyLibraryIdentity(validation.normalizedUrl, identity);
  check();
  const requested = purpose === "manual" ? options.scope ?? "library" : undefined;
  const scope = typeof requested === "object" ? backupFlags(requested) : requested;
  const input: CreateBackupInput = scope ? {
    flags: typeof scope === "object" ? scope : {
      includeManga: true,
      includeCategories: true,
      includeChapters: true,
      includeHistory: true,
      includeTracking: true,
      includeClientData: scope === "host",
      includeServerSettings: scope === "host",
    },
  } : {};
  let backupUrl: string | null | undefined;
  try {
    backupUrl = (await sdk.CreateBackup({ input })).createBackup?.url;
  } catch (error) {
    throw new LibraryBackupError("Suwayomi could not export a backup. Check the server connection and retry.", { cause: error });
  }
  check();
  if (!backupUrl) throw new LibraryBackupError("Suwayomi did not return a backup file.");
  let url: URL;
  try {
    if (/^[a-z][a-z\d+.-]*:/i.test(backupUrl) && !/^https?:/i.test(backupUrl)) throw new Error("Unsupported backup URL.");
    url = new URL(resolveBackendUrl(validation.normalizedUrl, backupUrl));
  } catch (error) { throw new LibraryBackupError("Suwayomi returned an invalid backup URL.", { cause: error }); }
  if (!['http:', 'https:'].includes(url.protocol) || url.origin !== new URL(validation.normalizedUrl).origin || url.username || url.password) {
    throw new LibraryBackupError("Suwayomi returned a backup URL outside the configured server.");
  }
  let bytes: Uint8Array;
  try {
    const response = await (options.fetch ?? libraryFetch)(url, { redirect: "error", signal: AbortSignal.timeout(120_000) });
    if (!response.ok) throw new LibraryBackupError(`The backup download failed (HTTP ${response.status}).`);
    if (Number(response.headers.get("content-length")) > MAX_LIBRARY_BACKUP_BYTES) {
      throw new LibraryBackupError("The backup exceeds the 512 MB safety limit.");
    }
    if (!response.body) throw new LibraryBackupError("Suwayomi returned an empty backup response.");
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > MAX_LIBRARY_BACKUP_BYTES) {
          await reader.cancel();
          throw new LibraryBackupError("The backup exceeds the 512 MB safety limit.");
        }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    validateLibraryBackupBytes(bytes);
  } catch (error) {
    if (error instanceof LibraryBackupError) throw error;
    throw new LibraryBackupError("The backup could not be downloaded completely. Check the server connection and retry.", { cause: error });
  }
  try {
    await verifyLibraryIdentity(validation.normalizedUrl, identity);
    check();
    const saved = await (options.save ?? saveLibraryBackup)(validation.normalizedUrl, bytes, purpose, identity.marker, scope);
    if (saved.libraryId !== identity.marker) throw new LibraryBackupError("The saved backup did not retain its library identity. Existing copies are retained.");
    await verifyLibraryIdentity(validation.normalizedUrl, identity);
    check();
    return saved;
  } catch (error) {
    if (error instanceof LibraryBackupError) throw error;
    throw new LibraryBackupError(error instanceof Error ? error.message : "The backup library identity could not be confirmed.", { cause: error });
  }
}

export async function exportLibraryBackup(serverBaseUrl: string, id: string, check?:()=>void) {
  const { backup, bytes } = await readLibraryBackup(serverBaseUrl, id);
  check?.();
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "application/gzip" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = backup.fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Give the browser time to consume the object URL; the retained copy is independent of this export.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export class RestoreAfterBackupError extends LibraryBackupError {
  constructor(public readonly safetyBackup: LibraryBackup, cause: unknown) {
    super(`Restore could not be confirmed. The safety backup “${safetyBackup.fileName}” is retained in Saved backups on this device.`, { cause });
  }
}

export async function restoreWithSafetyBackup<T>(
  saveSafetyBackup: () => Promise<LibraryBackup>,
  restore: (backup: LibraryBackup) => Promise<T>,
) {
  let safetyBackup: LibraryBackup;
  try { safetyBackup = await saveSafetyBackup(); }
  catch (error) {
    throw new LibraryBackupError("Restore stopped because its safety backup could not be saved and verified on this device.", { cause: error });
  }
  try { return { result: await restore(safetyBackup), safetyBackup }; }
  catch (error) { throw new RestoreAfterBackupError(safetyBackup, error); }
}
