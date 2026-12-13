import { useState } from "react";
import { X } from "lucide-react";
import { useModalFocus } from "../../hooks/useModalFocus";
import type { SourceSummary } from "./sourceGroups";

export default function SourceVisibility({ sources, value, save, close }: {
  sources: SourceSummary[];
  value: string[];
  save: (next: string[]) => void;
  close: () => void;
}) {
  const modal = useModalFocus(true, close);
  const [draft, setDraft] = useState(value);
  const [query, setQuery] = useState("");
  const toggle = (key: string) => setDraft(before => before.includes(key) ? before.filter(id => key !== id) : [...before, key]);
  const languages = [...new Set(sources.map(s => s.lang))].filter(lang => lang !== "localsourcelang").sort();
  const enabled = draft.filter(key => key.startsWith("lang:"));
  const filtered = sources.filter(s => (s.name + " " + s.lang).toLowerCase().includes(query.toLowerCase()));
  return <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm">
    <div {...modal} className="yomi-surface flex max-h-[88dvh] w-full max-w-lg flex-col gap-4 p-5" role="dialog" aria-modal="true" aria-label="Source visibility">
      <header className="flex items-center justify-between"><h2 className="font-display text-2xl">Source visibility</h2>
        <button className="yomi-icon-button" aria-label="Close visibility" onClick={close}><X /></button></header>
      <div className="min-h-0 space-y-4 overflow-auto overscroll-contain">
        <p className="text-sm text-slate-400">Choose what appears in Discover and global search on this device. Your pins and direct links stay available.</p>
        <fieldset><legend className="mb-2 font-semibold">Languages</legend><div className="flex flex-wrap gap-2">
          <button className={"yomi-button " + (!enabled.length ? "yomi-button-primary" : "yomi-button-secondary")} aria-pressed={!enabled.length}
            onClick={() => setDraft(draft.filter(key => !key.startsWith("lang:")))}>All languages</button>
          {languages.map(lang => <button key={lang} aria-pressed={enabled.includes("lang:" + lang)}
            className={"yomi-button " + (enabled.includes("lang:" + lang) ? "yomi-button-primary" : "yomi-button-secondary")}
            onClick={() => toggle("lang:" + lang)}>{lang === "all" ? "Multilingual" : lang.toUpperCase()}</button>)}
        </div></fieldset>
        <label className="block font-semibold">Hide sources<input className="yomi-field mt-2 w-full" value={query}
          placeholder="Find a source…" type="search" onChange={event => setQuery(event.target.value)} /></label>
        {filtered.map(source => <label key={String(source.id)} className="flex min-h-10 cursor-pointer items-center gap-3 text-sm">
          <input className="h-4 w-4" type="checkbox" checked={draft.includes("hide:" + source.id)} onChange={() => toggle("hide:" + source.id)} />
          <span className="break-all">{source.name} · {source.lang === "localsourcelang" ? "Local" : source.lang.toUpperCase()}</span></label>)}
        {!filtered.length && <p>No matching sources</p>}
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-3">
        <button className="yomi-text-link mr-auto" onClick={() => setDraft([])}>Show all</button>
        <button className="yomi-button yomi-button-secondary" onClick={close}>Cancel</button>
        <button className="yomi-button yomi-button-primary" onClick={() => save(draft)}>Apply</button>
      </footer>
    </div>
  </div>;
}
