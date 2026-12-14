import { useProgressBackend } from "../hooks/useProgressSynchronization";
import { isCurrentProgressBackend } from "../api/suwayomi/progressSync";
import { FormEvent, lazy, Suspense, useEffect, useState, useMemo, useRef, useLayoutEffect } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Palette, BookOpen, Library, Compass, ChartNoAxesColumn, LockKeyhole, HardDrive, Archive, SlidersHorizontal, Info, ArrowLeft, Monitor, Globe, Search,
  CheckCircle2,
  Loader2,
  ServerCrash,
  Save,
  Activity,
  Upload,
  Download,
  Layout,
  Plus,
  Trash2,
  Edit2,
  Server,
  AlertCircle,
  X,
} from "lucide-react";
import { isTauri, useSettingsStore, managedProfileId } from "../stores/useSettingsStore";
import { createGraphqlClient } from "../api/graphql/client";
import { matchesProfile, profileAddress, profileList, importProfiles } from "../components/settings/serverProfiles";
import { validateServerBaseUrl } from "../config/server";
import { getErrorMessage } from "../api/suwayomi/errors";
import { useDownloadStore } from "../stores/useDownloadStore";
import { AboutSettingsPanel } from "../components/settings/AboutSettingsPanel";
import { SettingsStatusPanel } from "../components/settings/SettingsStatusPanel";
import { StorageLocations } from "../components/settings/StorageLocations";
import { OfflineSettingsPanel } from "../components/settings/OfflineSettingsPanel";
import { EarlierLibraryData } from "../components/settings/EarlierLibraryData";
import { withRestoreLock, beginLibraryRestore, checkRestoreCanStart, recordLibraryRestore, finishLibraryRestore } from "../api/suwayomi/restoreIdentity";
import { BackupSettingsPanel, type BackupMessage } from "../components/settings/BackupSettingsPanel";
import { useFeedback } from "../components/ui/FeedbackProvider";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { SettingsSearch } from "../components/settings/SettingsSearch";
import { SETTINGS_TABS, SETTINGS_TAB_TRANSLATIONS, settingsControls, type SettingResult, type SettingsSection } from "../components/settings/settingsSearchIndex";
import { useTranslation } from "../hooks/useTranslation";
import { AdvancedSettingsPanel } from "../components/settings/AdvancedSettingsPanel";
import { AppearanceSettingsPanel } from "../components/settings/AppearanceSettingsPanel";
import { BrowseSettingsPanel } from "../components/settings/BrowseSettingsPanel";
import { DownloadSettingsPanel } from "../components/settings/DownloadSettingsPanel";
import { ReaderSettingsPanel } from "../components/settings/ReaderSettingsPanel";
import { LibrarySettingsPanel } from "../components/settings/LibrarySettingsPanel";
import { PrivacySettingsPanel } from "../components/settings/PrivacySettingsPanel";
import { validateBackupFile } from "../components/settings/backupValidation";
import { RESTORE_BACKUP_MUTATION_KEY, waitForRestoreStatus } from "../components/settings/backupRestore";
import { fetchAllLibrary } from "../api/library/fetchAllLibrary";
import { backupErrorMessage, LibraryBackupError, type ManualBackupScope } from "../api/suwayomi/backupStorage";
import { createLibraryBackup, exportLibraryBackup, restoreWithSafetyBackup } from "../api/suwayomi/libraryBackups";
import { normalizeCacheServerUrl } from "../api/suwayomi/offlineCache";
import type { RestoreSelection } from "../api/suwayomi/backupUpload";
import { progressBackend } from "../api/suwayomi/backendIdentity";
import { verifyLibraryIdentity } from "../api/suwayomi/libraryIdentity";
import { useModalFocus } from "../hooks/useModalFocus";
import { backupOwner, checkBackupOwner } from "../api/suwayomi/backupOwner";
import { useDesktopAuthRevision } from "../api/suwayomi/desktopAuth";

const DesktopSignIn = lazy(() => import("../components/settings/DesktopSignIn"));
const RestoreBackupDialog = lazy(() => import("../components/settings/RestoreBackupDialog"));
const LibraryIdentityPanel = lazy(() => import("../components/settings/LibraryIdentityPanel"));
const SupportReport = lazy(() => import("../components/settings/SupportReport"));
const ReadingInsights = lazy(() => import("../features/insights/InsightsPage"));

type RestoreDraft = { owner:string; profile:string; file: File; server: string; endpoint: string; client: ReturnType<typeof createGraphqlClient>; marker: string; libraryName: string };

function describeMissing(kind: string, entries: { name: string }[]) {
  if (!entries.length) return "";
  const names = entries.slice(0, 5).map(({ name }) => name || "Unnamed").join(", ");
  return `Missing ${kind} include ${names}${entries.length > 5 ? ` and ${entries.length - 5} more` : ""}.`;
}

import "./settings.css";

const icons = { appearance: Palette, reader: BookOpen, library: Library, statistics: ChartNoAxesColumn, browse: Compass,
  privacy: LockKeyhole, offline: HardDrive, backup: Archive, connection: Server, advanced: SlidersHorizontal, about: Info };
