import { useEffect, useSyncExternalStore } from "react";
import { useSettingsStore } from "../stores/useSettingsStore";
import { extraReadingCopy, prepareReadingCopy, subscribeReadingCopy, supportedLanguage, translate, type MessageValues, type TranslationKey } from "../locales/translations";

export function useTranslation() {
  const language = useSettingsStore((state) => supportedLanguage(state.language));
  const copy = useSyncExternalStore(subscribeReadingCopy, () => extraReadingCopy(language));
  useEffect(() => { void prepareReadingCopy(language); }, [language]);
  return { language, t: (key: TranslationKey, values?: MessageValues) => translate(language, key, copy, values) };
}
