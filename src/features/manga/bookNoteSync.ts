import type { SuwayomiSdk } from "../../api/graphql/client";
import { BOOK_NOTE_KEY } from "./bookNoteStorage";

const prefix = "yomikura.notes.v2:";
const revisionId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const parentId = /^(?:legacy:[a-f0-9]{64}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/;
// Suwayomi's existing MangaMetaTable limits each value to 4096 characters.
const metadataLimit = 4000;
export const maxBookNoteLength = 20_000;
type NoteSdk = Pick<SuwayomiSdk, "GetMangaNotes" | "SaveBookNoteRevision">;
type NoteMeta = { key: string; value: string };
export type BookNote = { heads: string[]; versions: string[] };

async function legacyId(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return "legacy:" + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function readRevision(entries: Map<string, string>, key: string, value: string) {
  const header = JSON.parse(value);
  if (!Number.isSafeInteger(header?.parts) || header.parts < 1 || header.parts >= entries.size) {
    if (header?.parts !== undefined) throw new Error("A library note revision is incomplete.");
    return header;
  }
  const fields = [];
  for (let index = 0; index < header.parts; index += 1) {
    const part = entries.get(`${key}.${index}`);
    if (part === undefined) throw new Error("A library note revision is incomplete.");
    fields.push(part);
  }
  return JSON.parse(fields.join(""));
}

export async function decodeBookNote(meta: NoteMeta[]): Promise<BookNote> {
  const entries = new Map(meta.map(({ key, value }) => [key, value]));
  const revisions = new Map<string, string>();
  const superseded = new Set<string>();
  const legacy = entries.get(BOOK_NOTE_KEY);
  if (legacy !== undefined) revisions.set(await legacyId(legacy), legacy);
  for (const [key, value] of entries) {
    if (!key.startsWith(prefix)) continue;
    const id = key.slice(prefix.length);
    if (!revisionId.test(id)) continue; // These are fragments of a long revision.
    const record = readRevision(entries, key, value);
    if (typeof record?.text !== "string" || record.text.length > maxBookNoteLength ||
        !Array.isArray(record.parents) || record.parents.some((parent: unknown) =>
          typeof parent !== "string" || parent === id || !parentId.test(parent))) {
      throw new Error("A library note revision could not be read.");
    }
    revisions.set(id, record.text);
    record.parents.forEach((parent: string) => superseded.add(parent));
  }
  const heads = [...revisions.keys()].filter((id) => !superseded.has(id)).sort();
  if (!heads.length && revisions.size) throw new Error("The current library note could not be determined.");
  return { heads, versions: [...new Set(heads.map((id) => revisions.get(id)!))] };
}

async function readMetadata(sdk: NoteSdk, mangaId: number) {
  const { manga } = await sdk.GetMangaNotes({ id: mangaId }, undefined, AbortSignal.timeout(10000));
  if (manga.id !== mangaId) throw new Error("The library returned notes for a different book.");
  return manga.meta;
}

export async function readBookNote(sdk: NoteSdk, mangaId: number) {
  return decodeBookNote(await readMetadata(sdk, mangaId));
}

function encodeRevision(text: string, parents: string[]): NoteMeta[] {
  if (text.length > maxBookNoteLength) throw new Error("This note exceeds 20,000 characters.");
  const key = prefix + crypto.randomUUID();
  const encoded = JSON.stringify({ text, parents });
  if (encoded.length <= metadataLimit) return [{ key, value: encoded }];
  const pieces: NoteMeta[] = [];
  for (let offset = 0; offset < encoded.length;) {
    let end = Math.min(offset + metadataLimit, encoded.length);
    const tail = encoded.charCodeAt(end - 1);
    if (tail >= 0xd800 && tail <= 0xdbff) end -= 1;
    pieces.push({ key: `${key}.${pieces.length}`, value: encoded.slice(offset, end) });
    offset = end;
  }
  return [{ key, value: JSON.stringify({ parts: pieces.length }) }, ...pieces];
}

/** One server transaction publishes all metadata for a new immutable revision. */
export async function publishBookNote(sdk: NoteSdk, mangaId: number, text: string, parents: string[]) {
  const metas = encodeRevision(text, parents);
  const confirmed = (rows: NoteMeta[]) => {
    const saved = new Map(rows.map(({ key, value }) => [key, value]));
    return metas.every(({ key, value }) => saved.get(key) === value);
  };
  let receipt: NoteMeta[] = [];
  try {
    const result = await sdk.SaveBookNoteRevision({ input: { items: [{ mangaIds: [mangaId], metas }] } }, undefined, AbortSignal.timeout(15000));
    receipt = result.setMangaMetas?.metas.filter((meta) => meta.mangaId === mangaId) ?? [];
  } catch {
    // A dropped response can still have committed. Reconcile through a read.
  }
  const stored = await readMetadata(sdk, mangaId).catch((error) => {
    if (!confirmed(receipt)) throw error;
    return undefined;
  });
  if (!stored) return undefined;
  if (!confirmed(stored)) throw new Error("The library did not confirm that the note was saved.");
  return decodeBookNote(stored);
}

export function sameNoteHeads(left: BookNote, right: BookNote) {
  return left.heads.length === right.heads.length && left.heads.every((id, index) => id === right.heads[index]);
}
