import { expect, it } from "vitest";
import { validateImportSelection } from "./importValidation";
it.each(["cbz", "zip", "epub"])("accepts supported %s archives", (extension) => { expect(() => validateImportSelection([{ name: `Chapter.${extension}`, size: 100 }], true)).not.toThrow(); });
it("gives extraction steps when the managed server cannot read EPUB", () => {
  expect(() => validateImportSelection([{ name: "Chapter.epub", size: 100 }], false)).toThrow("Extract the images");
});
it.each(["pdf", "cbr", "rar"])("rejects the entire selection when a %s file is present", (extension) => {
  expect(() => validateImportSelection([{ name: "good.cbz", size: 20 }, { name: `bad.${extension}`, size: 20 }], true)).toThrow(`bad.${extension}`);
});
it("rejects duplicates and oversized/empty input before native work", () => {
  expect(() => validateImportSelection([{ name: "a.cbz", size: 10 }, { name: "A.CBZ", size: 10 }], true)).toThrow("unique");
  expect(() => validateImportSelection([{ name: "a.cbz", size: 0 }], true)).toThrow("nonempty");
  expect(() => validateImportSelection([{ name: "a.cbz", size: 129 * 1024 * 1024 }], true)).toThrow("128");
});
