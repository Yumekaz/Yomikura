import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import type { Update } from "@tauri-apps/plugin-updater";
import { Link } from "react-router-dom";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { compareSuwayomiVersions } from "../../api/suwayomi/version";
import { APP_VERSION } from "../../utils/appVersion";
import { updateFailure, type UpdatePhase } from "../../utils/updateFailure";
import { libraryFetch } from "../../api/suwayomi/desktopAuth";
import { installDesktopUpdate, UPDATE_BLOCK_MESSAGES, type UpdateBlock } from "../../utils/desktopUpdate";

export function TauriUpdaterRow() {
  const [checking, setChecking] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<Update | null>(null);
  const [error, setError] = useState<ReturnType<typeof updateFailure> | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<{ downloaded: number; total: number } | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [checked, setChecked] = useState(false);
  const [updateBlock, setUpdateBlock] = useState<UpdateBlock | null>(null);

  const handleCheckUpdate = async () => {
    setChecking(true);
    setError(null);
    setUpdateBlock(null);
    setChecked(true);
    try {
      const { check } = await import("@tauri-apps/plugin-updater");
      const update = await check();
      setUpdateInfo(update || null);
    } catch (err: any) {
      console.error("Update check failed:", err);
      setError(updateFailure(err, "checking"));
    } finally {
      setChecking(false);
    }
  };

  const handleInstallUpdate = async () => {
    if (!updateInfo) return;
    setDownloading(true);
    setError(null);
    setUpdateBlock(null);
    let phase: UpdatePhase = "installing";
    try {
      let totalBytes = 0;
      let downloadedBytes = 0;
      const blocked = await installDesktopUpdate(updateInfo, (value) => { phase = value; }, (event) => {
        switch (event.event) {
          case "Started":
            totalBytes = event.data.contentLength || 0;
            setDownloadProgress({ downloaded: 0, total: totalBytes });
            break;
          case "Progress":
            downloadedBytes += event.data.chunkLength;
            setDownloadProgress({ downloaded: downloadedBytes, total: totalBytes });
            break;
          case "Finished":
            setDownloadProgress(null);
            break;
        }
      });
      setUpdateBlock(blocked);
    } catch (err: any) {
      console.error("Update installation failed:", err);
      setError(updateFailure(err, phase));
    } finally {
      setDownloadProgress(null);
      setDownloading(false);
    }
  };

  return (
    <div className="rounded-xl border border-white/5 bg-ink-950/40 p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-slate-200">Application Updates</h3>
          <p className="text-xs text-slate-500 mt-1">Automatic checks follow stable releases.{APP_VERSION.includes("-") && <> You’re using a preview. <a className="text-yomi-jade underline" href="https://github.com/Yumekaz/Yomikura/releases" target="_blank" rel="noreferrer">View newer previews</a>.</>}</p>
        </div>
        <button onClick={handleCheckUpdate} disabled={checking || downloading} className="flex items-center gap-1.5 rounded-lg bg-yomi-jade/10 border border-yomi-jade/20 hover:bg-yomi-jade/20 px-3 py-1.5 text-xs font-semibold text-yomi-jade transition disabled:opacity-50">
          {checking ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /><span>Checking...</span></> : <span>Check for Updates</span>}
        </button>
      </div>
      {error && <div className="text-xs text-red-400 leading-normal" role="alert"><p>{error.message}</p><a className="yomi-text-link mt-2 inline-block" href="https://github.com/Yumekaz/Yomikura/releases/latest" target="_blank" rel="noopener noreferrer">Open official release page</a><details className="mt-2"><summary>Technical details</summary><pre className="mt-2 whitespace-pre-wrap break-all">{error.details}</pre></details></div>}
      {checked && !checking && !updateInfo && !error && <p className="text-xs text-yomi-jade flex items-center gap-1.5 font-semibold" role="status"><CheckCircle2 className="h-4 w-4" />No newer stable release is available. Running v{APP_VERSION}.</p>}
      {updateBlock && <p className="text-xs text-slate-300" role="status">{UPDATE_BLOCK_MESSAGES[updateBlock]} {updateBlock === "restore" && <Link className="yomi-text-link" to="/settings/backup">Open Backups</Link>}</p>}
      {updateInfo && <div className="rounded-lg bg-white/[0.02] border border-white/5 p-4 space-y-3 animate-fade-in">
        <div className="flex items-center justify-between"><span className="text-xs font-bold text-slate-200">Update Available: v{updateInfo.version}</span></div>
        <button onClick={handleInstallUpdate} disabled={downloading} className="w-full flex items-center justify-center gap-2 rounded-lg bg-yomi-jade py-2 px-4 text-xs font-bold text-ink-950 hover:bg-yomi-jade/90 transition disabled:opacity-50">
          {downloading ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /><span>{downloadProgress ? `Downloading: ${Math.round((downloadProgress.downloaded / (downloadProgress.total || 1)) * 100)}%` : "Installing update..."}</span></> : <span>Download &amp; Relaunch Update</span>}
        </button>
      </div>}
    </div>
  );
}

