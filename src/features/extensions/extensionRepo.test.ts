import { describe, expect, it } from "vitest";
import { getRepositorySnapshot, readRepositorySnapshots, saveRepositorySnapshot, validateExtensionRepositoryUrl } from "./extensionRepo";

describe("extension repository trust boundary", () => {
  it("accepts HTTPS JSON indexes", () => {
    expect(validateExtensionRepositoryUrl("https://example.com/repo/index.min.json")).toMatchObject({ valid: true, host: "example.com" });
  });

  it("rejects insecure remote and credential-bearing URLs", () => {
    expect(validateExtensionRepositoryUrl("http://example.com/index.json").valid).toBe(false);
    expect(validateExtensionRepositoryUrl("https://user:pass@example.com/index.json").valid).toBe(false);
  });

  it("allows local development over HTTP", () => {
    expect(validateExtensionRepositoryUrl("http://127.0.0.1:8080/index.json").valid).toBe(true);
  });

  it("keeps each library's store addresses separate at a reused server URL", () => {
    const url = "http://127.0.0.1:4567";
    const values = new Map<string, string>([["yomikura-extension-repositories-v1", JSON.stringify([
      { serverBaseUrl: url, repositories: ["https://legacy.example/index.json"], savedAt: 50 },
    ])]]);
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) };
    saveRepositorySnapshot(storage, url + "/", "original", ["https://example.com/index.json"], 123);
    expect(getRepositorySnapshot(storage, url, "original")).toMatchObject({ repositories: ["https://example.com/index.json"], savedAt: 123 });
    expect(getRepositorySnapshot(storage, url, "replacement")).toBeNull();
    saveRepositorySnapshot(storage, url, "replacement", ["https://other.example/index.json"], 124);
    saveRepositorySnapshot(storage, url, "original", []);
    expect(getRepositorySnapshot(storage, url, "original")).toBeNull();
    expect(getRepositorySnapshot(storage, url, "replacement")?.repositories).toEqual(["https://other.example/index.json"]);
    expect(readRepositorySnapshots(storage)).toHaveLength(2);
  });
});
