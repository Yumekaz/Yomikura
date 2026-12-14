// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ check: vi.fn(), invoke: vi.fn(), relaunch: vi.fn(), pause: vi.fn(), resume: vi.fn(), channel: "stable" }));
vi.mock("@tauri-apps/plugin-updater", () => ({ Update: class { constructor(offer: object) { return offer; } } }));
vi.mock("@tauri-apps/plugin-process", () => ({ relaunch: mocks.relaunch }));
vi.mock("@tauri-apps/api/core", async (original) => ({ ...await original<typeof import("@tauri-apps/api/core")>(), invoke: (command: string, ...args: unknown[]) => command === "check_stable_desktop_update" ? mocks.check(...args) : mocks.invoke(command, ...args) }));
vi.mock("../../stores/useSettingsStore", () => ({ useSettingsStore: vi.fn() }));
vi.mock("../../stores/useDownloadStore", () => ({
  useDownloadStore: { getState: () => ({ pauseForShutdown: mocks.pause, restoreDownloadJobs: mocks.resume }) },
}));
vi.mock("../../utils/appVersion", () => ({ APP_VERSION: "1.0.26", get APP_RELEASE_CHANNEL() { return mocks.channel; } }));
import { desktopUpdateInProgress, beginLibraryRestore } from "../../api/suwayomi/restoreIdentity";
import { checkStableDesktopUpdate, installDesktopUpdate } from "../../utils/desktopUpdate";
import { DesktopUpdates, useUpdateOwner, useDesktopAppUpdate } from "../../hooks/useDesktopAppUpdate";
import { TauriUpdaterRow } from "./UpdatePanels";
let cleanup = () => {};
beforeEach(() => {
  mocks.invoke.mockResolvedValue(null);
  mocks.pause.mockResolvedValue(undefined);
  mocks.resume.mockResolvedValue(undefined);
  mocks.channel = "stable";
});
afterEach(() => { cleanup(); vi.resetAllMocks(); localStorage.clear(); });
function OfferProbe() {
  const {update} = useDesktopAppUpdate();
  return <span data-offer={update?.version ?? ""} aria-hidden="true" />;
}
function Harness() {
  const owner = useUpdateOwner();
  return <DesktopUpdates.Provider value={owner}><TauriUpdaterRow /><OfferProbe /></DesktopUpdates.Provider>;
}
function mount() {
  const container = document.createElement("div"); document.body.append(container);
  const root = createRoot(container); act(() => root.render(<MemoryRouter><Harness /></MemoryRouter>));
  cleanup = () => { act(() => root.unmount()); container.remove(); };
  const click = async (text: string) => {
    const button = [...container.querySelectorAll("button")].find((button) => button.textContent?.includes(text));
    expect(button, text).toBeTruthy(); await act(async () => button!.click());
  };
  return { container, click };
}

it.each(["stable", "preview"])("uses the declared %s channel even with a numeric version", (channel) => {
  mocks.channel = channel;
  const { container } = mount();
  expect(container.textContent).toContain("Automatic checks follow stable releases.");
  const previewLink = container.querySelector('a[href="https://github.com/Yumekaz/Yomikura/releases"]');
  expect(!!previewLink).toBe(channel === "preview");
});

it("failed checks expose a recovery action and can retry without false success", async () => {
  mocks.check.mockRejectedValueOnce(new Error("network unavailable")).mockResolvedValueOnce(null);
  const { container, click } = mount(); await click("Check for Updates");
  await vi.waitFor(() => expect(container.querySelector('[role="alert"]')?.textContent).toContain("could not be checked"));
  expect(container.textContent).not.toContain("No newer stable release");
  expect(container.querySelector('a[href="https://github.com/Yumekaz/Yomikura/releases/latest"]')).toBeTruthy();
  await click("Check for Updates"); await vi.waitFor(() => expect(container.textContent).toContain("No newer stable release"));
  expect(container.querySelector('[role="alert"]')).toBeNull();
});

