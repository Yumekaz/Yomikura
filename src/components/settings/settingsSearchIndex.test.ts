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

it("never returns a conditional control until its prerequisite is enabled", async()=>{
  const {DEFAULT_EXPERIENCE}=await import("../../stores/experiencePreferences");
  const scope={live:false,login:false,remote:false,reader:{...DEFAULT_EXPERIENCE.reader,eInkFlash:false,verticalNavigator:false}};
  const search=(text:string)=>findSettings(text,key=>translations.en[key],false,scope);
  expect(search("flash interval")).toEqual([]);
  expect(search("navigator on the left")).toEqual([]);
  expect(search("connection check timeout")).toEqual([]);
  expect(search("UI login")).toEqual([]);
  scope.reader.eInkFlash=true;
  scope.reader.verticalNavigator=true;
  scope.remote=true;
  scope.login=true;
  expect(search("flash interval")[0].id).toBe("read-flashEvery");
  expect(search("navigator on the left")[0].id).toBe("read-navigatorLeft");
  expect(search("connection check timeout")[0].id).toBe("connection-timeout");
  expect(search("UI login")[0].id).toBe("library-login-summary");
});
