import { expect, it, vi } from "vitest";
import { performVerifiedExtensionAction } from "./extensionLifecycle";

const noWait = async () => undefined;
const publisher = { indexUrl: "https://fixture.example/store.json" };
const snapshot = (version: string, hasUpdate: boolean, isInstalled = true, extensionStore = publisher) => ({
  pkgName: "fixture", versionName: version, versionCodeLong: version, hasUpdate, isInstalled, extensionStore,
});
function sdk(before = snapshot("1", true)) {
  let state = before;
  return {
    GetExtensions: vi.fn(async () => ({ extensions: { nodes: [state] } })),
    ToggleExtensionInstall: vi.fn(async () => {}),
    set: (next: typeof state) => { state = next; },
  };
}

it("reconciles a lost update response with the installed version", async () => {
  const server = sdk();
  server.ToggleExtensionInstall.mockImplementationOnce(async () => {
    server.set(snapshot("2", false));
    throw new TypeError("Response interrupted");
  });
  await expect(performVerifiedExtensionAction(server, "fixture", "update", { pause: noWait }))
    .resolves.toMatchObject({ outcome: "changed", extension: { versionName: "2" } });
  expect(server.ToggleExtensionInstall).toHaveBeenCalledTimes(1);
});

it("requires an installed version increase even when the catalogue clears its update flag", async () => {
  const server = sdk();
  server.ToggleExtensionInstall.mockImplementationOnce(async () => { server.set(snapshot("1", false)); });
  await expect(performVerifiedExtensionAction(server, "fixture", "update", { pause: noWait }))
    .rejects.toThrow("Installed version 1 is still available");
  expect(server.ToggleExtensionInstall).toHaveBeenCalledTimes(1);
});

it("recovers a copy removed during a failed update only from the same store", async () => {
  const server = sdk();
  server.ToggleExtensionInstall.mockImplementationOnce(async () => { server.set(snapshot("2", false, false)); })
    .mockImplementationOnce(async () => { server.set(snapshot("2", false)); });
  await expect(performVerifiedExtensionAction(server, "fixture", "update", { pause: noWait }))
    .resolves.toMatchObject({ outcome: "recovered", extension: { versionName: "2" } });
  expect(server.ToggleExtensionInstall).toHaveBeenCalledTimes(2);
  const changedStore = sdk();
  changedStore.ToggleExtensionInstall.mockImplementationOnce(async () => {
    changedStore.set(snapshot("2", false, false, { indexUrl: "https://different.example/store.json" }));
  });
  await expect(performVerifiedExtensionAction(changedStore, "fixture", "update", { pause: noWait })).rejects.toThrow("did not confirm");
  expect(changedStore.ToggleExtensionInstall).toHaveBeenCalledTimes(1);
});

it("stops before attempting a repair if the reader switches libraries", async () => {
  const server = sdk();
  let current = true;
  server.ToggleExtensionInstall.mockImplementationOnce(async () => { current = false; });
  await expect(performVerifiedExtensionAction(server, "fixture", "update", { pause: noWait, isCurrent: () => current }))
    .rejects.toThrow("selected library changed");
  expect(server.ToggleExtensionInstall).toHaveBeenCalledTimes(1);
});

it("confirms a fully removed package through a complete catalogue", async () => {
  const removed = {
    GetExtensionState: vi.fn().mockResolvedValueOnce({ extension: snapshot("1", false) }).mockRejectedValue(new Error("Package absent")),
    GetExtensions: vi.fn().mockResolvedValue({ extensions: { nodes: [], pageInfo: { hasNextPage: false } } }),
    ToggleExtensionInstall: vi.fn().mockRejectedValue(new TypeError("Reply lost")),
  };
  await expect(performVerifiedExtensionAction(removed, "fixture", "uninstall", { pause: noWait }))
    .resolves.toEqual({ extension: null, outcome: "changed" });
});

it.each([401,403])("stops after an HTTP %i denial instead of attempting automatic recovery", async status => {
  const server = sdk();
  server.ToggleExtensionInstall.mockImplementationOnce(async () => {
    server.set(snapshot("1", true, false));
    throw {response:{status}};
  });
  await expect(performVerifiedExtensionAction(server,"fixture","update",{pause:noWait}))
    .rejects.toThrow(status === 401 ? "Sign in" : "permissions");
  expect(server.ToggleExtensionInstall).toHaveBeenCalledTimes(1);
});

it.each(["Unauthorized", "Forbidden"])("does not recover an update denied by GraphQL over HTTP 200 (%s)", async message => {
  const server = sdk();
  server.ToggleExtensionInstall.mockImplementationOnce(async () => {
    server.set(snapshot("1", true, false));
    throw { response: { status: 200, errors: [{message: "Exception while fetching data: " + message}] } };
  });
  await expect(performVerifiedExtensionAction(server, "fixture", "update", {pause:noWait}))
    .rejects.toThrow(message === "Unauthorized" ? "Sign in" : "permissions");
  expect(server.ToggleExtensionInstall).toHaveBeenCalledTimes(1);
});

it("preserves direct-read permission errors through the verification loop", async () => {
  const server = sdk();
  const read = vi.fn().mockResolvedValueOnce({extension:snapshot("1", true)})
    .mockRejectedValue({response:{status:403}});
  await expect(performVerifiedExtensionAction({...server,GetExtensionState:read}, "fixture", "update", {pause:noWait}))
    .rejects.toThrow("permissions");
  expect(read).toHaveBeenCalledTimes(2);
  expect(server.ToggleExtensionInstall).toHaveBeenCalledTimes(1);
});
