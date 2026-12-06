// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { rememberLibrary } from "../../api/suwayomi/librarySession";
import { readingTimeScope, readReadingTime, READING_HEARTBEAT_MS, READING_IDLE_MS, recordReadingTime, setReadingTimeEnabled } from "../insights/readingTime";
import { useActiveReadingTime } from "./useActiveReadingTime";

const marker = "83258129-9c00-4295-873e-79610eed2392";
const backend: ProgressBackend = { key: '["live","http://127.0.0.1:4709"]', serverBaseUrl: "http://127.0.0.1:4709", isDemo: false, libraryId: marker };
const scope = readingTimeScope(backend)!;

it("stores an overlapping interval only once and keeps other libraries separate", async () => {
  const other = readingTimeScope({ ...backend, libraryId: "bc81e66a-c14b-4f03-88dc-8f5cdeeaf401" })!;
  await Promise.all([recordReadingTime(other, 100, 300), recordReadingTime(other, 200, 400)]);
  expect(await readReadingTime(other)).toBe(300);
  expect(await readReadingTime(scope)).toBe(0);
});

it("counts visible opted-in reading and pauses for idle, blur and Incognito", async () => {
  const testGlobal = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  testGlobal.IS_REACT_ACT_ENVIRONMENT = true;
  let focused = true;
  let visibility: DocumentVisibilityState = "visible";
  let instant = 1000;
  const focusMock = vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
  const visibilityMock = vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  const clock = vi.spyOn(performance, "now").mockImplementation(() => instant);
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const host = document.createElement("div");
  const root = createRoot(host);
  function Timer({ incognito = false }: { incognito?: boolean }) {
    useActiveReadingTime(backend, true, incognito);
    return null;
  }
  const advance = async (milliseconds: number) => {
    for (let i = 0; i < milliseconds; i += READING_HEARTBEAT_MS) {
      instant += READING_HEARTBEAT_MS;
      await vi.advanceTimersByTimeAsync(READING_HEARTBEAT_MS);
    }
  };

  try {
    rememberLibrary(backend.serverBaseUrl, { marker });
    setReadingTimeEnabled(false);
    await act(() => root.render(<Timer />));
    await advance(READING_HEARTBEAT_MS);
    expect(await readReadingTime(scope)).toBe(0);

    await act(() => setReadingTimeEnabled(true));
    await advance(READING_IDLE_MS + READING_HEARTBEAT_MS);
    expect(await readReadingTime(scope)).toBe(READING_IDLE_MS);

    await act(() => { window.dispatchEvent(new Event("focus")); });
    await advance(READING_HEARTBEAT_MS);
    focused = false;
    await act(() => { window.dispatchEvent(new Event("blur")); });
    await advance(2 * READING_HEARTBEAT_MS);
    expect(await readReadingTime(scope)).toBe(READING_IDLE_MS + READING_HEARTBEAT_MS);

    focused = true;
    visibility = "hidden";
    await act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    await advance(2 * READING_HEARTBEAT_MS);
    expect(await readReadingTime(scope)).toBe(READING_IDLE_MS + READING_HEARTBEAT_MS);

    await act(() => root.render(<Timer incognito />));
    visibility = "visible";
    await act(() => { window.dispatchEvent(new Event("focus")); });
    await advance(2 * READING_HEARTBEAT_MS);
    expect(await readReadingTime(scope)).toBe(READING_IDLE_MS + READING_HEARTBEAT_MS);
  } finally {
    await act(() => root.unmount());
    setReadingTimeEnabled(false);
    focusMock.mockRestore();
    visibilityMock.mockRestore();
    clock.mockRestore();
    vi.useRealTimers();
    delete testGlobal.IS_REACT_ACT_ENVIRONMENT;
  }
});
