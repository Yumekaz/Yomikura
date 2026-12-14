import { LibraryCover } from "../../components/library/LibraryCover";
import { ThemedSelect } from "../../components/ui/ThemedSelect";
import { useState, useMemo, useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Box,
  CheckCircle2,
  Download,
  EyeOff,
  Loader2,
  RefreshCw,
  Search,
  Settings,
  Trash2,
} from "lucide-react";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { createGraphqlClient } from "../../api/graphql/client";
import { getErrorMessage } from "../../api/suwayomi/errors";
import { useTranslation } from "../../hooks/useTranslation";
import { useFeedback } from "../../components/ui/FeedbackProvider";
import { ExtensionVerificationError, performVerifiedExtensionAction, type VerifiedExtensionResult } from "./extensionLifecycle";
import { useExtensionUpdates } from "./useExtensionUpdates";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";

type ExtensionAction = {
  pkgName: string;
  name: string;
  action: "install" | "uninstall" | "update";
};

type StatusMessage = {
  kind: "success" | "error";
  title: string;
  detail?: string;
  results?: { pkgName: string; name: string; outcome: string }[];
};

function updateResult({ extension, outcome }: VerifiedExtensionResult) {
  const version = extension?.versionName ?? "unknown";
  if (outcome === "recovered") return `Recovered installation · version ${version}`;
  if (outcome === "unchanged") return `No update offered · version ${version}`;
  return `Updated to ${version}${extension?.hasUpdate ? " · another update is available" : ""}`;
}

const ALL_LANG_FILTER = "__all__";

