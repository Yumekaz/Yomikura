import { useEffect, useState } from "react";
import { useTranslation } from "../../hooks/useTranslation";
import type { ReaderMode } from "../../stores/useSettingsStore";
import type { ReaderExperience } from "../../stores/readerExperience";
import type { TapZones } from "./tapNavigation";
export function ReaderHints({ mode, preferences, zones, top, bottom }: { mode: ReaderMode; preferences: ReaderExperience; zones: TapZones; top: number; bottom: number }) {
  const { t } = useTranslation();
  const [show, setShow] = useState(true);
  useEffect(() => { const timer = setTimeout(() => setShow(false), preferences.showTapZones ? 3000 : 2000); return () => clearTimeout(timer); }, [preferences.showTapZones]);
  if (!show) return null;
  const label = t(mode === "WEBTOON" ? "reader_read_strip" : mode === "VERTICAL" ? "reader_read_vertical" : mode === "RTL" ? "reader_read_right" : "reader_read_left");
  const tracks = zones.edge ? `${zones.edge}% 1fr ${zones.edge}%` : "1fr";
  const actions = zones.edge ? [zones.start, "controls", zones.end] : ["controls"];
  const names = mode === "WEBTOON" ? { next: t("reader_scroll_down"), previous: t("reader_scroll_up") }
    : { next: t("reader_next_page"), previous: t("reader_previous_page") };
  return <>
    {preferences.showReadingMode && <p className="yomi-reader-mode-hint" style={{ top: Math.max(84, top + 8) }} role="status">{label}</p>}
    {preferences.showTapZones && <div className="yomi-tap-hints" style={{ top, bottom, ...(zones.vertical ? { gridTemplateRows: tracks } : { gridTemplateColumns: tracks }) }} aria-hidden="true">
      {zones.cells ? zones.cells.map(({left,top,width,height,action},index) =>
        <span key={index} style={{position:"absolute",left:left+"%",top:top+"%",width:width+"%",height:height+"%"}}>
          {action === "controls" ? t("reader_toggle_controls") : names[action]}
        </span>) : actions.map((action) => <span key={action}>{action === "controls" ? t("reader_toggle_controls") : names[action as keyof typeof names]}</span>)}
    </div>}
  </>;
}
