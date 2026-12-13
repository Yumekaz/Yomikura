import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import type { ReaderExperience } from "../../stores/readerExperience";
import { ThemedSelect } from "../ui/ThemedSelect";
import { useId } from "react";
import { ReaderExportPreferences } from "./ReaderExportPreferences";

export function ReaderExperiencePanel() {
  const { experience, updateExperience, cropBorders, setCropBorders } = useSettingsStore(); const value = experience.reader;
  const id = useId();
  const patch = (next: Partial<ReaderExperience>) => updateExperience((current) => ({ reader: { ...current.reader, ...next } }));
  const toggle = (key: keyof ReaderExperience, label: string, detail?: string) => <label className="yomi-preference-toggle" key={key}><span><strong>{label}</strong>{detail && <small id={`${id}-${key}`}>{detail}</small>}</span><input aria-label={label} aria-describedby={detail ? `${id}-${key}` : undefined} type="checkbox" checked={value[key] === true} onChange={(event) => patch({ [key]: event.target.checked })} /></label>;
  const choice = (key: keyof ReaderExperience, label: string, options: [string | number, string][]) => <label className="yomi-preference-choice" key={key}><span>{label}</span><ThemedSelect aria-label={label} value={value[key] as string | number} onValueChange={(next) => patch({ [key]: typeof value[key] === "number" ? Number(next) : next })}>{options.map(([id, title]) => <option key={id} value={id}>{title}</option>)}</ThemedSelect></label>;
  const swipe: [string,string][] = [["read","Toggle read"],["bookmark","Toggle bookmark"],["select","Select chapter"],["off","Disabled"]];
  return <>
    <section className="yomi-reader-preferences" aria-labelledby="reading-display-title"><h2 id="reading-display-title">Reading display</h2><p>A comfortable space for the artwork, in every theme.</p><div className="yomi-preference-grid">{choice("background", "Reader background", [["black", "Black"], ["gray", "Dark gray"], ["paper", "Warm paper"], ["theme", "Match my theme"]])}{choice("rotation", "Page rotation", [[0, "Original"], [90, "90° clockwise"], [180, "180°"], [270, "90° counterclockwise"]])}</div><label className="yomi-preference-toggle"><span><strong>Crop blank borders by default</strong><small>Only detected blank edges are removed. Pages that cannot be checked stay intact.</small></span><input type="checkbox" checked={cropBorders} onChange={(event) => setCropBorders(event.target.checked)} /></label>{toggle("showPageNumber", "Show page number", "Keep your position visible while controls are hidden.")}{toggle("keepAwake", "Keep the screen awake", "While the reader is visible and supported by your device.")}{isTauri() && toggle("autoFullscreen", "Start the reader in fullscreen")}{toggle("startHidden","Start with reader controls hidden","Tap the controls zone or press Escape to show them.")}{toggle("showReadingMode", "Briefly show the reading direction")}{toggle("showTapZones", "Briefly show navigation zones")}</section>
    <section className="yomi-reader-preferences" aria-labelledby="chapter-continuation-title"><h2 id="chapter-continuation-title">Chapter continuation</h2><p>These choices apply when you open a reading session. A chapter opened directly always stays available.</p>{toggle("skipRead", "Skip chapters already read")}{toggle("skipFiltered", "Follow this book’s chapter filters", "Use its scanlator and status filters while continuing.")}{toggle("skipDuplicates", "Skip duplicate chapter editions", "Prefer the scanlator of the chapter you opened. Unnumbered extras stay available.")}{toggle("pauseBetweenChapters", "Pause between chapters", "Continue with a deliberate tap instead of moving on automatically.")}</section>
    <section className="yomi-reader-preferences" aria-labelledby="reader-touch-title"><h2 id="reader-touch-title">Navigation and touch</h2><p>Mouse, keyboard and touch have a place here.</p><div className="yomi-preference-grid">{choice("tapLayout", "Navigation zone layout", [["horizontal", "Left / center / right"], ["vertical", "Top / center / bottom"], ["corner", "L-shaped zones"], ["oneHand", "One-handed"]])}{choice("invertTapZones", "Invert navigation zones", [["none", "None"], ["horizontal", "Horizontal"], ["vertical", "Vertical"], ["both", "Both"]])}{choice("hideControlsOnScroll", "Hide controls while scrolling", [["off", "Keep controls until tapped"], ["low", "After a longer scroll"], ["medium", "After a short scroll"], ["high", "As soon as I scroll"]])}{choice("zoomAnimationMs", "Zoom animation", [[0, "Instant"], [100, "Quick"], [180, "Gentle"], [350, "Slow"]])}</div>{toggle("swipePages", "Swipe to turn horizontal pages", "Swipe from inside the page. The screen edges stay available for system gestures.")}{toggle("swipeAcrossChapters","Allow page gestures to cross chapters","Includes vertical page gestures. Chapter buttons stay available.")}{toggle("webtoonTapNavigation", "Use navigation zones in vertical reading", "Tap an edge to scroll; tap the center for controls.")}{toggle("doubleTapZoom", "Double tap or double click to zoom", "Drag to move around a zoomed page. Ctrl + wheel also zooms.")}{toggle("disableZoomOut", "Keep zoom at least as large as the fitted page")}<label className="yomi-preference-slider">Side padding in vertical reading <span>{value.sidePadding}%</span><input aria-label="Vertical reading side padding" type="range" min={0} max={25} value={value.sidePadding} onChange={(event) => patch({ sidePadding: Number(event.target.value) })} /></label>{toggle("verticalNavigator", "Vertical page navigator", "Show a page slider beside the artwork when controls are open.")}{value.verticalNavigator && <>{toggle("navigatorLeft", "Place the navigator on the left")}<label className="yomi-preference-slider">Navigator height <span>{value.navigatorHeight}%</span><input aria-label="Vertical navigator height" type="range" min={25} max={90} value={value.navigatorHeight} onChange={(event) => patch({ navigatorHeight: Number(event.target.value) })} /></label></>}</section>
    <section className="yomi-reader-preferences" aria-labelledby="reader-wide-title">
      <h2 id="reader-wide-title">Wide pages and page tools</h2>
      <p>Keep spreads readable without losing their place in the chapter.</p>
      <div className="yomi-preference-grid">
        {choice("widePages", "Wide pages in paged reading", [["fit", "Fit the whole spread"], ["split", "Read one half at a time"], ["rotate", "Rotate to fit"]])}
        {choice("wideWebtoon", "Wide pages in vertical reading", [["fit", "Fit the whole spread"], ["split", "Stack the two halves"], ["rotate", "Rotate to fit"]])}
        {choice("zoomStart", "Wide-page zoom starting point", [["automatic", "Follow reading direction"], ["left", "Left"], ["center", "Center"], ["right", "Right"]])}
      </div>
      {value.widePages === "split" && toggle("reversePagedHalves", "Reverse split halves in paged reading")}
      {value.wideWebtoon === "split" && toggle("reverseStripHalves", "Reverse split halves in long strip")}
      {toggle("autoZoomWide", "Zoom wide pages to fill the screen")}
      {toggle("panWidePages", "Allow dragging across wide pages")}
      {toggle("pageActions", "Page actions", "Right click or hold a page, or open Page actions from the toolbar.")}
      {toggle("autoWebtoon", "Detect long strips", "Use long strip for tagged Webtoon, Manhwa or Manhua titles unless the book has its own reading mode.")}
      {toggle("reverseWideRotation", "Rotate wide pages counterclockwise", "Applies when wide pages are set to rotate.")}
      <label className="yomi-preference-choice"><span>Long strip zoom out</span>
        <ThemedSelect aria-label="Long strip zoom out" value={String(value.disableStripZoomOut)}
          onValueChange={next=>patch({disableStripZoomOut:next === "null" ? null : next === "true"})}>
          <option value="null">Follow paged setting</option><option value="false">Allow down to 20%</option><option value="true">Stop at 100%</option>
        </ThemedSelect>
      </label>
      {toggle("eInkFlash", "Refresh flash for e-ink displays", "A brief visual refresh on page turns. Disabled by reduced motion.")}
      {value.eInkFlash && <>
        <div className="yomi-preference-grid">
          {choice("flashEvery", "Flash interval", [[1,"Every page"],[3,"Every 3 pages"],[5,"Every 5 pages"],[10,"Every 10 pages"],[20,"Every 20 pages"]])}
          {choice("flashDuration", "Flash duration", [[50,"50 ms"],[90,"90 ms"],[150,"150 ms"],[200,"200 ms"]])}
        </div>
        {toggle("darkFlash","Use a black flash")}
      </>}
    </section>
    <section className="yomi-reader-preferences" aria-labelledby="chapter-swipes">
      <h2 id="chapter-swipes">Chapter swipes</h2>
      <p>Swipe a chapter row in Book Details. Vertical scrolling stays available.</p>
      <div className="yomi-preference-grid">{choice("swipeLeft","Swipe left",swipe)}{choice("swipeRight","Swipe right",swipe)}</div>
    </section>
    <ReaderExportPreferences />
  </>;
}