export default function ExtensionsPage() {
  const { t } = useTranslation();
  const { confirm } = useFeedback();
  const { serverBaseUrl, showNsfw, setShowNsfw, mockMode } = useSettingsStore();
  const queryClient = useQueryClient();
  const [searchInput, setSearchInput] = useState("");
  const [langFilter, setLangFilter] = useState(ALL_LANG_FILTER);
  const [activeExtensionPkgs, setActiveExtensionPkgs] = useState<Set<string>>(() => new Set());
  const [statusMessage, setStatusMessage] = useState<StatusMessage | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(100);
  const [searchParams, setSearchParams] = useSearchParams();
  const view = searchParams.get("view") ?? "all";
  const { data, isLoading, isError, outdated: outdatedExtensions, backend, canCheck, refreshCatalog: checkCatalog } = useExtensionUpdates();
  useEffect(() => setVisibleLimit(100), [searchInput, langFilter, showNsfw, view]);

  const sdk = useMemo(() => {
    const cleanUrl = serverBaseUrl.replace(/\/$/, "");
    return createGraphqlClient(`${cleanUrl}/api/graphql`, { libraryId: backend?.libraryId ?? null }, mockMode ? "demo" : "live");
  }, [serverBaseUrl, mockMode, backend?.libraryId]);

  const markExtensionBusy = (pkgName: string, busy: boolean) => {
    setActiveExtensionPkgs((current) => {
      const next = new Set(current);
      if (busy) {
        next.add(pkgName);
      } else {
        next.delete(pkgName);
      }
      return next;
    });
  };

  const invalidateExtensionData = () => {
    queryClient.invalidateQueries({ queryKey: ["extensions"] });
    queryClient.invalidateQueries({ queryKey: ["sources"] });
    queryClient.invalidateQueries({ queryKey: ["all-sources"] });
    queryClient.invalidateQueries({ queryKey: ["installed-ext-langs"] });
    queryClient.invalidateQueries({ queryKey: ["extension-health"] });
  };

  const { mutate: refreshCatalog, isPending: refreshingCatalog } = useMutation({
    mutationFn: async () => {
      const result = await checkCatalog();
      if (result.refreshError) throw new Error(result.refreshError);
      return result;
    },
    onMutate: () => {
      setStatusMessage(null);
    },
    onSuccess: (result) => {
      const syncedCount = result.extensions.nodes.length;
      setStatusMessage({
        kind: "success",
        title: "Catalog refreshed",
        detail: syncedCount
          ? `${syncedCount.toLocaleString()} extensions were synced from Suwayomi.`
          : "No extensions are available from your configured stores yet.",
      });
      invalidateExtensionData();
    },
    onError: (error) => {
      setStatusMessage({
        kind: "error",
        title: "Catalog refresh failed",
        detail: getErrorMessage(error),
      });
    },
  });

  const { mutate: toggleInstall } = useMutation({
    mutationFn: ({ pkgName, action }: ExtensionAction) => {
      if (!backend || !canCheck || !isSelectedLibrary(backend)) throw new Error("Reconnect this library before changing its sources.");
      return performVerifiedExtensionAction(sdk, pkgName, action, { isCurrent: () => isSelectedLibrary(backend) });
    },
    onMutate: ({ pkgName }) => {
      markExtensionBusy(pkgName, true);
      setStatusMessage(null);
    },
    onSuccess: (result, variables) => {
      const isInstalled = result.extension?.isInstalled ?? (variables.action !== "uninstall");
      setStatusMessage({
        kind: result.outcome === "recovered" ? "error" : "success",
        title:
          result.outcome === "recovered"
            ? "Extension installation recovered"
            : result.outcome === "unchanged" ? "Package state checked"
            : variables.action === "update" ? "Extension updated"
            : isInstalled
              ? "Extension installed"
              : "Extension uninstalled",
        detail:
          variables.action === "update"
            ? `${variables.name} · ${updateResult(result)}`
            : `${variables.name} ${isInstalled ? "is available in Browse." : "was removed from this Suwayomi server."}`,
      });
      invalidateExtensionData();
    },
    onError: (error, variables) => {
      setStatusMessage({
        kind: "error",
        title:
          variables.action === "update"
            ? "Update failed"
            : variables.action === "install"
              ? "Install failed"
              : "Uninstall failed",
        detail: `${variables.name} · ${error instanceof ExtensionVerificationError ? error.message : getErrorMessage(error)}`,
      });
      invalidateExtensionData();
    },
    onSettled: (_result, _error, variables) => {
      markExtensionBusy(variables.pkgName, false);
    },
  });

  const extensions = useMemo(() => {
    return data?.extensions?.nodes?.filter((n): n is NonNullable<typeof n> => n != null) || [];
  }, [data]);

  const { mutate: updateAllExtensions, isPending: updatingAll } = useMutation({
    mutationFn: async (extensionsToUpdate: typeof outdatedExtensions) => {
      const results: NonNullable<StatusMessage["results"]> = [];
      let updated = 0, unchanged = 0, recovered = 0, unverified = 0;
      for (const extension of extensionsToUpdate) {
        try {
          if (!backend || !canCheck) throw new ExtensionVerificationError("Reconnect to this library before retrying.");
          const result = await performVerifiedExtensionAction(sdk, extension.pkgName, "update", { isCurrent: () => isSelectedLibrary(backend) });
          if (result.outcome === "changed") updated += 1;
          if (result.outcome === "unchanged") unchanged += 1;
          if (result.outcome === "recovered") recovered += 1;
          results.push({ pkgName: extension.pkgName, name: extension.name, outcome: updateResult(result) });
        } catch (error) {
          unverified += 1;
          results.push({ pkgName: extension.pkgName, name: extension.name,
            outcome: error instanceof ExtensionVerificationError ? error.message : "Update could not be verified." });
        }
      }
      return { results, updated, unchanged, recovered, unverified };
    },
    onMutate: (extensionsToUpdate) => {
      setStatusMessage(null);
      extensionsToUpdate.forEach((ext) => markExtensionBusy(ext.pkgName, true));
    },
    onSuccess: (result) => {
      const hasProblems = result.unverified > 0 || result.recovered > 0;
      setStatusMessage({
        kind: hasProblems ? "error" : "success",
        title: hasProblems ? "Extension updates need attention" : "Extension updates checked",
        detail: `${result.updated} updated · ${result.unchanged} unchanged · ${result.recovered} recovered · ${result.unverified} unverified`,
        results: result.results,
      });
      invalidateExtensionData();
    },
    onError: (error) => {
      setStatusMessage({
        kind: "error",
        title: "Bulk update failed",
        detail: getErrorMessage(error),
      });
    },
    onSettled: (_result, _error, extensionsToUpdate) => {
      extensionsToUpdate.forEach((ext) => markExtensionBusy(ext.pkgName, false));
    },
  });

  const extensionCounts = useMemo(() => {
    const hiddenByNsfw = extensions.filter((ext) => ext.isNsfw).length;
    const installed = extensions.filter((ext) => ext.isInstalled).length;
    const knownTotal = data?.extensions?.totalCount ?? extensions.length;

    return {
      hiddenByNsfw: showNsfw ? 0 : hiddenByNsfw,
      total: knownTotal,
      installed,
    };
  }, [data, extensions, showNsfw]);

  const languages = useMemo(() => {
    const langs = new Set<string>();
    extensions.forEach(ext => ext.lang && langs.add(ext.lang));
    return [ALL_LANG_FILTER, ...Array.from(langs).sort()];
  }, [extensions]);

  const filteredExtensions = useMemo(() => {
    return extensions.filter(ext => {
      if (view === "installed" && !ext.isInstalled) return false;
      if (view === "updates" && !(ext.isInstalled && ext.hasUpdate)) return false;
      if (!showNsfw && ext.isNsfw) return false;
      if (langFilter !== ALL_LANG_FILTER && ext.lang !== langFilter) return false;
      if (searchInput) {
        const query = searchInput.toLowerCase();
        return ext.name.toLowerCase().includes(query) || ext.pkgName.toLowerCase().includes(query);
      }
      return true;
    }).sort((a, b) => {
      // Pending updates lead; the rest stays in installed/alphabetical order.
      const aPending = a.isInstalled && a.hasUpdate, bPending = b.isInstalled && b.hasUpdate;
      if (aPending !== bPending) return aPending ? -1 : 1;
      if (a.isInstalled && !b.isInstalled) return -1;
      if (!a.isInstalled && b.isInstalled) return 1;
      return a.name.localeCompare(b.name);
    });
  }, [extensions, searchInput, showNsfw, langFilter, view]);

  return (
    <div className="min-h-screen bg-transparent pb-24">
      {/* Header */}
      <div className="lg:sticky lg:top-0 z-20 border-b border-white/5 bg-ink-950/95 px-4 py-4 backdrop-blur-xl sm:px-6">
        <div className="max-w-6xl mx-auto flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div><span className="yomi-eyebrow">{t("discover")}</span><h1 className="yomi-workspace-title mt-1"><Box aria-hidden="true" />{t("extensions")}</h1></div>
            <div className="flex items-center gap-2">
              {outdatedExtensions.length > 0 && (
                <button
                  type="button"
                  onClick={() => updateAllExtensions(outdatedExtensions)}
                  disabled={updatingAll || activeExtensionPkgs.size > 0 || refreshingCatalog || !canCheck}
                  className="yomi-button yomi-button-secondary disabled:cursor-not-allowed disabled:opacity-60"
                  data-tooltip="Update all outdated extensions without losing library data"
                >
                  {updatingAll ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <RefreshCw className="h-4 w-4" />
                  )}
                  <span className="hidden sm:inline">
                    Update all ({outdatedExtensions.length})
                  </span>
                  <span className="sm:hidden">{outdatedExtensions.length}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => refreshCatalog()}
                disabled={refreshingCatalog || updatingAll || activeExtensionPkgs.size > 0 || !canCheck}
                aria-label="Refresh catalog"
                className="yomi-button yomi-button-primary disabled:cursor-not-allowed disabled:opacity-60"
              >
                {refreshingCatalog ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4" />
                )}
                <span className="hidden sm:inline">Refresh catalog</span>
                <span className="sm:hidden">Refresh</span>
              </button>
              <Link
                to="/extensions/repos"
                aria-label="Open extension repositories"
                className="yomi-button yomi-button-secondary"
              >
                <Settings className="h-4 w-4" />
                <span className="hidden sm:inline">{t("extension_stores")}</span>
              </Link>
            </div>
          </div>

          <div className="flex flex-wrap gap-2" role="group" aria-label="Extension list">
            {[["all", "All extensions"], ["installed", `Installed (${extensionCounts.installed})`], ["updates", `Updates (${outdatedExtensions.length})`]].map(([value, label]) => <button key={value} type="button" aria-pressed={view === value} className={`yomi-button ${view === value ? "yomi-button-primary" : "yomi-button-secondary"} min-h-8 text-xs`} onClick={() => setSearchParams((current) => { const next = new URLSearchParams(current); if (value === "all") next.delete("view"); else next.set("view", value); return next; }, { replace: true })}>{label}</button>)}
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
              <input
                type="text"
                aria-label="Search extensions"
                placeholder="Search extensions..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                className="yomi-field py-2 !pl-10 pr-4"
              />
            </div>
            <div className="flex items-center gap-3">
              <ThemedSelect
                aria-label="Filter extensions by language"
                value={langFilter}
                onValueChange={(value) => setLangFilter(value)}
                className="yomi-field w-auto px-3 py-2"
              >
                {languages.map(lang => (
                  <option key={lang} value={lang}>{lang === ALL_LANG_FILTER ? "All Languages" : lang.toUpperCase()}</option>
                ))}
              </ThemedSelect>
              <button
                onClick={() => setShowNsfw(!showNsfw)}
                aria-label={showNsfw ? "Hide 18+ extensions" : "Show 18+ extensions"}
                className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition ${
                  showNsfw 
                    ? "bg-red-500/10 text-red-400 border-red-500/20" 
                    : "bg-ink-900 text-slate-400 border-white/5 hover:bg-white/5"
                }`}
              >
                <EyeOff className="h-4 w-4" />
                <span className="hidden sm:inline">18+</span>
              </button>
            </div>
          </div>

          {!isLoading && !isError && extensions.length > 0 && (
            <div className="flex flex-wrap gap-2 text-xs font-medium text-slate-400">
              <span className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1">
                {filteredExtensions.length.toLocaleString()} matching
              </span>
              <span className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1">
                {showNsfw
                  ? "18+ shown"
                  : `${extensionCounts.hiddenByNsfw.toLocaleString()} hidden by 18+ filter`}
              </span>
              <span className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1">
                {extensionCounts.total.toLocaleString()} total
              </span>
              <span className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1">
                {extensionCounts.installed.toLocaleString()} installed
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="max-w-6xl mx-auto p-4 sm:p-6">
        {outdatedExtensions.length > 0 && <section aria-label="Updates pending" className="yomi-commandbar mb-5 flex flex-wrap items-center justify-between gap-3 p-4"><div><h2 className="font-semibold text-slate-100">Updates pending</h2><p className="mt-1 text-sm text-slate-400">{outdatedExtensions.length} installed source {outdatedExtensions.length === 1 ? "has an update" : "extensions have updates"}. You choose when to install them.</p></div><p className="text-xs text-slate-400">Checks run automatically while Yomikura is open.</p></section>}
        {data?.refreshError && !statusMessage && <p role="status" className="yomi-alert mb-4 text-sm text-slate-300">The latest source updates couldn’t be checked. Your existing extension list is still available. Use Refresh catalog to try again.</p>}
        {statusMessage && (
          <div
            role={statusMessage.kind === "error" ? "alert" : "status"}
            className={`yomi-alert mb-4 ${
              statusMessage.kind === "error"
                ? "border-red-500/25 bg-red-500/10 text-red-100"
                : "border-yomi-jade/25 bg-yomi-jade/10 text-yomi-jade"
            }`}
          >
            {statusMessage.kind === "error" ? (
              <AlertCircle className="mt-0.5 h-5 w-5 flex-shrink-0" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-5 w-5 flex-shrink-0" />
            )}
            <div className="min-w-0">
              <p className="font-semibold">{statusMessage.title}</p>
              {statusMessage.detail && (
                <p className="mt-1 break-words text-sm text-slate-300">{statusMessage.detail}</p>
              )}
              {statusMessage.results && <ul className="mt-2 max-h-56 space-y-1 overflow-auto text-sm text-slate-300">
                {statusMessage.results.map(({ pkgName, name, outcome }) => <li key={pkgName}><strong>{name}</strong> · {outcome}</li>)}
              </ul>}
            </div>
          </div>
        )}

        {isLoading ? (
          <div className="flex min-h-[40vh] items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-yomi-jade" />
          </div>
        ) : isError ? (
          <div className="flex min-h-[40vh] flex-col items-center justify-center text-slate-400">
            <p>Failed to load extensions.</p>
          </div>
        ) : extensions.length === 0 ? (
          <div className="flex min-h-[40vh] flex-col items-center justify-center text-center text-slate-400 space-y-4">
            <Box className="h-12 w-12 opacity-50" />
            <div>
              <p className="text-lg text-slate-300">No extensions found</p>
              <p className="text-sm mt-1">You need to add an extension repository first.</p>
            </div>
            <Link 
              to="/extensions/repos"
              className="rounded-lg bg-yomi-jade px-6 py-2 font-semibold text-ink-950 hover:bg-yomi-jade/90"
            >
              Add Repository
            </Link>
          </div>
        ) : filteredExtensions.length === 0 ? (
          <div className="flex min-h-[40vh] flex-col items-center justify-center gap-2 text-center text-slate-400">
            <p>No extensions match your filters.</p>
            {!showNsfw && extensionCounts.hiddenByNsfw > 0 && (
              <p className="text-sm">
                {extensionCounts.hiddenByNsfw.toLocaleString()} {extensionCounts.hiddenByNsfw === 1 ? "extension in the catalog is" : "extensions in the catalog are"} hidden by the 18+ filter.
              </p>
            )}
          </div>
        ) : (
          <div className="yomi-catalog">
            {filteredExtensions.slice(0, visibleLimit).map(ext => {
              const isCardBusy = activeExtensionPkgs.has(ext.pkgName);

              return (
                <div key={ext.pkgName} className="yomi-catalog-item">
                  <div className="yomi-catalog-icon">
                    {ext.iconUrl ? (
                      <LibraryCover cache={false} loading="lazy"
                        src={ext.iconUrl.startsWith("http") ? ext.iconUrl : `${serverBaseUrl.replace(/\/$/, "")}${ext.iconUrl}`}
                        alt={ext.name}
                        className="h-full w-full object-cover"
                        onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
                      />
                    ) : (
                      <Box className="h-6 w-6 text-slate-500" />
                    )}
                  </div>
                  <div className="yomi-catalog-copy">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-200 truncate">{ext.name}</span>
                      {ext.isNsfw && (
                        <span className="rounded bg-red-500/20 px-1 py-0.5 text-xs font-bold text-red-400">18+</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-400">
                      <span className="uppercase">{ext.lang}</span>
                      <span>•</span>
                      <span>v{ext.versionName}</span>
                      {ext.contentWarning === "MIXED" && <span className="yomi-chip">Mixed content</span>}
                      {ext.isObsolete && <span className="yomi-chip">No longer listed</span>}
                      {ext.isInstalled && ext.hasUpdate && (
                        <span className="rounded bg-yomi-jade/10 px-1 py-0.5 text-xs font-bold text-yomi-jade">Update Available</span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-400">{ext.extensionStore?.name || "Publisher not reported"}</p>
                  </div>
                  {ext.isInstalled && ext.hasUpdate && (
                    <button
                      onClick={() => toggleInstall({ pkgName: ext.pkgName, name: ext.name, action: "update" })}
                      disabled={isCardBusy || updatingAll || !canCheck}
                      aria-label={`Update ${ext.name}`}
                      className="yomi-button yomi-button-secondary min-h-8 px-2.5 disabled:opacity-60"
                      data-tooltip="Update Extension"
                    >
                      {isCardBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                      <span>Update</span>
                    </button>
                  )}
                  <button
                    onClick={async () => {
                      if (ext.isInstalled && !(await confirm({ title: `Uninstall ${ext.name}?`, detail: "The source will disappear from Browse. Titles already in your library remain, but the source cannot refresh until reinstalled.", confirmLabel: "Uninstall", danger: true }))) return;
                      toggleInstall({ pkgName: ext.pkgName, name: ext.name, action: ext.isInstalled ? "uninstall" : "install" });
                    }}
                    disabled={isCardBusy || updatingAll || !canCheck}
                    className={`yomi-utility-button ${
                      ext.isInstalled
                        ? "danger"
                        : ""
                    } disabled:cursor-not-allowed disabled:opacity-60`}
                    data-tooltip={ext.isInstalled ? "Uninstall" : "Install"}
                    aria-label={ext.isInstalled ? `Uninstall ${ext.name}` : `Install ${ext.name}`}
                  >
                    {isCardBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : ext.isInstalled ? <Trash2 className="h-4 w-4" /> : <Download className="h-4 w-4" />}
                  </button>
                </div>
              );
            })}
          </div>
        )}
        {!isLoading && !isError && filteredExtensions.length > 100 && <div className="mt-6 flex flex-wrap items-center justify-between gap-4"><p className="text-xs text-slate-400">Showing {Math.min(visibleLimit, filteredExtensions.length)} of {filteredExtensions.length} matching extensions. Search checks the full catalog.</p>{visibleLimit < filteredExtensions.length && <button className="yomi-button yomi-button-secondary" onClick={() => setVisibleLimit((value) => value + 100)}>Show more extensions</button>}</div>}
      </div>
    </div>
  );
}
