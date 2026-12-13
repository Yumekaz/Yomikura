import { useModalFocus } from "../../hooks/useModalFocus";
import { useTranslation } from "../../hooks/useTranslation";
import { isTauri, useSettingsStore, type ReaderMode } from "../../stores/useSettingsStore";
import { effectiveReaderKeys, readerActionLabels, readerKeyActions, readerKeyName } from "./readerKeyboard";

export function ReaderShortcutHelp({ mode, onClose }: { mode?: ReaderMode; onClose: () => void }) {
  const { t } = useTranslation();
  const bindings = useSettingsStore((state) => state.customKeybinds);
  const pageActions = useSettingsStore((state) => state.experience.reader.pageActions);
  const focused = useSettingsStore((state) => state.experience.reader.keyboardScope === "focused");
  const focus = useModalFocus(true, onClose);
  const active = [...effectiveReaderKeys(bindings, mode)];
  const rows: [string, string[]][] = readerKeyActions.filter((action) => mode !== "WEBTOON" || (action !== "cycleFit" && action !== "cycleSpread")).map((action) => {
    const label = mode === "RTL" ? action === "nextPage" ? "Previous page" : action === "prevPage" ? "Next page" : readerActionLabels[action] : readerActionLabels[action];
    return [label, active.filter(([, usedBy]) => usedBy === action).map(([key]) => readerKeyName(key))];
  });
  rows.push(["Zoom in, out, or reset", ["+ / =", "−", "0"]]);
  if (pageActions) rows.push(["Page actions", ["Menu key", "Shift + F10"]]);
  if (mode && isTauri()) rows.push(["Toggle fullscreen",["F11"]]);
  rows.push(["Show shortcuts", ["?"]]);
  return <div className="fixed inset-0 z-[90] grid place-items-center bg-black/70 p-4" onMouseDown={(event) => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <div {...focus} role="dialog" aria-modal="true" aria-labelledby="reader-keyboard-dialog-title" className="yomi-surface w-full max-w-md max-h-[85dvh] overflow-y-auto overscroll-contain p-5">
      <div className="flex items-center justify-between gap-4">
        <h2 id="reader-keyboard-dialog-title" className="text-lg font-semibold">{t("reader_shortcuts")}</h2>
        <button type="button" className="yomi-button yomi-button-secondary" onClick={onClose}>{t("close")}</button>
      </div>
      {!mode && <p className="mt-3 text-sm text-slate-300">Outside the reader, press Alt + K for Quick Open or Alt + 1 through 5 for the main destinations in sidebar order.</p>}
      <p className="my-3 text-sm text-slate-400">{focused ? "Shortcuts are active when the reading surface has focus." : "Reader shortcuts are active throughout the reader. Focus the reading surface for zoom and page actions."} Press Tab to reach controls.</p>
      <dl className="divide-y divide-white/10 text-sm">
        {rows.map(([label, keys]) => (
          <div key={label} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
            <dt>{label}</dt>
            <dd className="flex flex-wrap gap-1 text-xs">{keys.length ? keys.map((key) => <kbd className="rounded border border-white/10 bg-ink-950 px-2 py-1" key={key}>{key}</kbd>) : "Unassigned"}</dd>
          </div>
        ))}
      </dl>
    </div>
  </div>;
}