export function SuwayomiServerUpdaterRow() {
  const { serverBaseUrl, mockMode } = useSettingsStore();
  const [checking, setChecking] = useState(false);
  const [latestVersion, setLatestVersion] = useState<string | null>(null);
  const [runningVersion, setRunningVersion] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const checkServerUpdate = async () => {
    if (mockMode) {
      setRunningVersion("Demo sandbox");
      setLatestVersion(null);
      setError(null);
      return;
    }
    setChecking(true);
    setError(null);
    try {
      const cleanUrl = serverBaseUrl.replace(/\/$/, "");
      const infoResponse = await libraryFetch(`${cleanUrl}/api/graphql`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query: "query { aboutServer { version } }" }) });
      if (infoResponse.ok) {
        const infoData = await infoResponse.json();
        setRunningVersion(infoData.data?.aboutServer?.version || "Unknown");
      } else setRunningVersion("Unknown (server info endpoint unavailable)");
      const res = await fetch("https://api.github.com/repos/Suwayomi/Suwayomi-Server/releases/latest");
      if (!res.ok) throw new Error("Failed to check GitHub releases API.");
      const data = await res.json();
      setLatestVersion(data.tag_name ? data.tag_name.replace(/^v/, "") : null);
    } catch (err: any) {
      console.error("Suwayomi Server update check failed:", err);
      setError(err.message || String(err));
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => { void checkServerUpdate(); }, [serverBaseUrl, mockMode]);
  const versionComparison = useMemo(() => compareSuwayomiVersions(latestVersion, runningVersion), [latestVersion, runningVersion]);
  const hasUpdate = versionComparison === 1;
  const runningPreview = versionComparison === -1;

  return <div className="flex flex-col gap-3 rounded-xl border border-white/5 bg-ink-950/30 p-5">
    <div className="flex items-center justify-between gap-4"><div><span className="font-semibold text-sm text-slate-200">Suwayomi Server Engine</span><p className="text-xs text-slate-500 mt-1">{mockMode ? "No live server is contacted in Demo Sandbox." : `Running: ${runningVersion || "Checking..."} · Latest stable: ${latestVersion || "Checking..."}`}</p></div>{!mockMode && <button onClick={() => void checkServerUpdate()} disabled={checking} className="rounded-lg bg-yomi-jade/10 border border-yomi-jade/20 hover:bg-yomi-jade/20 px-3 py-1.5 text-xs font-semibold text-yomi-jade transition disabled:opacity-50">{checking ? "Checking..." : "Check"}</button>}</div>
    {hasUpdate && <div role="status" aria-label="Server update" className="rounded-lg border border-white/10 bg-ink-900 p-4 flex flex-wrap items-center justify-between gap-3"><div className="min-w-0 flex-1"><p className="text-sm text-slate-200 font-semibold">New Suwayomi release: v{latestVersion}</p><p className="mt-1 text-xs text-slate-400 leading-6">Yomikura’s local engine updates through app releases. For your own server, back up your library before upgrading.</p></div><a href="https://github.com/Suwayomi/Suwayomi-Server/releases/latest" target="_blank" rel="noopener noreferrer" className="yomi-button yomi-button-secondary shrink-0">View release</a></div>}
    {runningPreview && <p className="text-xs text-amber-300">This server is newer than the latest stable release. Treat it as a preview build and create a backup before upgrading again.</p>}
    {error && <span className="text-xs text-red-400" role="alert">Failed to check server updates: {error}</span>}
  </div>;
}
