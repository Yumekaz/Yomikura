// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { effectiveReaderKeys, readerShortcutAllowed } from "./readerKeyboard";
function allowed(html: string, options: KeyboardEventInit = {}) {
  const host = document.createElement("div"); host.innerHTML = html; document.body.append(host); let result = true;
  host.addEventListener("keydown", (event) => { result = readerShortcutAllowed(event); });
  host.querySelector("span")!.dispatchEvent(new KeyboardEvent("keydown", { key: "f", bubbles: true, ...options })); host.remove(); return result;
}
it.each(['<button><span/></button>', '<a href="#"><span/></a>', '<div role="slider"><span/></div>', '<div contenteditable="plaintext-only"><span/></div>', '<div role="dialog"><span/></div>'])("suppresses reader keys inside %s", (html) => { expect(allowed(html)).toBe(false); });
it("preserves browser shortcuts and composition while allowing ordinary reader-surface shortcuts", () => {
  expect(allowed("<span/>", { ctrlKey: true })).toBe(false);
  expect(allowed("<span/>", { altKey: true })).toBe(false);
  expect(allowed("<span/>", { isComposing: true })).toBe(false);
  expect(allowed("<span/>", { key: "Process" })).toBe(false);
  expect(allowed("<span/>")).toBe(true);
});

it("resolves previous conflicting settings in dispatch order and preserves built-in keys", () => {
  expect([...effectiveReaderKeys({
    nextPage: ["x", "escape", "?"],
    prevPage: ["X", "a", "0"],
    cycleFit: ["a", "F5", "w"],
  })]).toEqual([["escape", "toggleOverlay"], ["x", "nextPage"], ["a", "prevPage"], ["w", "cycleFit"]]);
  const vertical = effectiveReaderKeys({ cycleFit: ["arrowup"] }, "VERTICAL");
  expect(vertical.get("arrowup")).toBe("cycleFit");
  expect(vertical.get("arrowdown")).toBe("nextPage");
  expect(effectiveReaderKeys({}, "WEBTOON").has("arrowdown")).toBe(false);
});

it("keeps volume keys reserved and protects a dialog even when focus falls back to the page", () => {
  const keys=effectiveReaderKeys({autoplay:["AudioVolumeUp","AudioVolumeDown","AudioVolumeMute","P"]});
  expect([...keys.keys()]).toEqual(["escape","p"]);
  const modal=document.createElement("div");
  modal.setAttribute("aria-modal","true");
  document.body.appendChild(modal);
  try { expect(allowed("<span/>")).toBe(false); } finally { modal.remove(); }
});
