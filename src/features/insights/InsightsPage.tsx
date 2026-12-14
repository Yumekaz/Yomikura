import {useDesktopAuthRevision} from "../../api/suwayomi/desktopAuth";
import {BookLink,useBookListView} from "../../app/BookNavigation";
import {useSettingsStore} from "../../stores/useSettingsStore";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "react-router-dom";
import { ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { createGraphqlClient } from "../../api/graphql/client";
import { collectLibraryPages } from "../../api/library/collectLibraryPages";
import { fetchAllLibrary } from "../../api/library/fetchAllLibrary";
import { getCachedChapters } from "../../api/suwayomi/offlineCache";
import { isMetadataSnapshot } from "../../api/suwayomi/libraryMetadata";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { useTranslation } from "../../hooks/useTranslation";
import { nextFilterChoice, type FilterChoice } from "../../stores/experiencePreferences";
import { availabilityCounts, deviceChapterCounts } from "../library/downloadAvailability";
import { calendarDays, calendarKeyboardDay, libraryStatistics, localCalendarDay, releaseEstimate, shiftCalendarMonth, type InsightBook, type StatisticsBook } from "./libraryInsights";
import { readReadingTime, readingTimeScope, READING_TIME_CHANGED, setReadingTimeEnabled, useReadingTimeEnabled } from "./readingTime";
type Backend = NonNullable<ReturnType<typeof useProgressBackend>>;

export default function InsightsPage({ embedded = false }: { embedded?: boolean }) {
  const backend = useProgressBackend();
  const { pathname } = useLocation();
  const profile=useSettingsStore(s=>s.activeProfileId);
  const auth=useDesktopAuthRevision();
  const calendar = pathname === "/upcoming" && !embedded;
  if (!backend) return <div className={embedded ? undefined : "yomi-workspace"}>
    {!embedded && <h1>{calendar ? "Upcoming" : "Reading statistics"}</h1>}
    <p>Connect your library to see its reading activity.</p>
  </div>;
  return <LibraryInsights key={JSON.stringify([backend.key,backend.libraryId,profile,auth,calendar])} account={JSON.stringify([profile,auth])} backend={backend} calendar={calendar} embedded={embedded} />;
}
function LibraryInsights({ backend, calendar, embedded, account }: { account:string; backend: Backend; calendar: boolean; embedded: boolean }) {
  const { t } = useTranslation();
  const sdk = useMemo(() => createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live"), [backend]);
  const library = useQuery({
    queryKey: ["library", backend.serverBaseUrl, backend.isDemo, backend.libraryId, calendar ? "calendar" : "statistics",account],
    queryFn: async ({ signal }) => {
      const budget = AbortSignal.any([signal, AbortSignal.timeout(20000)]);
      if (!calendar) return { kind: "statistics" as const, books: await fetchAllLibrary(sdk, { inLibrary: { equalTo: true } }, budget) };
      const books = await collectLibraryPages(async (after) => (await sdk.GetLibraryInsights({ after }, undefined, budget)).mangas);
      return { kind: "calendar" as const, books };
    },
    staleTime: 60000,
    retry: false,
  });
  return <div className={embedded ? "yomi-settings-insights" : "yomi-workspace"}>
    <header className={embedded ? "mb-3 flex justify-end" : "yomi-workspace-head"}>
      {!embedded && <div>
        <h1>{calendar ? "Upcoming" : "Your reading, in perspective."}</h1>
        <p>{calendar ? "A little something to look forward to." : "A quiet look at the stories in your library."}</p>
      </div>}
      <button type="button" className="yomi-icon-button shrink-0" disabled={library.isFetching} aria-label="Refresh library insights" onClick={() => void library.refetch()}><RefreshCw aria-hidden="true" className={library.isFetching ? "animate-spin" : ""} /></button>
    </header>
    {!embedded && <nav className="mb-6 flex gap-5 text-sm" aria-label="Reading insights"><Link className="yomi-text-link" aria-current={calendar ? "page" : undefined} to="/upcoming">Release calendar</Link><Link className="yomi-text-link" aria-current={!calendar ? "page" : undefined} to="/statistics">{t("statistics")}</Link></nav>}
    {!calendar && <ReadingTime scope={readingTimeScope(backend)} />}
    {library.isPending ? <p role="status">Opening your library…</p> : library.isError ? <div className="yomi-surface p-6" role="alert"><p>The complete library couldn’t be loaded. Your books and progress are safe.</p><button className="yomi-button yomi-button-secondary mt-4" onClick={() => void library.refetch()}>Retry library insights</button></div> : library.data.kind === "calendar" ? <ReleaseCalendar books={library.data.books} sdk={sdk} backendKey={backend.key} account={JSON.stringify([backend.libraryId,account])} /> : <ReadingStatistics books={library.data.books} backend={backend} />}
  </div>;
}
function ReadingStatistics({ books, backend }: { books: StatisticsBook[]; backend: Backend }) {
  const { language } = useTranslation();
  const stats = useMemo(() => libraryStatistics(books), [books]);
  const snapshot = isMetadataSnapshot(books);
  const device = useQuery({ queryKey: ["library-insights-device", backend.key, backend.libraryId], queryFn: () => getCachedChapters(backend.serverBaseUrl, backend.isDemo, backend.libraryId ?? "", true), retry: false });
  const local = useMemo(() => deviceChapterCounts(device.data ?? []), [device.data]);
  const availability = availabilityCounts(books, local);
  const copies = books.reduce((total, book) => total + (local.get(String(book.id)) ?? 0), 0);
  const numbers = [["Books in your library", stats.books], ["Books started", stats.started], ["Books in Reading", stats.reading], ["Books in Completed", stats.caughtUp], ["Completed & caught up", stats.completed], ["Chapters read", stats.read], ["Unread chapters", stats.unread], ["Available chapters", stats.chapters], ["Books on the server", snapshot ? "Unavailable" : availability["smart:on_server"]], ["Books on this device", device.isError ? "Unavailable" : device.isPending ? "…" : availability["smart:on_device"]], ["Saved on the server", snapshot ? "Unavailable" : stats.downloaded], ["Saved on this device", device.isError ? "Unavailable" : device.isPending ? "…" : copies], ["Books linked to a tracker", stats.unknownTracking ? stats.tracked + " · " + stats.unknownTracking + " unknown" : stats.tracked]];
  const genres = [...stats.genres].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10);
  return <><dl className="yomi-statistics-grid">{numbers.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{typeof value === "number" ? value.toLocaleString(language) : value}</dd></div>)}</dl><p className="mt-5 text-xs leading-6 text-slate-400">{snapshot ? "Showing the last saved library counts." : "Counts reflect the complete library."} The Reading and Completed counts match those collections in Library. Completed &amp; caught up counts finished series with every listed chapter read. Saved counts are chapters, including alternate translations. Device and server copies may overlap.</p>{genres.length > 0 && <section className="yomi-surface mt-8 p-6" aria-labelledby="genres-title"><h2 id="genres-title" className="font-display text-2xl text-slate-100">The worlds you return to</h2><div className="mt-5 space-y-4">{genres.map(([name, count]) => <div key={name}><div className="mb-2 flex justify-between gap-4 text-sm text-slate-300"><span>{name}</span><span>{count.toLocaleString(language)} {count === 1 ? "book" : "books"}</span></div><div className="h-1 rounded bg-white/10"><div className="h-full rounded bg-yomi-jade" style={{ width: `${count / Math.max(1, books.length) * 100}%` }} /></div></div>)}</div></section>}</>;
}

