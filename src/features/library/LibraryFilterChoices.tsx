import { useSettingsStore } from "../../stores/useSettingsStore";
import { type ReactNode } from "react";
import { EMPTY_LIBRARY_FILTERS, type LibraryFilterName, type LibraryFilterSet } from "../../stores/experiencePreferences";

const choices = [
  ["downloaded", "Downloaded", "Yes", "No"],
  ["unread", "Read status", "Unread", "No unread"],
  ["started", "Started reading", "Yes", "No"],
  ["bookmarked", "Bookmarked", "Yes", "No"],
  ["completed", "Publication completed", "Yes", "No"],
] as const satisfies readonly [LibraryFilterName, string, string, string][];
const options = ["any", "include", "exclude"] as const;

export function LibraryFilterChoices({ canScope, value, onChange, detailFilters, onClearDetails, perCategorySort, onPerCategorySortChange, children }: {
  canScope: boolean;
  value: LibraryFilterSet;
  onChange: (value: LibraryFilterSet) => void;
  detailFilters: number;
  onClearDetails: () => void;
  perCategorySort: boolean;
  onPerCategorySortChange: (enabled: boolean) => void;
  children: ReactNode;
}) {
  const { experience, updateExperience } = useSettingsStore();
  return <>
    <header className="yomi-toolbar-panel-heading">
      <strong>Filters</strong>
      <button type="button" className="yomi-text-link" disabled={!detailFilters && Object.values(value).every((choice) => choice === "any")}
        onClick={() => { onChange({ ...EMPTY_LIBRARY_FILTERS }); onClearDetails(); }}>Clear filters</button>
    </header>
    <div className="yomi-library-filter-columns">
      <div className="yomi-library-filter-states">
        {choices.map(([key, label, include, exclude]) => <fieldset key={key}>
          <legend>{label}</legend>
          <div className="yomi-toolbar-segment">
            {options.map((option, index) => <button type="button" aria-pressed={value[key] === option} key={option}
              aria-label={label + ": " + ["Any", include, exclude][index]}
              onClick={() => onChange({ ...value, [key]: option })}>{["Any", include, exclude][index]}</button>)}
          </div>
        </fieldset>)}
      </div>
      <div className="yomi-library-book-filters">
        <strong>Book details</strong>
        {children}
      </div>
    </div>
    <details className="px-4 py-3 text-xs leading-6 text-slate-300">
      <summary className="cursor-pointer">Search tips</summary>
      <p>Try <code>creator:"Mira Lee" -genre:Horror</code> or <code>collection:Favorites genre:Fantasy|Drama</code>.</p>
      <p>Use title, author, artist, source, status or tracking with a colon. Repeat a field to require both. Quote names with spaces.</p>
    </details>
    <label className="yomi-filter-sort-setting"><input type="checkbox" disabled={!canScope} checked={canScope && experience.perCategoryFilters}
      onChange={e => updateExperience({ perCategoryFilters: e.target.checked })} />Remember separate reading and download filters for each collection</label>
    <label className="yomi-filter-sort-setting"><input type="checkbox" checked={perCategorySort}
      onChange={(event) => onPerCategorySortChange(event.target.checked)} />Remember a separate sort order for each collection</label>
  </>;
}
