// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, waitForRender } from "../../test/render";
import LocalImportSection from "./LocalImportSection";

const fixture = vi.hoisted(() => ({
  invoke: vi.fn(), verify: vi.fn(), selected: vi.fn(),
  backend: { key: "fixture", libraryId: "fixture-id", serverBaseUrl: "http://localhost:4567", isDemo: false },
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: fixture.invoke }));
vi.mock("../../hooks/useProgressSynchronization", () => ({ useProgressBackend: () => fixture.backend }));
vi.mock("../../api/suwayomi/librarySession", () => ({ assertLibrarySession: fixture.verify }));
vi.mock("../../api/suwayomi/libraryUpdateState", () => ({ isSelectedLibrary: fixture.selected }));
vi.mock("../../api/graphql/client", () => ({
  createGraphqlClient: () => ({ GetServerSettings: async () => ({ settings: { localSourcePath: "test/local" } }) }),
}));
vi.mock("../../stores/useSettingsStore", () => {
  const profile = { activeProfileId: "fixture" };
  return { isTauri: () => true, useSettingsStore: Object.assign((read: (value: typeof profile) => unknown) => read(profile), { getState: () => profile }) };
});

afterEach(() => vi.resetAllMocks());

it.each(["closed", "changed", "unchanged"])("checks the import owner before copying when %s", async (outcome) => {
  fixture.invoke.mockResolvedValueOnce({ path: "test/local", supportsEpub: false })
    .mockResolvedValueOnce({ imported: ["sample.cbz"], error: null });
  fixture.selected.mockReturnValue(outcome !== "changed");
  const client = new QueryClient();
  const view = await render(<QueryClientProvider client={client}><LocalImportSection /></QueryClientProvider>);
  await waitForRender(() => expect(view.container.querySelector('input[type="file"]')).not.toBeNull());
  const input = view.container.querySelector<HTMLInputElement>('input[type="file"]')!;
  const file = new File(["fixture"], "sample.cbz");
  let release!: () => void;
  const pending = new Promise<ArrayBuffer>(resolve => { release = () => resolve(new ArrayBuffer(7)); });
  const read = vi.spyOn(file, "arrayBuffer").mockReturnValue(pending);
  Object.defineProperty(input, "files", { value: [file] });
  await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
  await act(async () => { input.form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  expect(read).toHaveBeenCalledOnce();
  if (outcome === "closed") await view.unmount();
  await act(async () => { release(); await pending; });
  if (outcome !== "closed") {
    await waitForRender(() => expect(view.container.textContent).toContain(outcome === "changed" ? "library changed" : "copied and verified"));
    expect(fixture.verify).toHaveBeenCalledWith(fixture.backend.serverBaseUrl, fixture.backend.libraryId);
    await view.unmount();
  }
  expect(fixture.invoke.mock.calls.filter(([cmd]) => cmd === "import_local_archives")).toHaveLength(outcome === "unchanged" ? 1 : 0);
  client.clear();
});
