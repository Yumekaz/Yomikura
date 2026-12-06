import { useEffect, useId, useRef, useState } from "react";
import type { RestoreFlags, RestoreSelection } from "../../api/suwayomi/backupUpload";
import { useTranslation } from "../../hooks/useTranslation";
import type { TranslationKey } from "../../locales/translations";

const sections: { key: keyof RestoreFlags; label: TranslationKey; detail: TranslationKey; requiresBooks?: true }[] = [
  { key: "includeManga", label: "restore_books", detail: "restore_books_detail" },
  { key: "includeCategories", label: "restore_categories", detail: "restore_collections_detail" },
  { key: "includeChapters", label: "restore_chapters", detail: "book_chapters_detail", requiresBooks: true },
  { key: "includeHistory", label: "restore_history_label", detail: "restore_history_detail", requiresBooks: true },
  { key: "includeTracking", label: "restore_tracker_links", detail: "restore_trackers_detail", requiresBooks: true },
  { key: "includeClientData", label: "restore_client_data", detail: "restore_client_detail" },
  { key: "includeServerSettings", label: "restore_server_settings", detail: "restore_server_detail" },
];

export default function RestoreBackupDialog({ fileName, onSelect }: { fileName: string; onSelect: (selection: RestoreSelection | null) => void }) {
  const { t } = useTranslation();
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
  const selected = sections.filter((section) => flags[section.key]).map((section) => t(section.label));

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
        <h2 id={title}>{t("choose_restore_sections")}</h2>
        <p id={description} className="break-all">{t("restore_select_from", { file: fileName })}</p>
      </div>
      <fieldset className="grid gap-2" aria-label={t("backup_sections")}>
        {sections.map((section) => <label key={section.key} className="yomi-preference-toggle">
          <span><strong>{t(section.label)}</strong><small>{t(section.detail)}{section.requiresBooks && ` ${t("restore_requires_books")}`}</small></span>
          <input type="checkbox" aria-label={t(section.label)} checked={flags[section.key]}
            disabled={section.requiresBooks && !flags.includeManga}
            onChange={(event) => setChoices({ ...choices, [section.key]: event.target.checked })} />
        </label>)}
      </fieldset>
      <div className="yomi-dialog-actions">
        <button type="button" autoFocus className="yomi-button yomi-button-secondary" onClick={() => onSelect(null)}>{t("cancel")}</button>
        <button type="submit" className="yomi-button yomi-button-primary" disabled={!selected.length}>{t("review_restore")}</button>
      </div>
    </form>
  </dialog>;
}
