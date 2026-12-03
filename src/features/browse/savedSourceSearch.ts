import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";

export function savedSearchLibraryKey(backend: ProgressBackend) {
  return backend.isDemo ? "demo" : backend.libraryId ? `library:${backend.libraryId}` : undefined;
}

export async function verifySavedSearchLibrary(backend: ProgressBackend) {
  const libraryKey = savedSearchLibraryKey(backend);
  if (!libraryKey) throw new Error("Connect to your library before saving a search.");
  if (!backend.isDemo) await assertLibrarySession(backend.serverBaseUrl, backend.libraryId);
  if (!isSelectedLibrary(backend)) throw new Error("Your library changed. Open the search again.");
  return libraryKey;
}
