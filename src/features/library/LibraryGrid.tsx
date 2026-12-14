import { unfinishedBarWidth } from "../manga/chapterProgressLabel";
import { resolveBackendUrl } from "../../api/suwayomi/pageUrls";
import { useState, useEffect, useRef } from "react";
import { BookLink } from "../../app/BookNavigation";
import { Check, Play } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { LibraryEmptyState } from "./LibraryEmptyState";
import { LibraryCover } from "../../components/library/LibraryCover";
import { rangeKey } from "../../hooks/useRangeSelection";
import type { LibraryCardReading } from "./libraryCardReading";

function findScrollParent(element: HTMLElement): HTMLElement | Window {
  let current = element.parentElement;
  while (current) {
    const style = window.getComputedStyle(current);
    if (/(auto|scroll)/.test(`${style.overflowY}${style.overflow}`)) return current;
    current = current.parentElement;
  }
  return window;
}

export interface LibraryManga {
  id: string | number;
  title: string;
  thumbnailUrl: string | null | undefined;
  unreadCount: number;
  hasStartedReading: boolean;
  totalChapters?: number;
  lastReadAt?: number;
  latestUpdateAt?: number;
  fetchedAt?: number;
  addedAt?: number;
}

/** The visible tracks and virtual rows must use the same container measurement. */
export function libraryGridLayout(width: number, density: "compact" | "normal" | "spacious") {
  const gap = width < 520 ? 12 : density === "compact" ? 16 : 24;
  const minimum = density === "compact" ? 116 : density === "spacious" ? 212 : width < 520 ? 101 : 154;
  const columns = Math.max(1, Math.floor((width + gap) / (minimum + gap)));
  const coverWidth = Math.max(1, (width - (columns - 1) * gap) / columns);
  return { columns, gap, rowHeight: coverWidth * 1.5 + 52 + gap };
}

interface LibraryGridProps {
  mangas: LibraryManga[];
  reading?: ReadonlyMap<number, LibraryCardReading>;
  offlineChapterIds?: ReadonlySet<number>;
  serverBaseUrl: string;
  isSelectMode?: boolean;
  selectedMangaIds?: Set<string | number>;
  onToggleSelectManga?: (id: string | number, extend?: boolean) => void;
  filtered?: boolean;
  onClearFilters?: () => void;
}