it("removes an install offer after a failed refresh and offers it again on retry", async () => {
  const update = { version: "9.0.0", close: vi.fn().mockResolvedValue(undefined), rawJson: { channel: "stable" } };
  mocks.check.mockResolvedValueOnce(update).mockRejectedValueOnce(new Error("connection reset")).mockResolvedValueOnce(update);
  const { container, click } = mount();
  await click("Check for Updates");
  expect(container.textContent).toContain("Download & Relaunch Update");
  await click("Check for Updates");
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("could not be checked");
  expect(update.close).toHaveBeenCalledOnce();
  expect(container.textContent).not.toContain("Download & Relaunch Update");
  await click("Check for Updates");
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(container.textContent).toContain("Download & Relaunch Update");
});

it.each([
  { version: "9.0.0-beta.1", rawJson: {} },
  { version: "9.0.0", rawJson: { channel: "preview" } },
  { version: "9.0.0", rawJson: { prerelease: true } },
])("ignores a preview offered by the stable feed ($version $rawJson)", async (release) => {
  const close = vi.fn().mockResolvedValue(undefined);
  mocks.check.mockResolvedValue({ ...release, close });
  await expect(checkStableDesktopUpdate()).resolves.toBeNull();
  expect(close).toHaveBeenCalledOnce();
});

it("accepts a legacy stable manifest with hyphens in build metadata", async () => {
  const release = { version: "9.0.0+build-info", rawJson: {} };
  mocks.check.mockResolvedValue(release);
  await expect(checkStableDesktopUpdate()).resolves.toBe(release);
  expect(mocks.check).toHaveBeenCalledWith();
});
it("successful installation followed by relaunch failure explains how to reopen", async () => {
  const update = { version: "9.0.0", close: vi.fn().mockResolvedValue(undefined), download: vi.fn(), install: vi.fn() };
  mocks.check.mockResolvedValue(update); mocks.relaunch.mockRejectedValue(new Error("relaunch denied"));
  const { container, click } = mount(); await click("Check for Updates"); await click("Download & Relaunch Update");
  await vi.waitFor(() => expect(container.querySelector('[role="alert"]')?.textContent).toContain("was installed"));
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("usual shortcut");
  expect(update.download).toHaveBeenCalledOnce(); expect(update.install).toHaveBeenCalledOnce(); expect(mocks.relaunch).toHaveBeenCalledOnce();
});

it("explains how to finish the owned library restore before installing", async () => {
  const update = { version: "9.0.0", close: vi.fn().mockResolvedValue(undefined), download: vi.fn(), install: vi.fn() };
  mocks.invoke.mockResolvedValue(4567);
  mocks.check.mockResolvedValue(update);
  beginLibraryRestore("http://localhost:4567");
  const { container, click } = mount();
  await click("Check for Updates"); await click("Download & Relaunch Update");
  expect(container.querySelector('[role="status"]')?.textContent).toContain("Finish or review the library restore");
  expect(container.querySelector('a[href="/settings/backup"]')).toBeTruthy();
  expect(update.download).not.toHaveBeenCalled(); expect(update.install).not.toHaveBeenCalled();
});

it("keeps another update and new restores out until the update finishes", async () => {
  let finishDownload!: () => void;
  const downloading = new Promise<void>((resolve) => { finishDownload = resolve; });
  const update = { download: vi.fn(() => downloading), install: vi.fn() };
  const installation = installDesktopUpdate(update, vi.fn());
  await vi.waitFor(() => expect(update.download).toHaveBeenCalledOnce());
  await expect(installDesktopUpdate(update, vi.fn())).resolves.toBe("update");
  expect(() => beginLibraryRestore("http://127.0.0.1:4567")).toThrow("Let the Yomikura update finish");
  finishDownload();
  await expect(installation).resolves.toBeNull();
  expect(beginLibraryRestore("http://127.0.0.1:4567")).toBeTruthy();
});


