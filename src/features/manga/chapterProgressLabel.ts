import type { MessageValues } from "../../locales/translations";

/** Stored page positions are zero-based; labels always describe the visible page. */
export function chapterProgressLabel(chapter: { isRead: boolean; lastPageRead?: number; pageCount?: number },
  t: (key: "read_status" | "page_number" | "page_position", values?: MessageValues) => string) {
  if (chapter.isRead) return t("read_status");
  if (!Number.isFinite(chapter.lastPageRead) || chapter.lastPageRead! <= 0) return "";
  const current = Math.floor(chapter.lastPageRead!) + 1, total = Math.max(0, Math.floor(chapter.pageCount ?? 0));
  return total > 0 ? t("page_position", { page: Math.min(current, total), total }) : t("page_number", { page: current });
}

// Position is one-based. Reserve a full bar for a confirmed chapter completion.
export function unfinishedBarWidth(page: number, total: number) {
  return Math.min(99, page / total * 100);
}
