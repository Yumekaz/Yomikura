import { useEffect, useId, useRef, useState } from "react";
import type { RestoreFlags, RestoreSelection } from "../../api/suwayomi/backupUpload";

const sections: { key: keyof RestoreFlags; label: string; detail: string; requiresBooks?: true }[] = [
  { key: "includeManga", label: "Books", detail: "Library entries and their book details." },
  { key: "includeCategories", label: "Collections", detail: "Collection names and settings. Select Books to restore their assignments." },
  { key: "includeChapters", label: "Chapters and progress", detail: "Chapter records, bookmarks and reading positions.", requiresBooks: true },
  { key: "includeHistory", label: "Reading history", detail: "Last-read dates for matching chapters.", requiresBooks: true },
  { key: "includeTracking", label: "Tracking links", detail: "Links between books and tracking services.", requiresBooks: true },
  { key: "includeClientData", label: "Client metadata", detail: "Reading clients’ extra data stored on the server." },
  { key: "includeServerSettings", label: "Server settings", detail: "Suwayomi preferences, including schedules and extension stores. Use settings from a backup you trust." },
];

export default function RestoreBackupDialog({ fileName, onSelect }: { fileName: string; onSelect: (selection: RestoreSelection | null) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const description = useId();
  const [choices, setChoices] = useState<RestoreFlags>({
    includeManga: true, includeCategories: true, includeChapters: true, includeHistory: true,
    includeTracking: true, includeClientData: true, includeServerSettings: false,
  });
  const flags = {
    ...choices,
    includeChapters: choices.includeManga && choices.includeChapters,
    includeHistory: choices.includeManga && choices.includeHistory,
    includeTracking: choices.includeManga && choices.includeTracking,
  };
  const selected = sections.filter((section) => flags[section.key]).map((section) => section.label);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return <dialog ref={dialog} aria-labelledby={title} aria-describedby={description}
    className="yomi-dialog m-auto max-h-[90dvh] overflow-y-auto text-[var(--text)] backdrop:bg-black/60"
    onCancel={(event) => { event.preventDefault(); onSelect(null); }}>
    <form className="space-y-4" onSubmit={(event) => {
      event.preventDefault();
      if (selected.length) onSelect({ flags, sections: selected });
    }}>
      <div className="yomi-dialog-copy">
        <h2 id={title}>Choose what to restore</h2>
        <p id={description} className="break-all">Select the sections to restore from {fileName}.</p>
      </div>
      <fieldset className="grid gap-2" aria-label="Backup sections">
        {sections.map((section) => <label key={section.key} className="yomi-preference-toggle">
          <span><strong>{section.label}</strong><small>{section.detail}{section.requiresBooks ? " Requires Books." : ""}</small></span>
          <input type="checkbox" aria-label={section.label} checked={flags[section.key]}
            disabled={section.requiresBooks && !flags.includeManga}
            onChange={(event) => setChoices({ ...choices, [section.key]: event.target.checked })} />
        </label>)}
      </fieldset>
      <div className="yomi-dialog-actions">
        <button type="button" autoFocus className="yomi-button yomi-button-secondary" onClick={() => onSelect(null)}>Cancel</button>
        <button type="submit" className="yomi-button yomi-button-primary" disabled={!selected.length}>Review restore</button>
      </div>
    </form>
  </dialog>;
}
