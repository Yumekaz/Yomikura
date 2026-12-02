import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { customCoverStorageKey, metadataScope, moveManagedLibraryMetadata, readCover, saveCover } from "../../api/suwayomi/libraryMetadata";
import { rememberLibrary } from "../../api/suwayomi/librarySession";
import { changeCustomCover, exportBookCover } from "./customBookCover";
import { downloadExport } from "../reader/readerExport";

const first = "11111111-1111-4111-8111-111111111111";
const second = "22222222-2222-4222-8222-222222222222";
const server = "http://localhost:4567";
const moved = "http://localhost:4569";
const preferences = { serverBaseUrl: server, mockMode: false, connectionStatus: "error" };
vi.mock("../../stores/useSettingsStore", () => ({
  isTauri: () => false,
  useSettingsStore: { getState: () => preferences },
}));
vi.mock("../../api/suwayomi/validatePageBlob", () => ({ validatePageBlob: async () => undefined }));
vi.mock("../reader/readerExport", () => ({ safeExportName: (title: string) => title, nativeExport: vi.fn(), downloadExport: vi.fn() }));

const scope = () => metadataScope(preferences.serverBaseUrl)!;
const signal = new AbortController().signal;
const book = 27;
const custom = new File([new Uint8Array([0xff, 0xd8, 0xff, 4])], "custom.jpg", { type: "image/jpeg" });

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) });
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("IDBKeyRange", IDBKeyRange);
  preferences.serverBaseUrl = server;
  rememberLibrary(server, { marker: first });
});
afterEach(() => { vi.clearAllMocks(); vi.unstubAllGlobals(); });

it("isolates the same book ID across libraries and resets only the current cover", async () => {
  const origin = scope();
  const original = new Blob(["cached stock cover"], { type: "image/png" });
  await saveCover(origin, server + "/api/thumbnail", original);
  await changeCustomCover(origin, book, custom, signal);
  expect(await (await readCover(origin, customCoverStorageKey(book)))?.arrayBuffer()).toEqual(await custom.arrayBuffer());
  rememberLibrary(server, { marker: second });
  expect(await readCover(scope(), customCoverStorageKey(book))).toBeUndefined();
  await expect(changeCustomCover(origin, book, undefined, signal)).rejects.toThrow("selected library changed");
  rememberLibrary(server, { marker: first });
  await changeCustomCover(origin, book, undefined, signal);
  expect(await readCover(origin, customCoverStorageKey(book))).toBeUndefined();
  expect(await (await readCover(origin, server + "/api/thumbnail"))?.text()).toBe("cached stock cover");
});

it("moves a managed cover with its library and exports the selected bytes offline", async () => {
  const origin = scope();
  await changeCustomCover(origin, book, custom, signal);
  await moveManagedLibraryMetadata(server, moved, first);
  preferences.serverBaseUrl = moved;
  rememberLibrary(moved, { marker: first });
  const image = await readCover(scope(), customCoverStorageKey(book));
  expect(await image?.arrayBuffer()).toEqual(await custom.arrayBuffer());
  expect(await readCover(origin, customCoverStorageKey(book))).toBeUndefined();
  await expect(exportBookCover(scope(), "Book", undefined, image, signal)).resolves.toBe(true);
  const [download, filename] = vi.mocked(downloadExport).mock.calls[0];
  expect(filename).toBe("Book - Cover.jpg");
  expect(await download.arrayBuffer()).toEqual(await custom.arrayBuffer());
});

it("retains the last cover after an unsupported replacement", async () => {
  await changeCustomCover(scope(), book, custom, signal);
  const file = new File(["<svg xmlns='http://www.w3.org/2000/svg'/>"], "cover.png", { type: "image/png" });
  await expect(changeCustomCover(scope(), book, file, signal)).rejects.toThrow("JPEG");
  expect(await (await readCover(scope(), customCoverStorageKey(book)))?.arrayBuffer()).toEqual(await custom.arrayBuffer());
});
