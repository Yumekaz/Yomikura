import { expect, it } from "vitest";
import { chapterProgressLabel, unfinishedBarWidth } from "./chapterProgressLabel";
import { extraReadingCopy, prepareReadingCopy, translate, type MessageValues, type TranslationKey } from "../../locales/translations";
it("shows partial positions without inventing a total or a completed state", async () => {
  await prepareReadingCopy("en");
  const t = (key: TranslationKey, values?: MessageValues) => translate("en", key, extraReadingCopy("en"), values);
  expect(chapterProgressLabel({ isRead: false, lastPageRead: 3, pageCount: 10 }, t)).toBe("Page 4 of 10");
  expect(chapterProgressLabel({ isRead: false, lastPageRead: 0, pageCount: 10 }, t)).toBe("");
  expect(chapterProgressLabel({ isRead: false, lastPageRead: 2 }, t)).toBe("Page 3");
  expect(chapterProgressLabel({ isRead: false, lastPageRead: 100, pageCount: 10 }, t)).toBe("Page 10 of 10");
  expect(chapterProgressLabel({ isRead: true, lastPageRead: 2, pageCount: 10 }, t)).toBe("Read");
});

it("reserves full chapter bars for confirmed completion", () => {
  expect(unfinishedBarWidth(2, 3)).toBeCloseTo(66.67);
  expect(unfinishedBarWidth(2, 2)).toBeLessThan(100);
  expect(unfinishedBarWidth(1, 1)).toBeLessThan(100);
});
