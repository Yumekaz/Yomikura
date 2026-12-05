import { useSettingsStore } from "../../stores/useSettingsStore";
import { supportedLanguage } from "../../locales/translations";
export function parseChapterTimestamp(value: string | number): number | null {
  const raw = String(value).trim();
  if (!raw) return null;

  if (/^\d+$/.test(raw)) {
    const numeric = Number(raw);
    if (!Number.isFinite(numeric)) return null;
    return numeric < 30_000_000_000 ? numeric * 1000 : numeric;
  }

  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? null : parsed;
}

export function formatChapterDate(value: string | number): string {
  const timestamp = parseChapterTimestamp(value);
  if (timestamp === null) return "Unknown date";
  const { experience: { chapterDateFormat: format }, language } = useSettingsStore.getState();
  const date = new Date(timestamp);
  if (format === "iso") return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  return format === "long"
    ? date.toLocaleDateString(supportedLanguage(language), { year: "numeric", month: "long", day: "numeric" })
    : date.toLocaleDateString(supportedLanguage(language));
}
