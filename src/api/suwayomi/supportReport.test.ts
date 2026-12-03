import { expect, it } from "vitest";
import { makeSupportReport, type StartupAttempt } from "./supportReport";
import { APP_VERSION } from "../../utils/appVersion";

const canaries = {
  address: "https://private-reader.example",
  path: "C:\\Users\\FixtureName\\Books",
  cookie: "fixture-cookie-value",
  token: "fixture-token-value",
  title: "Private comic fixture",
};

it("reports only allowlisted outcomes, version numbers and bounded measurements", () => {
  const attempt = {
    ...canaries,
    id: "fixture-device-identifier",
    startedAt: 1923441349245,
    elapsedMs: 9123,
    runtime: "Suwayomi-Server-v2.4.2373.jar",
    java: [21, 0, 13, 1],
    port: 45123,
    exitCode: 32,
    outcome: "earlyExit",
  } satisfies StartupAttempt & typeof canaries;
  const report = makeSupportReport({
    desktop: true, stage: "startup", connection: "error", serverVersion: canaries.token,
    attempts: [attempt, { ...attempt, outcome: "ready" }, { ...attempt, outcome: "cancelled" }],
  });
  expect(JSON.parse(report)).toEqual({
    reportVersion: 1, yomikura: APP_VERSION, app: "Desktop", stage: "Start the local library", connection: "error",
    suwayomi: "Unavailable", startupAttempts: ["Suwayomi exited before the library was ready", "Library ready"].map((outcome) => ({
      outcome, suwayomi: "2.4.2373", java: "21.0.13.1", elapsedSeconds: 9,
    })),
  });
  for (const secret of Object.values(canaries)) expect(report).not.toContain(secret);
});

it("omits free-text runtime and replaces unrecognized connection statuses", () => {
  const report = makeSupportReport({ desktop: false, stage: "connection", serverVersion: canaries.address, connection: canaries.cookie });
  expect(JSON.parse(report)).toEqual({ reportVersion: 1, yomikura: APP_VERSION, app: "Web",
    stage: "Connect to Suwayomi", connection: "unknown", suwayomi: "Unavailable" });
});
