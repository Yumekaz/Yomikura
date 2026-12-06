import { describe, expect, it } from "vitest";
import { openTrackerAuthorization, secureTrackerConnection, validateTrackerReply } from "./trackerLogin";

const nonce = "b".repeat(32);
const returnPage = new URL("https://reading.example/library/tracker-return.html");

describe("tracker authorization", () => {
  it("includes one attempt and keeps the provider response in the fragment", () => {
    const url = new URL(openTrackerAuthorization(2, "https://anilist.co/api/v2/oauth/authorize?client_id=123", returnPage, nonce));
    expect(url.searchParams.get("client_id")).toBe("123");
    expect(JSON.parse(url.searchParams.get("state")!)).toMatchObject({
      nonce, trackerId: 2, redirectUrl: returnPage.href + "#",
    });
  });

  it("rejects a different provider, lookalike address and changed relay", () => {
    for (const url of [
      "https://myanimelist.net/v1/oauth2/authorize",
      "https://anilist.co.example/api/v2/oauth/authorize",
      "https://anilist.co/api/v2/oauth/authorize?redirect_uri=https://elsewhere.example/return",
    ]) expect(() => openTrackerAuthorization(2, url, returnPage, nonce)).toThrow();
  });

  it("accepts the selected attempt and provider once the response is validated", () => {
    const reply = { nonce, trackerId: 2, value: "disposable-fixture" };
    expect(validateTrackerReply(reply, 2, nonce)).toEqual(reply);
    expect(validateTrackerReply(reply, 4, nonce)).toBeUndefined();
    expect(validateTrackerReply(reply, 2, "c".repeat(32))).toBeUndefined();
    expect(validateTrackerReply({ ...reply, value: "one&two" }, 2, nonce)).toBeUndefined();
    expect(validateTrackerReply({ ...reply, denied: true }, 2, nonce)).toEqual({ nonce, trackerId: 2, denied: true });
  });

  it("requires a verified HTTPS or loopback library for sign-in", () => {
    const backend = { key: "fixture", libraryId: "verified", isDemo: false };
    expect(secureTrackerConnection({ ...backend, serverBaseUrl: "http://127.0.0.1:1234" })).toBe(true);
    expect(secureTrackerConnection({ ...backend, serverBaseUrl: "https://reading.example/library" })).toBe(true);
    expect(secureTrackerConnection({ ...backend, serverBaseUrl: "http://reading.example" })).toBe(false);
    expect(secureTrackerConnection({ ...backend, libraryId: undefined, serverBaseUrl: "https://reading.example/library" })).toBe(false);
  });
});