const groups: Partial<Record<SettingsSection, string>> = { appearance: "Personalize", library: "Your collection", offline: "Data & system" };

function SettingsPage({ windowed = false }: { windowed?: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const close = () => windowed ? navigate(-1) : navigate("/library", { replace: true });
  const [indexOpen, showIndex] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const palette = useSettingsStore(state => state.colorPalette);
  function openIndex(find: boolean) {
    showIndex(true);
    requestAnimationFrame(() => (find ? search.current : document.getElementById("settings-tab-" + activeTab))?.focus());
  }
  const modal = useModalFocus(windowed, close);
  const content = useRef<HTMLDivElement>(null);
  const { section } = useParams<{ section?: string }>();
  const storageOwner = useProgressBackend();
  const { confirm, notify } = useFeedback();
  const {
    serverBaseUrl,
    setServerBaseUrl,
    testConnection,
    connectionStatus,
    errorMessage,
    profiles,
    activeProfileId,
    addProfile,
    updateProfile,
    deleteProfile,
    setActiveProfileId,
    mockMode,
  } = useSettingsStore();

  const managedLibraryProfileId = useSettingsStore(managedProfileId);
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [profileNameInput, setProfileNameInput] = useState("");
  const [profileUrlInput, setProfileUrlInput] = useState("");
  const [isAddingNew, setIsAddingNew] = useState(false);


  const [localUrl, setLocalUrl] = useState(serverBaseUrl);
  const activeTab = SETTINGS_TABS.includes(section as SettingsSection) ? section as SettingsSection : "appearance";
  const [backupMessage, setBackupMessage] = useState<BackupMessage | null>(null);
  const [restoreDraft, setRestoreDraft] = useState<RestoreDraft | null>(null);
  const auth = useDesktopAuthRevision();
  useEffect(() => {setBackupMessage(null); setRestoreDraft(null);}, [serverBaseUrl, activeProfileId, auth]);

  useLayoutEffect(() => {
    showIndex(false);
    if (content.current && !location.hash) content.current.scrollTop = 0;
  }, [activeTab, location.hash, windowed]);

  useEffect(() => {
    const tabId = "settings-tab-" + activeTab;
    const id = location.hash.slice(1) || (location.state?.settingsSectionFocus === activeTab ? tabId : "");
    if (id !== tabId && !settingsControls.some((entry) => entry.id === id && entry.section === activeTab)) return;
    const container = content.current;
    const reveal = () => {
      const target = document.getElementById(id);
      if (!target || target.matches(":disabled,[aria-disabled='true']") || !target.getClientRects().length) return false;
      target.focus({ preventScroll:true });
      target.scrollIntoView({ block:"center", behavior:"instant" });
      return true;
    };
    if (reveal() || !container) return;
    const fallback = document.getElementById(tabId);
    (fallback?.getClientRects().length ? fallback : heading.current)?.focus({preventScroll:true});
    // Lazy controls may mount after the section. Never reclaim focus once the user moves.
    const initial = document.activeElement;
    const observer = new MutationObserver(() => {
      if (initial !== document.activeElement || reveal()) observer.disconnect();
    });
    observer.observe(container,{childList:true,subtree:true,attributes:true,attributeFilter:["disabled","aria-disabled"]});
    const timer = setTimeout(() => observer.disconnect(), 3000);
    return () => {clearTimeout(timer); observer.disconnect();};
  }, [activeTab, location.hash, location.key, location.state]);

  const openSetting = (result: SettingResult) => {
    showIndex(false);
    navigate({ pathname: "/settings/" + result.section, hash: result.id ? "#" + result.id : "" },
      { replace: windowed, state: { ...location.state, settingsSectionFocus: result.id ? undefined : result.section } });
  };
  
  const { 
    cachedChapters, 
    activeDownloads,
    loadCachedChapters, 
    clearAll, 
    storageUsage, 
    storageQuota 
  } = useDownloadStore();

  useEffect(() => {
    void loadCachedChapters();
  }, [loadCachedChapters]);

  const isMixedContent = useMemo(() => {
    return window.location.protocol === "https:" && localUrl.trim().startsWith("http://");
  }, [localUrl]);

  const queryClient = useQueryClient();

  const graphqlEndpoint = useMemo(() => {
    const address = validateServerBaseUrl(serverBaseUrl);
    return address.valid ? `${address.normalizedUrl}/api/graphql` : "";
  }, [serverBaseUrl]);

  const sdk = useMemo(() => graphqlEndpoint || mockMode
    ? createGraphqlClient(graphqlEndpoint, undefined, mockMode ? "demo" : "live") : undefined, [graphqlEndpoint, mockMode]);

  // Sync local state if store changes outside
  useEffect(() => {
    setLocalUrl(serverBaseUrl);
  }, [serverBaseUrl]);

  const activeProfile = useMemo(() => {
    return profiles.find(p => p.id === activeProfileId) || profiles[0];
  }, [profiles, activeProfileId]);

  const handleSelectProfile = (id: string) => {
    setActiveProfileId(id);
    queryClient.clear();
    setEditingProfileId(null);
    setIsAddingNew(false);
  };

  const reviewedAddress = (id?:string) => {
    try {
      const url = profileAddress(profileUrlInput);
      if (profiles.some(p => p.id !== id && matchesProfile(p, url))) throw Error("This address already has a profile.");
      if (id && id === managedLibraryProfileId && profiles.find(p => p.id === id)?.url !== url)
        throw Error("Desktop manages this address. Create a new profile for a different server.");
      return url;
    } catch (error) { notify((error as Error).message,"error"); }
  };

  const handleAddNewProfile = (e: FormEvent) => {
    e.preventDefault();
    if (!profileNameInput.trim() || !profileUrlInput.trim()) return;
    const url = reviewedAddress();
    if (!url) return;
    addProfile(profileNameInput.trim(), url);
    queryClient.clear();
    setProfileNameInput("");
    setProfileUrlInput("");
    setIsAddingNew(false);
  };

  const handleSaveProfileEdit = (e: FormEvent) => {
    e.preventDefault();
    if (!editingProfileId) return;
    if (!profileNameInput.trim() || !profileUrlInput.trim()) return;
    const url = reviewedAddress(editingProfileId);
    if (!url) return;
    updateProfile(editingProfileId, profileNameInput.trim(), url);
    if (editingProfileId === activeProfileId) {
      queryClient.clear();
    }
    setEditingProfileId(null);
    setProfileNameInput("");
    setProfileUrlInput("");
  };

  const startEditProfile = (p: { id: string; name: string; url: string }) => {
    setEditingProfileId(p.id);
    setProfileNameInput(p.name);
    setProfileUrlInput(p.url);
    setIsAddingNew(false);
  };

  const cancelProfileEdit = () => {
    setEditingProfileId(null);
    setIsAddingNew(false);
    setProfileNameInput("");
    setProfileUrlInput("");
  };

  // Mutation: Create Backup
  const { mutate: createBackup, isPending: creatingBackup } = useMutation({
    mutationFn: async ({scope,owner,expectedMarker}: {scope:ManualBackupScope;owner:string;expectedMarker?:string}) => {
      if (mockMode || !sdk) throw new LibraryBackupError("Connect to Suwayomi before creating a backup.");
      checkBackupOwner(owner);
      if (!expectedMarker) throw new LibraryBackupError("Reconnect before exporting this library.");
      const backup = await createLibraryBackup(sdk, serverBaseUrl, "manual", { scope,expectedMarker,check:()=>checkBackupOwner(owner) });
      checkBackupOwner(owner);
      try { await exportLibraryBackup(backup.serverBaseUrl, backup.id,()=>checkBackupOwner(owner)); }
      catch (error) { throw new LibraryBackupError(`The backup is retained in Saved backups, but export could not start. Export “${backup.fileName}” again from the list.`, { cause: error }); }
      return backup;
    },
    onMutate: () => {
      setBackupMessage({ kind: "info", text: "Saving and verifying the backup on this device…" });
    },
    onSuccess: (backup,{owner}) => {
      if (backupOwner()!==owner) return;
      if (normalizeCacheServerUrl(useSettingsStore.getState().serverBaseUrl) !== backup.serverBaseUrl) return;
      setBackupMessage({ kind: "success", text: "Backup saved and verified on this device. Export started; the retained copy is available in Saved backups." });
    },
    onError: (err,{owner}) => {
      if (backupOwner()!==owner) return;
      setBackupMessage({
        kind: "error",
        text: backupErrorMessage(err, "Failed to create a backup."),
      });
    },
  });

  // Mutation: Restore Backup
  const { mutateAsync: restoreBackup, isPending: restoringBackup } = useMutation({
    mutationKey: RESTORE_BACKUP_MUTATION_KEY,
    mutationFn: async ({ file, server, endpoint, client, marker, libraryName, selection,owner,profile }: RestoreDraft & { selection: RestoreSelection }) => {
      const checkSelectedLibrary = () => {
        checkBackupOwner(owner);
        const current = useSettingsStore.getState();
        if (current.mockMode || normalizeCacheServerUrl(current.serverBaseUrl) !== normalizeCacheServerUrl(server)) {
          throw new LibraryBackupError("The selected server changed. Select the backup again for the current server.");
        }
      };
      checkSelectedLibrary();
      checkRestoreCanStart();

      await verifyLibraryIdentity(server, { marker });
      const { restoreBackupUpload, validateBackupUpload } = await import("../api/suwayomi/backupUpload");
      checkSelectedLibrary();
      const validation = await validateBackupUpload(endpoint, file,undefined,checkSelectedLibrary);
      const { flags, sections } = selection;
      const warnings = [
        flags.includeManga && describeMissing("sources", validation.missingSources),
        flags.includeTracking && describeMissing("trackers", validation.missingTrackers),
      ].filter(Boolean).join(" ");
      checkSelectedLibrary();
      if (!await confirm({
        title: t(warnings ? "restore_confirm_missing" : "restore_confirm"),
        detail: t("restore_confirm_detail", { sections: sections.join(", "), file: file.name, library: libraryName }) + (warnings ? ` ${warnings} ${t("restore_warning_providers")}` : ""),
        confirmLabel: t(warnings ? "restore_accept_missing" : "restore_accept"),
        cancelLabel: t("cancel"),
        danger: true,
      })) return null;
      checkSelectedLibrary();
      await verifyLibraryIdentity(server, { marker });
      setBackupMessage({ kind: "info", text: "Saving and verifying a safety backup before restore…" });
      return restoreWithSafetyBackup(
        () => createLibraryBackup(client, server, "safety", {expectedMarker:marker,check:checkSelectedLibrary}),
        async (safetyBackup) => withRestoreLock(async () => {
          checkSelectedLibrary();
          if (safetyBackup.libraryId !== marker) throw new LibraryBackupError("The safety copy belongs to a different library. Restore stopped.");
          await verifyLibraryIdentity(server, { marker });
          checkSelectedLibrary();
          if (normalizeCacheServerUrl(useSettingsStore.getState().serverBaseUrl) === normalizeCacheServerUrl(server)) {
            setBackupMessage({ kind: "info", text: "Safety backup saved and verified. Restoring the selected file…" });
          }
          const retainedMarker = flags.includeManga || flags.includeClientData ? undefined : marker;
          const token = beginLibraryRestore(server, retainedMarker, {profile,originalMarker:marker});
          const restore = await restoreBackupUpload(endpoint, file, undefined, flags, checkSelectedLibrary);
          recordLibraryRestore(server, token, restore.id);
          const result = await waitForRestoreStatus((id) => {checkSelectedLibrary(); return client.GetRestoreStatus({ id }, undefined, AbortSignal.timeout(10000));}, restore.id);
          checkSelectedLibrary();
          if (result.completed) { await finishLibraryRestore(server, token,checkSelectedLibrary); checkSelectedLibrary(); if (normalizeCacheServerUrl(useSettingsStore.getState().serverBaseUrl) === normalizeCacheServerUrl(server) && !useSettingsStore.getState().mockMode) useSettingsStore.setState({ connectionStatus: "connected", errorMessage: "" }); }
          return result;
        }),
      );
    },
    onMutate: () => {
      setBackupMessage({ kind: "info", text: "Checking the backup with Suwayomi…" });
    },
    onSuccess: (restored, draft) => {
      if (draft.owner !== backupOwner()) return;
      if (!restored) { setBackupMessage(null); return; }
      const { result, safetyBackup } = restored;
      if (normalizeCacheServerUrl(useSettingsStore.getState().serverBaseUrl) !== safetyBackup.serverBaseUrl) return;
      setBackupMessage({
        kind: result.completed ? "success" : "info",
        text: result.completed
          ? `Backup restored by Suwayomi${result.status?.totalManga ? ` (${result.status.mangaProgress}/${result.status.totalManga} titles processed)` : ""}. Check titles and progress for any skipped records. The safety backup is retained in Saved backups.`
          : result.status
            ? "Restore is still running in Suwayomi. Keep the server running. The safety backup is retained in Saved backups."
            : "Suwayomi no longer has a restore result. Review the current library in Restore recovery. The safety backup is retained in Saved backups.",
      });
      if (result.completed) void queryClient.invalidateQueries();
      if (result.completed) notify("Backup restored by Suwayomi. Check your books and progress for skipped records. Your safety copy is in Saved backups.", "success");
    },
    onError: (err, draft) => {
      if (draft.owner !== backupOwner()) return;
      setBackupMessage({
        kind: "error",
        text: backupErrorMessage(err, "Failed to restore the backup."),
      });
    },
  });

  const requestBackupRestore = async (file: File) => {
    if (restoreDraft || restoringBackup) return;
    if (!sdk || mockMode) {
      setBackupMessage({ kind: "error", text: "Connect to Suwayomi before restoring a backup." });
      return;
    }
    const server = serverBaseUrl;
    const owner = backupOwner();
    const marker = progressBackend(server).libraryId;
    const validationError = await validateBackupFile(file);
    if (owner !== backupOwner()) return;
    if (validationError) {
      setBackupMessage({ kind: "error", text: validationError });
      return;
    }
    if (!marker || progressBackend(server).libraryId!==marker) {
      setBackupMessage({ kind: "error", text: "Reconnect to verify the library before restoring a backup." });
      return;
    }

    setRestoreDraft({ owner,profile:activeProfileId,file, server, endpoint: graphqlEndpoint, client: sdk, marker, libraryName: activeProfile?.name || server });
  };

  const selectRestoreSections = (selection: RestoreSelection | null) => {
    if (selection && restoreDraft) void restoreBackup({ ...restoreDraft, selection }).catch(() => undefined);
    setRestoreDraft(null);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) await requestBackupRestore(file);
  };

  const exportLibraryCsv = async () => {
    try {
      if (!sdk) throw new Error("Connect to Suwayomi before exporting the library.");
      const mangas = await fetchAllLibrary(sdk, { inLibrary: { equalTo: true } });
      const escape = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
      const rows = [["Title", "Unread chapters", "Downloaded chapters"], ...mangas.filter(Boolean).map((manga) => [manga!.title, manga!.unreadCount, manga!.downloadCount])];
      const blob = new Blob([rows.map((row) => row.map(escape).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `yomikura-library-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      notify(`${mangas.length} library titles exported.`, "success");
    } catch (error) {
      notify(`Library export failed: ${getErrorMessage(error)}`, "error");
    }
  };

  const handleExportProfiles = () => {
    try {
      const dataStr = JSON.stringify(profileList(profiles), null, 2);
      const dataUri = 'data:application/json;charset=utf-8,'+ encodeURIComponent(dataStr);
      
      const exportFileDefaultName = 'yomikura_profiles.json';
      
      const linkElement = document.createElement('a');
      linkElement.setAttribute('href', dataUri);
      linkElement.setAttribute('download', exportFileDefaultName);
      linkElement.click();
    } catch (err) {
      notify("Failed to export profiles: " + err, "error");
    }
  };

  const handleImportProfiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    e.target.value = "";
    const original = useSettingsStore.getState();
    void (async () => {
      try {
        if (file.size > 1024 * 1024) throw Error("Choose a profile file smaller than 1 MiB.");
        const incoming = profileList(JSON.parse(await file.text()));
        const merge = await confirm({title:"Import server profiles", detail: "Found " + incoming.length + " profiles. Merge adds new addresses and skips existing IDs or addresses.",confirmLabel:"Merge profiles",cancelLabel:"Review overwrite"});
        const {skipped,...plan} = importProfiles(original.profiles,incoming,merge,original.activeProfileId,managedProfileId(original));
        const changed = plan.activeProfileId !== original.activeProfileId || plan.serverBaseUrl !== original.serverBaseUrl;
        if (!merge && !await confirm({title:"Overwrite remote profiles?",detail:"The managed library stays unchanged. Active address after import — " + plan.serverBaseUrl,confirmLabel:"Overwrite profiles",danger:true})) return;
        const now = useSettingsStore.getState();
        if (original.profiles !== now.profiles || original.activeProfileId !== now.activeProfileId ||
            managedProfileId(original) !== managedProfileId(now) || original.serverBaseUrl !== now.serverBaseUrl ||
            original.mockMode !== now.mockMode) throw Error("Profiles changed. Review the import again.");
        useSettingsStore.setState({...plan,...(changed && {connectionStatus:"disconnected" as const,errorMessage:""})});
        if (changed) queryClient.clear();
        setEditingProfileId(null);
        setIsAddingNew(false);
        notify(skipped ? "Skipped " + skipped + " existing or managed profiles." : "Server profiles imported successfully.","success");
      } catch (error) {
        notify(error instanceof SyntaxError ? "Choose a valid profiles JSON file." : (error as Error).message,"error");
      }
    })();
  };

  const preferences = (
    <section className="yomi-settings" data-index={indexOpen || undefined}
      onKeyDown={event => {
        if (!event.defaultPrevented && event.key === "Escape" && indexOpen) { event.preventDefault(); showIndex(false); heading.current?.focus(); return; }
        if (event.defaultPrevented || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
        if (event.key === "/" || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k")) {
          event.preventDefault(); openIndex(true);
        }
      }}>
      <aside className="prefs-side">
        <header><img src={`identity/logo-${palette}.webp`} alt="" /><h1>{t("settings")}</h1>
          <button type="button" className="prefs-mobile yomi-icon-button" aria-label={t("close")} onClick={close}><X /></button>
        </header>
        <SettingsSearch inputRef={search} onSelect={openSetting} />
        <nav className="yomi-settings-tabs" aria-label={t("settings")}>
          {SETTINGS_TABS.map(tab => {
            const Icon = icons[tab];
            return <div key={tab}>
              {groups[tab] && <div className="prefs-caption">{groups[tab]}</div>}
              <button type="button" id={"settings-tab-" + tab} aria-current={activeTab === tab ? "page" : undefined}
                onClick={() => openSetting({ section: tab, label: t(SETTINGS_TAB_TRANSLATIONS[tab]) })}>
                <Icon aria-hidden="true" />{t(SETTINGS_TAB_TRANSLATIONS[tab])}
              </button>
            </div>;
          })}
        </nav>
        <div className="prefs-platform">{isTauri() ? <Monitor /> : <Globe />} Yomikura · {isTauri() ? "Desktop" : "Web"}</div>
      </aside>
      <header className="prefs-head">
        <button className="prefs-mobile yomi-icon-button" aria-label={t("settings")} onClick={() => openIndex(false)}><ArrowLeft /></button>
        <h2 ref={heading} tabIndex={-1}>{t(SETTINGS_TAB_TRANSLATIONS[activeTab])}</h2>
        <button className="prefs-mobile yomi-icon-button" aria-label="Find a setting" onClick={() => openIndex(true)}><Search /></button>
        <button type="button" className="yomi-icon-button" aria-label={t("close")} onClick={close}><X aria-hidden="true" /></button>
      </header>
      <div ref={content} className="yomi-settings-content">
        {activeTab === "connection" && <div className="mb-4"><SettingsStatusPanel connectionStatus={connectionStatus} mockMode={mockMode} /></div>}
        <div className="space-y-6">
          {activeTab === "connection" && (
            <div className="space-y-6">
              {/* Profiles List Card */}
              <div className="rounded-md border border-white/10 bg-ink-900 p-6 shadow-panel">
                <h2 className="text-lg font-semibold text-white flex items-center gap-2">
                  <Server className="h-5 w-5 text-yomi-jade" />
                  {t("server_profiles")}
                </h2>
                <p className="mt-2 text-sm text-slate-400">
                  Switch between local, home, or cloud Suwayomi instances.
                </p>

                {/* Profiles stack */}
                <div className="mt-6 space-y-3">
                  {profiles.map((p) => {
                    const isActive = p.id === activeProfileId;
                    return (
                      <div
                        key={p.id}
                        className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border transition ${
                          isActive
                            ? "border-yomi-jade/30 bg-yomi-jade/5"
                            : "border-white/5 bg-ink-950/30 hover:border-white/10"
                        }`}
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div className={`mt-0.5 rounded-lg p-2 ${isActive ? "bg-yomi-jade/10 text-yomi-jade" : "bg-white/5 text-slate-500"}`}>
                            <Server className="h-4 w-4" />
                          </div>
                          <div className="flex flex-col min-w-0">
                            <span className="font-semibold text-sm text-slate-200 truncate">{p.name}</span>
                            <span className="mt-0.5 truncate text-xs text-slate-400">{p.url}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 sm:justify-end">
                          {isActive ? (
                            <span className="rounded bg-yomi-jade/10 border border-yomi-jade/20 px-2 py-0.5 text-xs font-bold text-yomi-jade uppercase tracking-wider">
                              Active
                            </span>
                          ) : (
                            <button
                              onClick={() => handleSelectProfile(p.id)}
                              className="rounded bg-white/5 border border-white/5 px-2.5 py-1 text-xs font-semibold text-slate-300 hover:bg-white/10 hover:text-white transition"
                            >
                              Switch Server
                            </button>
                          )}
                          <button
                            onClick={() => startEditProfile(p)}
                            className="p-1.5 rounded hover:bg-white/5 text-slate-400 hover:text-slate-200 transition"
                            aria-label={"Edit " + p.name + " profile"} data-tooltip="Edit Profile"
                          >
                            <Edit2 className="h-4 w-4" />
                          </button>
                          <button
                            onClick={async () => {
                              if (await confirm({ title: "Delete server profile?", detail: `“${p.name}” will be removed. The server itself and its files are not changed.`, confirmLabel: "Delete profile", danger: true }) && useSettingsStore.getState().profiles.includes(p)) deleteProfile(p.id);
                            }}
                            disabled={profiles.length <= 1 || p.id === managedLibraryProfileId}
                            className="p-1.5 rounded hover:bg-red-500/10 text-slate-400 hover:text-red-400 transition disabled:opacity-30 disabled:pointer-events-none"
                            data-tooltip="Delete Profile"
                            aria-label={`Delete ${p.name} profile`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {!editingProfileId && !isAddingNew && (
                  <button
                    onClick={() => {
                      setIsAddingNew(true);
                      setProfileNameInput("");
                      setProfileUrlInput("");
                      setEditingProfileId(null);
                    }}
                    className="mt-4 flex items-center justify-center gap-1.5 rounded-lg border border-white/10 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-white/5 transition"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Server Profile
                  </button>
                )}
              </div>

              {/* Add / Edit Profile Form Card */}
              {(editingProfileId || isAddingNew) && (
                <div className="rounded-md border border-white/10 bg-ink-900 p-6 shadow-panel">
                  <h2 className="text-base font-semibold text-white flex items-center gap-2">
                    {editingProfileId ? <Edit2 className="h-4 w-4 text-yomi-jade" /> : <Plus className="h-4 w-4 text-yomi-jade" />}
                    {editingProfileId ? "Edit Server Profile" : "Add Server Profile"}
                  </h2>
                  <form onSubmit={editingProfileId ? handleSaveProfileEdit : handleAddNewProfile} className="mt-4 space-y-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label className="block pb-1.5 text-xs font-semibold text-slate-400 uppercase tracking-wider" htmlFor="profile-name">
                          Profile Name
                        </label>
                        <input
                          id="profile-name"
                          type="text"
                          required
                          placeholder="e.g. Home Server"
                          value={profileNameInput}
                          onChange={(e) => setProfileNameInput(e.target.value)}
                          className="w-full rounded bg-ink-950 border border-white/10 px-3 py-2 text-xs text-slate-300 outline-none focus:border-yomi-jade/50 transition-colors"
                        />
                      </div>
                      <div>
                        <label className="block pb-1.5 text-xs font-semibold text-slate-400 uppercase tracking-wider" htmlFor="profile-url">
                          Server URL
                        </label>
                        <input
                          id="profile-url"
                          type="url"
                          required
                          placeholder="http://localhost:4567"
                          value={profileUrlInput}
                          readOnly={!!editingProfileId && editingProfileId === managedLibraryProfileId}
                          onChange={(e) => setProfileUrlInput(e.target.value)}
                          className="w-full rounded bg-ink-950 border border-white/10 px-3 py-2 text-xs text-slate-300 outline-none focus:border-yomi-jade/50 transition-colors"
                        />
                      </div>
                    </div>
                    <div className="flex justify-end gap-2 border-t border-white/5 pt-4">
                      <button
                        type="button"
                        onClick={cancelProfileEdit}
                        className="rounded-lg border border-white/10 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-white/5 transition"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="rounded-lg bg-yomi-jade px-4 py-2 text-xs font-semibold text-ink-950 hover:bg-yomi-jade/90 transition"
                      >
                        Save Profile
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* Connection Status & Test Card for Active Profile */}
              <div className="rounded-md border border-white/10 bg-ink-900 p-6 shadow-panel">
                <h3 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
                  <Activity className="h-4.5 w-4.5 text-yomi-jade animate-pulse" />
                  {t("test_connection_for", { profile: activeProfile?.name ?? "" })}
                </h3>
                <p className="mt-1 text-xs text-slate-400">
                  Verify the reachability of the currently active Suwayomi server.
                </p>

                <div className="mt-4 flex flex-col gap-3">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center justify-between">
                    <span className="text-xs font-medium text-slate-300 break-all">{activeProfile?.url}</span>
                    <button
                      id="connection-test"
                      onClick={async (e) => {
                        e.preventDefault();
                        await testConnection();
                      }}
                      className="flex h-9 items-center justify-center gap-1.5 rounded-lg bg-yomi-jade px-4 text-xs font-semibold text-ink-950 hover:bg-yomi-jade/90 transition disabled:opacity-50 shrink-0"
                      disabled={connectionStatus === "testing"}
                    >
                      {connectionStatus === "testing" ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>{t("testing_connection")}</span>
                        </>
                      ) : (
                        <>
                          <Activity className="h-3.5 w-3.5" />
                          <span>{t("test_connection")}</span>
                        </>
                      )}
                    </button>
                  </div>

                  {activeProfile && !mockMode && activeProfile.id !== managedLibraryProfileId && <div className="flex flex-wrap items-center gap-3 text-sm">
                    <label>Connection check timeout
                      <select className="yomi-field ml-2" id="connection-timeout" value={activeProfile.probeSeconds ?? 5}
                        onChange={event => {
                          const probeSeconds = Number(event.target.value);
                          useSettingsStore.setState(state => ({profiles:state.profiles.map(p => p.id === activeProfileId ? {...p,probeSeconds} : p)}));
                        }}>
                        {[5,10,20,30].map(seconds => <option key={seconds} value={seconds}>{seconds} seconds</option>)}
                      </select>
                    </label>
                    <label className="flex items-center gap-2"><input type="checkbox" id="connection-retry" checked={activeProfile.retryProbe === true}
                      onChange={event => {
                        const retryProbe = event.target.checked;
                        useSettingsStore.setState(state => ({profiles:state.profiles.map(p => p.id === activeProfileId ? {...p,retryProbe} : p)}));
                      }} />Retry a failed connection check once</label>
                  </div>}

                  {isMixedContent && (
                    <div className="mt-2 flex items-start gap-3 rounded-md border border-amber-500/20 bg-amber-500/10 p-3 text-xs text-amber-400">
                      <ServerCrash className="mt-0.5 h-4.5 w-4.5 shrink-0 text-amber-400" />
                      <div>
                        <p className="font-semibold text-amber-300">Mixed Content Warning</p>
                        <p className="mt-1 leading-relaxed opacity-90">
                          You are accessing Yomikura securely via <strong>HTTPS</strong>, but your server URL is configured with <strong>HTTP</strong>. 
                          Web browsers block insecure API requests from secure pages. To resolve this:
                        </p>
                        <ul className="list-disc pl-5 mt-2 space-y-1 opacity-90">
                          <li>Configure HTTPS on your Suwayomi server and enter a secure <code>https://</code> URL.</li>
                          <li>Or access Yomikura via an insecure local <code>http://</code> address (e.g. <code>http://localhost:5173</code>).</li>
                        </ul>
                      </div>
                    </div>
                  )}

                  {connectionStatus === "error" && errorMessage && (
                    <div className="mt-2 flex items-start gap-3 rounded-md border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-400">
                      <ServerCrash className="mt-0.5 h-4.5 w-4.5 shrink-0" />
                      <div>
                        <p className="font-semibold text-red-300">{t("connection_failed")}</p>
                        <p lang="en" className="mt-1">{errorMessage}</p>
                      </div>
                    </div>
                  )}
                  {connectionStatus === "error" && <Suspense fallback={null}><SupportReport stage="connection" /></Suspense>}

                  {connectionStatus === "connected" && (
                    <div className="mt-2 flex items-start gap-3 rounded-md border border-yomi-jade/20 bg-yomi-jade/10 p-3 text-xs text-yomi-jade">
                      <CheckCircle2 className="mt-0.5 h-4.5 w-4.5 shrink-0" />
                      <div>
                        <p className="font-semibold text-yomi-jade">{t("connection_success")}</p>
                        <p className="mt-1 opacity-90">{t("connection_available")}</p>
                      </div>
                    </div>
                  )}
                </div>
                {!mockMode && graphqlEndpoint && activeProfileId !== managedLibraryProfileId &&
                  <Suspense fallback={null}><DesktopSignIn key={activeProfileId + serverBaseUrl} profileId={activeProfileId} address={serverBaseUrl} /></Suspense>}
              </div>

              <Suspense fallback={null}><LibraryIdentityPanel key={serverBaseUrl} /></Suspense>
              {/* Portability: Backup Server Profiles */}
              <div className="rounded-md border border-white/10 bg-ink-900 p-6 shadow-panel">
                <h3 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
                  <Download className="h-4.5 w-4.5 text-yomi-jade" />
                  Portability: Backup Server Profiles
                </h3>
                <p className="mt-1 text-xs text-slate-400">
                  Export your Yomikura connection profiles to share them across devices, or import a previously exported backup file.
                </p>
                <div className="mt-4 flex flex-col sm:flex-row gap-3">
                  <button
                    onClick={handleExportProfiles}
                    className="flex-1 flex items-center justify-center gap-2 rounded-lg bg-yomi-jade px-4 py-2.5 text-xs font-semibold text-ink-950 hover:bg-yomi-jade/90 transition"
                  >
                    <Download className="h-4 w-4" />
                    Export Profiles
                  </button>
                  <label className="flex-1 flex items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/5 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer transition">
                    <Upload className="h-4 w-4" />
                    Import Profiles
                    <input
                      type="file"
                      accept=".json"
                      onChange={handleImportProfiles}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
            </div>
          )}

          {activeTab === "appearance" && <AppearanceSettingsPanel />}

          {activeTab === "reader" && <ReaderSettingsPanel />}
          {activeTab === "library" && <LibrarySettingsPanel />}
          {activeTab === "statistics" && (
            <Suspense fallback={<p role="status">Opening statistics…</p>}>
              <ReadingInsights embedded />
            </Suspense>
          )}
          {activeTab === "privacy" && <PrivacySettingsPanel />}
          {activeTab === "browse" && <BrowseSettingsPanel />}

          {activeTab === "backup" && (
            <BackupSettingsPanel
              key={JSON.stringify([serverBaseUrl,activeProfileId,auth,storageOwner?.libraryId])}
              backupMessage={backupMessage}
              creatingBackup={creatingBackup}
              restoringBackup={restoringBackup}
              createBackup={scope=>createBackup({scope,owner:backupOwner(),expectedMarker:storageOwner?.libraryId})}
              handleFileChange={handleFileChange}
              exportLibraryCsv={() => void exportLibraryCsv()}
              restoreSavedBackup={requestBackupRestore}
            />
          )}

          {activeTab === "offline" && (
            <><StorageLocations chapters={cachedChapters} /><DownloadSettingsPanel /><OfflineSettingsPanel
              cachedChapters={cachedChapters}
              pendingJobs={Object.keys(activeDownloads).length}
              storageUsage={storageUsage}
              storageQuota={storageQuota}
              clearAll={async () => { if (!storageOwner || !isCurrentProgressBackend(storageOwner) || useSettingsStore.getState().activeProfileId!==activeProfileId) { notify("Library changed. Review storage again.", "error"); return; } await clearAll(storageOwner).catch((error) => { notify(error instanceof Error ? error.message : "Saved chapters could not be cleared.", "error"); }); }}
              deleteChapter={async chapter=>{
                if (!storageOwner) return;
                try {
                  const { deleteCachedChapter } = await import("../api/suwayomi/offlineCache");
                  await deleteCachedChapter(storageOwner.serverBaseUrl,chapter.id,storageOwner.isDemo,storageOwner.libraryId??"",{
                    expected:chapter, check:()=>{
                      if (!isCurrentProgressBackend(storageOwner) || useSettingsStore.getState().activeProfileId!==activeProfileId)
                        throw Error("Library changed. Review storage again.");
                    },
                  });
                  await useDownloadStore.getState().loadCachedChapters();
                } catch(error){notify(error instanceof Error ? error.message : "Saved chapter could not be removed.","error");}
              }}
              confirm={confirm}
              /><EarlierLibraryData /></>
          )}

          {activeTab === "advanced" && <AdvancedSettingsPanel />}

          {activeTab === "about" && <AboutSettingsPanel />}
          {restoreDraft && <Suspense fallback={<p role="status">{t("opening_restore_options")}</p>}>
            <RestoreBackupDialog fileName={restoreDraft.file.name} onSelect={selectRestoreSections} />
          </Suspense>}
        </div>

      </div>
    </section>
  );
  return windowed ? <div className="yomi-settings-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
    <div {...modal} className="yomi-settings-window" role="dialog" aria-modal="true" aria-label={t("settings")}>{preferences}</div>
  </div> : <div className="yomi-settings-window prefs-direct">{preferences}</div>;
}

export default SettingsPage;
