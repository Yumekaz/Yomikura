import { NavigationPreferencesPanel } from "./NavigationPreferencesPanel";
import { ThemedSelect } from "../ui/ThemedSelect";
import { Check, Globe, Monitor, Moon, Sun } from "lucide-react";
import { useRef } from "react";
import { useTranslation } from "../../hooks/useTranslation";
import { prepareReadingCopy } from "../../locales/translations";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { PALETTES, paletteFor } from "../../theme/palettes";

const skies = {
  ember: ["#602823","#ffad64","#481e22"],
  sakura: ["#c3708a","#ffd9cd","#642e4b"],
  forest: ["#37635c","#ebdc93","#0d3736"],
  moonstone: ["#191d47","#987bba","#222044"],
};

function Landscape({ id }: { id: keyof typeof skies }) {
  const [top, sky, ink] = skies[id];
  return <svg className="prefs-landscape" viewBox="0 0 210 80" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs><linearGradient id={id + "-sky"} x2="0" y2="1"><stop stopColor={top}/><stop offset=".78" stopColor={sky}/></linearGradient></defs>
    <path d="M0 0h210v80H0z" fill={`url(#${id}-sky)`}/>
    <circle cx={id === "moonstone" ? 68 : 124} cy="34" r="16" fill="#fff0c4"/>
    <g fill={ink}>
      <path opacity=".34" d="M0 37l28 8 21-12 35 18 24-11 23 7 19-11 20 8 23-16 17 6v46H0Z"/>
      <path opacity=".63" d="M0 45l22-3 44 19 28-10 45 9 38-13 33 6v27H0Z"/>
      <path d="M0 50l30 6 19 11 40-4 22 6 51-13 20 6 28-17v35H0Z"/>
      {id === "ember" && <path d="M51 15q37 9 74 0l-4 8q-33 6-66 0zm7 19h60v4H58zm12-12h6l-2 48h-7zm31 0h6l3 48h-7zm-16 2h5v12h-5z"/>}
      {id === "sakura" && <><path d="M0 4q55 22 118 11L69 24l41 19-66-21-44-4Z"/>{Array.from({length:54},(_,j)=><circle key={j} cx={j*37%104} cy={j*23%26} r={3+j%6} fill={["#ffe0d8","#efadc2","#c96a87"][j%3]}/>)}</>}
      {id === "moonstone" && <path d="M111 29l47-20-41 20zm-81-6h2v2h-2zm63-8h2v2h-2zm70 16h2v2h-2z" fill="#fff"/>}
      {(id==="forest" || id==="moonstone") && Array.from({length:26},(_,j)=><path key={j} transform={`translate(${j*9} 80) scale(${(.36+j*17%11/16)*Math.abs(12-j)/(id==="forest"?10:16)+.22})`} d="M0-61l-7 27 3-2-10 22 6-3-10 17h36L8-17l6 3-10-22 3 2Z"/>)}
    </g>
  </svg>;
}

