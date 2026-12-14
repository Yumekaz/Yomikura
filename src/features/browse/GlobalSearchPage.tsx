import { directoryKey, sourceVisible } from "./sourcePolicy";
import { useQuickDraft } from "../../app/quickDraft";
import { SettingsLink } from "../../components/SettingsLink";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, Globe, Loader2, Search } from "lucide-react";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { createGraphqlClient } from "../../api/graphql/client";
import { FetchSourceMangaType } from "../../api/graphql/generated/graphql";
import { classifySourceProblem, getErrorMessage } from "../../api/suwayomi/errors";
import { useTranslation } from "../../hooks/useTranslation";
import { buildSourceBrowsePath } from "./sourceBrowseRoute";
import { fetchAllSources } from "../../api/library/fetchAllSources";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { useBookListView } from "../../app/BookNavigation";
import { useSharedSearchDraft } from "../../app/sharedSearchDraft";
import { MangaCard, SearchSourcePreferences, updateSearchMembership } from "./SearchResultActions";

const SOURCE_SEARCH_TIMEOUT_MS = 20_000;
const SEARCH_CACHE_MS = 5 * 60 * 1000;

type MangaSearchResult = {
  id: string | number;
  title: string;
  thumbnailUrl?: string | null;
  inLibrary?: boolean | null;
};

type SearchSource = {
  id: string;
  name: string;
  lang: string;
  iconUrl?: string | null;
  supportsLatest: boolean;
  isConfigurable?: boolean;
  isNsfw?: boolean;
};

type SourceSearchOutcome = {
  source: SearchSource;
  mangas: MangaSearchResult[];
  error?: string;
};


async function searchSourcesWithLimit({
  query,
  concurrency,
  sdk,
  sources,
  signal,
  onResult,
}: {
  query: string;
  concurrency: number;
  sdk: ReturnType<typeof createGraphqlClient>;
  sources: SearchSource[];
  signal: AbortSignal;
  onResult: (outcome: SourceSearchOutcome) => void;
}): Promise<void> {
  let nextIndex = 0;

  async function worker() {
    while (!signal.aborted && nextIndex < sources.length) {
      const source = sources[nextIndex];
      nextIndex += 1;
      const timeout = AbortSignal.timeout(SOURCE_SEARCH_TIMEOUT_MS);
      const requestSignal = AbortSignal.any([signal, timeout]);
      try {
        const result = await sdk.FetchSourceManga({
          input: {
            source: String(source.id),
            page: 1,
            type: FetchSourceMangaType.Search,
            query,
          },
        }, undefined, requestSignal);
        if (!signal.aborted) onResult({ source, mangas: result.fetchSourceManga?.mangas ?? [] });
      } catch (error) {
        if (!signal.aborted) onResult({
          source, mangas: [], error: timeout.aborted ? "Source search timed out." : getErrorMessage(error),
        });
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, sources.length) }, () => worker())
  );
}

function GlobalSourceSearchResults({
  outcome,
  query,
  serverBaseUrl,
  onSaved,
}: {
  outcome: SourceSearchOutcome;
  query: string;
  serverBaseUrl: string;
  onSaved: (added: number, removed?: number) => void;
}) {
  if (outcome.mangas.length === 0) return null;

  const { source } = outcome;

  return (
    <div className="space-y-3 py-4 border-b border-white/5 last:border-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-sm font-bold text-slate-200">{source.name}</span>
          <span className="text-xs text-yomi-mint font-bold uppercase px-1.5 py-0.5 rounded bg-white/5">
            {source.lang === "localsourcelang" ? "Local" : source.lang.toUpperCase()}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
        {source.isConfigurable && <SearchSourcePreferences source={source} />}
        <Link
          to={buildSourceBrowsePath(source.id, query)}
          className="text-xs text-yomi-jade hover:underline font-semibold"
        >
          Show all
        </Link>
        </div>
      </div>
      <div className="catalog-strip">
        {outcome.mangas.map((manga) => (
          <MangaCard key={manga.id} manga={manga} serverBaseUrl={serverBaseUrl} onSaved={onSaved} />
        ))}
      </div>
    </div>
  );
}

