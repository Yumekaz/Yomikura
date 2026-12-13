import { useChapterGroups } from "../manga/useChapterGroups";
import { useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { useTranslation } from "../../hooks/useTranslation";
import type { PolicyChapter } from "../manga/chapterPolicy";

export interface ChapterPickerProps {
  chapters?: readonly (Pick<PolicyChapter, "name" | "chapterNumber" | "scanlator" | "pageCount" | "lastPageRead"> & { id: number })[];
  activeChapterId: number;
  currentPage: number;
  pending: boolean;
  failed: boolean;
  onRetry: () => void;
}

export default function ReaderChapterPicker({ chapters, activeChapterId, currentPage, pending, failed, onRetry, onClose }: ChapterPickerProps & { onClose: () => void }) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const activeRow = useRef<HTMLButtonElement>(null);
  const normalized = query.trim().toLowerCase();
  const matches = chapters?.filter((chapter) => !normalized || `${chapter.name ?? ""} ${chapter.chapterNumber} ${chapter.scanlator ?? ""}`.toLowerCase().includes(normalized));

  const { rows: visible, pager, index } = useChapterGroups(matches ?? [], JSON.stringify([activeChapterId, normalized]), normalized ? undefined : activeChapterId);

  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0;
    if (!normalized && list.current && activeRow.current) list.current.scrollTop = Math.max(0, activeRow.current.offsetTop - 54);
  }, [activeChapterId, chapters, normalized, index]);

  if (!chapters && failed) return <div role="alert" className="space-y-2">
    <p>{t("reader_continuation_failed")}</p><button type="button" className="yomi-text-link" onClick={onRetry}>{t("reader_retry_chapter_list")}</button>
  </div>;
  if (!chapters && pending) return <p role="status">{t("loading_chapters")}</p>;
  if (!chapters?.length) return <p>{t("chapter_list_empty")}</p>;

  return <>
    <input type="search" className="yomi-field w-full" aria-label={t("search_chapters")} placeholder={t("search_chapters")}
      value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
    {pager}
    {visible.length ? <div className="yomi-reader-chapter-list" ref={list}>
      {visible.map((chapter) => {
        const current = chapter.id === activeChapterId;
        const page = current ? currentPage : chapter.lastPageRead ?? 0;
        const details = [chapter.scanlator, chapter.pageCount && page < chapter.pageCount
          ? page > 0 || current ? t("page_position", { page: page + 1, total: chapter.pageCount }) : t("reader_chapter_page_count", { count: chapter.pageCount })
          : undefined].filter(Boolean).join(" · ");
        const contents = <span><strong>{chapter.name}</strong>{details && <small>{details}</small>}</span>;
        return current
          ? <button type="button" className="yomi-reader-chapter-option" key={chapter.id} ref={activeRow} aria-current="true" onClick={onClose}>
            {contents}<small className="yomi-reader-current-chapter">{t("reader_current_chapter")}</small></button>
          : <Link className="yomi-reader-chapter-option" key={chapter.id} to={`/reader/${chapter.id}`}>
            {contents}<ChevronRight aria-hidden="true" /></Link>;
      })}
    </div> : <p role="status">{t("chapter_no_filter_matches")}</p>}
  </>;
}
