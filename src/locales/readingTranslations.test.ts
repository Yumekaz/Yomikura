import { expect, it } from "vitest";
import { englishReadingInterface, type ReadingInterfaceKey } from "./englishReadingInterface";
import englishWorkflow from "./reading-en";
import { extraReadingCopy, prepareReadingCopy, translate, translations } from "./translations";
import { browserSetupCopy } from "../features/setup/browserSetupCopy";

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

it("ships a complete browser setup guide in each offered language", async () => {
  const { copy: english } = await browserSetupCopy("en");
  const guides = await Promise.all(Object.keys(translations).map(async (locale) => [locale, await browserSetupCopy(locale)] as const));
  for (const [locale, { language, copy }] of guides) {
    expect(language).toBe(locale);
    expect(Object.keys(copy).sort()).toEqual(Object.keys(english).sort());
    for (const message of Object.values(copy)) expect(message.trim()).not.toBe("");
    if (locale !== "en") {
      expect(copy.desktopBody).not.toBe(english.desktopBody);
      expect(copy.invalidAddress).not.toBe(english.invalidAddress);
      expect(copy.offlineHelp).not.toBe(english.offlineHelp);
      expect(copy.localBinding).toContain("127.0.0.1");
      expect(copy.installWindows).toContain("Suwayomi Launcher.bat");
    }
  }
});
