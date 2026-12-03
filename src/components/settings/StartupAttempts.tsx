import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { readStartupAttempts, startupOutcomeLabel, type SupportStage } from "../../api/suwayomi/supportReport";
import SupportReport from "./SupportReport";

export default function StartupAttempts({ dataPath, stage = "startup" }: { dataPath: string; stage?: SupportStage }) {
  const [open, setOpen] = useState(false);
  const attempts = useQuery({
    queryKey: ["managed startup attempts", dataPath],
    queryFn: () => readStartupAttempts(dataPath),
    enabled: open && !!dataPath,
    gcTime: 0,
    retry: false,
  });
  return <details className="yomi-error-details" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>Startup diagnostics</summary>
    {attempts.isFetching && <p role="status">Reading startup diagnostics…</p>}
    {attempts.isError && <p role="status">Startup diagnostics could not be read.</p>}
    {attempts.data?.length ? <ul className="mt-2 space-y-2 text-xs">
      {attempts.data.map((attempt, index) => <li key={attempt.id}>
        <strong>{index === 0 ? "Latest attempt" : "Previous attempt"} · {startupOutcomeLabel(attempt.outcome) ?? "Unknown result"}</strong>
        <div>{new Date(attempt.startedAt).toLocaleString()} · {Math.round(attempt.elapsedMs / 100) / 10} s · local port {attempt.port}</div>
        <div>{attempt.runtime} · Java {attempt.java.join(".")}{attempt.exitCode != null && " · exit code " + attempt.exitCode}</div>
      </li>)}
    </ul> : attempts.isSuccess && <p>No managed startup attempts are recorded yet.</p>}
    {open && <SupportReport stage={stage} dataPath={dataPath} />}
  </details>;
}
