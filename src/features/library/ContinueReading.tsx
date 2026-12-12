import { unfinishedBarWidth } from "../manga/chapterProgressLabel";
import { resolveBackendUrl } from "../../api/suwayomi/pageUrls";
import { LibraryCover } from "../../components/library/LibraryCover";
import { useMemo, useRef } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Bookmark, ChevronDown } from "lucide-react";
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

export function ContinueReading({ compact, toggle, books, offline = false, cachedChapterIds }: { compact: boolean; toggle: () => void; books: { id: number | string; title: string; thumbnailUrl?: string | null }[]; offline?: boolean; cachedChapterIds?: ReadonlySet<number> }) {
  const art = useRef<HTMLCanvasElement>(null);
  const { serverBaseUrl, mockMode, chapterPolicies, experience } = useSettingsStore();
  const backend = progressBackend(serverBaseUrl, mockMode);
  const sdk = useMemo(() => createGraphqlClient(`${serverBaseUrl.replace(/\/$/, "")}/api/graphql`, undefined, mockMode ? "demo" : "live"), [serverBaseUrl, mockMode]);
  const server = useQuery({
    queryKey: ["history", "continue", serverBaseUrl, mockMode],
    queryFn: () => sdk.GetHistory({ filter: { lastReadAt: { greaterThan: "0" } }, order: [{ by: ChapterOrderBy.LastReadAt, byType: SortOrder.Desc }, { by: ChapterOrderBy.Id, byType: SortOrder.Desc }], first: 20 }),
    retry: false, enabled: !!serverBaseUrl,
  });
  const local = useQuery({ queryKey: ["history", "local", serverBaseUrl, mockMode], queryFn: () => readProgressHistory(backend), enabled: !!serverBaseUrl });
  const heads = useQuery({ queryKey: ["progress-local", backend.key], queryFn: () => getProgressHeads(backend), enabled: !!serverBaseUrl });
  const candidates = useMemo(() => {
    const library = new Map(books.map((book) => [Number(book.id), book]));
    const cutoffs = historyCutoffs(local.data ?? [], mockMode);
    const remote = (server.data?.chapters.nodes ?? []).filter((chapter) => library.get(chapter.mangaId)?.title === chapter.manga.title && timestamp(chapter.lastReadAt) > (cutoffs.get(historyTitleKey(chapter.mangaId, chapter.manga.title))?.serverBefore ?? 0)).map((chapter) => ({ chapterId: chapter.id, mangaId: chapter.mangaId, title: chapter.manga.title, chapterName: chapter.name, thumbnailUrl: chapter.manga.thumbnailUrl || library.get(chapter.mangaId)?.thumbnailUrl, lastPageRead: chapter.lastPageRead, readAt: timestamp(chapter.lastReadAt), isRead: chapter.isRead }));
    const saved = (local.data ?? []).filter((event) => !event.hideMangaBefore && (event.isDemo ?? event.mangaTitle.startsWith("[Demo]")) === mockMode && library.get(event.mangaId)?.title === event.mangaTitle && (event.isHidden || event.readAt > (cutoffs.get(historyTitleKey(event.mangaId, event.mangaTitle))?.localBefore ?? 0))).map((event) => ({ chapterId: event.chapterId, mangaId: event.mangaId, title: event.mangaTitle, chapterName: event.chapterName, thumbnailUrl: event.thumbnailUrl || library.get(event.mangaId)?.thumbnailUrl, lastPageRead: event.lastPageRead, pageCount: event.pageCount, readAt: event.readAt, isRead: event.isRead ?? false, isHidden: event.isHidden, authoritative: mockMode || server.isError || heads.data?.some((head) => head.chapter.chapterId === event.chapterId && head.chapter.mangaId === event.mangaId && head.chapter.mangaTitle === event.mangaTitle && head.chapter.chapterName === event.chapterName && head.sequence > head.acknowledgedSequence) }));
    const ids = new Set(library.keys());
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
  const title = item.title.replace(/^\[Demo\]\s*/, "");
  const details = `/manga/${item.mangaId}`;
  const total = item.pageCount && item.pageCount >= page ? item.pageCount : undefined;
  return <section className="yomi-continue" aria-label="Continue reading">
    <div className="yomi-continue-card" data-compact={compact || undefined} data-demo={mockMode || undefined}>
      <Link key={JSON.stringify([item.mangaId, cover])} className="yomi-continue-cover" to={details} aria-label={`View ${title}`}>
        {/* Paint only the image LibraryCover has already resolved, including private and cached covers. */}
        <canvas ref={art} width={640} height={960} className="yomi-backdrop" aria-hidden="true" />
        <LibraryCover bookId={item.mangaId} src={cover} alt="" onLoad={({ currentTarget: image }) => {
          const context = art.current?.getContext("2d");
          context?.clearRect(0, 0, 640, 960);
          if (!image.getAttribute("src")?.startsWith("identity/missing-cover")) {
            context?.drawImage(image, 0, 0, 640, 960);
          }
        }} />
      </Link>
      <div className="yomi-continue-copy">
        <h2><Bookmark aria-hidden="true" />{needsConnection ? "Last read" : "Continue reading"}</h2>
        <Link to={details} title={title}>{title}</Link>
        <p><span title={item.chapterName}>{item.chapterName}</span><span>Page {page}{total && ` of ${total}`}</span></p>
        {total && <div className="yomi-progress-line" aria-hidden="true"><span style={{ width: `${unfinishedBarWidth(page, total)}%` }} /></div>}
        {needsConnection && <p className="yomi-continue-availability">This chapter isn’t saved on this device. Reconnect to continue here.</p>}
      </div>
      <div className="yomi-continue-actions">
        <Link className="yomi-button yomi-button-primary" to={needsConnection ? "/downloads" : `/reader/${item.chapterId}`}>
          {needsConnection ? "Read saved chapters" : page > 1 ? "Resume" : "Read"}<ArrowRight aria-hidden="true" />
        </Link>
        <Link to="/history">View history</Link>
      </div>
      <button type="button" aria-label={(compact ? "Expand" : "Collapse") + " Continue reading"} aria-expanded={!compact} onClick={toggle}><ChevronDown aria-hidden="true" /></button>
    </div>
  </section>;
}
