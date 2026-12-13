import { SettingsLink } from "../../components/SettingsLink";
import { lazy, Suspense, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowRight, Bookmark, Plus, Search, X } from "lucide-react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import type { GetLibraryQuery } from "../../api/graphql/generated/graphql";
import { createGraphqlClient } from "../../api/graphql/client";
import { fetchReadingChapters } from "../../api/library/fetchReadingChapters";
import { resolveBackendUrl } from "../../api/suwayomi/pageUrls";
import { getProgressHeads } from "../../api/suwayomi/progressStorage";
import { BookLink } from "../../app/BookNavigation";
import { ReadingSpirit } from "../../components/Brand";
import { LibraryCover } from "../../components/library/LibraryCover";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { useCoverAccent } from "../../hooks/useCoverAccent";
import { useTranslation } from "../../hooks/useTranslation";
import { useDownloadStore } from "../../stores/useDownloadStore";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { mangaReaderSettingsKey } from "../../stores/mangaReaderSettings";
import { normalizeChapterPolicy, readingPolicy, selectChapters } from "../manga/chapterPolicy";
import type { LibraryCardReading } from "./libraryCardReading";
import "./firstShelf.css";

const LocalImport = lazy(() => import("../../components/library/LocalImportSection"));
type Book = GetLibraryQuery["mangas"]["nodes"][number];

function Illustration({ discover = false }: { discover?: boolean }) {
  return <svg className="shelf-symbol" viewBox="0 0 64 66" stroke="currentColor" fill="none" strokeLinejoin="round" strokeLinecap="round" strokeWidth="1.65" aria-hidden="true">
    {discover ? <>
      <circle cx="32" cy="33" r="24" fill="currentColor" fillOpacity=".085"/>
      <circle cx="32" cy="33" r="20.5" strokeWidth="1"/>
      <path d="M32 5v11m0 34v11M4 33h11m34 0h11M17 18l4 4m22 22 4 4M17 48l4-4m22-22 4-4"/>
      <g className="needle">
      <path d="m44 20-7 18-17 8 7-18Z" fill="var(--ink-900)"/>
      <path d="m44 20-7 18-10-10Z" fill="currentColor"/>
      <circle cx="32" cy="33" r="2.4" fill="var(--ink-900)"/>
      </g>
      <path d="M54 5q0 5 5 5-5 0-5 5 0-5-5-5 5 0 5-5M9 48q0 5 5 5-5 0-5 5 0-5-5-5 5 0 5-5" fill="currentColor" strokeWidth=".6"/>
    </> : <>
      <path d="M6 48V18q0-3 3-3h13l6 6h24q3 0 3 3v25Z" fill="currentColor" fillOpacity=".12"/>
      <g transform="rotate(-10 30 26)">
      <path fill="var(--ink-900)" d="M13 9h24v33H13z"/>
      <path d="M18 10v30m5-25h9m-9 4h6"/>
      </g>
      <g transform="rotate(9 36 24)">
      <rect x="27" y="8" width="24" height="30" rx="2" fill="var(--ink-900)"/>
      <path d="M31 9v27m6-28v12l4-3 4 3V8" fill="currentColor" fillOpacity=".35"/>
      </g>
      <path d="M6 30q0-3 3-3h16l5 4h26q3 0 3 3l-3 20q-1 3-4 3H13q-3 0-4-3Z" fill="var(--ink-900)"/>
      <path d="M6 30q0-3 3-3h16l5 4h26q3 0 3 3l-3 20q-1 3-4 3H13q-3 0-4-3Z" fill="currentColor" fillOpacity=".1"/>
      <path d="M33 37v14m-7-7h14" strokeWidth="2.3"/>
      <path d="M54 6q0 5 5 5-5 0-5 5 0-5-5-5 5 0 5-5" fill="currentColor" strokeWidth=".8"/>
    </>}
  </svg>;
}

