// @vitest-environment happy-dom
import { act, useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WelcomeOnboarding } from "../layout/AppShell";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { render, waitForRender } from "../../test/render";
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), complete: vi.fn(), hasJava: true, failStart: false, blockedFolder: false,
  validation: undefined as Promise<void> | undefined, confirmation: undefined as Promise<void> | undefined, jar: undefined as Promise<unknown> | undefined, startup: undefined as Promise<number> | undefined, nextAttempt: 0 }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));
vi.mock("@tauri-apps/api/path", () => ({ appLocalDataDir: async () => "C:/OwnedPreview/app.yomikura.firstlaunch/" }));
vi.mock("../../stores/settingsStorage", () => ({ createSettingsStorage: () => localStorage }));
vi.mock("../../api/suwayomi/libraryIdentity", async (original) => ({
  ...await original<typeof import("../../api/suwayomi/libraryIdentity")>(),
  readLibraryIdentity: vi.fn(async () => undefined),
}));
let view: Awaited<ReturnType<typeof render>> | undefined;
function Harness() {
  const [done, setDone] = useState(false);
  const settings = useSettingsStore();
  return done ? <div>Library route opened</div> : <WelcomeOnboarding serverBaseUrl={settings.serverBaseUrl} setServerBaseUrl={settings.setServerBaseUrl}
    testConnection={async () => { useSettingsStore.setState({ connectionStatus: "connected" }); return true; }} errorMessage="" setMockMode={settings.setMockMode}
    onBeginSetup={() => {}} onConnected={() => { mocks.complete(); setDone(true); }} />;
}
beforeEach(() => {
  vi.clearAllMocks(); localStorage.clear(); mocks.hasJava = true; mocks.failStart = false; mocks.jar = undefined;
  mocks.validation = undefined; mocks.confirmation = undefined; mocks.startup = undefined; mocks.nextAttempt = 0; mocks.blockedFolder = false;
  Object.defineProperty(window, "isTauri", { value: true, configurable: true });
  useSettingsStore.setState({ ...useSettingsStore.getInitialState(), hasHydrated: true });
  mocks.invoke.mockImplementation(async (command: string) => {
    if (command === "get_portable_data_path") return "C:/OwnedPreview/YomikuraPortable";
    if (command === "desktop_storage_locations") return {
      profile: { path: "C:/Fixture/WebView", availableBytes: 2147483648 },
      defaultLibrary: { path: "C:/OwnedPreview/app.yomikura.firstlaunch/server-data", availableBytes: 2147483648 },
    };
    if (command === "choose_library_location") return { path: "E:/Fixture/Library", availableBytes: 1073741824 };
    if (command === "check_java_installed") return mocks.hasJava;
    if (command === "download_and_install_jre") { mocks.hasJava = true; return; }
    if (command === "download_suwayomi_jar") return mocks.jar ?? "verified.jar";
    if (command === "begin_backend_start") return "attempt-" + ++mocks.nextAttempt;
    if (command === "start_backend") { if (mocks.failStart) throw new Error("Local engine could not start"); return mocks.startup ?? 4568; }
    if (command === "managed_backend_location") return ["C:/OwnedPreview/app.yomikura.firstlaunch/server-data", true];
    if (command === "validate_library_folder") {
      if (mocks.blockedFolder) throw new Error("This folder contains files from another app or an unrecognized library.");
      return mocks.validation;
    }
    if (command === "complete_backend_start") return mocks.confirmation;
    if (command === "stop_backend") return;
    throw new Error(`Unexpected native command: ${command}`);
  });
});
afterEach(async () => { await view?.unmount(); view = undefined; Object.defineProperty(window, "isTauri", { value: false, configurable: true }); });
const calls = (command: string) => mocks.invoke.mock.calls.filter(([name]) => name === command);
async function setup(location?: string) {
  view = await render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><Harness /></MemoryRouter></QueryClientProvider>);
  await waitForRender(() => expect(view!.container.querySelector(".room-lights")).not.toBeNull());
  const skip = [...view.container.querySelectorAll("button")].find((button) => button.textContent === "Skip to library setup")!;
  await act(async () => skip.click());
  if (location) {
    const button = (text: string) => [...view!.container.querySelectorAll("button")].find((item) => item.textContent?.includes(text))!;
    await act(async () => button("Default library folder").click());
    await act(async () => button(location).click());
    if (location === "Choose a folder") expect(view!.container.textContent).toContain("1 GiB free");
    expect(calls("validate_library_folder")).toHaveLength(0);
    expect(useSettingsStore.getState().serverDataPath).toBe("");
  }
  const start = [...view.container.querySelectorAll("button")].find((button) => button.textContent?.includes("Set up my library"));
  if (!start) throw new Error("Recommended setup action is missing");
  await act(async () => start.click());
}
async function openReadingRoom() {
  const finish = () => [...view!.container.querySelectorAll("button")].find((button) => button.textContent?.includes("Open my reading room"));
  await vi.waitFor(() => expect(finish()).toBeDefined(), { timeout: 3000 });
  expect(mocks.complete).not.toHaveBeenCalled();
  await act(async () => finish()!.click());
  expect(mocks.complete).toHaveBeenCalledOnce();
}
it.each([
  ["Choose a folder", "E:/Fixture/Library", false],
  ["Portable mode", "C:/OwnedPreview/YomikuraPortable", true],
] as const)("validates %s only on explicit setup", async (choice, path, portable) => {
  mocks.jar = new Promise(() => {});
  await setup(choice);
  await waitForRender(() => expect(calls("download_suwayomi_jar")).toHaveLength(1));
  expect(calls("validate_library_folder")).toEqual([["validate_library_folder", { dataPath: path, forStartup: true }]]);
  expect(useSettingsStore.getState().serverDataPath).toBe(path);
  expect(useSettingsStore.getState().portableMode).toBe(portable);
  expect(view!.container.querySelector('[aria-current="step"]')?.textContent).toContain("Suwayomi");
  expect(calls("start_backend")).toHaveLength(0);
});
it("discards a folder validation when the same profile changes server", async () => {
  let release!: () => void;
  mocks.validation = new Promise<void>((resolve) => { release = resolve; });
  await setup("Choose a folder");
  await waitForRender(() => expect(calls("validate_library_folder")).toHaveLength(1));
  await act(async () => useSettingsStore.getState().setServerBaseUrl("https://other.example"));
  await act(async () => release());
  expect(useSettingsStore.getState().serverDataPath).toBe("");
  expect(useSettingsStore.getState().serverBaseUrl).toBe("https://other.example");
  expect(calls("check_java_installed")).toHaveLength(0);
});
it("installs missing reading essentials and hands the verified native engine to the app without stopping it", async () => {
  mocks.hasJava = false;
  await setup();
  await openReadingRoom();
  expect(calls("download_and_install_jre")).toHaveLength(1);
  expect(calls("start_backend")).toHaveLength(1);
  expect(calls("stop_backend")).toHaveLength(0);
  expect(useSettingsStore.getState().serverBaseUrl).toBe("http://127.0.0.1:4568");
  expect(useSettingsStore.getState().serverDataPath).toBe("C:/OwnedPreview/app.yomikura.firstlaunch/server-data");
  expect(useSettingsStore.getState().managedLibraryProfileId).toBe(useSettingsStore.getState().activeProfileId);
});
it("finishes a claimed startup without offering a late cancellation or storage switch", async () => {
  let finish!: () => void;
  mocks.confirmation = new Promise<void>((resolve) => { finish = resolve; });
  await setup();
  await waitForRender(() => expect(calls("complete_backend_start")).toHaveLength(1));
  expect(calls("validate_library_folder")[0][1]).toMatchObject({ forStartup: true });
  expect(view!.container.textContent).not.toContain("Cancel startup");
  expect(view!.container.textContent).not.toContain("Choose another folder");
  await act(async () => finish());
  await openReadingRoom();
  expect(calls("stop_backend")).toHaveLength(0);
});
it("keeps a rejected storage location out of settings and startup", async () => {
  mocks.blockedFolder = true;
  await setup();
  await waitForRender(() => expect(view!.container.querySelector('[role="alert"]')?.textContent).toContain("unrecognized library"));
  expect(useSettingsStore.getState().serverDataPath).toBe("");
  expect(calls("check_java_installed")).toHaveLength(0);
  expect(calls("download_suwayomi_jar")).toHaveLength(0);
});
it("never starts an abandoned engine when a download finishes after leaving setup", async () => {
  let release!: () => void; mocks.jar = new Promise<void>((resolve) => { release = resolve; });
  await setup();
  await waitForRender(() => expect(calls("download_suwayomi_jar")).toHaveLength(1));
  expect(view!.container.textContent).not.toContain("Continue offline");
  await view!.unmount(); view = undefined;
  await act(async () => release());
  expect(calls("start_backend")).toHaveLength(0);
});
it("a failed startup can retry without an old cleanup killing its replacement", async () => {
  mocks.failStart = true;
  await setup();
  await waitForRender(() => expect(view!.container.textContent).toContain("Your library couldn’t start."));
  mocks.failStart = false;
  const retry = [...view!.container.querySelectorAll("button")].find((button) => button.textContent?.includes("Try again"))!;
  await act(async () => retry.click());
  await openReadingRoom();
  expect(calls("start_backend")).toHaveLength(2);
  expect(calls("stop_backend")).toHaveLength(1);
});
it("cancels only the owned startup and ignores its late result after retry", async () => {
  let finishOld!: (port: number) => void;
  mocks.startup = new Promise<number>((resolve) => { finishOld = resolve; });
  await setup();
  await waitForRender(() => expect(calls("start_backend")).toHaveLength(1));
  const cancel = [...view!.container.querySelectorAll("button")].find((button) => button.textContent?.includes("Cancel startup"))!;
  await act(async () => cancel.click());
  await waitForRender(() => expect(view!.container.textContent).toContain("Library startup paused."));
  expect(calls("stop_backend")).toEqual([["stop_backend", { attempt: "attempt-1", healthCheckFailed: false }]]);
  mocks.startup = undefined;
  const retry = [...view!.container.querySelectorAll("button")].find((button) => button.textContent?.includes("Try again"))!;
  await act(async () => { retry.click(); finishOld(4567); });
  await openReadingRoom();
  expect(calls("complete_backend_start")).toEqual([["complete_backend_start", { attempt: "attempt-2" }]]);
  expect(calls("stop_backend")).toHaveLength(1);
});
it("creates a local profile without overwriting an existing remote library", async () => {
  useSettingsStore.setState({ profiles: [{ id: "remote", name: "Home", url: "https://home.example" }], activeProfileId: "remote", serverBaseUrl: "https://home.example" });
  await setup();
  await openReadingRoom();
  expect(useSettingsStore.getState().profiles.find((profile) => profile.id === "remote")?.url).toBe("https://home.example");
  expect(useSettingsStore.getState().activeProfileId).not.toBe("remote");
});
