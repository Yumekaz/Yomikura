import type { ReaderExperience } from "../../stores/readerExperience";
import type { ReaderMode, ReaderNavigationMode } from "../../stores/useSettingsStore";

export type TapStep = "next" | "previous";
type Cell = { left:number; top:number; width:number; height:number; action: TapStep | "controls" };
export type TapZones = { cells?: Cell[]; vertical: boolean; edge: number; start: TapStep; end: TapStep };

export function readerTapZones(mode: ReaderMode, navigation: ReaderNavigationMode, preferences: Pick<ReaderExperience, "tapLayout" | "invertTapZones" | "webtoonTapNavigation">): TapZones {
  const { invertTapZones } = preferences;
  const axis = mode === "VERTICAL" ? "vertical" : preferences.tapLayout;
  const vertical = axis === "vertical";
  const inverted = (invertTapZones === "both" || invertTapZones === axis) !== (!vertical && mode === "RTL");
  const enabled = navigation !== "disabled" && (mode !== "WEBTOON" || preferences.webtoonTapNavigation);
  const edge = enabled ? navigation === "wide" ? 42 : 28 : 0;
  const zones: TapZones = { vertical, edge, start: inverted ? "next" : "previous", end: inverted ? "previous" : "next" };
  if (!enabled || (axis !== "oneHand" && axis !== "corner")) return zones;
  const flipX = (invertTapZones === "horizontal" || invertTapZones === "both") !== (mode === "RTL");
  const flipY = invertTapZones === "vertical" || invertTapZones === "both";
  const cell = (left:number, top:number, width:number, height:number, action: Cell["action"]): Cell =>
    ({ left:flipX ? 100-left-width : left, top:flipY ? 100-top-height : top, width, height, action });
  zones.cells = axis === "oneHand" ? [
    cell(0, 0, 100, edge, "controls"),
    cell(0, edge, edge, 100-edge, "previous"),
    cell(edge, edge, 100-edge, 100-edge, "next"),
  ] : [
    cell(0, 0, 100, edge, "previous"),
    cell(0, edge, edge, 100-2*edge, "previous"),
    cell(edge, edge, 100-2*edge, 100-2*edge, "controls"),
    cell(100-edge, edge, edge, 100-2*edge, "next"),
    cell(0, 100-edge, 100, edge, "next"),
  ];
  return zones;
}

export function readerTapAction(zones: TapZones, x: number, y: number, width: number, height: number) {
  if (width <= 0 || height <= 0) return "controls";
  // A tap in a transparent part of the header or footer still lands on the page.
  y = Math.max(0,Math.min(height,y));
  if (zones.cells) {
    const u = 100 * x / width, v = 100 * y / height;
    return zones.cells.find(c => u >= c.left && v >= c.top && u <= c.left + c.width && v <= c.top + c.height)?.action ?? "controls";
  }
  const position = 100 * (zones.vertical ? y / height : x / width);
  if (zones.edge > 0 && position < zones.edge) return zones.start;
  if (zones.edge > 0 && position > 100 - zones.edge) return zones.end;
  return "controls";
}
