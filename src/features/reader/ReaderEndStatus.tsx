import { ArrowRight, BookOpen, CircleAlert, Info, Loader2, RefreshCw } from "lucide-react";
import { Link } from "react-router-dom";
import type { ReaderEndState } from "./readerEndState";
import { useTranslation } from "../../hooks/useTranslation";
import type { TranslationKey } from "../../locales/translations";

interface ReaderEndStatusProps {
  chapterName: string;
  mangaId: number;
  state: ReaderEndState;
  finished: boolean;
  pagesReady: boolean;
  pagesFailed?: boolean;
  checking?: boolean;
  gapCount?: number;
  onCheck: () => void;
  onNext?: () => void;
}

const messages: Record<ReaderEndState, readonly [TranslationKey, TranslationKey]> = {
  filtered: ["reader_end_filtered", "reader_end_filtered_detail"],
  offline: ["reader_end_offline", "reader_end_offline_detail"],
  unknown: ["reader_end_unknown", "reader_end_unknown_detail"],
  checking: ["reader_end_checking", "reader_end_checking_detail"],
  next: ["reader_end_next", "reader_end_next_detail"],
  "caught-up": ["chapter_no_next", "chapter_no_next_detail"],
};

/** Only describes reading state. Progress and completion remain owned by ReaderSession. */
export function ReaderEndStatus({ chapterName, mangaId, state, finished, pagesReady, pagesFailed = false, checking = false, gapCount = 0, onCheck, onNext }: ReaderEndStatusProps) {
  const { t, language } = useTranslation();
  const [title, detail] = pagesFailed
    ? ["chapter_missing_pages", "chapter_failed_detail"] as const
    : !pagesReady ? ["reader_waiting_final_page", "reader_waiting_final_detail"] as const
    : messages[state];
  const gap = state === "next" && pagesReady && !pagesFailed && gapCount > 0;
  const busy = checking || state === "checking";
  return <section className="yomi-reader-end mx-auto w-full max-w-2xl px-6 py-12 text-left" style={{ minHeight: "var(--reader-end-height, 320px)" }} aria-label={language === "en" ? "Chapter end" : t("chapter_end")} onClick={(event) => event.stopPropagation()}>
    <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-slate-400">{t(finished && pagesReady && !pagesFailed ? "chapter_end_finished" : "chapter_end")}</p>
    <h2 className="mb-6 break-words font-display text-2xl text-slate-100">{chapterName}</h2>
    <div className="flex items-start gap-3 rounded-xl border border-white/10 bg-ink-900 p-4" role="status">
      {pagesFailed ? <CircleAlert aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-slate-300" /> : busy ? <Loader2 aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-slate-300" /> : <Info aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-[rgb(var(--yomi-signature))]" />}
      <div><p className="font-medium text-slate-100">{gap ? t(gapCount === 1 ? "chapter_missing_one" : "chapter_missing_many", { count: gapCount }) : t(title)}</p><p className="mt-2 text-sm leading-6 text-slate-300">{t(detail)}</p></div>
    </div>
    <div className="mt-5 flex flex-wrap gap-3">
      {state === "next" && onNext && pagesReady && !pagesFailed && <button type="button" className="yomi-button yomi-button-primary" onClick={onNext}>{t("continue_reading")}<ArrowRight aria-hidden="true" /></button>}
      {state !== "next" && <button type="button" className="yomi-button yomi-button-secondary" onClick={onCheck} disabled={busy}>{busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : <RefreshCw aria-hidden="true" />}{t(busy ? "reader_checking" : "check_chapter_list")}</button>}
      <Link to={`/manga/${mangaId}`} className="yomi-button yomi-button-secondary"><BookOpen aria-hidden="true" />{t("view_chapters")}</Link>
    </div>
  </section>;
}
