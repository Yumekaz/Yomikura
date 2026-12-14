import { useSettingsStore } from "../../stores/useSettingsStore";
import { currentAuthRevision, subscribeDesktopAuth, useDesktopAuthRevision } from "../../api/suwayomi/desktopAuth";
import { useState } from "react";
import { createGraphqlClient } from "../../api/graphql/client";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";
import { useFeedback } from "../ui/FeedbackProvider";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
export function ImageMaintenancePanel() {
  const backend = useProgressBackend();
  const profile = useSettingsStore(state => state.activeProfileId);
  const connected = useSettingsStore(state => state.connectionStatus === "connected");
  const auth = useDesktopAuthRevision();
  return backend ? <ImageMaintenance key={JSON.stringify([backend.key,backend.libraryId,profile,auth,connected])} backend={backend} profile={profile} auth={auth} connected={connected} /> : null;
}
function ImageMaintenance({ backend, profile, auth, connected }: { backend: ProgressBackend;profile:string;auth:number;connected:boolean }) {
  const available = connected && !backend.isDemo && !!backend.libraryId;
  const current = () => {
    const state = useSettingsStore.getState();
    return available && state.connectionStatus === "connected" && profile === state.activeProfileId &&
      auth === currentAuthRevision() && isSelectedLibrary(backend);
  };
  const { confirm } = useFeedback(), [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const clear = async (covers: boolean) => {
    if (!current() || busy || !await confirm({ title: covers ? "Refresh library covers?" : "Clear temporary images?", detail: covers ? "The connected library will fetch covers again when you browse. Downloaded chapter files, device copies, notes and progress stay saved." : "Only temporary page and thumbnail images on the connected library are cleared. Downloaded chapter files and device copies stay saved.", confirmLabel: covers ? "Refresh covers" : "Clear temporary images" })) return;
    if (!current()) return;
    const controller = new AbortController();
    const check = () => { if (!current()) controller.abort(); };
    const unsubscribe = useSettingsStore.subscribe(check);
    const unsubscribeAuth = subscribeDesktopAuth(check);
    setBusy(true); setMessage("");
    try {
      const id = crypto.randomUUID(), result = (await createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live").ClearTemporaryLibraryImages({ input: { clientMutationId: id, cachedPages: !covers, cachedThumbnails: true, downloadedThumbnails: covers } }, undefined, AbortSignal.any([controller.signal,AbortSignal.timeout(30000)]))).clearCachedImages;
      // Stock returns null for skipped targets. A wider cleanup is never a match.
      const matches = (value: boolean | null | undefined, requested: boolean) =>
        requested ? value === true : value === null || value === false;
      if (result.clientMutationId !== id || result.cachedThumbnails !== true ||
          !matches(result.downloadedThumbnails,covers) || !matches(result.cachedPages,!covers)) throw Error("Unconfirmed cleanup");
      if (current()) setMessage(covers ? "Covers will be fetched again as you browse." : "Temporary library images cleared. Your saved chapters are kept.");
    } catch { if (current()) setMessage("Your library couldn’t confirm the cleanup. Reconnect and try again; an older engine may not support it."); }
    finally { unsubscribe(); unsubscribeAuth(); setBusy(false); }
  };
  return <section className="yomi-reader-preferences" aria-labelledby="image-maintenance-title"><h2 id="image-maintenance-title">Image maintenance</h2><p>{available ? "Refresh source images without removing your books or saved chapters." : "Connect a verified library to manage its images."}</p><div className="mt-4 flex flex-wrap gap-3"><button className="yomi-button yomi-button-secondary" disabled={!available || busy} onClick={() => void clear(false)}>Clear temporary library images</button><button className="yomi-button yomi-button-secondary" disabled={!available || busy} onClick={() => void clear(true)}>Refresh library covers</button></div>{(busy || message) && <p role="status" className="!mb-0 mt-3 text-xs">{busy ? "Waiting for your library to confirm…" : message}</p>}</section>;
}
