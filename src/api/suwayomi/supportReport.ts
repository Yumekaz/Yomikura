import { APP_VERSION } from "../../utils/appVersion";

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

const stages = {
  about: "App information",
  connection: "Connect to Suwayomi",
  java: "Prepare Java",
  startup: "Start the local library",
  screen: "Open app screen",
} as const;
export type SupportStage = keyof typeof stages;

export type StartupAttempt = {
  id: string;
  startedAt: number;
  elapsedMs: number;
  runtime: string;
  java: number[];
  port: number;
  exitCode?: number;
  outcome: keyof typeof outcomes;
};

export function startupOutcomeLabel(value: unknown) {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(outcomes, value) ? outcomes[value as keyof typeof outcomes] : undefined;
}

export async function readStartupAttempts(dataPath: string) {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<StartupAttempt[]>("get_backend_startup_attempts", { dataPath });
}

function version(value: unknown) {
  return typeof value === "string"
    ? /^(?:v)?(\d{1,4}\.\d{1,4}\.\d{1,6}(?:-(?:alpha|beta|rc)(?:\.\d{1,4})?)?)$/i.exec(value)?.[1]
    : undefined;
}

export function makeSupportReport(input: {
  desktop: boolean;
  stage: SupportStage;
  connection: unknown;
  serverVersion?: unknown;
  attempts?: readonly StartupAttempt[];
}) {
  const connection = ["connected", "disconnected", "testing", "error"].includes(input.connection as string)
    ? input.connection : "unknown";
  const attempts = input.attempts?.slice(0, 2).flatMap((attempt) => {
    const outcome = startupOutcomeLabel(attempt?.outcome);
    if (!outcome) return [];
    const runtime = typeof attempt.runtime === "string" ? /^Suwayomi-Server-v(.+)\.jar$/.exec(attempt.runtime)?.[1] : undefined;
    const java = Array.isArray(attempt.java) && attempt.java.length === 4 &&
      [...attempt.java].every((part) => Number.isSafeInteger(part) && part >= 0 && part <= 9999)
      ? attempt.java.join(".") : undefined;
    const elapsedSeconds = Number.isFinite(attempt.elapsedMs) && attempt.elapsedMs >= 0 && attempt.elapsedMs <= 600_000
      ? Math.round(attempt.elapsedMs / 1000) : undefined;
    return [{ outcome, suwayomi: version(runtime), java, elapsedSeconds }];
  });
  return JSON.stringify({
    reportVersion: 1,
    yomikura: version(APP_VERSION),
    app: input.desktop ? "Desktop" : "Web",
    stage: stages[input.stage],
    connection,
    suwayomi: version(input.serverVersion) ?? attempts?.[0]?.suwayomi ?? "Unavailable",
    startupAttempts: attempts?.length ? attempts : undefined,
  }, null, 2) + "\n";
}