export default function GlobalSearchPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { serverBaseUrl, activeProfileId, experience, showNsfw, mockMode, connectionStatus } = useSettingsStore();
  const canSearch = mockMode || connectionStatus === "connected";
  const backend = useProgressBackend();
  const queryClient = useQueryClient();
  const owner = JSON.stringify([activeProfileId, backend?.key]);
  const [{ selectedSourceIds, selectedLanguage, hideNsfw, searchOwner, marker }, setView] = useBookListView({
    selectedSourceIds: searchParams.getAll("source"), selectedLanguage: "all", hideNsfw: true, searchOwner: owner, marker: backend?.libraryId,
  });
  // Never automatically resubmit the last profile's URL or scope on another server.
  const sameLibrary = searchOwner === owner && (!marker || marker === backend?.libraryId);
  const activeQuery = sameLibrary ? searchParams.get("q")?.trim() ?? "" : "";

  const [searchInput, setSearchInput] = useState(activeQuery);
  const [incomingTitle, setIncomingTitle] = useState<"ready" | "empty">();
  const input = useRef<HTMLInputElement>(null);
  const draft = useSharedSearchDraft();

  const sdk = useMemo(() => backend && createGraphqlClient(
    `${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live",
  ), [backend]);
  const sourceList = useQuery({
    queryKey: ["sources", backend?.key, backend?.libraryId],
    queryFn: ({ signal }) => {
      if (!sdk) throw new Error("Connect to a library before searching sources.");
      return fetchAllSources(sdk, signal);
    },
    enabled: !!sdk && canSearch,
  });
  const visibility = backend && experience.sourceVisibility[directoryKey(backend, activeProfileId)];
  const sources = useMemo(() => sourceList.data?.sources.nodes.filter((source) => sourceVisible(source, visibility ?? []) && source.extension?.isInstalled !== false && (!experience.applyContentFilterToInstalled || showNsfw || !source.isNsfw)).map((source) => ({ ...source, id: String(source.id) })), [sourceList.data, experience.applyContentFilterToInstalled, showNsfw, visibility]);

  useEffect(() => {
    if (sameLibrary) {
      // The first successful connection supplies a marker after the route mounts.
      if (!marker && backend?.libraryId) setView({ marker: backend.libraryId });
      return;
    }
    setSearchInput("");
    setView({ selectedSourceIds: [], selectedLanguage: "all", hideNsfw: true, searchOwner: owner, marker: backend?.libraryId });
    setSearchParams({}, { replace: true });
  }, [owner, sameLibrary, marker, backend?.libraryId, setView, setSearchParams]);
  const [showSourceDropdown, setShowSourceDropdown] = useState(false);
  const [sourceSearchInput, setSourceSearchInput] = useState("");

  const scopedSources = useMemo(() => {
    const selected = new Set(selectedSourceIds);
    return (sources ?? []).filter((source) =>
      (!hideNsfw || !source.isNsfw) && (!selected.size || selected.has(source.id))
      && (selectedLanguage === "all" || source.lang === selectedLanguage),
    );
  }, [sources, selectedSourceIds, selectedLanguage, hideNsfw]);

  const searchKey = JSON.stringify([owner, backend?.libraryId, activeQuery, scopedSources.map((source) => source.id)]);
  const [retry, setRetry] = useState(0);
  const [search, setSearch] = useState<{ key: string; outcomes: SourceSearchOutcome[] }>();
  useEffect(() => {
    if (!sdk || !canSearch || !activeQuery || !scopedSources.length) return;
    const cacheKey = ["global-search-batch", searchKey];
    const cached = queryClient.getQueryState<SourceSearchOutcome[]>(cacheKey);
    if (cached?.data && !cached.data.some(item => item.error) && !cached.isInvalidated && Date.now() - cached.dataUpdatedAt < SEARCH_CACHE_MS) {
      setSearch({ key: searchKey, outcomes: cached.data });
      return;
    }
    const controller = new AbortController();
    setSearch({ key: searchKey, outcomes: [] });
    void searchSourcesWithLimit({
      query: activeQuery, concurrency: experience.searchConcurrency, sdk, sources: scopedSources, signal: controller.signal,
      onResult: (outcome) => {
        setSearch((current) => current?.key === searchKey ? { key: searchKey, outcomes: [...current.outcomes, outcome] } : current);
      },
    });
    return () => controller.abort();
  }, [activeQuery, canSearch, queryClient, scopedSources, sdk, searchKey, retry, experience.searchConcurrency]);

  useEffect(() => {
    if (search?.key === searchKey && search.outcomes.length && search.outcomes.length === scopedSources.length) {
      const cacheKey = ["global-search-batch", searchKey];
      if (queryClient.getQueryData(cacheKey) !== search.outcomes) queryClient.setQueryData(cacheKey, search.outcomes);
    }
  }, [queryClient, scopedSources.length, search, searchKey]);

  const savedFromResults = (added: number, removed?: number) => {
    void queryClient.invalidateQueries({ queryKey: ["global-search-batch"] });
    void queryClient.invalidateQueries({ queryKey: ["source-browse"] });
    setSearch((current) => current?.key === searchKey ? {
      key: searchKey, outcomes: current.outcomes.map((outcome) => ({ ...outcome, mangas: updateSearchMembership(outcome.mangas, added, removed) })),
    } : current);
  };

  const outcomes = search?.key === searchKey ? search.outcomes : [];
  const searchingSources = outcomes.length < scopedSources.length;

  const processedOutcomes = useMemo(() => {
    // Relevance scoring function
    const getRelevanceScore = (title: string, query: string): number => {
      const t = title.toLowerCase();
      const q = query.toLowerCase();
      if (t === q) return 100;
      if (t.startsWith(q)) return 80;
      if (t.includes(` ${q}`)) return 60;
      if (t.includes(q)) return 40;
      return 0;
    };

    // Process each outcome: sort mangas inside by relevance
    const processed = outcomes.map(outcome => {
      const sortedMangas = outcome.mangas.filter((manga) => !experience.hideLibraryEntries || !manga.inLibrary).sort((a, b) => {
        const scoreA = getRelevanceScore(a.title, activeQuery);
        const scoreB = getRelevanceScore(b.title, activeQuery);
        return scoreB - scoreA;
      });
      return {
        ...outcome,
        mangas: sortedMangas,
        maxScore: sortedMangas.length > 0 ? getRelevanceScore(sortedMangas[0].title, activeQuery) : 0
      };
    });

    // Sort the outcomes themselves so that sources with higher relevance scores appear first
    return processed.sort((a, b) => b.maxScore - a.maxScore || a.source.name.localeCompare(b.source.name)
      || a.source.id.localeCompare(b.source.id));
  }, [outcomes, activeQuery, experience.hideLibraryEntries]);

  const resultOutcomes = processedOutcomes.filter((outcome) => outcome.mangas.length > 0);
  const failedOutcomes = processedOutcomes.filter((outcome) => outcome.error);
  const emptyOutcomes = processedOutcomes.filter((outcome) => !outcome.error && outcome.mangas.length === 0);
  const failedReasons = failedOutcomes.slice(0, 5).map((outcome) => `${outcome.source.name}: ${classifySourceProblem(outcome.error).title}`);
  const reportSearch = Boolean(activeQuery && canSearch && scopedSources.length > 0);
  const searchStatus = !reportSearch ? "" : searchingSources
    ? t("search_progress", { count: outcomes.length, total: scopedSources.length })
    : t(outcomes.length === 1 ? "searched_one" : "searched_many", { count: outcomes.length, query: activeQuery });

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const queryTrimmed = searchInput.trim();
    setIncomingTitle(undefined);
    setSearchParams({ q: queryTrimmed, source: selectedSourceIds });
  };

  useEffect(() => {
    setSearchInput(activeQuery);
    setIncomingTitle(undefined);
  }, [activeQuery]);

  useEffect(() => {
    if (!draft || activeQuery) return;
    setSearchInput(draft.title);
    setIncomingTitle(draft.title ? "ready" : "empty");
    input.current?.focus();
    useSharedSearchDraft.setState(null, true);
  }, [draft, activeQuery]);

  useQuickDraft(text => {
    setSearchInput(text);
    setIncomingTitle("ready");
    input.current?.focus();
  });

  return (
    <div className="search-results pb-24">
      {/* Top Sticky Header */}
      <div className="lg:sticky lg:top-0 z-20 border-b border-white/5 bg-ink-950/95 px-4 py-4 backdrop-blur-xl sm:px-6">
        <div className="max-w-5xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate("/browse")}
              className="yomi-utility-button"
              aria-label="Back" data-tooltip=""
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div>
              <span className="yomi-eyebrow">{t("discover")}</span>
              <h1 className="yomi-workspace-title mt-1">{t("global_search")}</h1>
            </div>
          </div>

          <form onSubmit={handleSearchSubmit} className="flex gap-2 max-w-md w-full">
            <div className="relative flex-1">
              <input
                ref={input}
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t("global_search_field") + "..."}
                aria-label={t("global_search_field")}
                aria-describedby={incomingTitle ? "shared-title-status" : undefined}
                className="yomi-field py-2 !pl-10 pr-4"
              />
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            </div>
            <button
              type="submit"
              className="yomi-button yomi-button-primary px-4"
            >
              {t("search")}
            </button>
          </form>
        </div>
        {incomingTitle && <p id="shared-title-status" className="mx-auto mt-2 max-w-5xl text-sm text-slate-400" role="status">
          {t(incomingTitle === "ready" ? "shared_title_ready" : "shared_title_empty")}
        </p>}

        {/* Filter Controls Row */}
        {sources && sources.length > 0 && (
          <div className="search-summary relative">
            <div className="flex items-center gap-2 flex-wrap">
              {/* NSFW Toggle */}
              <button
                type="button"
                aria-pressed={hideNsfw}
                onClick={() => setView({ hideNsfw: !hideNsfw })}
                className="yomi-button yomi-button-secondary"
              >
                <span>{hideNsfw ? "NSFW: Filtered" : "NSFW: Visible"}</span>
              </button>

              {/* Source Filter Dropdown Button */}
              <div className="relative" onKeyDown={event => {
                if (event.key === "Escape" && showSourceDropdown) {
                  setShowSourceDropdown(false);
                  event.currentTarget.querySelector("button")?.focus();
                }
              }}>
                <button
                  type="button"
                  aria-expanded={showSourceDropdown} onClick={() => setShowSourceDropdown(!showSourceDropdown)}
                  className="yomi-button yomi-button-secondary"
                >
                  <span>Sources: {selectedSourceIds.length > 0 ? `${selectedSourceIds.length}` : "All"}</span>
                </button>

                {showSourceDropdown && (
                  <>
                    <div className="fixed inset-0 z-25" onClick={() => setShowSourceDropdown(false)} />
                    <div className="source-picker space-y-3">
                      <div className="flex items-center justify-between border-b border-white/5 pb-2">
                        <span className="font-bold">Filter Sources</span>
                        <button
                          type="button"
                          onClick={() => setView({ selectedSourceIds: [] })}
                          className="yomi-text-link"
                        >
                          Reset
                        </button>
                      </div>
                      <input
                        type="text"
                        aria-label="Search sources" placeholder="Search sources..."
                        value={sourceSearchInput}
                        onChange={(e) => setSourceSearchInput(e.target.value)}
                        className="yomi-field"
                      />
                      <div className="max-h-48 overflow-y-auto space-y-1 scrollbar-thin">
                        {sources
                          .filter(s => s.name.toLowerCase().includes(sourceSearchInput.toLowerCase()))
                          .map((source) => {
                            const isChecked = selectedSourceIds.includes(source.id);
                            return (
                              <label key={source.id} className="flex items-center gap-2 p-1">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => {
                                    if (isChecked) {
                                      setView({ selectedSourceIds: selectedSourceIds.filter(id => id !== source.id) });
                                    } else {
                                      setView({ selectedSourceIds: [...selectedSourceIds, source.id] });
                                    }
                                  }}

                                />
                                <span className="truncate flex-1">{source.name}</span>
                                <span className="text-xs font-bold text-slate-500 uppercase">{source.lang === "localsourcelang" ? "Local" : source.lang}</span>
                              </label>
                            );
                          })}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Language Selection Chips */}
            <div className="flex gap-2 overflow-x-auto max-w-full">
              {["all", ...Array.from(new Set(sources.map(source => source.lang))).sort().filter(lang => lang !== "all")].map(lang => {
                const isSelected = selectedLanguage === lang;
                const displayName = lang === "all" ? "All Languages" : lang === "localsourcelang" ? "Local" : lang.toUpperCase();
                return (
                  <button
                    key={lang}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setView({ selectedLanguage: lang })}
                    className="yomi-button yomi-button-secondary"
                  >
                    {displayName}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Main Results Container */}
      <div className="max-w-5xl mx-auto p-6 sm:p-10">
        <div className={reportSearch ? "search-summary" : "sr-only"}>
          <div className="flex items-center gap-2">
            {reportSearch && <Globe aria-hidden="true" className="h-4 w-4 text-yomi-jade" />}
            <span role="status" aria-atomic="true">{searchStatus}</span>
          </div>
          {reportSearch && outcomes.length > 0 && <span className="text-slate-400">
            {t("search_result_summary", { found: resultOutcomes.length, failed: failedOutcomes.length, empty: emptyOutcomes.length })}
          </span>}
        </div>
        {!activeQuery && (
          <div className="yomi-route-empty"><div><Search aria-hidden="true" /><h2>{t("search_sources_ready")}</h2><p lang="en">Search installed sources by title.</p></div></div>
        )}

        {activeQuery && canSearch && sourceList.isLoading && (
          <div className="yomi-route-empty">
            <Loader2 className="h-8 w-8 animate-spin text-yomi-jade mb-3" />
            <span className="text-sm">Discovering installed sources...</span>
          </div>
        )}

        {activeQuery && canSearch && sourceList.isError && !sources && (
          <div role="alert" className="yomi-route-empty"><div>
            <p>Couldn’t load your sources. {getErrorMessage(sourceList.error)}</p>
            <button type="button" className="yomi-button yomi-button-secondary" onClick={() => void sourceList.refetch()}>Retry</button>
          </div></div>
        )}

        {activeQuery && !backend && (
          <p>Connect to a library before searching sources. <Link to="/setup">Open setup</Link></p>
        )}

        {activeQuery && backend && !canSearch && (connectionStatus === "error"
          ? <p role="alert" className="yomi-route-empty">Reconnect your library to search sources. <SettingsLink to="/settings/connection">Connection settings</SettingsLink></p>
          : <p role="status" className="yomi-route-empty">Waiting for your library to connect…</p>)}

        {activeQuery && canSearch && sources?.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 text-slate-500 text-center">
            <Globe className="h-12 w-12 text-slate-600 mb-4 opacity-50" />
            <p className="font-semibold">{sourceList.data?.sources.nodes.length ? "No visible sources" : "No Sources Installed"}</p>
            <p className="text-sm text-slate-600 mt-1 max-w-xs">
              {sourceList.data?.sources.nodes.length ? <Link to="/browse/sources" className="yomi-text-link">Review visibility in Discover</Link> : <Link to="/extensions" className="yomi-text-link">Open Extensions to install sources</Link>}
            </p>
          </div>
        )}

        {activeQuery && canSearch && !!sources?.length && !scopedSources.length && (
          <p role="status" className="yomi-route-empty">No sources match the current filters.</p>
        )}

        {reportSearch && (
          <div className="space-y-6">

            {searchingSources && !outcomes.length && (
              <div className="yomi-route-empty">
                <Loader2 className="h-8 w-8 animate-spin text-yomi-jade mb-3" />
                <span className="text-sm">Waiting for the first source…</span>
              </div>
            )}

            {failedOutcomes.length > 0 && (
              <div className="yomi-surface p-4 text-sm">
                <div className="flex gap-3">
                  <AlertTriangle className="shrink-0" />
                  <div>
                    <p className="font-semibold">{failedOutcomes.length === scopedSources.length ? "No sources completed this search." : "Some sources failed during search."}</p>
                    <p className="mt-2 text-xs">
                      Failed: {failedReasons.join(", ")}
                      {failedOutcomes.length > 5 ? `, and ${failedOutcomes.length - 5} more` : ""}
                      {!searchingSources && <button className="yomi-text-link ml-2" onClick={() => setRetry(n => n + 1)}>Retry search</button>}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {!searchingSources && emptyOutcomes.length > 0 && resultOutcomes.length === 0 && (
              <div className="yomi-route-empty">
                <Search className="mb-4 h-12 w-12 text-slate-600" />
                <p className="font-semibold text-slate-300">{t("search_sources_empty")}</p>
                <p className="mt-2 max-w-md text-sm text-slate-500">
                  Try another title or source.
                </p>
              </div>
            )}

            {resultOutcomes.length > 0 && (
              <div className="divide-y divide-white/5">
                {resultOutcomes.map((outcome) => (
                  <GlobalSourceSearchResults
                    key={JSON.stringify([searchKey, outcome.source.id])}
                    outcome={outcome}
                    query={activeQuery}
                    serverBaseUrl={serverBaseUrl}
                    onSaved={savedFromResults}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