function ImportDialog({ close }: { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog className="shelf-import" ref={ref} aria-label="Local comics" onCancel={close}>
    <button type="button" className="yomi-icon-button" aria-label="Close" onClick={close}><X aria-hidden="true" /></button>
    <Suspense fallback={<p role="status">Checking the Local source…</p>}><LocalImport /></Suspense>
    <footer>
      <p>After copying, open the title in Local source and add it to your library.</p>
      <Link className="yomi-button yomi-button-primary" to="/browse/0">Open Local source <ArrowRight aria-hidden="true" /></Link>
    </footer>
  </dialog>;
}

function FeaturedBook({ book, reading }: { book: Book; reading?: LibraryCardReading }) {
  const { t } = useTranslation();
  const backend = useProgressBackend();
  const { serverBaseUrl, chapterPolicies, experience, coverDynamicTheme } = useSettingsStore();
  const cached = useDownloadStore(s => s.cachedChapterIds);
  const chapters = useQuery({
    queryKey: ["chapter", "first-shelf", backend?.key, backend?.libraryId, book.id, book.title],
    enabled: !!backend?.libraryId,
    retry: false,
    queryFn: async ({ signal }) => {
      const sdk = createGraphqlClient(serverBaseUrl.replace(/\/+$/, "") + "/api/graphql", { signal, libraryId: backend!.libraryId }, "live");
      return fetchReadingChapters(sdk, book.id, signal);
    },
  });
  const local = useQuery({
    queryKey: ["progress-local", backend?.key],
    queryFn: () => getProgressHeads(backend!), enabled: !!backend?.libraryId, retry: false,
  });
  const heads = new Map(local.data?.filter(h => h.chapter.mangaId === book.id &&
    h.chapter.mangaTitle === book.title && h.sequence > h.acknowledgedSequence).map(h => [h.chapter.chapterId, h]));
  const projected = chapters.data?.map(c => {
    const head = heads.get(c.id);
    const chapter = { ...c, uploadDate: String(c.uploadDate ?? "") };
    if (!head || head.chapter.chapterName !== c.name || head.chapter.chapterNumber !== c.chapterNumber) return chapter;
    return { ...chapter,
      isRead: head.dirtyFields?.includes("isRead") ? head.patch.isRead : c.isRead,
      lastPageRead: head.dirtyFields?.includes("lastPageRead") ? head.patch.lastPageRead : c.lastPageRead,
      isBookmarked: head.patch.isBookmarked ?? c.isBookmarked };
  });
  const policy = normalizeChapterPolicy(backend ? chapterPolicies[mangaReaderSettingsKey(backend, book.id)] : undefined);
  const eligible = selectChapters(chapters.isError || !local.isSuccess ? [] : projected ?? [], readingPolicy(policy), cached);
  const saved = !experience.incognito && reading && !reading.isRead
    ? eligible.find(c => c.id === reading.chapterId && !c.isRead) : undefined;
  const unread = eligible.find(c => !c.isRead);
  const next = saved ?? unread ?? eligible[0];
  const resume = !!saved;
  const src = book.thumbnailUrl ? resolveBackendUrl(serverBaseUrl, book.thumbnailUrl) : undefined;
  const dynamic = coverDynamicTheme && !experience.pureBlack;
  const { color, sampleCover, sampleCoverBlob } = useCoverAccent(dynamic && src ? JSON.stringify([backend?.key, backend?.libraryId, book.id, src]) : undefined);
  return <section className="shelf-feature" style={color && dynamic ? { "--shelf-color": color } as CSSProperties : undefined}>
    <BookLink bookId={book.id} aria-label={book.title}>
      <LibraryCover bookId={book.id} src={src} alt="" onCoverBlob={sampleCoverBlob} onLoad={event => sampleCover(event.currentTarget)} />
    </BookLink>
    <div>
      <span className="shelf-kicker"><Bookmark aria-hidden="true" />{resume ? t("continue_reading") : "First book on your shelf"}</span>
      <h2>{book.title}</h2>
      <p>{[book.author, book.genre?.slice(0, 2).join(" · "), book.chapters?.totalCount != null && book.chapters.totalCount + (book.chapters.totalCount === 1 ? " chapter" : " chapters")].filter(Boolean).join(" · ")}</p>
      {next && <p>{next.name}{resume && next.lastPageRead >= 0 && <> · {next.pageCount > next.lastPageRead
        ? t("page_position", { page: next.lastPageRead + 1, total: next.pageCount }) : t("page_number", { page: next.lastPageRead + 1 })}</>}</p>}
      <div className="shelf-actions">
        {next && !chapters.isError && <Link className="yomi-button yomi-button-primary" to={`/reader/${next.id}`}>
          {resume ? t("resume_reading") : !unread ? t("read_again") : next.lastPageRead > 0 || eligible.some(c => c.isRead) ? t("continue_chapter") : t("start_reading")} <ArrowRight aria-hidden="true" />
        </Link>}
        <BookLink bookId={book.id} className="yomi-button yomi-button-secondary">Book details</BookLink>
      </div>
    </div>
  </section>;
}

export default function FirstShelf({ book, reading, tools }: {
  book?: Book; reading?: LibraryCardReading; tools: () => void;
}) {
  const { t, language } = useTranslation();
  const { setMockMode, setThemeMode, serverDataPath, managedLibraryProfileId, activeProfileId, showReadingSpirit } = useSettingsStore();
  const managed = isTauri() && !!serverDataPath && managedLibraryProfileId === activeProfileId;
  const [importing, setImporting] = useState(false);
  const discover = <Link className="shelf-route" to="/browse/sources" aria-label={t("discover_books")}>
    <Illustration discover /><span><b>{t("discover_books")}</b><small>Search your reading sources</small></span><ArrowRight aria-hidden="true" />
  </Link>;
  const local = <button type="button" className="shelf-route" onClick={() => setImporting(true)}>
    <Illustration /><span><b>{managed ? "Import comics" : "Open local comics"}</b>
      <small>{managed ? "From files on your computer" : "From your server’s Local source"}</small></span><ArrowRight aria-hidden="true" />
  </button>;
  return <div className="yomi-library-page first-shelf">
    <header className="yomi-library-header">
      <h1>{t("library")}</h1>
      <div className="shelf-actions">
        <button type="button" className="yomi-icon-button" data-tooltip="" aria-label="Switch light and dark" onClick={() => setThemeMode(document.documentElement.classList.contains("light-theme") ? "dark" : "light")}>
          <svg className="shelf-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
          </svg>
          <svg className="shelf-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" aria-hidden="true">
            <path d="M20.7 14A9 9 0 0 1 10 3.3 9 9 0 1 0 20.7 14Z" />
          </svg>
        </button>
        <button type="button" className="yomi-icon-button" data-tooltip="" aria-label="Search and organize library" onClick={tools}><Search aria-hidden="true" /></button>
        <SettingsLink className="shelf-location" to="/settings/connection" data-tooltip="Connection settings">
          <i />{managed ? "On this PC" : "Server"}<ArrowRight className="shelf-up" aria-hidden="true" />
        </SettingsLink>
      </div>
    </header>
    {book ? <div className="shelf-single">
      <FeaturedBook book={book} reading={reading} />
      <footer><span>{t("library_collection_one", { count: 1 })}</span><Link to="/browse/sources"><Plus aria-hidden="true" />Add another book</Link></footer>
    </div> : <section className="shelf-welcome">
      {showReadingSpirit && <div className="shelf-painting" aria-hidden="true"><ReadingSpirit /></div>}
      <h2>{language === "en" ? <>Your first story <em>awaits.</em></> : t("library_empty")}</h2>
      <p>{language === "en" ? "Choose a book to start your collection." : t("library_empty_detail")}</p>
      <div className="shelf-routes">{managed ? local : discover}{managed ? discover : local}</div>
      <div className="shelf-demo">Just exploring? <button type="button" onClick={() => setMockMode(true)}>Try the demo library <ArrowRight className="shelf-up" aria-hidden="true" /></button></div>
    </section>}
    {importing && <ImportDialog close={() => setImporting(false)} />}
  </div>;
}
