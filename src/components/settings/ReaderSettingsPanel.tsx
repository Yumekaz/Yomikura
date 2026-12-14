import { ThemedSelect } from "../ui/ThemedSelect";
import { useState, type KeyboardEvent } from "react";
import { BookOpen, Palette, Plus, Sliders, Trash2 } from "lucide-react";
import { useTranslation } from "../../hooks/useTranslation";
import { type ReaderMode, useSettingsStore } from "../../stores/useSettingsStore";
import { progressBackend, type ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { legacyMangaSettings } from "../../stores/mangaReaderSettings";
import { useFeedback } from "../ui/FeedbackProvider";
import { ReaderExperiencePanel } from "./ReaderExperiencePanel";
import { StripPageGap } from "./StripPageGap";
import { FIT_MODES, FIT_MODE_LABELS, READER_MODES, READER_MODE_LABELS, type FitMode } from "../../stores/readerExperience";
import { DEFAULT_READER_KEYBINDS, effectiveReaderKeys, isReservedReaderKey, readerActionLabels, readerKeyActions, readerKeyName, savedReaderKeys, type ReaderKeyAction } from "../../features/reader/readerKeyboard";

export function ReaderSettingsPanel() {
  const { t } = useTranslation();
  const store = useSettingsStore();
  const { confirm, notify } = useFeedback();
  const legacyCount = legacyMangaSettings(store.mangaSettingsOverrides).length;
  let legacyTarget: ProgressBackend | undefined;
  try { legacyTarget = progressBackend(store.serverBaseUrl, store.mockMode); } catch { /* Server setup can contain an incomplete URL. */ }
  const recoverLegacySettings = async () => {
    const target = legacyTarget;
    if (!target) return;
    const destination = target.isDemo ? "the demo sandbox" : target.serverBaseUrl;
    if (!await confirm({ title: "Restore earlier title settings?", detail: `Apply the ${legacyCount} earlier title settings to ${destination}? Choose the server these titles belonged to before continuing. Newer settings for this server will be kept.`, confirmLabel: "Apply earlier settings" })) return;
    const assigned = useSettingsStore.getState().assignLegacyMangaOverrides(target);
    notify(assigned ? "Earlier title settings are available on this server." : "The selected server or saved settings changed. Review the current server and try again.", assigned ? "success" : "info");
  };
  const [presetName, setPresetName] = useState("");
  const [addingPreset, setAddingPreset] = useState(false);
  const [recordingAction, setRecordingAction] = useState<ReaderKeyAction | null>(null);
  const [shortcutMessage, setShortcutMessage] = useState("");
  const activeKeys = effectiveReaderKeys(store.customKeybinds);
  const saveKeys = (action: ReaderKeyAction, keys: string[]) => store.setCustomKeybinds({ ...store.customKeybinds, [action]: keys });

  function recordShortcut(event: KeyboardEvent<HTMLButtonElement>, action: ReaderKeyAction) {
    if (recordingAction !== action || event.key === "Tab" || event.nativeEvent.isComposing) return;
    if (event.ctrlKey || event.altKey || event.metaKey) { setShortcutMessage("Choose a single key."); return; }
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    const key = event.key.toLowerCase();
    if (key === "escape") {
      setRecordingAction(null);
      setShortcutMessage("Recording cancelled.");
      return;
    }
    const assigned = activeKeys.get(key);
    if (isReservedReaderKey(key)) setShortcutMessage(`${readerKeyName(key)} is reserved. Choose another key.`);
    else if (assigned) setShortcutMessage(`${readerKeyName(key)} is already assigned to ${readerActionLabels[assigned]}.`);
    else {
      saveKeys(action, [...savedReaderKeys(store.customKeybinds, action), key]);
      setRecordingAction(null);
      setShortcutMessage(`${readerKeyName(key)} assigned to ${readerActionLabels[action]}.`);
    }
  }

  return <div className="space-y-6">
    {legacyCount > 0 && !store.legacyMangaOverridesBackend && <section className="rounded-2xl border border-white/10 bg-ink-900 p-6 shadow-panel" aria-labelledby="earlier-reader-settings-title">
      <h2 id="earlier-reader-settings-title" className="text-lg font-semibold text-white">Earlier title settings</h2>
      <p className="mt-2 text-sm text-slate-400">{legacyCount} saved title settings came from an earlier version that did not record their server. They are preserved. Select the server they belong to, then apply them here.</p>
      <p className="mt-3 break-all text-sm text-slate-300">Current server: {legacyTarget?.isDemo ? "Demo sandbox" : legacyTarget?.serverBaseUrl ?? "Enter a valid server URL first"}</p>
      <button type="button" className="yomi-button yomi-button-secondary mt-4" disabled={!legacyTarget} onClick={() => void recoverLegacySettings()}>Use earlier settings on this server</button>
    </section>}
    <section className="rounded-2xl border border-white/10 bg-ink-900 p-6 shadow-panel" aria-labelledby="reader-preferences-title">
      <h2 id="reader-preferences-title" className="flex items-center gap-2 text-lg font-semibold text-white"><BookOpen className="h-5 w-5 text-yomi-jade" />Reader preferences</h2>
      <p className="mt-2 text-sm text-slate-400">Defaults apply everywhere unless a title has its own override.</p>
      <div className="mt-6 grid gap-5 sm:grid-cols-2">
        <label className="text-sm text-slate-300">Reading mode<ThemedSelect id="reader-reading-mode" aria-label="Reading mode" value={store.readerMode} onValueChange={(value) => store.setReaderMode(value as ReaderMode)} className="yomi-field mt-2 w-full">{READER_MODES.map((mode) => <option key={mode} value={mode}>{READER_MODE_LABELS[mode]}</option>)}</ThemedSelect></label>
        <label className="text-sm text-slate-300">Page scaling<ThemedSelect id="reader-page-scaling" aria-label="Page scaling" value={store.fitMode} onValueChange={(value) => store.setFitMode(value as FitMode)} className="mt-2 w-full">{FIT_MODES.map((mode) => <option key={mode} value={mode}>{FIT_MODE_LABELS[mode]}</option>)}</ThemedSelect></label>
        <label className="text-sm text-slate-300">Navigation zones<ThemedSelect id="reader-navigation-zones" aria-label="Navigation zones" value={store.readerNavigationMode} onValueChange={(value) => store.setReaderNavigationMode(value as typeof store.readerNavigationMode)} className="yomi-field mt-2 w-full"><option value="edge">Edge zones</option><option value="wide">Wide zones</option><option value="disabled">Click toggles controls</option></ThemedSelect></label>
        <label className="text-sm text-slate-300">Page transitions<ThemedSelect id="reader-page-transitions" aria-label="Page transitions" value={store.pageTransition} onValueChange={(value) => store.setPageTransition(value as typeof store.pageTransition)} className="yomi-field mt-2 w-full"><option value="none">None</option><option value="fade">Fade</option><option value="slide">Slide</option></ThemedSelect></label>
        <label className="text-sm text-slate-300">Download ahead<ThemedSelect id="reader-download-ahead" aria-label="Download ahead" value={store.autoDownloadCount} onValueChange={(value) => store.setAutoDownloadCount(Number(value))} className="yomi-field mt-2 w-full"><option value={0}>Disabled</option><option value={1}>Next chapter</option><option value={3}>Next 3 chapters</option><option value={5}>Next 5 chapters</option><option value={10}>Next 10 chapters</option></ThemedSelect></label>
        <label className="text-sm text-slate-300">Concurrent chapter downloads<ThemedSelect id="reader-concurrent-downloads" aria-label="Concurrent chapter downloads" value={store.downloadConcurrency} onValueChange={(value) => store.setDownloadConcurrency(Number(value))} className="yomi-field mt-2 w-full"><option value={1}>1 — conservative</option><option value={2}>2 — recommended</option><option value={3}>3 — faster</option><option value={4}>4 — maximum</option></ThemedSelect></label>
      </div>
      <div className="mt-6"><StripPageGap id="reader-long-strip-gap" value={store.experience.reader.stripPageGap} onChange={(stripPageGap) => store.updateExperience((current) => ({ reader: { ...current.reader, stripPageGap } }))} /></div>
      <div className="mt-6 space-y-3 border-t border-white/10 pt-6"><label className="flex items-center gap-3 text-sm text-slate-300"><input id="reader-infinite-reading" type="checkbox" checked={store.infiniteChapterReading} onChange={(event) => store.setInfiniteChapterReading(event.target.checked)} />{t("infinite_reading")}</label><label className="flex items-center gap-3 text-sm text-slate-300"><input id="reader-auto-delete" type="checkbox" checked={store.autoDeleteReadChapters} onChange={(event) => store.setAutoDeleteReadChapters(event.target.checked)} />{t("auto_delete_read")}</label></div>
    </section>

    <ReaderExperiencePanel />
    <section className="rounded-2xl border border-white/10 bg-ink-900 p-6 shadow-panel" aria-labelledby="reader-presets-title">
      <h2 id="reader-presets-title" className="flex items-center gap-2 text-lg font-semibold text-white"><Palette className="h-5 w-5 text-yomi-jade" />Reader layout presets</h2>
      <p className="mt-2 text-sm text-slate-400">Save and reuse combinations of mode, fit, and page spread.</p>
      <div className="mt-5 grid gap-3 sm:grid-cols-2">{store.settingsProfiles.map((preset) => <div key={preset.id} className="flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-ink-950/30 p-3"><div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-100">{preset.name}</p><p className="mt-1 truncate text-xs text-slate-400">{preset.readerMode} · {preset.fitMode} · {preset.pageSpread}</p></div><div className="flex gap-2"><button type="button" className="yomi-button yomi-button-secondary min-h-8 px-3" onClick={() => store.applySettingsProfile(preset.id)}>Apply</button><button type="button" className="yomi-icon-button danger h-8 w-8" aria-label={`Delete preset ${preset.name}`} onClick={() => store.deleteSettingsProfile(preset.id)}><Trash2 /></button></div></div>)}</div>
      <div className="mt-5 border-t border-white/10 pt-5">{addingPreset ? <form className="flex max-w-lg gap-2" onSubmit={(event) => { event.preventDefault(); if (!presetName.trim()) return; store.addSettingsProfile(presetName.trim(), { readerMode: store.readerMode, fitMode: store.fitMode, pageSpread: store.pageSpread }); setPresetName(""); setAddingPreset(false); }}><input className="yomi-field min-w-0 flex-1" value={presetName} onChange={(event) => setPresetName(event.target.value)} placeholder="Preset name" aria-label="Preset name" /><button className="yomi-button yomi-button-primary" type="submit">Save</button><button className="yomi-button yomi-button-secondary" type="button" onClick={() => setAddingPreset(false)}>Cancel</button></form> : <button type="button" className="yomi-button yomi-button-secondary" onClick={() => setAddingPreset(true)}><Plus />Save current layout</button>}</div>
    </section>

    <section className="rounded-2xl border border-white/10 bg-ink-900 p-6 shadow-panel" aria-labelledby="reader-shortcuts-title">
      <h2 id="reader-shortcuts-title" className="flex items-center gap-2 text-lg font-semibold text-white"><Sliders className="h-5 w-5 text-yomi-jade" />Keyboard shortcuts</h2>
      <label className="yomi-preference-choice mt-4 max-w-sm">Shortcut scope
        <ThemedSelect id="reader-shortcut-scope" aria-label="Shortcut scope" value={store.experience.reader.keyboardScope}
          onValueChange={(value) => store.updateExperience((current) => ({ reader: { ...current.reader, keyboardScope: value === "focused" ? "focused" : "reader" } }))}>
          <option value="reader">Throughout the reader</option><option value="focused">When the reading surface has focus</option>
        </ThemedSelect>
      </label>
      <p className="mt-2 text-sm text-slate-400">Choose Record, then press a key. Esc cancels. Page keys follow the reading direction.</p>
      <p role="status" className="mt-2 text-sm text-yomi-jade">{shortcutMessage}</p>
      <div className="mt-4 space-y-3">{readerKeyActions.map((action) => {
        const label = readerActionLabels[action];
        const saved = savedReaderKeys(store.customKeybinds, action);
        const keys = [...new Set(action === "toggleOverlay" ? ["escape", ...saved] : saved)];
        return <div key={action} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 p-3">
          <div>
            <p className="text-sm font-semibold">{label}</p>
            <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
              {keys.length ? keys.map((key) => <span key={key} className="inline-flex items-center gap-1 rounded border border-white/10 px-2 py-1">
                {readerKeyName(key)}{activeKeys.get(key) !== action && <span className="text-amber-200">· Inactive</span>}
                {(key !== "escape" || action !== "toggleOverlay") && <button type="button" className="grid h-6 w-6 place-items-center rounded hover:bg-white/10" aria-label={`Remove ${readerKeyName(key)} from ${label}`} onClick={() => saveKeys(action, saved.filter((item) => item !== key))}>×</button>}
              </span>) : "Unassigned"}
            </div>
          </div>
          <button type="button" className="yomi-button yomi-button-secondary" aria-label={`Record for ${label}`} aria-pressed={recordingAction === action}
            onClick={(event) => { event.currentTarget.focus(); setShortcutMessage(""); setRecordingAction(recordingAction === action ? null : action); }}
            onBlur={() => setRecordingAction(null)} onKeyDown={(event) => recordShortcut(event, action)}>
            {recordingAction === action ? "Press a key…" : "Record"}
          </button>
        </div>;
      })}</div>
      <button type="button" className="yomi-button yomi-button-secondary mt-5" onClick={() => { store.setCustomKeybinds(DEFAULT_READER_KEYBINDS); setShortcutMessage("Default shortcuts restored."); }}>Reset shortcuts</button>
    </section>
  </div>;
}
