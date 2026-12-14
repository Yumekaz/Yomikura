import { useId, useState } from "react";
import { makeSupportReport, readStartupAttempts, type SupportStage } from "../../api/suwayomi/supportReport";
import { readRuntimeInfo } from "../../api/suwayomi/runtimeInfo";
import { useDesktopAuthRevision } from "../../api/suwayomi/desktopAuth";
import { managedProfileId, isTauri, useSettingsStore } from "../../stores/useSettingsStore";

export default function SupportReport({ stage, dataPath }: { stage?: SupportStage; dataPath?: string }) {
  const scope = useSettingsStore(state => JSON.stringify([state.serverBaseUrl,state.activeProfileId,
    state.mockMode,state.connectionStatus,state.serverDataPath,managedProfileId(state)]));
  const auth = useDesktopAuthRevision();
  return <ScopedReport key={JSON.stringify([scope,auth,stage,dataPath])} stage={stage} dataPath={dataPath}/>;
}

function ScopedReport({stage,dataPath}: {stage?:SupportStage;dataPath?:string}) {
  const id = useId();
  const [report, setReport] = useState("");
  const [busy, setBusy] = useState(false);

  const preview = async () => {
    const { serverBaseUrl, serverDataPath, connectionStatus, mockMode, activeProfileId } = useSettingsStore.getState();
    const desktop = isTauri();
    const probeRuntime = !mockMode && connectionStatus === "connected" && !dataPath;
    const ownsServer = activeProfileId === managedProfileId(useSettingsStore.getState());
    const path = dataPath ?? (desktop && ownsServer ? serverDataPath : "");
    setBusy(true);
    try {
      const [runtime, attempts] = await Promise.all([
        probeRuntime ? readRuntimeInfo(serverBaseUrl, AbortSignal.timeout(4000)).catch(() => undefined) : undefined,
        desktop && path ? readStartupAttempts(path).catch(() => undefined) : undefined,
      ]);
      const connection = connectionStatus;
      const reportStage = stage ?? (connection === "error" ? "connection" : "about");
      setReport(makeSupportReport({ desktop, stage: reportStage, connection, serverVersion: runtime?.version, attempts }));
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    const url = URL.createObjectURL(new Blob([report], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "yomikura-support-report.json";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  };

  return <div className="space-y-2 text-left">
    <button id={stage ? undefined : "support-preview"} type="button" className="yomi-button yomi-button-secondary" disabled={busy} aria-expanded={!!report}
      aria-controls={report ? id : undefined} onClick={() => report ? setReport("") : void preview()}>
      {busy ? "Preparing report…" : report ? "Close report preview" : "Preview support report"}
    </button>
    {report && <section id={id} aria-label="Support report preview" className="space-y-2">
      <p className="text-sm text-slate-400">Review the report before saving. The file contains the versions and status shown here and stays on this device.</p>
      <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md bg-ink-950/60 p-3 text-xs text-slate-300"
        aria-label="Report contents" tabIndex={0}>{report}</pre>
      <button type="button" className="yomi-button yomi-button-primary" onClick={save}>Save support report</button>
    </section>}
  </div>;
}
