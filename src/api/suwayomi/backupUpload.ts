import { libraryFetch } from "./desktopAuth";
import { LibraryBackupError } from "./backupStorage";
import { RestoreBackupDocument, ValidateBackupDocument, type PartialBackupFlagsInput } from "../graphql/generated/graphql";

export type RestoreFlags = { [Key in keyof PartialBackupFlagsInput]-?: boolean };
export type RestoreSelection = { flags: RestoreFlags; sections: string[] };

function backupUploadForm(query: string, file: File, flags?: RestoreFlags) {
  const formData = new FormData();
  // Suwayomi v2.3.2243 maps multipart files into top-level variables only.
  // Its request parser does not traverse a nested variables.input.backup path.
  formData.append("operations", JSON.stringify({ query, variables: flags ? { backup: null, flags } : { backup: null } }));
  formData.append("map", JSON.stringify({ "0": ["variables.backup"] }));
  formData.append("0", file, file.name);
  return formData;
}

export async function validateBackupUpload(endpoint: string, file: File, request: typeof fetch = libraryFetch, check?:()=>void) {
  check?.();
  const response = await request(endpoint, { method: "POST", body: backupUploadForm(ValidateBackupDocument, file), redirect: "error", signal: AbortSignal.timeout(120_000) }).catch(() => {
    throw new LibraryBackupError("Could not reach Suwayomi to validate this backup. Check the connection and try again.");
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.errors?.length) throw new LibraryBackupError("Suwayomi could not validate this backup. Check the file and the server connection before retrying.");
  const validation = result?.data?.validateBackup;
  const hasNames = (entries: unknown): entries is { name: string }[] => Array.isArray(entries)
    && entries.every((entry) => entry && typeof entry.name === "string");
  if (!hasNames(validation?.missingSources) || !hasNames(validation?.missingTrackers)) {
    throw new LibraryBackupError("Suwayomi did not confirm backup validation. Check that the server supports backup validation and try again.");
  }
  return { missingSources: validation.missingSources, missingTrackers: validation.missingTrackers };
}

export async function restoreBackupUpload(endpoint: string, file: File, request: typeof fetch = libraryFetch, flags?: RestoreFlags, check?:()=>void) {
  check?.();
  const response = await request(endpoint, { method: "POST", body: backupUploadForm(RestoreBackupDocument, file, flags), redirect: "error", signal:AbortSignal.timeout(120000) });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.errors?.length) {
    throw new Error(result?.errors?.map((item: { message?: string }) => item.message).filter(Boolean).join("; ") || `Restore upload failed (HTTP ${response.status}).`);
  }
  const restore = result?.data?.restoreBackup;
  if (typeof restore?.id !== "string" || !restore.id.trim() || restore.id.length>2048) throw new Error("Suwayomi accepted the file but did not provide a restore job ID.");
  return restore as { id: string; status?: { state?: string; mangaProgress?: number; totalManga?: number } | null };
}

export async function sendNativeArchive(body:FormData,serverBaseUrl:string,sessionId:string,check:()=>void) {
  const {backupOwner,checkBackupOwner}=await import("./backupOwner");
  check();
  const owner=backupOwner();
  const {invoke}=await import("@tauri-apps/api/core");
  check();
  const file=body.get("0");
  const {query,variables}=JSON.parse(String(body.get("operations")));
  const validating=query===ValidateBackupDocument;
  if (!(file instanceof File) || file.size<18 || file.size>512*1024*1024 || !/\.tachibk$/i.test(file.name) ||
      (!validating && (query!==RestoreBackupDocument || !variables?.flags))) throw Error("Review the backup and its sections again.");
  const bytes=await file.arrayBuffer();
  check();
  checkBackupOwner(owner);
  return invoke<{status:number;contentType:string;bytes:number[];sessionExpired?:boolean}>("upload_library_backup",bytes,{
    headers:{"x-yomikura-backup":JSON.stringify({sessionId,serverBaseUrl,flags:validating?null:variables.flags})},
  });
}
