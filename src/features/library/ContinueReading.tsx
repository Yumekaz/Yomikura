import { unfinishedBarWidth } from "../manga/chapterProgressLabel";
import { resolveBackendUrl } from "../../api/suwayomi/pageUrls";
import { LibraryCover } from "../../components/library/LibraryCover";
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ChevronRight } from "lucide-react";
import { createGraphqlClient } from "../../api/graphql/client";
import { ChapterOrderBy, SortOrder } from "../../api/graphql/generated/graphql";
import { progressBackend } from "../../api/suwayomi/backendIdentity";
import { readProgressHistory } from "../../api/suwayomi/progressSync";
import { getProgressHeads } from "../../api/suwayomi/progressStorage";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { historyCutoffs, historyTitleKey } from "../history/historyModel";
import { loadReadingSequence } from "../reader/readingSequence";
import { normalizeChapterPolicy } from "../manga/chapterPolicy";
import { mangaReaderSettingsKey } from "../../stores/mangaReaderSettings";

export interface ReadingCandidate {
  chapterId: number; mangaId: number; title: string; chapterName: string;
  lastPageRead: number; pageCount?: number; thumbnailUrl?: string | null;
  readAt: number; isRead: boolean; isHidden?: boolean; authoritative?: boolean;
}
export function recentReading(server: ReadingCandidate[], local: ReadingCandidate[], libraryIds: Set<number>, includeCompleted = false) {
  const merged = new Map(server.map((item) => [item.chapterId, item]));
  for (const item of local) {
    const previous = merged.get(item.chapterId);
    if (previous && (previous.mangaId !== item.mangaId || previous.title !== item.title || previous.chapterName !== item.chapterName)) continue;
    if (item.authoritative || item.isHidden || !previous || item.readAt >= previous.readAt) merged.set(item.chapterId, { ...item, thumbnailUrl: item.thumbnailUrl || previous?.thumbnailUrl });
  }
  return [...merged.values()].filter((item) => libraryIds.has(item.mangaId) && (includeCompleted || !item.isRead) && !item.isHidden && item.readAt > 0).sort((a, b) => b.readAt - a.readAt)[0];
}
function timestamp(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) ? (number < 30_000_000_000 ? number * 1000 : number) : Date.parse(String(value)) || 0;
}

