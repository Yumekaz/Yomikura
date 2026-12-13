import { SettingsLink } from "../SettingsLink";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Loader2 } from "lucide-react";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { compareSuwayomiVersions } from "../../api/suwayomi/version";
import { APP_RELEASE_CHANNEL, APP_VERSION } from "../../utils/appVersion";
import { readRuntimeInfo } from "../../api/suwayomi/runtimeInfo";
import { UPDATE_BLOCK_MESSAGES } from "../../utils/desktopUpdate";
import { useDesktopAppUpdate } from "../../hooks/useDesktopAppUpdate";
import { AppUpdateError } from "../AppUpdateError";

export function TauriUpdaterRow() {
  const { update: updateInfo, error, block, checked, checking, installing, refresh, install } = useDesktopAppUpdate();
  const [downloadProgress, setDownloadProgress] = useState<{ downloaded: number; total: number } | null>(null);

  const handleInstallUpdate = async () => {
    let totalBytes = 0, downloadedBytes = 0;
    await install((event) => {
      if (event.event === "Started") totalBytes = event.data.contentLength || 0;
      if (event.event === "Progress") downloadedBytes += event.data.chunkLength;
      setDownloadProgress(event.event === "Finished" || !totalBytes ? null : { downloaded: downloadedBytes, total: totalBytes });
    });
    setDownloadProgress(null);
  };

  return (
    <div className="rounded-xl border border-white/5 bg-ink-950/40 p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-slate-200">Application Updates</h3>
          <p className="text-xs text-slate-500 mt-1">Automatic checks follow stable releases.{APP_RELEASE_CHANNEL === "preview" && <> <a className="text-yomi-jade underline" href="https://github.com/Yumekaz/Yomikura/releases" target="_blank" rel="noreferrer">Download previews manually</a>.</>}</p>
        </div>
        <button onClick={() => void refresh()} disabled={checking || installing} className="flex items-center gap-1.5 rounded-lg bg-yomi-jade/10 border border-yomi-jade/20 hover:bg-yomi-jade/20 px-3 py-1.5 text-xs font-semibold text-yomi-jade transition disabled:opacity-50">
          {checking ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /><span>Checking...</span></> : <span>Check for Updates</span>}
        </button>
      </div>
      {error && <AppUpdateError error={error} />}
      {checked && !checking && !updateInfo && !error && <p className="text-xs text-yomi-jade flex items-center gap-1.5 font-semibold" role="status"><CheckCircle2 className="h-4 w-4" />No newer stable release is available. Running v{APP_VERSION}.</p>}
      {block && <p className="text-xs text-slate-300" role="status">{UPDATE_BLOCK_MESSAGES[block]} {block === "restore" && <SettingsLink to="/settings/backup">Open Backups</SettingsLink>}</p>}
      {updateInfo && <div className="rounded-lg bg-white/[0.02] border border-white/5 p-4 space-y-3 animate-fade-in">
        <div className="flex items-center justify-between"><span className="text-xs font-bold text-slate-200">Update Available: v{updateInfo.version}</span></div>
        <button onClick={() => void handleInstallUpdate()} disabled={installing} className="w-full flex items-center justify-center gap-2 rounded-lg bg-yomi-jade py-2 px-4 text-xs font-bold text-ink-950 hover:bg-yomi-jade/90 transition disabled:opacity-50">
          {installing ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /><span>{downloadProgress ? `Downloading: ${Math.round((downloadProgress.downloaded / downloadProgress.total) * 100)}%` : "Installing update..."}</span></> : <span>Download &amp; Relaunch Update</span>}
        </button>
      </div>}
    </div>
  );
}

export function SuwayomiServerUpdaterRow() {
  const { serverBaseUrl, mockMode } = useSettingsStore();
  const runtime = useQuery({ queryKey: ["suwayomi-runtime-info", serverBaseUrl], enabled: !mockMode && !!serverBaseUrl, retry: false,
    queryFn: ({ signal }) => readRuntimeInfo(serverBaseUrl, AbortSignal.any([signal, AbortSignal.timeout(10000)])),
  });
  const release = useQuery({ queryKey: ["suwayomi-latest-release"], enabled: !mockMode, retry: false,
    queryFn: async ({ signal }) => {
      const response = await fetch("https://api.github.com/repos/Suwayomi/Suwayomi-Server/releases/latest", { signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]) });
      if (!response.ok) throw new Error("The latest Suwayomi release couldn’t be checked.");
      const { tag_name } = await response.json();
      return typeof tag_name === "string" ? tag_name.replace(/^v/, "") : null;
    },
  });
  const checking = runtime.isFetching || release.isFetching;
  const running = runtime.isError ? undefined : runtime.data;
  const latestVersion = release.isError ? undefined : release.data;
  const versionComparison = compareSuwayomiVersions(latestVersion, running?.version);
  const hasUpdate = versionComparison === 1;
  const runningPreview = versionComparison === -1;

  return <div className="flex flex-col gap-3 rounded-xl border border-white/5 bg-ink-950/30 p-5">
    <div className="flex items-center justify-between gap-4"><div><span className="font-semibold text-sm text-slate-200">Suwayomi Server Engine</span><p className="text-xs text-slate-500 mt-1">{mockMode ? "No live server is contacted in Demo Sandbox." : `Running: ${running?.version ?? (runtime.isFetching ? "Checking…" : "Unavailable")} · Latest stable: ${latestVersion ?? (release.isFetching ? "Checking…" : "Unavailable")}`}</p></div>{!mockMode && <button onClick={() => { if (serverBaseUrl) void runtime.refetch(); void release.refetch(); }} disabled={checking} className="rounded-lg bg-yomi-jade/10 border border-yomi-jade/20 hover:bg-yomi-jade/20 px-3 py-1.5 text-xs font-semibold text-yomi-jade transition disabled:opacity-50">{checking ? "Checking..." : "Check"}</button>}</div>
    {!mockMode && running && <p className="text-xs text-slate-400" role="status">{running.platform
      ? `Server platform · ${running.platform.os.name} · Java ${running.platform.jvm.javaVersion}`
      : "Server platform details require a newer Suwayomi version."}</p>}
    {hasUpdate && <div role="status" aria-label="Server update" className="rounded-lg border border-white/10 bg-ink-900 p-4 flex flex-wrap items-center justify-between gap-3"><div className="min-w-0 flex-1"><p className="text-sm text-slate-200 font-semibold">New Suwayomi release: v{latestVersion}</p><p className="mt-1 text-xs text-slate-400 leading-6">Yomikura’s local engine updates through app releases. For your own server, back up your library before upgrading.</p></div><a href="https://github.com/Suwayomi/Suwayomi-Server/releases/latest" target="_blank" rel="noopener noreferrer" className="yomi-button yomi-button-secondary shrink-0">View release</a></div>}
    {runningPreview && <p className="text-xs text-amber-300">This server is newer than the latest stable release. Treat it as a preview build and create a backup before upgrading again.</p>}
    {!mockMode && runtime.isError && <p className="text-xs text-red-400" role="alert">The running server details couldn’t be checked. <SettingsLink to="/settings/connection" className="yomi-text-link">Open connection settings</SettingsLink></p>}
    {!mockMode && release.isError && <p className="text-xs text-red-400" role="alert">The latest Suwayomi release couldn’t be checked.</p>}
  </div>;
}
