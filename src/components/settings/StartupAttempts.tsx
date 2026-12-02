import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

const outcomes = {
  starting: "Startup in progress",
  ready: "Library ready",
  cancelled: "Startup cancelled",
  launchFailed: "Suwayomi could not launch",
  earlyExit: "Suwayomi exited before the library was ready",
  monitorFailed: "The Suwayomi process could not be checked",
  portTimeout: "Suwayomi did not open its port within 75 seconds",
  healthCheckFailed: "Suwayomi did not answer the library health check",
} as const;

type Attempt = {
  id: string; startedAt: number; elapsedMs: number;
  runtime: string; java: number[]; port: number; exitCode?: number;
  outcome: keyof typeof outcomes;
};

export default function StartupAttempts({ dataPath }: { dataPath: string }) {
  const [open, setOpen] = useState(false);
  const attempts = useQuery({
    queryKey: ["managed startup attempts", dataPath],
    queryFn: async () => (await import("@tauri-apps/api/core")).invoke<Attempt[]>("get_backend_startup_attempts", { dataPath }),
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
        <strong>{index === 0 ? "Latest attempt" : "Previous attempt"} · {outcomes[attempt.outcome]}</strong>
        <div>{new Date(attempt.startedAt).toLocaleString()} · {Math.round(attempt.elapsedMs / 100) / 10} s · local port {attempt.port}</div>
        <div>{attempt.runtime} · Java {attempt.java.join(".")}{attempt.exitCode != null && " · exit code " + attempt.exitCode}</div>
      </li>)}
    </ul> : attempts.isSuccess && <p>No managed startup attempts are recorded yet.</p>}
  </details>;
}