function ReadingTime({ scope }: { scope?: string }) {
  const enabled = useReadingTimeEnabled();
  const { language } = useTranslation();
  const [error, setError] = useState(false);
  const key = ["reading-time", scope];
  const query = useQuery({ queryKey: key, queryFn: () => readReadingTime(scope!), enabled: !!scope, retry: false });
  const client = useQueryClient();
  useEffect(() => {
    if (!scope) return;
    const refresh = () => { void client.invalidateQueries({ queryKey: ["reading-time", scope] }); };
    window.addEventListener(READING_TIME_CHANGED, refresh);
    return () => window.removeEventListener(READING_TIME_CHANGED, refresh);
  }, [client, scope]);
  if (!scope) return null;
  const seconds = Math.floor((query.data ?? 0) / 1000);
  const duration = new Intl.NumberFormat(language, { style: "unit", unit: "minute", unitDisplay: "long" });
  return <section className="yomi-surface mb-6 p-5" aria-labelledby="reading-time-title">
    <h2 className="font-display text-xl" id="reading-time-title">Active reading time</h2>
    <p data-reading-seconds={seconds} className="my-2 text-lg font-medium">{query.isError ? "Unavailable" : query.isPending ? "…" : seconds > 0 && seconds < 60 ? "Less than a minute" : duration.format(Math.floor(seconds / 60))}</p>
    <label className="flex items-center gap-3"><input type="checkbox" checked={enabled} onChange={(event) => {
      try { setReadingTimeEnabled(event.target.checked); setError(false); }
      catch { setError(true); }
    }} />Record reading time on this device</label>
    <p className="mt-2 text-sm text-slate-400">Saved in this profile. Timing pauses when the reader is hidden, unfocused, in Incognito, or inactive for five minutes.</p>
    {error && <p role="alert">The reading time preference couldn’t be saved on this device.</p>}
  </section>;
}
function ReleaseCalendar({ books, sdk, backendKey, account }: { account:string; books: InsightBook[]; sdk: ReturnType<typeof createGraphqlClient>; backendKey: string }) {
  const client = useQueryClient();
  const [today,setToday]=useState(()=>localCalendarDay(Date.now()));
  useEffect(()=>{
    const refresh=()=>setToday(localCalendarDay(Date.now()));
    const timer=setInterval(refresh,60000);
    window.addEventListener("focus",refresh);
    return ()=>{clearInterval(timer);window.removeEventListener("focus",refresh);};
  },[]);
  const profile=useSettingsStore(s=>s.activeProfileId);
  const [history,remember]=useBookListView({cursor:today,selected:null as number|null,week:false,limit:24,filters:{} as Record<number,FilterChoice>},
    JSON.stringify([profile,backendKey,account]));
  const [week,setWeek]=useState(history.week);
  const [cursor, setCursor] = useState(history.cursor);
  const [selected, setSelected] = useState<number | null>(history.selected), [limit, setLimit] = useState(history.limit), [filters, setFilters] = useState(history.filters);
  useLayoutEffect(()=>remember({week,cursor,selected,limit,filters}),[week,cursor,selected,limit,filters]);
  const weekStart=cursor-((new Date(cursor).getUTCDay()+6)%7)*86400000;
  const days=week ? Array.from({length:7},(_,index)=>weekStart+index*86400000) : calendarDays(new Date(cursor).getUTCFullYear(),new Date(cursor).getUTCMonth());
  const grid = useRef<HTMLDivElement>(null), filterSummary = useRef<HTMLElement>(null);
  const moveFocus = useRef(false);
  const date = new Date(cursor), year = date.getUTCFullYear(), month = date.getUTCMonth();
  const monthStart = Date.UTC(year, month, 1), nextMonth = Date.UTC(year, month + 1, 1);
  useLayoutEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    grid.current?.querySelector<HTMLButtonElement>(`[data-day="${cursor}"]`)?.focus();
  }, [cursor]);

  const goTo = (day: number, focus = false) => {
    if (day === cursor && focus) {grid.current?.querySelector<HTMLButtonElement>("[data-day=\""+day+"\"]")?.focus();return;}
    if (day < monthStart || day >= nextMonth || !focus || week && (day<weekStart || day>=weekStart+7*86400000)) setSelected(null);
    moveFocus.current = focus;
    setCursor(day);
  };
  const categories = [...new Map(books.flatMap((book) => book.categories.nodes).map((item) => [item.id, item])).values()];
  const activeFilters = categories.filter((item) => filters[item.id] === "include" || filters[item.id] === "exclude");
  const include = activeFilters.filter((item) => filters[item.id] === "include").map((item) => item.id), exclude = activeFilters.filter((item) => filters[item.id] === "exclude").map((item) => item.id);
  const candidates = books.filter((book) => ["ONGOING", "PUBLISHING_FINISHED"].includes(book.status) && (!include.length || book.categories.nodes.some((item) => include.includes(item.id))) && !book.categories.nodes.some((item) => exclude.includes(item.id))).sort((a, b) => a.title.localeCompare(b.title));
  const considered = candidates.slice(0, limit);
  const estimates = useQuery({ queryKey: ["release-estimates", backendKey, account, considered.map((book) => book.id)], queryFn: async ({ signal }) => {
    type Sample = Awaited<ReturnType<typeof sdk.GetReleaseSample>>["chapters"]["nodes"];
    const results: { book: InsightBook; chapters: Sample | null }[] = new Array(considered.length); let next = 0;
    await Promise.all(Array.from({ length: Math.min(3, considered.length) }, async () => { for (;;) {
      const index = next++; if (index >= considered.length) return; signal.throwIfAborted(); const book = considered[index];
      try {
        const data = await client.fetchQuery({ queryKey: ["release-sample", backendKey, account, book.id], queryFn: ({ signal: inner }) => sdk.GetReleaseSample({ id: book.id }, undefined, AbortSignal.any([signal, inner, AbortSignal.timeout(15000)])), staleTime: 3600000, retry: false });
        results[index] = { book, chapters: data.chapters.nodes };
      } catch { signal.throwIfAborted(); results[index] = { book, chapters: null }; }
    } })); return results;
  }, retry: false });
  const rows = (estimates.data ?? []).map(({ book, chapters }) => ({ book, estimate: chapters && releaseEstimate(chapters), error: !chapters }));
  const events = new Map<number, number>();
  for (const row of rows) if (row.estimate && !row.estimate.overdue) events.set(row.estimate.date, (events.get(row.estimate.date) ?? 0) + 1);
  const matching = rows.filter((row) => row.estimate && !row.estimate.overdue && (selected !== null ? row.estimate.date === selected : week ? row.estimate.date>=weekStart && row.estimate.date<weekStart+7*86400000 : row.estimate.date >= monthStart && row.estimate.date < nextMonth));
  return <>
    <p className="mb-5 max-w-2xl text-sm leading-6 text-slate-400">These are estimates from recent chapter dates, never promised releases. Irregular, sparse and overdue patterns stay outside the calendar.</p>
    {categories.length > 0 && <div className="mb-5 text-sm text-slate-300">
      <details><summary ref={filterSummary} className="cursor-pointer">Filter collections</summary>
        <div className="mt-3 flex flex-wrap gap-2">{categories.map((item) => <button type="button" className="yomi-button yomi-button-secondary" aria-label={`${item.name}: ${filters[item.id] ?? "any"}`} key={item.id} onClick={() => setFilters((current) => ({ ...current, [item.id]: nextFilterChoice(current[item.id] ?? "any") }))}>{item.name}{filters[item.id] === "include" ? " · Include" : filters[item.id] === "exclude" ? " · Exclude" : ""}</button>)}</div>
        <p className="mt-2 text-xs">Choose a collection to include, exclude, or clear it.</p>
      </details>
      {activeFilters.length > 0 && <div className="mt-3 flex flex-wrap items-center gap-3">
        <ul aria-label="Active collection filters" className="flex flex-wrap gap-2">{activeFilters.map((item) => <li key={item.id} className="rounded-md border border-white/10 px-2 py-1 text-xs"><strong>{filters[item.id] === "include" ? "Include" : "Exclude"}</strong> {item.name}</li>)}</ul>
        <button type="button" className="yomi-text-link text-xs" onClick={() => { setFilters({}); filterSummary.current?.focus(); }}>Clear collection filters</button>
      </div>}
    </div>}
    <section className="yomi-surface p-4 sm:p-6" aria-label="Release calendar">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-2xl text-slate-100" aria-live="polite">{date.toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" })}</h2>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="yomi-button yomi-button-secondary" aria-pressed={week}
            onClick={()=>{setWeek(!week);setSelected(null);}}>{week?"Month view":"Week view"}</button>
          <button type="button" className="yomi-icon-button" aria-label={week?"Previous week":"Previous month"} onClick={() => goTo(week?cursor-7*86400000:shiftCalendarMonth(cursor, -1))}><ChevronLeft /></button>
          <button type="button" className="yomi-button yomi-button-secondary" onClick={() => {goTo(today);setSelected(today);}}>Today</button>
          <button type="button" className="yomi-icon-button" aria-label={week?"Next week":"Next month"} onClick={() => goTo(week?cursor+7*86400000:shiftCalendarMonth(cursor, 1))}><ChevronRight /></button>
        </div>
      </div>
      <p id="calendar-keyboard" className="sr-only">Use arrow keys to move by day or week. Page Up and Page Down change months. Press Enter to select a date.</p>
      <div ref={grid} className="yomi-calendar-grid" role="group" aria-label="Calendar dates" aria-describedby="calendar-keyboard">
        {Array.from({ length: 7 }, (_, index) => <span key={`week-${index}`} className="yomi-calendar-weekday">{new Date(Date.UTC(2024, 0, index + 1)).toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" })}</span>)}
        {days.map((day, index) => day === null ? <span key={`blank-${index}`} /> : <button
          type="button" key={day} data-day={day} tabIndex={day === cursor ? 0 : -1}
          className={`yomi-calendar-day ${day === today ? "is-today" : ""}`} aria-current={day === today ? "date" : undefined}
          aria-pressed={selected === day} aria-label={`${new Date(day).toLocaleDateString(undefined, { dateStyle: "full", timeZone: "UTC" })}, ${events.get(day) ?? 0} estimated releases`}
          onFocus={() => setCursor(day)} onClick={() => { setCursor(day); setSelected(selected === day ? null : day); }}
          onKeyDown={(event) => {
            const destination = calendarKeyboardDay(day, event.key);
            if (destination === undefined) return;
            event.preventDefault();
            goTo(destination, true);
          }}
        ><span>{new Date(day).getUTCDate()}</span>{events.has(day) && <small>{events.get(day)}<span className="sr-only"> estimated releases</span></small>}</button>)}
      </div>
    </section>
    {selected!==null && <div className="mt-4 flex flex-wrap items-center gap-4 text-sm">
      <strong>{new Date(selected).toLocaleDateString(undefined,{dateStyle:"full",timeZone:"UTC"})}</strong>
      <button type="button" className="yomi-text-link" onClick={()=>{setSelected(null);goTo(selected,true);}}>Show whole {week?"week":"month"}</button>
    </div>}
    {estimates.isPending ? <p role="status" className="mt-5 text-sm text-slate-400">Checking recent release patterns…</p> : estimates.isError ? <p role="alert" className="mt-5 text-sm">Release patterns couldn’t be loaded. <button className="yomi-text-link" onClick={() => void estimates.refetch()}>Retry estimates</button></p> : <div className="mt-6"><p className="mb-4 text-xs text-slate-400">{considered.length} of {candidates.length} eligible books checked · {rows.filter((row) => row.estimate?.overdue).length} overdue patterns · {rows.filter((row) => !row.estimate && !row.error).length} without a stable pattern{rows.some((row) => row.error) && <> · Some books couldn’t be checked. <button className="yomi-text-link" onClick={() => void estimates.refetch()}>Retry</button></>}</p>
      {matching.length ? <div className="yomi-surface">{matching.sort((a, b) => a.estimate!.date - b.estimate!.date).map(({ book, estimate }) => <BookLink key={book.id} bookId={book.id} className="yomi-surface-row"><div className="yomi-row-copy"><span className="yomi-row-title">{book.title}</span><p>Estimated {new Date(estimate!.date).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" })} · Usually every {estimate!.interval} days</p><small>Based on {estimate!.samples} recent release days</small></div><ChevronRight className="h-4 w-4 text-slate-400" /></BookLink>)}</div> : <p className="py-6 text-sm text-slate-400">No reliable estimates {selected !== null ? "for this day" : week ? "in this week" : "in this month"}. Read at your own pace.</p>}
      {considered.length < candidates.length && <button className="yomi-button yomi-button-secondary mt-4" onClick={() => setLimit((value) => value + 24)}>Check more books</button>}
    </div>}
  </>;
}
