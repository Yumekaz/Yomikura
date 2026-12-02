import { expect, it } from "vitest";
import { translations } from "../../locales/translations";
import { findSettings, settingsSearchCopy } from "./settingsSearchIndex";

it("matches visible localized settings in every available language", () => {
  for (const [locale, labels] of Object.entries(translations)) {
    expect(settingsSearchCopy[locale]?.[0]).toBeTruthy();
    for (const [key, id] of [["auto_delete_read", "reader-auto-delete"], ["high_contrast", "appearance-high-contrast"], ["reduce_motion", "appearance-reduce-motion"]] as const) {
      const matches = findSettings(labels[key], (entry) => labels[entry], false);
      expect(matches).toEqual(expect.arrayContaining([expect.objectContaining({ id, label: labels[key] })]));
    }
  }
});

it("matches English aliases without presenting a desktop-only control on web", () => {
  const t = (key: keyof typeof translations.en) => translations.es[key];
  expect(findSettings("smart fit", t, false)[0]?.id).toBe("reader-page-scaling");
  expect(findSettings("optimize tall images", t, false)).toEqual([]);
  expect(findSettings("optimize tall images", t, true)[0]?.id).toBe("storage-tall-images");
  expect(findSettings("backup", t, false)).toEqual([
    { section: "backup", label: "Backup and restore" },
    { section: "backup", id: "backup-schedule", label: "Device backup schedule" },
  ]);
});