export function LibraryGrid({ mangas, reading, offlineChapterIds, serverBaseUrl, isSelectMode = false, selectedMangaIds = new Set(), onToggleSelectManga, filtered, onClearFilters }: LibraryGridProps) {
  const { coverDensity, experience: { hideUnreadBadge } } = useSettingsStore();
  const navigate = useNavigate();
  const containerRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [containerHeight, setContainerHeight] = useState(900);
  const [containerWidth, setContainerWidth] = useState(800);
  const [keyboardAccess, setKeyboardAccess] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => entry && setContainerWidth(entry.contentRect.width));
    observer.observe(el);
    const parent = findScrollParent(el);
    const measureScroll = () => {
      const viewportTop = parent instanceof Window ? 0 : parent.getBoundingClientRect().top;
      setScrollTop(Math.max(0, viewportTop - el.getBoundingClientRect().top));
      setContainerHeight(parent instanceof Window ? window.innerHeight : parent.clientHeight);
    };
    parent.addEventListener("scroll", measureScroll, { passive: true });
    window.addEventListener("resize", measureScroll);
    measureScroll();
    return () => { observer.disconnect(); parent.removeEventListener("scroll", measureScroll); window.removeEventListener("resize", measureScroll); };
  }, [mangas.length > 0]);

  const { columns, rowHeight, gap } = libraryGridLayout(containerWidth, coverDensity);
  const totalRows = Math.ceil(mangas.length / columns);
  const startRow = keyboardAccess ? 0 : Math.min(Math.max(0, totalRows - 1), Math.max(0, Math.floor(scrollTop / rowHeight) - 2));
  const endRow = keyboardAccess ? totalRows : Math.min(totalRows, Math.ceil((scrollTop + containerHeight) / rowHeight) + 2);
  const visibleMangas = mangas.slice(startRow * columns, endRow * columns);

  if (!mangas.length) return <LibraryEmptyState filtered={filtered} onClearFilters={onClearFilters} />;

  return (
    <div ref={containerRef} className="yomi-bookshelf" aria-label="Library books" onFocusCapture={(event) => { if (event.target.matches(":focus-visible")) setKeyboardAccess(true); }}>
      <div style={{ height: startRow * rowHeight }} aria-hidden="true" />
      <div className="yomi-book-grid" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap }}>
        {visibleMangas.map((manga) => {
          const imageUrl = manga.thumbnailUrl ? resolveBackendUrl(serverBaseUrl, manga.thumbnailUrl) : "identity/missing-cover.webp";
          const selected = selectedMangaIds.has(manga.id);
          const activity = isSelectMode ? undefined : reading?.get(Number(manga.id));
          const position = activity?.position;
          const resume = activity && (!offlineChapterIds || offlineChapterIds.has(activity.chapterId));
          const title = manga.title.replace(/^\[Demo\]\s*/, "");
          const resumeLabel = activity?.isRead ? `Reopen last chapter of ${title}` : `Resume ${title}`;
          const body = <>
            <div className={`yomi-book-cover ${selected ? "is-selected" : ""}`}>
              <LibraryCover bookId={Number(manga.id)} src={imageUrl} alt="" loading="lazy" decoding="async" />
              {position && <div className="yomi-card-chapter-progress" role="progressbar" aria-label={`Current chapter progress for ${title}`}
                aria-valuemin={0} aria-valuemax={position.total} aria-valuenow={position.page} aria-valuetext={`Page ${position.page} of ${position.total}`}>
                <span style={{ width: `${unfinishedBarWidth(position.page, position.total)}%` }} />
              </div>}
              {isSelectMode ? <span className={`yomi-book-selection ${selected ? "is-selected" : ""}`}><Check aria-hidden="true" /></span> : !hideUnreadBadge && manga.unreadCount > 0 && <span className="yomi-unread-badge" id={"unread-" + manga.id} aria-label={`${manga.unreadCount} unread chapters`}>{manga.unreadCount}</span>}
            </div>
            <div className="yomi-book-caption">
              <h2 data-tooltip={manga.title}>{title}</h2>
              <small>{position ? `Page ${position.page} of ${position.total}` : activity?.isRead ? "Chapter read" : manga.unreadCount ? `${manga.unreadCount} unread` : ""}</small>
            </div>
          </>;
          return isSelectMode ? <button key={manga.id} type="button" aria-label={manga.title} aria-pressed={selected} onClick={(event) => onToggleSelectManga?.(manga.id, event.shiftKey)} onKeyDown={(event) => { if (rangeKey(event)) onToggleSelectManga?.(manga.id, true); }} className="yomi-book">{body}</button> : (
            <div key={manga.id} className="yomi-library-card">
              <BookLink aria-label={manga.title} aria-describedby={!hideUnreadBadge && manga.unreadCount ? "unread-" + manga.id : undefined} bookId={manga.id} onContextMenu={(event) => { event.preventDefault(); onToggleSelectManga?.(manga.id); }} className="yomi-book">{body}</BookLink>
              {resume && <div className="yomi-card-cover-actions">
                <button type="button" className="yomi-card-resume" aria-label={resumeLabel} data-tooltip="" onClick={(event) => {
                  event.stopPropagation();
                  navigate(`/reader/${activity.chapterId}`);
                }}>
                  <Play fill="currentColor" strokeWidth={0} aria-hidden="true" />
                </button>
              </div>}
            </div>
          );
        })}
      </div>
      <div style={{ height: Math.max(0, (totalRows - endRow) * rowHeight) }} aria-hidden="true" />
    </div>
  );
}
