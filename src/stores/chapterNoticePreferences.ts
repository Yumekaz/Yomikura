export type ChapterNoticePreferences = {
  enabled: boolean;
  showBadge: boolean;
  quietFrom: string;
  quietUntil: string;
  respectDataSaver: boolean;
};

export const DEFAULT_CHAPTER_NOTICES: ChapterNoticePreferences = {
  enabled: false, showBadge: false, quietFrom: "", quietUntil: "", respectDataSaver: true,
};

const validTime = (value: unknown): value is string => typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);

export function normalizeChapterNotices(value?: Partial<ChapterNoticePreferences>): ChapterNoticePreferences {
  return {
    enabled: value?.enabled === true,
    showBadge: value?.showBadge === true,
    quietFrom: validTime(value?.quietFrom) ? value.quietFrom : "",
    quietUntil: validTime(value?.quietUntil) ? value.quietUntil : "",
    respectDataSaver: value?.respectDataSaver !== false,
  };
}

export function quietForChapterNotices({ quietFrom, quietUntil }: ChapterNoticePreferences, now: Date) {
  if (!quietFrom || !quietUntil || quietFrom === quietUntil) return false;
  const clock = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  return quietFrom < quietUntil ? clock >= quietFrom && clock < quietUntil : clock >= quietFrom || clock < quietUntil;
}