export function AppearanceSettingsPanel() {
  const { t, language } = useTranslation();
  const { colorPalette, setColorPalette, showReadingSpirit, setShowReadingSpirit, coverDensity, setCoverDensity, themeMode, setThemeMode, highContrastMode, setHighContrastMode, reducedMotion, setReducedMotion, coverDynamicTheme, setCoverDynamicTheme, setLanguage } = useSettingsStore();
  const selected = paletteFor(colorPalette);
  const { experience, updateExperience } = useSettingsStore();
  const requestedLanguage = useRef(language);
  const changeLanguage = (next: string) => {
    requestedLanguage.current = next;
    const ready = prepareReadingCopy(next);
    if (!ready) setLanguage(next);
    else void ready.then(() => { if (requestedLanguage.current === next) setLanguage(next); });
  };
  return <section className="yomi-appearance" aria-labelledby="appearance-settings-title">
    <div className="prefs-scene" style={{backgroundColor:selected.dark.surface}}>
      <picture><source media="(prefers-color-scheme: light)" srcSet={themeMode === "system" ? "identity/sanctuary-" + selected.id + "-day.webp" : undefined} />
        <img alt="" src={"identity/sanctuary-" + selected.id + (themeMode === "light" ? "-day" : selected.id === "ember" ? "" : "-dark") + ".webp"} />
      </picture>
      <div className="prefs-caption">{t("reading_room")}</div>
      <h2 id="appearance-settings-title" aria-label="Appearance and theme">{selected.name}</h2>
      <p>{selected.description}</p>
    </div>
    <div className="prefs-colors">
      <strong>{t("appearance_palette")}</strong>
      <div className="yomi-appearance-modes">
        {(["dark", "light", "system"] as const).map((mode) => {
          const Icon = mode === "light" ? Sun : mode === "dark" ? Moon : Monitor;
          return <button key={mode} type="button" aria-pressed={themeMode === mode} onClick={() => setThemeMode(mode)}><Icon aria-hidden="true" /><span>{t(`mode_${mode}`)}</span></button>;
        })}
      </div>
    </div>
    <fieldset aria-label={t("appearance_palette")} id="appearance-palette" tabIndex={-1}>
      <div className="yomi-palette-grid">
        {PALETTES.map((palette) => {
          return <button key={palette.id} type="button" className="yomi-palette-card" aria-label={palette.name} aria-pressed={selected.id === palette.id} onClick={() => setColorPalette(palette.id)}>
            <Landscape id={palette.id} />
            <div className="yomi-palette-copy"><strong>{palette.name}</strong><div className="yomi-palette-swatches" aria-hidden="true">{palette.swatches.map((color) => <i key={color} style={{ background: color }} />)}</div></div>
            {selected.id === palette.id && <span className="yomi-palette-selection" aria-hidden="true"><Check /></span>}
          </button>;
        })}
      </div>
    </fieldset>
    <div className="yomi-appearance-section yomi-companion-setting">
      <img className="yomi-palette-spirit" src={`identity/spirit-reading-${selected.id}.webp`} alt="" />
      <div><h3>{t("appearance_spirit")}</h3><p className="yomi-setting-description">Show your companion on the shelf and quiet screens.</p></div>
      <label className="yomi-switch"><input id="appearance-spirit" type="checkbox" checked={showReadingSpirit} onChange={(event) => setShowReadingSpirit(event.target.checked)} aria-label="Show reading spirit" /><span aria-hidden="true" /></label>
    </div>
    <NavigationPreferencesPanel />
    <fieldset id="appearance-density" tabIndex={-1} className="yomi-appearance-section prefs-density">
      <legend>{t("appearance_density")}</legend><div className="prefs-density-sample" aria-hidden="true">
        {Array.from({length:coverDensity === "compact" ? 5 : coverDensity === "normal" ? 4 : 3}, (_,i) => <i key={i}/>)}
      </div><div className="yomi-density-options">{(["compact", "normal", "spacious"] as const).map((density) => <button key={density} type="button" aria-pressed={coverDensity === density} onClick={() => setCoverDensity(density)}>{density[0].toUpperCase() + density.slice(1)}</button>)}</div>
    </fieldset>
    <fieldset className="yomi-appearance-section"><legend>{t("appearance_background")}</legend><label className="yomi-preference-toggle"><span><strong>{t("appearance_black")}</strong><small>Keep the palette’s accents with a quieter black background.</small></span><input type="checkbox" id="appearance-black" aria-label={t("appearance_black")} checked={experience.pureBlack} onChange={(event) => updateExperience({ pureBlack: event.target.checked })} /></label><label className="yomi-preference-choice">Chapter dates<ThemedSelect id="appearance-chapter-dates" aria-label="Chapter date format" value={experience.chapterDateFormat} onValueChange={(value) => updateExperience({ chapterDateFormat: value as typeof experience.chapterDateFormat })}><option value="locale">Follow my device</option><option value="iso">Year-month-day</option><option value="long">Full date</option></ThemedSelect></label></fieldset>
    <fieldset className="yomi-appearance-section">
      <legend>{t("appearance_comfort")}</legend>
      <div className="yomi-comfort-options">
        {([["appearance-high-contrast", highContrastMode, setHighContrastMode, t("high_contrast")], ["appearance-reduce-motion", reducedMotion, setReducedMotion, t("reduce_motion")], ["appearance-cover-atmosphere", coverDynamicTheme, setCoverDynamicTheme, "Atmosphere from book cover"]] as const).map(([id, checked, setter, label]) => <label key={id}><input id={id} type="checkbox" checked={checked} onChange={(event) => setter(event.target.checked)} /><span>{label}</span></label>)}
      </div>
    </fieldset>
    <div className="yomi-appearance-section">
      <label htmlFor="appearance-language">{t("language")}</label><div className="yomi-language-control"><Globe aria-hidden="true" /><ThemedSelect aria-label={t("language")} id="appearance-language" value={language} onValueChange={changeLanguage} className="yomi-field"><option value="en"><span lang="en">English</span></option><option value="es"><span lang="es">Español</span></option><option value="fr"><span lang="fr">Français</span></option><option value="de"><span lang="de">Deutsch</span></option><option value="ja"><span lang="ja">日本語</span></option><option value="pt"><span lang="pt">Português</span></option><option value="zh"><span lang="zh">中文</span></option><option value="ru"><span lang="ru">Русский</span></option><option value="it"><span lang="it">Italiano</span></option><option value="ko"><span lang="ko">한국어</span></option></ThemedSelect></div>
    </div>
  </section>;
}
