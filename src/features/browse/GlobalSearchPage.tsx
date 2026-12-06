import { LibraryCover } from "../../components/library/LibraryCover";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, Globe, Loader2, Search } from "lucide-react";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { createGraphqlClient } from "../../api/graphql/client";
import { FetchSourceMangaType } from "../../api/graphql/generated/graphql";
import { resolveBackendUrl } from "../../api/suwayomi/pageUrls";
import { classifySourceProblem, getErrorMessage } from "../../api/suwayomi/errors";
import { useTranslation } from "../../hooks/useTranslation";
import { buildSourceBrowsePath } from "./sourceBrowseRoute";
import { fetchAllSources } from "../../api/library/fetchAllSources";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { BookLink, useBookListView } from "../../app/BookNavigation";
import { useSharedSearchDraft } from "../../app/sharedSearchDraft";
import { SearchLibraryAction, SearchSourcePreferences, updateSearchMembership } from "./SearchResultActions";

const GLOBAL_SEARCH_CONCURRENCY = 6;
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

// Compact MangaCard for horizontal scrolling lists
function MangaCard({ manga, serverBaseUrl, onSaved }: { manga: MangaSearchResult; serverBaseUrl: string; onSaved: (added: number, removed?: number) => void }) {
  const thumbnailUrl = manga.thumbnailUrl ? resolveBackendUrl(serverBaseUrl, manga.thumbnailUrl) : undefined;

  return (
    <div className="flex w-28 flex-shrink-0 flex-col sm:w-32">
    <BookLink bookId={manga.id} className="group flex flex-col gap-1.5">
      <div className="aspect-[2/3] w-full overflow-hidden rounded-lg bg-ink-900 shadow-md border border-white/5 relative">
        {thumbnailUrl ? (
          <LibraryCover cache={false}
            src={thumbnailUrl}
            alt={manga.title}
            className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
            loading="lazy"
            onError={(e) => {
              (e.target as HTMLImageElement).style.display = "none";
            }}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-slate-500 bg-ink-900">
            No Cover
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
      </div>
      <div className="flex flex-col px-0.5">
        <span className="line-clamp-2 text-xs font-semibold text-slate-200 group-hover:text-yomi-jade transition-colors leading-tight">
          {manga.title}
        </span>
      </div>
    </BookLink>
    <SearchLibraryAction book={manga} onSaved={onSaved} />
    </div>
  );
}

async function searchSourcesWithLimit({
  query,
  sdk,
  sources,
  signal,
  onResult,
}: {
  query: string;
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
    Array.from({ length: Math.min(GLOBAL_SEARCH_CONCURRENCY, sources.length) }, () => worker())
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
      <div className="flex gap-4 overflow-x-auto pb-2 scrollbar-thin scrollbar-thumb-white/10">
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
  const { serverBaseUrl, experience, showNsfw, mockMode, connectionStatus } = useSettingsStore();
  const canSearch = mockMode || connectionStatus === "connected";
  const backend = useProgressBackend();
  const queryClient = useQueryClient();
  const activeQuery = searchParams.get("q")?.trim() ?? "";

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
  const sources = useMemo(() => sourceList.data?.sources.nodes.filter((source) => source.extension?.isInstalled !== false && (!experience.applyContentFilterToInstalled || showNsfw || !source.isNsfw)).map((source) => ({ ...source, id: String(source.id) })), [sourceList.data, experience.applyContentFilterToInstalled, showNsfw]);

  const [{ selectedSourceIds, selectedLanguage, hideNsfw }, setView] = useBookListView({ selectedSourceIds: [] as string[], selectedLanguage: "all", hideNsfw: true });
  const [showSourceDropdown, setShowSourceDropdown] = useState(false);
  const [sourceSearchInput, setSourceSearchInput] = useState("");

  const scopedSources = useMemo(() => {
    const selected = new Set(selectedSourceIds);
    return (sources ?? []).filter((source) =>
      (!hideNsfw || !source.isNsfw) && (!selected.size || selected.has(source.id))
      && (selectedLanguage === "all" || source.lang === selectedLanguage),
    );
  }, [sources, selectedSourceIds, selectedLanguage, hideNsfw]);

  const searchKey = JSON.stringify([backend?.key, backend?.libraryId, activeQuery, scopedSources.map((source) => source.id)]);
  const [search, setSearch] = useState<{ key: string; outcomes: SourceSearchOutcome[] }>();
  useEffect(() => {
    if (!sdk || !canSearch || !activeQuery || !scopedSources.length) return;
    const cacheKey = ["global-search-batch", searchKey];
    const cached = queryClient.getQueryState<SourceSearchOutcome[]>(cacheKey);
    if (cached?.data && !cached.isInvalidated && Date.now() - cached.dataUpdatedAt < SEARCH_CACHE_MS) {
      setSearch({ key: searchKey, outcomes: cached.data });
      return;
    }
    const controller = new AbortController();
    setSearch({ key: searchKey, outcomes: [] });
    void searchSourcesWithLimit({
      query: activeQuery, sdk, sources: scopedSources, signal: controller.signal,
      onResult: (outcome) => {
        setSearch((current) => current?.key === searchKey ? { key: searchKey, outcomes: [...current.outcomes, outcome] } : current);
      },
    });
    return () => controller.abort();
  }, [activeQuery, canSearch, queryClient, scopedSources, sdk, searchKey]);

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
    setSearchParams(queryTrimmed ? { q: queryTrimmed } : {});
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

  return (
    <div className="min-h-screen bg-transparent pb-24 text-slate-100">
      {/* Top Sticky Header */}
      <div className="lg:sticky lg:top-0 z-20 border-b border-white/5 bg-ink-950/95 px-4 py-4 backdrop-blur-xl sm:px-6">
        <div className="max-w-5xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate("/browse")}
              className="yomi-utility-button"
              title="Back"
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
          <div className="max-w-5xl mx-auto mt-4 pt-3 border-t border-white/5 flex flex-wrap items-center justify-between gap-3 text-xs relative">
            <div className="flex items-center gap-2 flex-wrap">
              {/* NSFW Toggle */}
              <button
                type="button"
                aria-pressed={hideNsfw}
                onClick={() => setView({ hideNsfw: !hideNsfw })}
                className={`rounded-lg border px-3 py-1.5 font-bold transition flex items-center gap-1.5 ${
                  hideNsfw
                    ? "bg-red-500/10 border-red-500/20 text-red-400 hover:bg-red-500/20"
                    : "bg-white/5 border-white/10 text-slate-300 hover:bg-white/10"
                }`}
              >
                <span>{hideNsfw ? "NSFW: Filtered" : "NSFW: Visible"}</span>
              </button>

              {/* Source Filter Dropdown Button */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowSourceDropdown(!showSourceDropdown)}
                  className={`rounded-lg border px-3 py-1.5 font-bold transition flex items-center gap-1.5 ${
                    selectedSourceIds.length > 0
                      ? "bg-yomi-jade/10 border-yomi-jade/30 text-yomi-jade hover:bg-yomi-jade/20"
                      : "bg-white/5 border-white/10 text-slate-300 hover:bg-white/10"
                  }`}
                >
                  <span>Sources: {selectedSourceIds.length > 0 ? `${selectedSourceIds.length}` : "All"}</span>
                </button>

                {showSourceDropdown && (
                  <>
                    <div className="fixed inset-0 z-25" onClick={() => setShowSourceDropdown(false)} />
                    <div className="absolute left-0 mt-2 w-72 rounded-xl bg-ink-900 border border-white/10 p-3 shadow-xl z-30 space-y-3 animate-fade-in">
                      <div className="flex items-center justify-between border-b border-white/5 pb-2">
                        <span className="text-xs font-bold text-white">Filter Sources</span>
                        <button
                          type="button"
                          onClick={() => setView({ selectedSourceIds: [] })}
                          className="text-xs text-yomi-jade hover:underline font-bold"
                        >
                          Reset
                        </button>
                      </div>
                      <input
                        type="text"
                        placeholder="Search sources..."
                        value={sourceSearchInput}
                        onChange={(e) => setSourceSearchInput(e.target.value)}
                        className="w-full rounded-lg bg-ink-950 border border-white/10 px-2.5 py-1.5 text-xs text-slate-200 outline-none focus:border-yomi-jade/40"
                      />
                      <div className="max-h-48 overflow-y-auto space-y-1 scrollbar-thin">
                        {sources
                          .filter(s => s.name.toLowerCase().includes(sourceSearchInput.toLowerCase()))
                          .map((source) => {
                            const isChecked = selectedSourceIds.includes(source.id);
                            return (
                              <label key={source.id} className="flex items-center gap-2 px-1.5 py-1 hover:bg-white/5 rounded cursor-pointer text-xs text-slate-300 select-none">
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
                                  className="rounded border-white/15 bg-ink-950 text-yomi-jade focus:ring-0 h-3.5 w-3.5"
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
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none max-w-full">
              <button
                type="button"
                aria-pressed={selectedLanguage === "all"}
                onClick={() => setView({ selectedLanguage: "all" })}
                className={`rounded-full px-3 py-1 font-bold transition flex-shrink-0 ${
                  selectedLanguage === "all"
                    ? "bg-yomi-jade text-ink-950 shadow-glow"
                    : "bg-white/5 text-slate-400 hover:bg-white/10"
                }`}
              >
                All Languages
              </button>
              {Array.from(new Set(sources.map((s) => s.lang))).sort().map((lang) => {
                const isSelected = selectedLanguage === lang;
                const displayName = lang === "localsourcelang" ? "Local" : lang.toUpperCase();
                return (
                  <button
                    key={lang}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setView({ selectedLanguage: lang })}
                    className={`rounded-full px-3 py-1 font-bold transition flex-shrink-0 ${
                      isSelected
                        ? "bg-yomi-jade/80 text-ink-950 shadow-glow"
                        : "bg-white/5 text-slate-400 hover:bg-white/10"
                    }`}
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
        <div className={reportSearch ? "mb-6 flex flex-col gap-2 border-b border-white/5 pb-3 text-xs font-semibold uppercase tracking-wider text-slate-500 sm:flex-row sm:items-center sm:justify-between" : "sr-only"}>
          <div className="flex items-center gap-2">
            {reportSearch && <Globe aria-hidden="true" className="h-4 w-4 text-yomi-jade" />}
            <span role="status" aria-atomic="true">{searchStatus}</span>
          </div>
          {reportSearch && outcomes.length > 0 && <span className="text-slate-400">
            {t("search_result_summary", { found: resultOutcomes.length, failed: failedOutcomes.length, empty: emptyOutcomes.length })}
          </span>}
        </div>
        {!activeQuery && (
          <div className="yomi-route-empty"><div><Search aria-hidden="true" /><h2>{t("search_sources_ready")}</h2><p lang="en">Searches run in measured batches so one source does not overwhelm the rest.</p></div></div>
        )}

        {activeQuery && canSearch && sourceList.isLoading && (
          <div className="flex flex-col items-center justify-center py-20 text-slate-400">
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
          ? <p role="alert" className="yomi-route-empty">Reconnect your library to search sources. <Link className="yomi-text-link" to="/settings/connection">Connection settings</Link></p>
          : <p role="status" className="yomi-route-empty">Waiting for your library to connect…</p>)}

        {activeQuery && canSearch && sources?.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 text-slate-500 text-center">
            <Globe className="h-12 w-12 text-slate-600 mb-4 opacity-50" />
            <p className="font-semibold">No Sources Installed</p>
            <p className="text-sm text-slate-600 mt-1 max-w-xs">
              Go to the <Link to="/extensions" className="text-yomi-jade hover:underline">Extensions</Link> tab to install source extensions first.
            </p>
          </div>
        )}

        {activeQuery && canSearch && !!sources?.length && !scopedSources.length && (
          <p role="status" className="yomi-route-empty">No sources match the current filters.</p>
        )}

        {reportSearch && (
          <div className="space-y-6">

            {searchingSources && !outcomes.length && (
              <div className="flex flex-col items-center justify-center py-16 text-slate-400">
                <Loader2 className="h-8 w-8 animate-spin text-yomi-jade mb-3" />
                <span className="text-sm">Waiting for the first source…</span>
              </div>
            )}

            {failedOutcomes.length > 0 && (
              <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 p-4 text-sm text-amber-100">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="mt-0.5 h-5 w-5 flex-shrink-0 text-amber-300" />
                  <div>
                    <p className="font-semibold">{failedOutcomes.length === scopedSources.length ? "No sources completed this search." : "Some sources failed during search."}</p>
                    <p className="mt-2 text-xs text-amber-100/70">
                      Failed: {failedReasons.join(", ")}
                      {failedOutcomes.length > 5 ? `, and ${failedOutcomes.length - 5} more` : ""}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {!searchingSources && emptyOutcomes.length > 0 && resultOutcomes.length === 0 && (
              <div className="flex flex-col items-center justify-center py-20 text-center text-slate-500">
                <Search className="mb-4 h-12 w-12 text-slate-600" />
                <p className="font-semibold text-slate-300">{t("search_sources_empty")}</p>
                <p className="mt-2 max-w-md text-sm text-slate-500">
                  Try another spelling, install another source, or search inside one source directly if this title has alternate names.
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
