import { expect, it, vi } from "vitest";
import { decodeBookNote, publishBookNote, readBookNote } from "./bookNoteSync";

function fixture() {
  const metadata = new Map([["yomikura.notes.v1", "Earlier note"]]);
  const get = vi.fn(async () => ({ manga: { id: 8, meta: [...metadata].map(([key, value]) => ({ key, value })) } }));
  const write = async ({ input }: { input: { items: { metas: { key: string; value: string }[] }[] } }) => {
    const metas = input.items[0].metas.map((row) => ({ ...row, mangaId: 8 }));
    for (const row of metas) metadata.set(row.key, row.value);
    return { setMangaMetas: { metas } };
  };
  return { backend: { GetMangaNotes: get, SaveBookNoteRevision: vi.fn(write) }, metadata, write };
}

it("keeps simultaneous revisions visible across sessions and resolves them explicitly", async () => {
  const { backend, metadata } = fixture();
  const a = await readBookNote(backend, 8);
  const b = await readBookNote(backend, 8);
  expect(a.versions).toEqual(["Earlier note"]);
  await Promise.all([
    publishBookNote(backend, 8, "Edited on Windows", a.heads),
    publishBookNote(backend, 8, "Edited on web", b.heads),
  ]);
  const conflict = await readBookNote(backend, 8);
  expect(conflict.versions.sort()).toEqual(["Edited on Windows", "Edited on web"]);
  await publishBookNote(backend, 8, "Reviewed text", conflict.heads);
  expect((await readBookNote(backend, 8)).versions).toEqual(["Reviewed text"]);
  expect(metadata.get("yomikura.notes.v1")).toBe("Earlier note");
  metadata.set("yomikura.notes.v1", "Another edit from an older build");
  expect((await readBookNote(backend, 8)).versions.sort()).toEqual(["Another edit from an older build", "Reviewed text"]);
});

it("stores a long Unicode note atomically through bounded metadata and reconciles a dropped response", async () => {
  const { backend, metadata, write } = fixture();
  backend.SaveBookNoteRevision.mockImplementationOnce(async (input) => {
    await write(input);
    throw new TypeError("Response interrupted");
  });
  const value = '📖\n"'.repeat(3500);
  const current = await readBookNote(backend, 8);
  await expect(publishBookNote(backend, 8, value, current.heads)).resolves.toMatchObject({ versions: [value] });
  expect([...metadata.values()].every((part) => part.length <= 4000)).toBe(true);
  expect(backend.SaveBookNoteRevision).toHaveBeenCalledOnce();
  const fragment = [...metadata.keys()].find((key) => key.endsWith(".0"))!;
  metadata.delete(fragment);
  await expect(decodeBookNote([...metadata].map(([key, value]) => ({ key, value })))).rejects.toThrow("incomplete");
});

it("requires a known committed revision before clearing the local draft", async () => {
  const { backend } = fixture();
  backend.SaveBookNoteRevision.mockRejectedValueOnce(new TypeError("Disconnected before save"));
  await expect(publishBookNote(backend, 8, "Waiting for sync", [])).rejects.toThrow("did not confirm");
  expect((await readBookNote(backend, 8)).versions).toEqual(["Earlier note"]);
});
