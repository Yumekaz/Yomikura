import { directoryKey, sourceVisible } from "./sourcePolicy";
import { useQuickDraft } from "../../app/quickDraft";
import { SettingsLink } from "../../components/SettingsLink";
import { ThemedSelect } from "../../components/ui/ThemedSelect";
import { FetchSourceMangaType } from "../../api/graphql/generated/graphql";
import { MangaCard, catalogMembership } from "./SearchResultActions";
import { LibraryCover } from "../../components/library/LibraryCover";
import { lazy, Suspense, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Loader2, Globe, Settings, Pin, PinOff, X, Compass, Puzzle, RadioTower, Search, ArrowRight } from "lucide-react";
import { useSettingsStore, type SavedSearch } from "../../stores/useSettingsStore";
import { createGraphqlClient } from "../../api/graphql/client";
import { fetchAllSources } from "../../api/library/fetchAllSources";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { useTranslation } from "../../hooks/useTranslation";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { useFeedback } from "../../components/ui/FeedbackProvider";
import { buildSourceBrowsePath } from "./sourceBrowseRoute";
import { groupReadingSources, type SourceSummary } from "./sourceGroups";
import { savedSearchLibraryKey, verifySavedSearchLibrary } from "./savedSourceSearch";

const SourceVisibility = lazy(() => import("./SourceVisibility"));

export default function SourcesPage() {
  const backend = useProgressBackend();
  const profile = useSettingsStore(s => s.activeProfileId);
  if (!backend) return <SettingsLink to="/settings/connection">Open connection settings</SettingsLink>;
  return <Sources key={JSON.stringify([backend.key, backend.libraryId, profile])} backend={backend} />;
}

