import { expect, it } from "vitest";
import { groupLibrary, librarySearch } from "./libraryFacets";
import { compareLibraryBooks } from "./libraryPreferences";

const book = {
  id: 1, title: 'Re:Zero "Dawn"', author: "Renée Lee", artist: "日本", genre: ["Adventure", "Drama", "ＤＲＡＭＡ"],
  sourceId: "9007199254740993", source: { name: "Moon Press" }, status: "ON_HIATUS",
  trackRecords: { totalCount: 2 }, categories: { nodes: [{ id: 1 }, { id: 2 }] },
};
const categories = [{id: 1, name: "Weekends"}, {id: 2, name: "My favorites"}];

it("composes quoted terms, escaped quotes, exclusion and field alternatives with Unicode normalization", () => {
  expect(librarySearch('Re:Zero creator:"renee lee" -genre:romance genre:ＤＲＡＭＡ|fantasy')(book)).toBe(true);
  expect(librarySearch('title:"Re:Zero \\"Dawn\\"" status:"on hiatus" artist:日本 tracking:tracked')(book)).toBe(true);
  expect(librarySearch('source:"Moon Press" -genre:Drama')(book)).toBe(false);
  expect(librarySearch("source:9007199254740992")(book)).toBe(false);
  expect(librarySearch("source:9007199254740993")(book)).toBe(true);
  expect(librarySearch("が")({ ...book, title: "か" })).toBe(false);
  for (const query of ['creator:"Renée', 'genre:', '-title:', 'source:|abc', '""']) expect(librarySearch(query)(book)).toBe(false);
});

it("combines membership with AND and OR without changing assignments", () => {
  expect(librarySearch('collection:weekends collection:"my favorites"', categories)(book)).toBe(true);
  expect(librarySearch("collection:missing|weekends", categories)(book)).toBe(true);
  expect(librarySearch("collection:missing collection:weekends", categories)(book)).toBe(false);
  expect(book.categories.nodes).toEqual([{id:1},{id:2}]);
});

it("never infers negative facts from a missing field in a saved library", () => {
  const saved = { id: 44, title: "Moon" };
  for (const query of ["-genre:Drama", "-source:Moon", "-tracking:tracked", "-collection:Work", "-status:completed"]) {
    expect(librarySearch(query)(saved)).toBe(false);
  }
  expect(librarySearch("-genre:Drama")({...saved, genre: []})).toBe(true);
  expect(librarySearch("-tracking:tracked")({...saved, trackRecords: { totalCount: -1 }})).toBe(false);
});

it("separates duplicate source names, unknown values and untracked books", () => {
  const books = [book, { ...book, id: 2, sourceId: "0", trackRecords: {totalCount:0} }, {id:3, title:"Offline"}];
  const sources = groupLibrary(books, "source");
  expect(sources.views.map(v => v.name)).toEqual(["Moon Press · 0", "Moon Press · 9007199254740993", "Unknown source"]);
  expect(groupLibrary(books, "tracking").views.map(v=>v.name)).toEqual(["Tracked", "Tracking unknown", "Untracked"]);
  expect(groupLibrary(books, "collections").views).toEqual([]);
  expect(groupLibrary([], "genre").views).toEqual([]);
});

it("counts each title once per tag across 10,000 titles, preserving multi-genre membership", () => {
  const books = Array.from({ length: 10000 }, (_, id) => ({...book, id}));
  const {counts, views} = groupLibrary(books, "genre");
  expect(views).toHaveLength(2);
  expect(Object.values(counts)).toEqual([10000,10000]);
  expect(books.filter(librarySearch("genre:drama -genre:adventure"))).toHaveLength(0);
});

it("keeps missing dates last, resolves title ties and preserves shuffled order when filtering", () => {
  const books = Array.from({ length: 40 }, (_, id) => ({ id, title: "Twin", unreadCount: 0, hasStartedReading: false, fetchedAt: id }));
  for (const descending of [true,false]) {
    expect(compareLibraryBooks(books[0], books[1], "last_fetched", descending)).toBeGreaterThan(0);
    expect(compareLibraryBooks(books[0], books[1], "title", descending)).toBeLessThan(0);
  }
  const shuffle = (seed: number) => (a: typeof books[number], b: typeof books[number]) => compareLibraryBooks(a,b,"shuffle",false,seed);
  const even = ({id}:typeof books[number]) => !(id % 2);
  const sorted = books.slice().sort(shuffle(38));
  expect(sorted.filter(even)).toEqual(books.filter(even).sort(shuffle(38)));
  expect(sorted).not.toEqual(books.slice().sort(shuffle(39)));
});