export function ContinueReading({ books, offline = false, cachedChapterIds }: { books: { id: number; title: string; thumbnailUrl?: string | null }[]; offline?: boolean; cachedChapterIds?: ReadonlySet<number> }) {
  const { serverBaseUrl, mockMode, chapterPolicies, experience } = useSettingsStore();
  const backend = useMemo(() => progressBackend(serverBaseUrl, mockMode), [serverBaseUrl, mockMode]);
  const sdk = useMemo(() => createGraphqlClient(`${serverBaseUrl.replace(/\/$/, "")}/api/graphql`, undefined, mockMode ? "demo" : "live"), [serverBaseUrl, mockMode]);
  const server = useQuery({
    queryKey: ["history", "continue", serverBaseUrl, mockMode],
    queryFn: () => sdk.GetHistory({ filter: { lastReadAt: { greaterThan: "0" } }, order: [{ by: ChapterOrderBy.LastReadAt, byType: SortOrder.Desc }, { by: ChapterOrderBy.Id, byType: SortOrder.Desc }], first: 20 }),
    retry: false, enabled: !!serverBaseUrl,
  });
  const local = useQuery({ queryKey: ["history", "local", serverBaseUrl, mockMode], queryFn: () => readProgressHistory(progressBackend(serverBaseUrl, mockMode)), enabled: !!serverBaseUrl });
  const heads = useQuery({ queryKey: ["progress-local", progressBackend(serverBaseUrl, mockMode).key], queryFn: () => getProgressHeads(progressBackend(serverBaseUrl, mockMode)), enabled: !!serverBaseUrl });
  const candidates = useMemo(() => {
    const titles = new Map(books.map((book) => [book.id, book.title]));
    const covers = new Map(books.map((book) => [book.id, book.thumbnailUrl]));
    const cutoffs = historyCutoffs(local.data ?? [], mockMode);
    const remote = (server.data?.chapters.nodes ?? []).filter((chapter) => titles.get(chapter.mangaId) === chapter.manga.title && timestamp(chapter.lastReadAt) > (cutoffs.get(historyTitleKey(chapter.mangaId, chapter.manga.title))?.serverBefore ?? 0)).map((chapter) => ({ chapterId: chapter.id, mangaId: chapter.mangaId, title: chapter.manga.title, chapterName: chapter.name, thumbnailUrl: chapter.manga.thumbnailUrl, lastPageRead: chapter.lastPageRead, readAt: timestamp(chapter.lastReadAt), isRead: chapter.isRead }));
    const saved = (local.data ?? []).filter((event) => !event.hideMangaBefore && (event.isDemo ?? event.mangaTitle.startsWith("[Demo]")) === mockMode && titles.get(event.mangaId) === event.mangaTitle && (event.isHidden || event.readAt > (cutoffs.get(historyTitleKey(event.mangaId, event.mangaTitle))?.localBefore ?? 0))).map((event) => ({ chapterId: event.chapterId, mangaId: event.mangaId, title: event.mangaTitle, chapterName: event.chapterName, thumbnailUrl: event.thumbnailUrl || covers.get(event.mangaId), lastPageRead: event.lastPageRead, pageCount: event.pageCount, readAt: event.readAt, isRead: event.isRead ?? false, isHidden: event.isHidden, authoritative: mockMode || server.isError || heads.data?.some((head) => head.chapter.chapterId === event.chapterId && head.chapter.mangaId === event.mangaId && head.chapter.mangaTitle === event.mangaTitle && head.chapter.chapterName === event.chapterName && head.sequence > head.acknowledgedSequence) }));
    const ids = new Set(titles.keys());
    return { latest: recentReading(remote, saved, ids, true), unfinished: recentReading(remote, saved, ids) };
  }, [books, local.data, heads.data, mockMode, server.data, server.isError]);
  const latest = candidates.latest;
  const policy = normalizeChapterPolicy(latest ? chapterPolicies[mangaReaderSettingsKey(backend, latest.mangaId)] : undefined);
  const nextUnread = useQuery({
    queryKey: ["history", "continue-target", backend.key, latest?.chapterId, latest?.readAt, policy.sort, policy.filter, policy.scanlator, experience.downloadedOnly],
    enabled: !!latest && (latest.isRead || experience.downloadedOnly), retry: false,
    queryFn: async ({ signal }) => {
      const result = await loadReadingSequence(backend, latest!.mangaId, latest!.title, latest!.chapterId, policy, signal);
      return result.chapters.find((chapter) => chapter.isRead === false && (!experience.downloadedOnly || chapter.availableOffline)) ?? null;
    },
  });
  const item: ReadingCandidate | undefined = latest && (latest.isRead || experience.downloadedOnly) ? nextUnread.data ? {
    ...latest, chapterId: nextUnread.data.id, chapterName: nextUnread.data.name || `Chapter ${nextUnread.data.chapterNumber}`,
    lastPageRead: nextUnread.data.lastPageRead ?? 0, pageCount: nextUnread.data.pageCount, isRead: false,
  } : experience.downloadedOnly ? undefined : candidates.unfinished : latest;
  if (!item) return null;
  const needsConnection = offline && !cachedChapterIds?.has(item.chapterId);
  const cover = item.thumbnailUrl ? resolveBackendUrl(serverBaseUrl, item.thumbnailUrl) : "identity/missing-cover.webp";
  const page = Math.max(1, item.lastPageRead + 1);
  return <section className="yomi-continue" aria-label="Continue reading">
    <div className="yomi-section-heading"><h2>{needsConnection ? "Last read" : "Continue reading"}</h2><Link to="/history">View history<ChevronRight aria-hidden="true" /></Link></div>
    <div className="yomi-continue-card">
      <Link to={needsConnection ? `/manga/${item.mangaId}` : `/reader/${item.chapterId}`} className="yomi-continue-cover" aria-label={`${needsConnection ? "View" : "Resume"} ${item.title}`}><LibraryCover bookId={item.mangaId} src={cover} alt="" /></Link>
      <div className="yomi-continue-copy"><Link to={`/manga/${item.mangaId}`}>{item.title.replace(/^\[Demo\]\s*/, "")}</Link><p>{item.chapterName}</p><span>Page {page}{item.pageCount && item.pageCount >= page ? ` of ${item.pageCount}` : ""}</span>{!!item.pageCount && item.pageCount >= page && <div className="yomi-progress-line" aria-hidden="true"><span style={{ width: `${unfinishedBarWidth(page, item.pageCount)}%` }} /></div>}{needsConnection && <p className="yomi-continue-availability">This chapter isn’t saved on this device. Reconnect to continue here.</p>}</div>
      <Link className="yomi-button yomi-button-primary yomi-continue-action" to={needsConnection ? "/downloads" : `/reader/${item.chapterId}`}>{needsConnection ? "Read saved chapters" : <><span className="yomi-continue-full-label">Continue reading</span><span className="yomi-continue-short-label">Resume</span></>}<ArrowRight aria-hidden="true" /></Link>
    </div>
  </section>;
}
