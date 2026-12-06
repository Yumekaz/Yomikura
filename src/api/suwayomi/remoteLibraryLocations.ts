import { validateServerBaseUrl } from "../../config/server";
import { validLibraryMarker } from "./libraryIdentity";

export const REMOTE_LIBRARY_MOVES_KEY = "yomikura-remote-library-moves-v1";

export type RemoteLibraryMove = {
  from: string;
  to: string;
  marker: string;
  status: "moving" | "moved";
};

function validAddress(address: unknown) {
  if (typeof address !== "string") return false;
  const result = validateServerBaseUrl(address);
  return result.valid && result.normalizedUrl.replace(/\/+$/, "") === address;
}

function moves(): RemoteLibraryMove[] {
  if (typeof localStorage === "undefined") return [];
  const records: unknown = JSON.parse(localStorage.getItem(REMOTE_LIBRARY_MOVES_KEY) ?? "[]");
  if (!Array.isArray(records) || records.some((record) => !record || !validAddress(record.from) || !validAddress(record.to)
    || record.from === record.to || !validLibraryMarker(record.marker) || !["moving", "moved"].includes(record.status))) {
    throw new Error("Saved address changes could not be read. Device data was retained.");
  }
  return records;
}

export function pendingRemoteLibraryMove(server: string) {
  return moves().find(({ from, to, status }) => status === "moving" && (server === from || server === to));
}

export function retiredRemoteLibrary(server: string, marker?: string | null) {
  return !!marker && moves().some((move) => move.status === "moved" && move.from === server && move.marker === marker);
}

/** Only the address change holding the origin's Web Lock may write this journal. */
export function recordRemoteLibraryMove(move: RemoteLibraryMove) {
  const records = moves().filter((record) => record.marker !== move.marker ||
    record.from !== move.from && (move.status !== "moved" || record.from !== move.to));
  localStorage.setItem(REMOTE_LIBRARY_MOVES_KEY, JSON.stringify([...records, move]));
}

export function assertRemoteDeviceDataAddress(server: string, marker?: string | null) {
  if (pendingRemoteLibraryMove(server)) throw new Error("An address change is in progress. Finish moving saved reading data in Connection settings.");
  if (retiredRemoteLibrary(server, marker)) throw new Error("This library has moved. Open its current address to make changes.");
}
