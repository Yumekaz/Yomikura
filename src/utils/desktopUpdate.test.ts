// @vitest-environment happy-dom
import { afterEach, expect, it } from "vitest";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { checkStableDesktopUpdate } from "./desktopUpdate";

afterEach(() => clearMocks());

it("uses the native offer with the real updater wrapper and releases the right handles", async () => {
  const calls: string[] = [];
  mockIPC((command, payload) => {
    calls.push(command);
    switch (command) {
      case "check_stable_desktop_update":
        expect(payload).toEqual({});
        return { rid: 42, version: "1.1.0", currentVersion: "1.0.26", rawJson: { channel: "stable" } };
      case "plugin:updater|download":
        expect(payload).toMatchObject({ rid: 42 });
        return 73;
      case "plugin:updater|install":
        expect(payload).toEqual({ updateRid: 42, bytesRid: 73 });
        return;
      case "plugin:resources|close":
        expect(payload).toEqual({ rid: 42 });
        return;
      default:
        throw new Error("Unexpected updater request: " + command);
    }
  });
  const offer = await checkStableDesktopUpdate();
  expect(offer?.version).toBe("1.1.0");
  await offer!.download();
  await offer!.install();
  await offer!.close();
  expect(calls).toEqual([
    "check_stable_desktop_update", "plugin:updater|download",
    "plugin:updater|install", "plugin:resources|close",
  ]);
});
