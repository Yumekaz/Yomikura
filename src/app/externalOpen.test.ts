import { expect, it } from "vitest";
import { openStoreInvitation } from "./externalOpen";

it.each(["yomikura", "web+yomikura"])("validates a %s store invitation for review", (scheme) => {
  const url = "https://example.com/extension-store.json";
  expect(openStoreInvitation(`${scheme}://extension-store?url=${encodeURIComponent(url)}`)).toEqual({ kind: "store", url });
});

it.each([
  "yomikura://somewhere-else?url=https%3A%2F%2Fexample.com%2Frepo.json",
  "yomikura://extension-store?url=https%3A%2F%2Fexample.com%2Ffeed.txt",
  "web+yomikura://extension-store?url=https%3A%2F%2Fexample.com%2Frepo.json&url=https%3A%2F%2Fother.example%2Frepo.json",
  "yomikura://extension-store?url=http%3A%2F%2Fexample.com%2Frepo.json",
])("sends unsupported invitation input to an error review", (address) => {
  expect(openStoreInvitation(address)).toEqual({ kind: "store", url: null });
});
