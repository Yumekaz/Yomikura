import { LibraryCover } from "../../components/library/LibraryCover";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, Loader2, Globe, Settings, Pin, PinOff, X, Compass, Puzzle, RadioTower, Search } from "lucide-react";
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

export default function SourcesPage() {
  const backend = useProgressBackend();
  if (!backend) return <Link className="yomi-text-link" to="/settings/connection">Open connection settings</Link>;
  return <Sources key={JSON.stringify([backend.key, backend.libraryId])} backend={backend} />;
}

function Sources({ backend }: { backend: ProgressBackend }) {
  const { t } = useTranslation();
  const { savedSearches, deleteSavedSearch, assignSavedSearch, experience, toggleSourcePin, showNsfw } = useSettingsStore();
  const { notify } = useFeedback();
  const [assigning, setAssigning] = useState(false);
  const libraryKey = savedSearchLibraryKey(backend);
  const sdk = useMemo(() => createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live"), [backend]);
  const sourcesQuery = useQuery({ queryKey: ["sources", backend.key, backend.libraryId], queryFn: ({ signal }) => fetchAllSources(sdk, signal) });
  const sources = (sourcesQuery.data?.sources.nodes ?? []).filter((source) => source.extension?.isInstalled !== false && (!experience.applyContentFilterToInstalled || showNsfw || !source.isNsfw));
  const sourceById = new Map(sources.map((source) => [String(source.id), source]));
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
  const pins = experience.sourcePins[backend.key] ?? [];
  const groups = groupReadingSources(sources, pins, experience.recentSources[backend.key] ?? []);
  const sourceRows = (items: SourceSummary[]) => <div className="yomi-catalog yomi-source-catalog">{items.map((source) => {
    const id = String(source.id), pinned = pins.includes(id);
    const icon = source.iconUrl ? source.iconUrl.startsWith("http") ? source.iconUrl : `${backend.serverBaseUrl}${source.iconUrl.startsWith("/") ? "" : "/"}${source.iconUrl}` : undefined;
    return <div key={id} className="yomi-catalog-item">
      <Link to={`/browse/${id}`} className="flex min-w-0 flex-1 items-center gap-4" aria-label={`Browse ${source.name}`}>
        <div className="yomi-catalog-icon">{icon ? <LibraryCover cache={false} src={icon} alt="" className="h-full w-full object-cover" loading="lazy" onError={(event) => { event.currentTarget.style.display = "none"; }} /> : <Globe aria-hidden="true" />}</div>
        <div className="yomi-catalog-copy"><strong>{source.name}</strong><small>{source.lang === "localsourcelang" ? "Your local books" : source.lang === "all" ? "Multiple languages" : source.lang.toUpperCase()}</small></div>
      </Link>
      {source.supportsLatest && <Link className="yomi-utility-button yomi-source-latest" to={`/browse/${id}?listing=latest`} aria-label={`Latest from ${source.name}`}>Latest</Link>}
      {source.isConfigurable && <Link to={`/browse/source/${id}/settings`} className="yomi-utility-button" aria-label={`Preferences for ${source.name}`}><Settings aria-hidden="true" /></Link>}
      <button type="button" className={`yomi-utility-button ${pinned ? "is-pinned" : ""}`} aria-pressed={pinned} aria-label={`${pinned ? "Unpin" : "Pin"} ${source.name}`} onClick={() => toggleSourcePin(backend.key, id)}>{pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}</button>
    </div>;
  })}</div>;
  if (sourcesQuery.isPending) return <div className="yomi-workspace flex min-h-[50vh] items-center justify-center" role="status" aria-label={t("loading_sources")}><Loader2 className="h-8 w-8 animate-spin text-yomi-jade" /></div>;
  if (sourcesQuery.isError) return <div className="yomi-workspace"><div className="yomi-route-empty"><Globe aria-hidden="true" /><h2>{t("sources_unavailable")}</h2><p>{t("discover_search_hint")}</p><button className="yomi-button yomi-button-primary" onClick={() => void sourcesQuery.refetch()}>{t("retry")}</button><Link className="yomi-button yomi-button-secondary" to="/settings/connection">{t("connection_settings")}</Link></div></div>;
  return <div className="yomi-workspace space-y-9">
    <header className="yomi-workspace-head"><div><h1>{t("discover")}</h1><p>{t("discover_hint")}</p></div><div className="flex flex-wrap items-center justify-end gap-2">
      <Link to="/browse/search" className="yomi-button yomi-button-primary"><Search aria-hidden="true" />Search all</Link>
      <Link to="/browse/extensions" className="yomi-button yomi-button-secondary"><Puzzle aria-hidden="true" />Add sources</Link>
      <Link to="/browse/extension-repos" className="yomi-icon-button" aria-label={t("manage_stores")}><RadioTower aria-hidden="true" /></Link>
      <Link to="/settings/browse" className="yomi-icon-button" aria-label={t("browsing_preferences")}><Settings aria-hidden="true" /></Link>
    </div></header>
    {sources.length > 0 && sources.every((source) => source.lang === "localsourcelang") && <div className="yomi-discover-guide"><BookOpen aria-hidden="true" /><div><h2>{t("discover_local_title")}</h2><p>{t("discover_local_hint")}</p></div><Link className="yomi-button yomi-button-secondary" to="/settings/advanced">{t("import_options")}</Link></div>}
    {groups.lastUsed.length > 0 && <section aria-label="Last used source"><h2 className="yomi-section-label mb-4">{t("recent_source")}</h2>{sourceRows(groups.lastUsed)}</section>}
    {groups.pinned.length > 0 && <section aria-label={t("pinned_sources")}><h2 className="yomi-section-label mb-4">{t("pinned_sources")}</h2>{sourceRows(groups.pinned)}</section>}
    {currentSearches.length > 0 && <section aria-label={t("pinned_searches")}>
      <h2 className="yomi-section-label mb-4">{t("pinned_searches")}</h2>{savedRows(currentSearches)}
    </section>}
    {olderSearches.length > 0 && <details className="yomi-surface p-4">
      <summary className="cursor-pointer font-semibold">Review older pinned searches</summary>
      <p className="mb-4 mt-2 text-sm text-slate-400">These searches were saved before Yomikura recorded their library. You can assign each one to a library with its source installed.</p>
      {savedRows(olderSearches, true)}
    </details>}
    {groups.languages.map(({ language, items }) => <section key={language} aria-label={`${language} sources`}><h2 className="yomi-section-label mb-4">{language === "localsourcelang" ? "Local" : language === "all" ? "Multiple languages" : language.toUpperCase()}</h2>{sourceRows(items)}</section>)}
    {sources.length === 0 && <div className="yomi-route-empty"><Compass aria-hidden="true" /><h2>{t("no_sources")}</h2><p>{t(experience.applyContentFilterToInstalled ? "discover_preferences_hint" : "add_reading_source")}</p><Link className="yomi-button yomi-button-primary" to="/browse/extensions">{t("open_extensions")}</Link></div>}
  </div>;
}
