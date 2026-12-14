import { useQuery } from "@tanstack/react-query";
import { useDesktopAuthRevision } from "../api/suwayomi/desktopAuth";
import { readRuntimeInfo } from "../api/suwayomi/runtimeInfo";
import { compareSuwayomiVersions, parseStableRelease } from "../api/suwayomi/version";
import { isTauri, managedProfileId, useSettingsStore } from "../stores/useSettingsStore";

export function useServerRelease() {
  const state = useSettingsStore();
  const {serverBaseUrl, activeProfileId, connectionStatus, mockMode} = state;
  const auth = useDesktopAuthRevision();
  const connected = !mockMode && connectionStatus === "connected" && !!serverBaseUrl;
  const managed = isTauri() && !!state.serverDataPath && activeProfileId === managedProfileId(state);
  const runtime = useQuery({
    queryKey:["suwayomi-runtime-info",serverBaseUrl,activeProfileId,auth],
    enabled:connected, retry:false, refetchOnWindowFocus:false, gcTime:0,
    queryFn:({signal})=>readRuntimeInfo(serverBaseUrl,AbortSignal.any([signal,AbortSignal.timeout(10000)])),
  });
  const release = useQuery({
    queryKey:["suwayomi-latest-release"], enabled:connected && !managed, retry:false, staleTime: 3600000,
    queryFn:async({signal})=>{
      const response=await fetch("https://api.github.com/repos/Suwayomi/Suwayomi-Server/releases/latest",{
        signal:AbortSignal.any([signal,AbortSignal.timeout(10000)]), credentials:"omit", referrerPolicy:"no-referrer",
      });
      if (!response.ok) throw Error("Release unavailable");
      const result=await response.json();
      if (result.draft || result.prerelease || !parseStableRelease(result.tag_name)) throw Error("Unknown release");
      return (result.tag_name as string).replace(/^v/i,"");
    },
  });
  const checking = runtime.isFetching || (!managed && release.isFetching);
  const running = connected && !runtime.isError ? runtime.data : undefined;
  const latestVersion = connected && !managed && !release.isError ? release.data : undefined;
  const comparison = checking ? null : compareSuwayomiVersions(latestVersion,running?.version);
  return {connected, managed, running, latestVersion, checking, runtime, release,
    hasUpdate:comparison===1, runningPreview:comparison===-1,
    scope:JSON.stringify([activeProfileId,serverBaseUrl,auth,latestVersion])};
}
