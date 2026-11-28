import { useEffect, useState } from "react";
import type { ReaderMode } from "../../stores/useSettingsStore";
import type { ReaderExperience } from "../../stores/readerExperience";
import type { TapZones } from "./tapNavigation";
export function ReaderHints({ mode, preferences, zones, top, bottom }: { mode: ReaderMode; preferences: ReaderExperience; zones: TapZones; top: number; bottom: number }) {
  const [show, setShow] = useState(true);
  useEffect(() => { const timer = setTimeout(() => setShow(false), preferences.showTapZones ? 3000 : 2000); return () => clearTimeout(timer); }, [preferences.showTapZones]);
  if (!show) return null;
  const label = mode === "WEBTOON" ? "Vertical reading" : mode === "VERTICAL" ? "Read top to bottom" : mode === "RTL" ? "Read right to left" : "Read left to right";
  const tracks = zones.edge ? `${zones.edge}% 1fr ${zones.edge}%` : "1fr";
  const actions = zones.edge ? [zones.start, "controls", zones.end] : ["controls"];
  const names = mode === "WEBTOON" ? { next: "Scroll down", previous: "Scroll up" } : { next: "Next page", previous: "Previous page" };
  return <>
    {preferences.showReadingMode && <p className="yomi-reader-mode-hint" style={{ top: Math.max(84, top + 8) }} role="status">{label}</p>}
    {preferences.showTapZones && <div className="yomi-tap-hints" style={{ top, bottom, ...(zones.vertical ? { gridTemplateRows: tracks } : { gridTemplateColumns: tracks }) }} aria-hidden="true">
      {actions.map((action) => <span key={action}>{action === "controls" ? "Toggle controls" : names[action as keyof typeof names]}</span>)}
    </div>}
  </>;
}