it("checkpoints device jobs before install and reopens the queue if handoff fails", async () => {
  const update = { download: vi.fn(), install: vi.fn().mockRejectedValue(new Error("handoff failed")) };
  mocks.resume.mockImplementation(async () => { if (desktopUpdateInProgress()) throw Error("still locked"); });
  await expect(installDesktopUpdate(update, vi.fn())).rejects.toThrow("handoff failed");
  expect(mocks.pause).toHaveBeenCalledOnce();
  expect(mocks.pause.mock.invocationCallOrder[0]).toBeLessThan(update.install.mock.invocationCallOrder[0]);
  expect(mocks.resume).toHaveBeenCalledOnce();
  await expect(mocks.resume.mock.results[0].value).resolves.toBeUndefined();
});

it("reports a failed handoff even when reopening the queue waits on storage", async () => {
  mocks.resume.mockReturnValueOnce(new Promise<void>(() => {}));
  const update = { download: vi.fn(), install: vi.fn().mockRejectedValue(new Error("handoff failed")) };
  await expect(installDesktopUpdate(update, vi.fn())).rejects.toThrow("handoff failed");
  expect(desktopUpdateInProgress()).toBe(false);
  expect(mocks.resume).toHaveBeenCalledOnce();
});

it("offers recovery when the checkpoint stalls and never hands off the timed-out attempt", async () => {
  vi.useFakeTimers();
  try {
    let releaseWrite!: () => void;
    const heldWrite = new Promise<void>((resolve) => { releaseWrite = resolve; });
    mocks.pause.mockReturnValue(heldWrite);
    const update = { version: "9.0.0", close: vi.fn().mockResolvedValue(undefined), download: vi.fn(), install: vi.fn() };
    mocks.check.mockResolvedValue(update);
    const { container, click } = mount();
    await click("Check for Updates");
    await click("Download & Relaunch Update");
    expect(mocks.pause).toHaveBeenCalledWith({ requireCheckpoint: true });
    expect(update.install).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(15_000));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("stopped before installation");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Reopen Yomikura");
    expect(mocks.resume).not.toHaveBeenCalled();
    expect(mocks.relaunch).not.toHaveBeenCalled();

    releaseWrite();
    await act(() => vi.runAllTimersAsync());
    expect(update.install).not.toHaveBeenCalled();
    await click("Download & Relaunch Update");
    expect(update.install).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

it("refuses native handoff when saving the paused checkpoint rejects", async () => {
  mocks.pause.mockRejectedValue(new Error("queue storage refused the write"));
  const update = { download: vi.fn(), install: vi.fn() };
  await expect(installDesktopUpdate(update, vi.fn())).rejects.toThrow("queue storage refused the write");
  expect(update.install).not.toHaveBeenCalled();
  expect(mocks.relaunch).not.toHaveBeenCalled();
});

it("retires the same offer for the shell and Settings when a fresh check fails",async()=>{
  const offer={version:"9.0.0", close:vi.fn().mockResolvedValue(undefined)};
  mocks.check.mockResolvedValueOnce(offer).mockRejectedValueOnce(Error("failed"));
  const {container,click}=mount();
  await click("Check for Updates");
  expect(container.querySelector("[data-offer]")?.getAttribute("data-offer")).toBe(offer.version);
  await click("Check for Updates");
  expect(offer.close).toHaveBeenCalledOnce();
  expect(container.querySelector("[data-offer]")?.getAttribute("data-offer")).toBe("");
  expect(container.textContent).not.toContain("Download & Relaunch");
});
it("keeps the checkpoint paused when a late restore blocks installation",async()=>{
  const update={download:vi.fn(),install:vi.fn()};
  mocks.invoke.mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce(4567);
  beginLibraryRestore("http://localhost:4567");
  await expect(installDesktopUpdate(update,vi.fn())).resolves.toBe("restore");
  expect(update.install).not.toHaveBeenCalled();
  expect(mocks.resume).not.toHaveBeenCalled();
  expect(desktopUpdateInProgress()).toBe(false);
});
