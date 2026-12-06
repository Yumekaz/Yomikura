import { expect, it } from "vitest";
import { filterLibraryMetadata, libraryMetadataChoices, metadataFilters, metadataSearchLink } from "./libraryMetadataSearch";

const books = [
  { id: 1, author: "Aki", artist: "Mira & Co.", genre: ["Sci-Fi"], sourceId: "9007199254740993", source: { name: "Second edition" }, trackRecords: { totalCount: 1 } },
  { id: 2, author: "Mira & Co.", artist: null, genre: ["Sci-Fi comedy"], sourceId: "0", source: null, trackRecords: { totalCount: 0 } },
  { id: 3, author: "Mira", artist: "Aki", genre: ["SCI-FI"], sourceId: "9007199254740993" },
];

it("matches creators, whole genres, precise source IDs and known tracking records together", () => {
  const query = new URLSearchParams("creator=mira&genre=Sci-Fi&source=9007199254740993&tracking=tracked");
  expect(filterLibraryMetadata(books, metadataFilters(query)).map(({ id }) => id)).toEqual([1]);
  expect(filterLibraryMetadata(books, metadataFilters(new URLSearchParams("creator=mira&tracking=untracked"))).map(({ id }) => id)).toEqual([2]);
  expect(libraryMetadataChoices(books)).toEqual({ genres: ["Sci-Fi", "Sci-Fi comedy"],
    sources: [["9007199254740993", "Second edition"], ["0", "Source 0"]] });
});

it("keeps an exact metadata value through the library link", () => {
  const { pathname, search } = metadataSearchLink("creator", "Mira & Co.? みら");
  expect(pathname).toBe("/library");
  expect(metadataFilters(new URLSearchParams(search)).creator).toBe("Mira & Co.? みら");
});
