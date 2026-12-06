import { expect, it } from "vitest";
import { normalizeChapterNotices, quietForChapterNotices } from "./chapterNoticePreferences";

const at = (hours: number, minutes = 0) => new Date(2026, 10, 25, hours, minutes);

it("keeps notices opt-in and normalizes invalid local clock values", () => {
  expect(normalizeChapterNotices({ quietFrom: "25:10", quietUntil: "7:00" })).toEqual({
    enabled: false, showBadge: false, quietFrom: "", quietUntil: "", respectDataSaver: true,
  });
});

it("honors quiet hours across midnight with the end time available", () => {
  const preferences = normalizeChapterNotices({ quietFrom: "22:00", quietUntil: "07:30" });
  expect(quietForChapterNotices(preferences, at(21, 59))).toBe(false);
  expect(quietForChapterNotices(preferences, at(22))).toBe(true);
  expect(quietForChapterNotices(preferences, at(0))).toBe(true);
  expect(quietForChapterNotices(preferences, at(7, 29))).toBe(true);
  expect(quietForChapterNotices(preferences, at(7, 30))).toBe(false);
});

it("supports daytime, empty and equal quiet hour boundaries", () => {
  const preferences = normalizeChapterNotices({ quietFrom: "09:00", quietUntil: "17:00" });
  expect(quietForChapterNotices(preferences, at(12))).toBe(true);
  expect(quietForChapterNotices(preferences, at(18))).toBe(false);
  expect(quietForChapterNotices({ ...preferences, quietUntil: "09:00" }, at(12))).toBe(false);
  expect(quietForChapterNotices({ ...preferences, quietFrom: "" }, at(12))).toBe(false);
});
