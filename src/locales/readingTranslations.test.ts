import { expect, it } from "vitest";
import { englishReadingInterface, type ReadingInterfaceKey } from "./englishReadingInterface";
import englishWorkflow from "./reading-en";
import { extraReadingCopy, prepareReadingCopy, translate, translations } from "./translations";

it("loads every offered language and keeps placeholders in every reading message", async () => {
  const english = { ...englishReadingInterface, ...englishWorkflow };
  const keys = Object.keys(english) as ReadingInterfaceKey[];
  const variables = (message: string) => Array.from(message.matchAll(/\{(\w+)\}/g), (match) => match[1]).sort();
  const locales = Object.keys(translations).filter((locale) => locale !== "en");
  await Promise.all(locales.map(prepareReadingCopy));
  for (const locale of locales) {
    const copy = extraReadingCopy(locale);
    expect(Object.keys(copy ?? {}).sort(), locale).toEqual([...keys].sort());
    for (const key of keys) {
      expect(variables(translate(locale, key, copy)), `${locale} ${key}`).toEqual(variables(english[key]));
    }
  }
  expect(translate("ja", "searched_one", extraReadingCopy("ja"), { count: 1, query: "読み物" })).toBe("1 件のソースで「読み物」を検索しました");
});
