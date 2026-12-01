import { expect, it } from "vitest";
import { validateImportSelection } from "./importValidation";
it.each(["cbz", "zip", "epub"])("accepts supported %s archives", (extension) => { expect(() => validateImportSelection([{ name: `Chapter.${extension}`, size: 100 }])).not.toThrow(); });
it.each(["pdf", "cbr", "rar"])("rejects the entire selection when a %s file is present", (extension) => {
  expect(() => validateImportSelection([{ name: "good.cbz", size: 20 }, { name: `bad.${extension}`, size: 20 }])).toThrow(`bad.${extension}`);
});
it("rejects duplicates and oversized/empty input before native work", () => {
  expect(() => validateImportSelection([{ name: "a.cbz", size: 10 }, { name: "A.CBZ", size: 10 }])).toThrow("unique");
  expect(() => validateImportSelection([{ name: "a.cbz", size: 0 }])).toThrow("nonempty");
  expect(() => validateImportSelection([{ name: "a.cbz", size: 129 * 1024 * 1024 }])).toThrow("128");
});
