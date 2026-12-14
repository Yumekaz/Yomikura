import { ThemedSelect } from "../ui/ThemedSelect";
import { Link } from "react-router-dom";
import { useSettingsStore } from "../../stores/useSettingsStore";
export function BrowseSettingsPanel() {
  const { experience, updateExperience, showNsfw, setShowNsfw } = useSettingsStore();
  return <section className="yomi-surface p-6" aria-labelledby="browse-preferences-title"><h2 id="browse-preferences-title" className="text-xl font-semibold text-slate-100">Browsing preferences</h2><p className="mt-2 text-sm text-slate-400">Choose what appears when you look for your next story.</p><div className="mt-6 space-y-5">
    <label className="flex items-start gap-3"><input className="mt-1" type="checkbox" id="browse-hide-library" checked={experience.hideLibraryEntries} onChange={(event) => updateExperience({ hideLibraryEntries: event.target.checked })} /><span><strong className="block text-sm font-medium text-slate-200">Hide books already in my library</strong><span className="mt-1 block text-xs leading-relaxed text-slate-400">Keep source results focused on books you haven’t added.</span></span></label>
    <label className="flex items-start gap-3"><input className="mt-1" type="checkbox" checked={showNsfw} onChange={(event) => setShowNsfw(event.target.checked)} /><span><strong className="block text-sm font-medium text-slate-200">Show sources flagged for mature content</strong><span className="mt-1 block text-xs leading-relaxed text-slate-400">Content labels come from the connected library’s extension catalog.</span></span></label>
    <label className="flex items-start gap-3"><input className="mt-1" type="checkbox" id="browse-installed-filter" checked={experience.applyContentFilterToInstalled} onChange={(event) => updateExperience({ applyContentFilterToInstalled: event.target.checked })} /><span><strong className="block text-sm font-medium text-slate-200">Apply this content filter to installed sources</strong><span className="mt-1 block text-xs leading-relaxed text-slate-400">When off, your installed sources remain visible in Discover.</span></span></label>
    <label className="block text-sm font-medium text-slate-200">Simultaneous source searches
      <ThemedSelect className="yomi-field mt-2 w-full" id="browse-concurrency" aria-label="Simultaneous source searches"
        value={String(experience.searchConcurrency)} onValueChange={value => updateExperience({searchConcurrency: Number(value) as 1 | 3 | 6})}>
        <option value="1">One at a time</option><option value="3">Up to 3</option><option value="6">Up to 6 (default)</option>
      </ThemedSelect>
      <span className="mt-2 block text-xs text-slate-400">Limit how many sources this device searches at once. Lower this on slow connections.</span>
    </label>
  </div><div className="mt-7 border-t border-white/10 pt-5"><h3 className="text-sm font-semibold text-slate-200">Extension stores</h3><p className="mt-1 text-xs text-slate-400">Manage the publishers that provide your reading sources.</p><Link id="browse-manage-stores" className="yomi-button yomi-button-secondary mt-3" to="/extensions/repos">Manage stores</Link></div></section>;
}
