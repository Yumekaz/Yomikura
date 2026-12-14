import { useId, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ArrowRight } from "lucide-react";
import type { GetUpdatesQuery } from "../../api/graphql/generated/graphql";
import { resolveBackendUrl } from "../../api/suwayomi/pageUrls";
import { BookLink } from "../../app/BookNavigation";
import { LibraryCover } from "../../components/library/LibraryCover";
import { useTranslation } from "../../hooks/useTranslation";
import { useSettingsStore } from "../../stores/useSettingsStore";
import type { HistoryItem } from "../history/historyModel";
import { formatChapterDate } from "../manga/chapterDate";
import { updateDayBoundaries } from "./updateFeed";

export interface UpdateRow {
  chapter: GetUpdatesQuery["chapters"]["nodes"][number];
  onDevice: boolean;
  time: number | null;
}

export function UpdateTime({ time, now }: { time: number | null; now: number }) {
  const { t, language } = useTranslation();
  const datePreference = useSettingsStore((state) => state.experience.chapterDateFormat);
  if (!time || time <= 0 || !Number.isFinite(new Date(time).getTime())) return <span>{t("unknown_date")}</span>;
  const date = formatChapterDate(time);
  const days = updateDayBoundaries(new Date(now));
  const relative = new Intl.RelativeTimeFormat(language, { numeric: "auto" });
  const minutesAgo = Math.floor((now - time) / 60_000);
  const label = datePreference !== "locale" || minutesAgo < 0 || time < days.yesterday ? date
    : time < days.today ? relative.format(-1, "day")
    : minutesAgo < 60 ? relative.format(-minutesAgo, "minute")
    : relative.format(-Math.floor(minutesAgo / 60), "hour");
  return <time dateTime={new Date(time).toISOString()} data-tooltip={label === date ? undefined : date}>{label}</time>;
}

export function UpdatesBookCard({ rows, expanded, toggle, now, serverBaseUrl, resume, filtered, selecting, renderChapter }: {
  rows: UpdateRow[];
  expanded: boolean;
  toggle: () => void;
  now: number;
  serverBaseUrl: string;
  resume?: HistoryItem;
  filtered: boolean;
  selecting: boolean;
  renderChapter: (row: UpdateRow) => ReactNode;
}) {
  const { t, language } = useTranslation();
  const id = useId();
  const open = selecting || expanded;
  const latest = rows[0];
  const book = latest.chapter.manga;
  const title = book.title.replace(/^\[Demo\]\s*/, "");
  const cover = book.thumbnailUrl ? resolveBackendUrl(serverBaseUrl, book.thumbnailUrl) : undefined;
  const unread = rows.filter(({ chapter }) => !chapter.isRead).length;
  const matchingRow = resume && rows.find(({ chapter }) => String(chapter.id) === resume.id)?.chapter;
  // An unrestricted shelf can resume an older chapter outside this page. Filters constrain every action.
  const candidate = matchingRow ?? (filtered ? undefined : resume);
  const unfinished = candidate && !candidate.isRead ? candidate : undefined;
  const target = unfinished ?? (rows.find(({ chapter }) => !chapter.isRead) ?? latest).chapter;
  const resuming = !target.isRead && (target.lastPageRead > 0 || (!!unfinished && !resume?.isRead));
  const resumeLabel = resuming ? t("update_resume_label", { book: title, chapter: target.name })
    : target.isRead ? t("read_again")
    : t("read_chapter", { chapter: target.name });

  return <article className="yomi-update-book" aria-labelledby={id + "-title"}>
    <div className="yomi-update-book-heading">
      <BookLink bookId={book.id} className="yomi-update-cover" aria-label={t("book_details_for", { title })}>
        <LibraryCover bookId={book.id} cache={false} loading="lazy" src={cover} alt="" />
      </BookLink>
      <div className="yomi-update-summary">
        <div className="yomi-update-title-line">
          <UpdateTime time={latest.time} now={now} />
          <h3 id={id + "-title"}><BookLink bookId={book.id}>{title}</BookLink></h3>
          <span className="yomi-update-count" data-unread={unread > 0 || undefined}>
            {unread
              ? language==="en" ? unread+" unread" : t(unread === 1 ? "update_new_chapter" : "update_new_chapters", { count: unread })
              : t(rows.length === 1 ? "update_chapter" : "update_chapters", { count: rows.length })}
          </span>
        </div>
        <p>{t("update_latest", { chapter: latest.chapter.name })}</p>
      </div>
      {!selecting && <div className="yomi-update-book-actions">
        <Link className="yomi-button yomi-button-primary" to={`/reader/${target.id}`} aria-label={resumeLabel} data-tooltip="">
          {target.isRead ? t("read_again") : t(resuming ? "update_resume_chapter" : "update_read_chapter", { number: target.chapterNumber })}
          <ArrowRight aria-hidden="true" />
        </Link>
        <button type="button" className="yomi-icon-button" aria-expanded={open} aria-controls={id + "-chapters"}
          aria-label={t(open ? "update_hide_chapters" : "update_show_chapters", { book: title })} data-tooltip=""
          onClick={toggle}><ChevronDown aria-hidden="true" /></button>
      </div>}
    </div>
    <div id={id + "-chapters"} hidden={!open}>
      {open && rows.map(renderChapter)}
    </div>
  </article>;
}
