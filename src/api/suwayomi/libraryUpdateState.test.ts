import { beforeEach, describe, expect, it, vi } from "vitest";
import { progressBackend } from "./backendIdentity";
import { isSelectedLibrary, libraryCheckStartedAt } from "./libraryUpdateState";
const mocks = vi.hoisted(() => ({ state: { serverBaseUrl: "", mockMode: false } }));
vi.mock("../../stores/useSettingsStore", () => ({ useSettingsStore: { getState: () => mocks.state } }));
const first = progressBackend("http://first.example"), second = progressBackend("http://second.example");
beforeEach(() => {
  mocks.state = { serverBaseUrl: second.serverBaseUrl, mockMode: false };
});
describe("library update ownership", () => {
  it("checks the selected backend rather than the one from a previous profile", () => {
    expect(isSelectedLibrary(first)).toBe(false);
    expect(isSelectedLibrary(second)).toBe(true);
  });
  it("uses only valid server start timestamps", () => {
    expect(libraryCheckStartedAt("1796310000000")).toBe(1796310000000);
    for (const value of ["0", -1, Number.MAX_SAFE_INTEGER, "invalid", true, undefined]) {
      expect(libraryCheckStartedAt(value)).toBeUndefined();
    }
  });
  it("distinguishes demo from live libraries sharing an address and rejects incomplete connections", () => {
    expect(isSelectedLibrary(second)).toBe(true); expect(isSelectedLibrary(progressBackend(second.serverBaseUrl, true))).toBe(false);
    mocks.state.serverBaseUrl = "incomplete"; expect(isSelectedLibrary(second)).toBe(false);
  });
});