function Sources({ backend }: { backend: ProgressBackend }) {
  const { t } = useTranslation();
  const { savedSearches, deleteSavedSearch, assignSavedSearch, experience, toggleSourcePin, updateExperience, activeProfileId, showNsfw } = useSettingsStore();
  const { notify } = useFeedback();
  const navigate = useNavigate();
  const [quickTitle, setQuickTitle] = useState("");
  useQuickDraft(setQuickTitle);
  const [scope, setScope] = useState("");
  const [filter, setFilter] = useState("");
  const [assigning, setAssigning] = useState(false);
  const libraryKey = savedSearchLibraryKey(backend);
  const sdk = useMemo(() => createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live"), [backend]);
  const sourcesQuery = useQuery({ queryKey: ["sources", backend.key, backend.libraryId], queryFn: ({ signal }) => fetchAllSources(sdk, signal) });
  const [organizing, setOrganizing] = useState(false);
  const key = directoryKey(backend, activeProfileId);
  const visibility = experience.sourceVisibility[key] ?? [];
  const installed = (sourcesQuery.data?.sources.nodes ?? []).filter((source) => source.extension?.isInstalled !== false && (!experience.applyContentFilterToInstalled || showNsfw || !source.isNsfw));
  const sources = installed.filter(source => sourceVisible(source, visibility));
  const sourceById = new Map(installed.map((source) => [String(source.id), source]));
  const currentSearches = libraryKey ? savedSearches.filter((search) => search.libraryKey === libraryKey) : [];
  const olderSearches = savedSearches.filter((search) => !search.libraryKey);
  const assign = async (id: string) => {
    setAssigning(true);
    try {
      assignSavedSearch(id, await verifySavedSearchLibrary(backend));
      notify("Search assigned to this library.", "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "The library could not be verified.", "error");
    } finally {
      setAssigning(false);
    }
  };
  const savedRows = (items: SavedSearch[], older = false) => <div className="yomi-catalog">
    {items.map((search) => {
      const source = sourceById.get(search.sourceId);
      const copy = <><Pin className="h-4 w-4 shrink-0 text-yomi-jade" aria-hidden="true" />
        <div className="yomi-catalog-copy"><strong>{search.name}</strong>
          <small>{source ? source.name : "Source unavailable"} · {search.query ? `“${search.query}”` : "Filtered search"}</small>
        </div></>;
      return <div key={search.id} className="yomi-catalog-item flex-wrap">
        {!older && source
          ? <Link to={buildSourceBrowsePath(search.sourceId, search.query, search.filters)} className="flex min-w-0 flex-1 items-center gap-3">{copy}</Link>
          : <div className="flex min-w-0 flex-1 items-center gap-3">{copy}</div>}
        {older && libraryKey && source && <button type="button" disabled={assigning} className="yomi-button yomi-button-secondary"
          aria-label={`Assign ${search.name} to this library`} onClick={() => void assign(search.id)}>Use in this library</button>}
        <button type="button" className="yomi-utility-button danger" aria-label={`Remove pinned search ${search.name}`} onClick={() => deleteSavedSearch(search.id)}><X aria-hidden="true" /></button>
      </div>;
    })}
  </div>;
  const pins = experience.sourcePins[key] ?? experience.sourcePins[backend.key] ?? [];
  const matches = sources.filter(source => (source.name + " " + source.lang).toLowerCase().includes(filter.trim().toLowerCase()));
  const groups = groupReadingSources(matches, pins, experience.recentSources[key] ?? experience.recentSources[backend.key] ?? []);
  const featured = filter ? undefined : groups.lastUsed[0] ?? (backend.isDemo ? sources[0] : groups.pinned[0]);
  const visibleIds = new Set(sources.map(source => String(source.id)));
  const pinnedIds = pins.filter(id => visibleIds.has(id));
  const unavailable = scope === "pins" ? !pinnedIds.length : !!scope && !visibleIds.has(scope);
  const search = (value: string) => {
    const query = value.trim();
    if (!query || unavailable) return;
    if (scope && scope !== "pins") {
      navigate(buildSourceBrowsePath(scope, query));
      return;
    }
    const params = new URLSearchParams({ q: query });
    if (scope) pinnedIds.forEach(id => params.append("source", id));
    navigate("/browse/search?" + params);
  };
  const sourceRows = (items: SourceSummary[]) => <div className="yomi-catalog yomi-source-catalog">{items.map((source) => {
    const id = String(source.id), pinned = pins.includes(id);
    const icon = source.iconUrl ? source.iconUrl.startsWith("http") ? source.iconUrl : `${backend.serverBaseUrl}${source.iconUrl.startsWith("/") ? "" : "/"}${source.iconUrl}` : undefined;
    return <div key={id} className="yomi-catalog-item">
      <Link to={`/browse/${id}`} className="flex min-w-0 flex-1 items-center gap-4" aria-label={`Browse ${source.name}`}>
        <div className="yomi-catalog-icon">{icon ? <LibraryCover cache={false} src={icon} alt="" className="h-full w-full object-cover" loading="lazy" onError={(event) => { event.currentTarget.style.display = "none"; }} /> : <Globe aria-hidden="true" />}</div>
        <div className="yomi-catalog-copy"><strong>{source.name}</strong><small>{source.lang === "localsourcelang" ? "Your local books" : source.lang === "all" ? "Multiple languages" : source.lang.toUpperCase()}{groups.lastUsed[0] === source && !experience.incognito && <span role="region" aria-label="Last used source"> · Last used<span className="sr-only"> {source.name}</span></span>}</small></div>
      </Link>
      {source.supportsLatest && <Link className="yomi-utility-button yomi-source-latest" to={`/browse/${id}?listing=latest`} aria-label={`Latest from ${source.name}`}>Latest</Link>}
      {source.isConfigurable && <Link to={`/browse/source/${id}/settings`} className="yomi-utility-button" aria-label={`Preferences for ${source.name}`}><Settings aria-hidden="true" /></Link>}
      <button type="button" className={`yomi-utility-button ${pinned ? "is-pinned" : ""}`} aria-pressed={pinned} aria-label={`${pinned ? "Unpin" : "Pin"} ${source.name}`} onClick={() => toggleSourcePin(key, id, pins)}>{pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}</button>
    </div>;
  })}</div>;
  if (sourcesQuery.isPending) return <div className="yomi-workspace flex min-h-[50vh] items-center justify-center" role="status" aria-label={t("loading_sources")}><Loader2 className="h-8 w-8 animate-spin text-yomi-jade" /></div>;
  if (sourcesQuery.isError) return <div className="yomi-workspace"><div className="yomi-route-empty"><Globe aria-hidden="true" /><h2>{t("sources_unavailable")}</h2><p>{t("discover_search_hint")}</p><button className="yomi-button yomi-button-primary" onClick={() => void sourcesQuery.refetch()}>{t("retry")}</button><SettingsLink className="yomi-button yomi-button-secondary" to="/settings/connection">{t("connection_settings")}</SettingsLink></div></div>;
  return <div className="yomi-workspace discover">
    <header className="yomi-workspace-head"><div><h1>{t("discover")}</h1></div><div className="flex flex-wrap items-center justify-end gap-2">
      {installed.length > 0 && <button className="yomi-button yomi-button-secondary" aria-haspopup="dialog"
        onClick={() => setOrganizing(true)}>Source visibility{visibility.length ? " · " + sources.length + "/" + installed.length : ""}</button>}
      <Link to="/browse/extensions" className="yomi-button yomi-button-secondary"><Puzzle aria-hidden="true" />Add sources</Link>
      <Link to="/browse/extension-repos" className="yomi-icon-button" aria-label={t("manage_stores")}><RadioTower aria-hidden="true" /></Link>
      <SettingsLink to="/settings/browse" className="yomi-icon-button" aria-label={t("browsing_preferences")}><Settings aria-hidden="true" /></SettingsLink>
    </div></header>
    {organizing && <Suspense fallback={<p role="status">Loading source preferences…</p>}>
      <SourceVisibility sources={installed} value={visibility} close={() => setOrganizing(false)} save={next => {
        updateExperience(current => ({ sourceVisibility: { ...current.sourceVisibility, [key]: next } }));
        setOrganizing(false);
      }} />
    </Suspense>}
    {!!sources.length && <form className="bookstreet" onSubmit={event => {
      event.preventDefault();
      search(String(new FormData(event.currentTarget).get("title")));
    }}>
      <h2>Find your next <em>story.</em></h2>
      <div><Search aria-hidden="true" /><input value={quickTitle} onChange={e => setQuickTitle(e.target.value)} autoFocus={!!quickTitle} type="search" name="title" required aria-label="Search titles" placeholder="Search by title…" />
        <button className="yomi-button yomi-button-primary" aria-label="Search" disabled={unavailable}><ArrowRight /></button>
      </div>
      <div className="discover-scope">
        <Globe aria-hidden="true" />
        <ThemedSelect aria-label="Search in" value={scope} onValueChange={setScope}>
          <option value="">{visibility.length ? "All visible sources" : "All sources"}</option>
          <option value="pins" disabled={!pinnedIds.length}>Pinned sources</option>
          {unavailable && scope !== "pins" && <option value={scope} disabled>Unavailable</option>}
          {sources.map(source => <option key={String(source.id)} value={String(source.id)}>{source.name} · {source.lang === "localsourcelang" ? "Local" : source.lang.toUpperCase()}</option>)}
        </ThemedSelect>
      </div>
      {unavailable && <p role="status">Choose another source to search.</p>}
    </form>}
    {sources.some(source => source.lang === "localsourcelang") && <div className="yomi-discover-guide"><BookOpen aria-hidden="true" /><div><h2>{t("discover_local_title")}</h2><p>{t("discover_local_hint")}</p></div><SettingsLink className="yomi-button yomi-button-secondary" to="/settings/advanced">{t("import_options")}</SettingsLink></div>}
    {sources.length > 1 && <div className="discover-filter">
      <input className="yomi-field" type="search" placeholder="Filter sources by name or code" aria-label="Filter sources" value={filter} onChange={event => setFilter(event.target.value)} />
      {!matches.length && <p role="status">No matching sources.</p>}
    </div>}
    {groups.pinned.length > 0 && <section aria-label={t("pinned_sources")}><h2 className="yomi-section-label mb-4">{t("pinned_sources")}</h2>{sourceRows(groups.pinned)}</section>}
    {featured && !experience.incognito && !featured.isNsfw && featured.lang !== "localsourcelang" &&
      <Popular backend={backend} source={featured} />}
    {currentSearches.length > 0 && <section aria-label={t("pinned_searches")}>
      <h2 className="yomi-section-label mb-4">{t("pinned_searches")}</h2>{savedRows(currentSearches)}
    </section>}
    {olderSearches.length > 0 && <details className="yomi-surface p-4">
      <summary className="cursor-pointer font-semibold">Review older pinned searches</summary>
      <p className="mb-4 mt-2 text-sm text-slate-400">These searches were saved before Yomikura recorded their library. You can assign each one to a library with its source installed.</p>
      {savedRows(olderSearches, true)}
    </details>}
    {groups.languages.map(({ language, items }) => <section key={language} aria-label={`${language} sources`}><h2 className="yomi-section-label mb-4">{language === "localsourcelang" ? "Local" : language === "all" ? "Multiple languages" : language.toUpperCase()}</h2>{sourceRows(items)}</section>)}
    {!sources.length && installed.length > 0 && <div className="yomi-route-empty">
      <h2>All sources are hidden</h2><button className="yomi-button yomi-button-secondary" onClick={() => setOrganizing(true)}>Review visibility</button>
    </div>}
    {installed.length === 0 && <div className="yomi-route-empty"><Compass aria-hidden="true" /><h2>{t("no_sources")}</h2><p>{t(experience.applyContentFilterToInstalled ? "discover_preferences_hint" : "add_reading_source")}</p><Link className="yomi-button yomi-button-primary" to="/browse/extensions">{t("open_extensions")}</Link></div>}
  </div>;
}

function Popular({ backend, source }: { backend: ProgressBackend; source: SourceSummary }) {
  const client = useQueryClient();
  const { connectionStatus, experience } = useSettingsStore();
  const id = String(source.id);
  const type = FetchSourceMangaType.Popular;
  const key = ["source-browse", JSON.stringify([backend.key, backend.libraryId, id, "", null, type]), 1];
  const catalog = useQuery({
    queryKey: key, enabled: backend.isDemo, retry: false,
    queryFn: ({ signal }) => createGraphqlClient(backend.serverBaseUrl + "/api/graphql", { signal, libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live")
      .FetchSourceManga({ input: { source: id, type, page: 1 } }),
  });
  const books = catalog.data?.fetchSourceManga?.mangas.filter(book => !experience.hideLibraryEntries || !book.inLibrary).slice(0, 6);
  const saved = catalogMembership(client, key);
  return <section>
    <div className="popular-head"><h2>Popular on {source.name}</h2><Link className="yomi-text-link" to={`/browse/${id}`}>View all</Link></div>
    {books?.length ? <div className="popular-books">{books.map(manga => <MangaCard key={manga.id} manga={manga} serverBaseUrl={backend.serverBaseUrl} onSaved={saved} />)}</div>
      : catalog.data ? <p>No visible books on this page.</p>
      : <button className="yomi-text-link" disabled={catalog.isFetching || !backend.isDemo && connectionStatus !== "connected"} onClick={() => void catalog.refetch()}>
        {catalog.isFetching ? "Loading…" : catalog.isError ? "Retry preview" : "Load preview"}
      </button>}
  </section>;
}
