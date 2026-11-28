import { expect, it } from "vitest";
import { readerTapAction, readerTapZones } from "./tapNavigation";

const base = { tapLayout: "horizontal", invertTapZones: "none", webtoonTapNavigation: false } as const;
const at = (zones: ReturnType<typeof readerTapZones>, x: number, y = 50) => readerTapAction(zones, x, y, 100, 100);

it("uses the same edge sizes for the guide and page actions", () => {
  const regular = readerTapZones("LTR", "edge", base);
  const wide = readerTapZones("LTR", "wide", base);
  expect(regular.edge).toBe(28);
  expect(wide.edge).toBe(42);
  expect(at(regular, 35)).toBe("controls");
  expect(at(wide, 35)).toBe("previous");
  expect(at(wide, 50)).toBe("controls");
  expect(at(wide, 65)).toBe("next");
});

it("inverts only the selected axis and keeps disabled navigation in the controls zone", () => {
  expect(at(readerTapZones("RTL", "edge", base), 5)).toBe("next");
  expect(at(readerTapZones("RTL", "edge", { ...base, invertTapZones: "horizontal" }), 5)).toBe("previous");
  expect(at(readerTapZones("LTR", "edge", { ...base, invertTapZones: "vertical" }), 5)).toBe("previous");
  const vertical = { ...base, tapLayout: "vertical" } as const;
  expect(at(readerTapZones("RTL", "edge", vertical), 50, 5)).toBe("previous");
  expect(at(readerTapZones("RTL", "edge", { ...vertical, invertTapZones: "both" }), 50, 5)).toBe("next");
  expect(at(readerTapZones("RTL", "disabled", base), 5)).toBe("controls");
  expect(at(readerTapZones("WEBTOON", "wide", base), 5)).toBe("controls");
  expect(at(readerTapZones("WEBTOON", "wide", { ...base, webtoonTapNavigation: true }), 5)).toBe("previous");
  expect(at(readerTapZones("VERTICAL", "edge", base), 50, 95)).toBe("next");
  expect(at(readerTapZones("VERTICAL", "edge", { ...base, invertTapZones: "vertical" }), 50, 95)).toBe("previous");
});
