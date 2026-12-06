// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { progressBackend } from "../../api/suwayomi/backendIdentity";
import { discardBookShortcut, readBookShortcut, saveBookShortcut, shortcutEditionMatches, shortcutLibraryMatches } from "./bookShortcuts";

it("requires the original library address and marker even when two libraries reuse the same IDs", () => {
  const marker = "de0053bc-398e-4a22-b126-7ff52add1ed1";
  const secondMarker = "0dd03321-f583-4d18-a675-25b081a266d2";
  const backend = { ...progressBackend("http://127.0.0.1:4567"), libraryId: marker };
  const original = { id: 1, sourceId: "1", url: "/series/original" };
  const token = saveBookShortcut(backend, original);
  try {
    const shortcut = readBookShortcut(token)!;
    expect(shortcutLibraryMatches(shortcut, backend)).toBe(true);
    expect(shortcutLibraryMatches(shortcut, { ...backend, libraryId: secondMarker })).toBe(false);
    expect(shortcutLibraryMatches(shortcut, { ...backend, serverBaseUrl: "http://127.0.0.1:4568" })).toBe(false);
    expect(shortcutEditionMatches(shortcut, original)).toBe(true);
    expect(shortcutEditionMatches(shortcut, { ...original, url: "/series/another" })).toBe(false);
    expect(shortcutEditionMatches(shortcut, { ...original, sourceId: "2" })).toBe(false);
    expect(readBookShortcut("1")).toBeUndefined();
  } finally {
    discardBookShortcut(token);
  }
  expect(readBookShortcut(token)).toBeUndefined();
});
