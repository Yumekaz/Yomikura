import { useId, useState, type KeyboardEvent } from "react";
import { Search } from "lucide-react";
import { useTranslation } from "../../hooks/useTranslation";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { settingEligibility, findSettings, SETTINGS_TAB_TRANSLATIONS, settingsSearchCopy, type SettingResult } from "./settingsSearchIndex";

export function SettingsSearch({ onSelect, inputRef }: { inputRef?: React.Ref<HTMLInputElement>; onSelect: (result: SettingResult) => void }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(-1);
  const listId = useId();
  const { t, language } = useTranslation();
  const [label, listLabel, empty] = settingsSearchCopy[language] ?? settingsSearchCopy.en;
  const scope = settingEligibility(useSettingsStore(), isTauri());
  const results = findSettings(query, t, isTauri(), scope);
  const expanded = !!query.trim();
  const optionId = (index: number) => listId + "-" + index;

  const close = () => { setQuery(""); setActive(-1); };
  const select = (result: SettingResult) => { close(); onSelect(result); };
  const keyboard = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && expanded) { event.preventDefault(); close(); return; }
    if (!results.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      const current = active < 0 && step === -1 ? 0 : active;
      const index = (current + step + results.length) % results.length;
      setActive(index);
      document.getElementById(optionId(index))?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter") {
      event.preventDefault();
      select(results[Math.max(0, active)] ?? results[0]);
    }
  };

  return (
    <div className="relative w-full max-w-sm" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) close(); }}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
      <input ref={inputRef} type="search" role="combobox" aria-autocomplete="list" aria-expanded={expanded}
        aria-controls={expanded ? listId : undefined} aria-activedescendant={results[active] ? optionId(active) : undefined}
        value={query} onChange={(event) => { setQuery(event.target.value); setActive(-1); }} onKeyDown={keyboard}
        placeholder={label + "…"} aria-label={label} className="yomi-field w-full !pl-10" />
      {expanded && <div className="absolute right-0 top-[calc(100%+8px)] z-40 max-h-[50vh] w-full overflow-auto rounded-xl border border-white/10 bg-ink-850 shadow-2xl">
        <div role="listbox" id={listId} aria-label={listLabel}>
          {results.map((result, index) => (
            <button type="button" role="option" tabIndex={-1} id={optionId(index)} aria-selected={index === active}
              key={result.id ?? result.section} onClick={() => select(result)}
              className="block w-full border-b border-white/5 px-4 py-3 text-left last:border-0 hover:bg-white/5 aria-selected:bg-white/10">
              <span className="block text-sm font-semibold text-slate-100">{result.label}</span>
              {result.id && <span className="mt-1 block text-xs text-slate-400">{t(SETTINGS_TAB_TRANSLATIONS[result.section])}</span>}
            </button>
          ))}
        </div>
        {!results.length && <p role="status" className="px-4 py-4 text-sm text-slate-400">{empty}</p>}
      </div>}
    </div>
  );
}
