import type { ReaderExperience } from "../../stores/readerExperience";
import type { ReaderMode, ReaderNavigationMode } from "../../stores/useSettingsStore";

type TapStep = "next" | "previous";
export type TapZones = { vertical: boolean; edge: number; start: TapStep; end: TapStep };

export function readerTapZones(mode: ReaderMode, navigation: ReaderNavigationMode, preferences: Pick<ReaderExperience, "tapLayout" | "invertTapZones" | "webtoonTapNavigation">): TapZones {
  const { invertTapZones } = preferences;
  const axis = mode === "VERTICAL" ? "vertical" : preferences.tapLayout;
  const vertical = axis === "vertical";
  const inverted = (invertTapZones === "both" || invertTapZones === axis) !== (!vertical && mode === "RTL");
  const enabled = navigation !== "disabled" && (mode !== "WEBTOON" || preferences.webtoonTapNavigation);
  return { vertical, edge: enabled ? navigation === "wide" ? 42 : 28 : 0, start: inverted ? "next" : "previous", end: inverted ? "previous" : "next" };
}

export function readerTapAction(zones: TapZones, x: number, y: number, width: number, height: number) {
  const position = 100 * (zones.vertical ? y / height : x / width);
  if (zones.edge > 0 && position < zones.edge) return zones.start;
  if (zones.edge > 0 && position > 100 - zones.edge) return zones.end;
  return "controls";
}
