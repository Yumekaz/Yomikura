import { create } from "zustand";
import { validateExtensionRepositoryUrl } from "../features/extensions/extensionRepo";

export type OpenBackup = { kind: "backup"; name: string; read: () => Promise<File>; discard?: () => void };
export type OpenStore = { kind: "store"; url: string | null };
type OpenRequest = OpenBackup | OpenStore;

export const useExternalOpen = create<OpenRequest | null>(() => null);
export function discardExternalOpen(request: OpenRequest) {
  if (request.kind === "backup") request.discard?.();
  if (useExternalOpen.getState() === request) useExternalOpen.setState(null, true);
}

export function openStoreInvitation(invitation: string): OpenStore {
  const invalid: OpenStore = { kind: "store", url: null };
  if (!invitation || invitation.length > 8192) return invalid;
  try {
    const link = new URL(invitation);
    if (!["yomikura:", "web+yomikura:"].includes(link.protocol) ||
        link.hostname !== "extension-store" || link.username || link.password || link.port ||
        (link.pathname !== "" && link.pathname !== "/") || link.hash ||
        [...link.searchParams.keys()].length !== 1 || !link.searchParams.has("url")) return invalid;
    const address = validateExtensionRepositoryUrl(link.searchParams.get("url")!);
    return address.valid ? { kind: "store", url: address.url } : invalid;
  } catch { return invalid; }
}
