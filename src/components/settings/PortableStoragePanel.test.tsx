// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { expect, it, vi } from "vitest";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { render, waitForRender } from "../../test/render";
import PortableStoragePanel from "./PortableStoragePanel";

const { invoke, confirm, notify } = vi.hoisted(() => ({ invoke: vi.fn(), confirm: vi.fn(), notify: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("../ui/FeedbackProvider", () => ({ useFeedback: () => ({ confirm, notify }) }));

it("offers a library folder to readers whose old portable toggle left them in the portable folder", async () => {
  const portable = "C:/Fixture/YomikuraPortable";
  const storedPath = "C:\\Fixture\\YomikuraPortable";
  const local = { id: "managed", name: "On this device", url: "http://127.0.0.1:4567" };
  useSettingsStore.setState({
    activeProfileId: local.id, managedLibraryProfileId: local.id, profiles: [local], mockMode: false,
    serverDataPath: storedPath, portableMode: false, portableReturnPath: null,
  });
  invoke.mockImplementation(async (command: string) => {
    if (command === "get_portable_data_path") return portable;
    if (command === "select_directory") return null;
    throw new Error("Unexpected native command " + command);
  });
  const client = new QueryClient();
  const view = await render(<QueryClientProvider client={client}><PortableStoragePanel /></QueryClientProvider>);
  const choose = () => [...view.container.querySelectorAll("button")].find((button) => button.textContent === "Choose a library folder");
  try {
    await waitForRender(() => expect(choose()).toBeDefined());
    await act(async () => choose()!.click());
    expect(invoke).toHaveBeenCalledWith("select_directory");
    expect(confirm).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalledWith("stop_backend");
    expect(useSettingsStore.getState().serverDataPath).toBe(storedPath);
  } finally {
    await view.unmount();
    client.clear();
  }
});
