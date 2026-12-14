import { createGraphqlClient } from "../../api/graphql/client";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";
import { deleteCachedChapter, type CachedChapter } from "../../api/suwayomi/offlineCache";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { useDownloadStore } from "../../stores/useDownloadStore";

export type CopyTarget = {
  id: number; mangaId: number; mangaTitle: string; name: string; chapterNumber: number;
  sourceOrder?: number; scanlator?: string | null; sourceId?: string;
  server: boolean; device?: CachedChapter;
};
export type Removal = { backend: ProgressBackend; profile: string; targets: CopyTarget[] };
export type LocationChoice = "device" | "server" | "both";

export function matchesCopy(target: Pick<CopyTarget,"id"|"mangaId"|"name"|"chapterNumber"|"sourceOrder"|"scanlator">, item: Pick<CachedChapter, "id" | "mangaId" | "name" | "chapterNumber" | "sourceOrder" | "scanlator">) {
  return target.id === item.id && target.mangaId === item.mangaId && target.name === item.name &&
    target.chapterNumber === item.chapterNumber && target.sourceOrder === item.sourceOrder &&
    (target.scanlator ?? "") === (item.scanlator ?? "");
}

export async function removeCopies({ backend, profile, targets }: Removal, choice: LocationChoice, signal: AbortSignal,
  proceed: (name: string) => boolean = () => true) {
  const check = () => {
    signal.throwIfAborted();
    if (!isSelectedLibrary(backend) || useSettingsStore.getState().activeProfileId !== profile)
      throw new Error("Library changed");
  };
  const sdk = createGraphqlClient(backend.serverBaseUrl + "/api/graphql", {libraryId: backend.libraryId ?? null, signal}, backend.isDemo ? "demo" : "live");
  const deadline = () => AbortSignal.timeout(15000);
  const removed: number[] = [];
  const failures: string[] = [];
  let serverCount = 0, deviceCount = 0;
  for (const item of targets) {
    const server = choice !== "device" && item.server;
    const device = choice !== "server" && item.device;
    if (!server && !device) continue;
    if (!proceed(item.name)) { failures.push("Stopped. Remaining chapters were not processed."); break; }
    const safe = () => {
      check();
      const active = useDownloadStore.getState().activeDownloads[item.id];
      if (active && active.status !== "success") throw new Error();
    };
    let remoteDone = false;
    try {
      check();
      if (server) {
        if (!backend.libraryId || backend.isDemo || !item.sourceId || item.sourceId === "0" ||
            useSettingsStore.getState().connectionStatus !== "connected") throw new Error();
        if (device) {
          if (!matchesCopy(item, device) || device.mangaTitle !== item.mangaTitle) throw new Error();
          await deleteCachedChapter(backend.serverBaseUrl, item.id, backend.isDemo, backend.libraryId, {expected:device, check:safe, checkOnly:true});
        }
        const id = item.id;
        const {chapter} = await sdk.GetRemovalChapter({id}, undefined, deadline());
        if (!matchesCopy(item, chapter) || chapter.manga?.title !== item.mangaTitle ||
          String(chapter.manga.sourceId) !== item.sourceId || !chapter.isDownloaded) throw new Error();
        const {downloadStatus} = await sdk.GetDownloadStatus(undefined, undefined, deadline());
        if (downloadStatus.queue.some(job => job.chapter.id === id)) throw new Error();
        check();
        if (useSettingsStore.getState().connectionStatus !== "connected") throw new Error();
        const result = await sdk.DeleteDownloadedChapter({input:{id}}, undefined, deadline());
        const receipt = result.deleteDownloadedChapter?.chapters;
        if (receipt?.id !== id || receipt.isDownloaded !== false) throw new Error();
        const fresh = (await sdk.GetRemovalChapter({id}, undefined, deadline())).chapter;
        if (!matchesCopy(item, fresh) || fresh.isDownloaded !== false || fresh.manga?.title !== item.mangaTitle ||
          String(fresh.manga.sourceId) !== item.sourceId) throw new Error();
        await assertLibrarySession(backend.serverBaseUrl, backend.libraryId);
        remoteDone = true;
        serverCount++;
      }
      if (device) {
        safe();
        if (!matchesCopy(item, device) || device.mangaTitle !== item.mangaTitle) throw new Error();
        await deleteCachedChapter(backend.serverBaseUrl, item.id, backend.isDemo, backend.libraryId ?? "", {expected: device, check: safe});
        deviceCount++;
      }
      removed.push(item.id);
    } catch {
      failures.push(item.name + (remoteDone ? " · Server removed, device removal unconfirmed" :
        server ? " · Server removal unconfirmed. No device copy removed." : " · Device removal unconfirmed"));
      if (signal.aborted || !isSelectedLibrary(backend) || useSettingsStore.getState().activeProfileId !== profile) break;
    }
  }
  return { removed, failures, deviceCount, serverCount };
}
