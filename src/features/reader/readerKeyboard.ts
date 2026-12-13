import type { ReaderMode } from "../../stores/readerExperience";

// Upgrade only the new actions. Missing legacy actions may have been deliberately unbound.
export const ADDITIONAL_READER_KEYBINDS = {
  firstPage: ["home"], lastPage: ["end"], previousChapter: ["["], nextChapter: ["]"],
  autoplay: ["p"], slower: [","], faster: ["."],
};

// Keep the order used to resolve overlapping bindings from earlier versions.
export const DEFAULT_READER_KEYBINDS = {
  nextPage: ["arrowright", "d", " ", "enter"],
  prevPage: ["arrowleft", "a", "backspace"],
  toggleOverlay: ["escape"],
  cycleFit: ["w"],
  cycleSpread: ["s"],
  ...ADDITIONAL_READER_KEYBINDS,
};
export type ReaderKeyAction = keyof typeof DEFAULT_READER_KEYBINDS;
export const readerKeyActions = Object.keys(DEFAULT_READER_KEYBINDS) as ReaderKeyAction[];
export const readerActionLabels: Record<ReaderKeyAction, string> = {
  nextPage: "Next page",
  prevPage: "Previous page",
  toggleOverlay: "Show controls or exit",
  cycleFit: "Cycle fit mode",
  cycleSpread: "Cycle page spread",
  firstPage: "First page", lastPage: "Last page", previousChapter: "Previous chapter", nextChapter: "Next chapter",
  autoplay: "Start or pause automatic reading", slower: "Slower", faster: "Faster",
};

export function readerKeyName(key: string) {
  return ({ " ": "Space", arrowleft: "Left arrow", arrowright: "Right arrow", arrowup: "Up arrow", arrowdown: "Down arrow", escape: "Esc" } as Record<string, string>)[key] ?? key.toUpperCase();
}

export function isReservedReaderKey(key: string) {
  return !key || /^[?+=\-0]$|^f\d+$|^(escape|tab|control|shift|alt|altgraph|meta|capslock|numlock|scrolllock|audiovolumeup|audiovolumedown|audiovolumemute|contextmenu|unidentified|dead|process)$/i.test(key);
}

export function savedReaderKeys(bindings: Record<string, string[]>, action: ReaderKeyAction) {
  const keys = bindings[action];
  return Array.isArray(keys) ? keys.filter((key) => typeof key === "string").map((key) => key.toLowerCase()) : [];
}

export function effectiveReaderKeys(bindings: Record<string, string[]>, mode?: ReaderMode) {
  const active = new Map<string, ReaderKeyAction>([["escape", "toggleOverlay"]]);
  for (const action of readerKeyActions) for (const key of savedReaderKeys(bindings, action)) {
    if (!isReservedReaderKey(key) && !active.has(key)) active.set(key, action);
  }
  if (mode === "VERTICAL") {
    if (!active.has("arrowdown")) active.set("arrowdown", "nextPage");
    if (!active.has("arrowup")) active.set("arrowup", "prevPage");
  }
  return active;
}

export function readerShortcutAllowed(event: KeyboardEvent, focusScope?: HTMLElement | null) {
  if (focusScope !== undefined && (!focusScope || event.target !== focusScope)) return false;
  if (event.defaultPrevented || event.keyCode === 229 || event.isComposing || event.key === "Process" || event.ctrlKey || event.altKey || event.metaKey) return false;
  if (typeof document !== "undefined" && document.querySelector('dialog[open], [aria-modal="true"], .yomi-privacy-curtain')) return false;
  const target = event.target;
  if (!(target instanceof Element)) return true;
  if (target.closest('input, textarea, select, button, a, [role="button"], [role="slider"], [role="switch"], [role="combobox"], [role="textbox"], [role="listbox"], [role="option"], [role="tab"], [role="dialog"], [role="alertdialog"]')) return false;
  const editable = target.closest("[contenteditable]");
  return !(target instanceof HTMLElement && target.isContentEditable) && (!editable || editable.getAttribute("contenteditable") === "false");
}
