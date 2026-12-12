import { LibraryRefresh, PullPreference } from "../../components/library/RefreshActions";
import { useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { ArrowUp, ChevronDown, FolderEdit, Grid2X2, List, ListChecks, MoreHorizontal, Shuffle, SlidersHorizontal, X } from "lucide-react";
import { ThemedSelect } from "../../components/ui/ThemedSelect";
import { LibraryUpdateButton } from "../../components/library/LibraryUpdateButton";
import { useSettingsStore, type LibrarySortMode, type LibraryViewMode } from "../../stores/useSettingsStore";
import { useTranslation } from "../../hooks/useTranslation";
import type { LibraryFilterSet } from "../../stores/experiencePreferences";
import { activeLibraryFilterCount } from "./libraryPreferences";
import { LibraryFilterChoices } from "./LibraryFilterChoices";
import { LibraryToolbarPanel } from "./LibraryToolbarPanel";

export interface Category { id: string | number; name: string }
interface LibraryFiltersProps {
  search: ReactNode;
  bookDetails: ReactNode;
  detailFilters: number;
  onClearDetails: () => void;
  filterChoices: LibraryFilterSet;
  onFilterChoicesChange: (value: LibraryFilterSet) => void;
  perCategorySort: boolean;
  onPerCategorySortChange: (enabled: boolean) => void;
  downloadCounts?: Partial<Record<string, number>>;
  serverAvailable?: boolean;
  filtered: boolean;
  categories: Category[];
  activeCategoryId: string | number | null;
  onCategorySelect: (id: string | number | null) => void;
  onManageCategories: () => void;
  onPickBook: () => void;
  isSelectMode?: boolean;
  selectedCount?: number;
  hiddenSelectionCount?: number;
  allVisibleSelected?: boolean;
  hasVisibleBooks?: boolean;
  onSelectAll?: () => void;
  onCancelSelect?: () => void;
  onStartSelect?: () => void;
  viewMode: LibraryViewMode;
  sortMode: LibrarySortMode;
  sortDescending: boolean;
  onViewModeChange: (mode: LibraryViewMode) => void;
  onSortModeChange: (mode: LibrarySortMode) => void;
  onSortDirectionChange: (descending: boolean) => void;
}

type Panel = "filters" | "display" | "actions";

export function LibraryFilters(props: LibraryFiltersProps) {
  const { t } = useTranslation();
  const [panel, setPanel] = useState<Panel | null>(props.detailFilters ? "filters" : null);
  const toolbarRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const toolbar = toolbarRef.current;
    if (!toolbar) return;
    const updateScrollState = () => toolbar.toggleAttribute("data-scrolled", window.scrollY > 0);
    updateScrollState();
    window.addEventListener("scroll", updateScrollState, { passive: true });
    return () => window.removeEventListener("scroll", updateScrollState);
  }, [props.isSelectMode]);
  useLayoutEffect(() => {
    const strip = toolbarRef.current?.querySelector(".collection-strip");
    const tab = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (strip && tab) {
      const box = tab.getBoundingClientRect(), parent = strip.getBoundingClientRect();
      if (box.left < parent.left || box.right > parent.right) strip.scrollLeft += box.left - parent.left - (parent.width - box.width) / 2;
    }
  }, [props.activeCategoryId, props.categories, props.isSelectMode]);
  const setOpen = (name: Panel) => (open: boolean) => setPanel(current => open ? name : current === name ? null : current);
  const runAction = (action?: () => void) => (event: MouseEvent<HTMLButtonElement>) => {
    event.currentTarget.closest(".yomi-toolbar-anchor")?.querySelector("button")?.focus({ preventScroll: true });
    setPanel(null);
    action?.();
  };
  const coverDensity = useSettingsStore(state => state.coverDensity);
  const setCoverDensity = useSettingsStore(state => state.setCoverDensity);
  const filterCount = activeLibraryFilterCount(props.filterChoices) + props.detailFilters;

  if (props.isSelectMode) return <div className="yomi-selection-bar flex-wrap">
    <button className="yomi-icon-button" onClick={props.onCancelSelect} aria-label="Cancel selection"><X /></button>
    <div><strong role="status">{props.selectedCount} selected{props.hiddenSelectionCount ? " · " + props.hiddenSelectionCount + " hidden and excluded from actions" : ""}</strong><p className="mt-1 text-xs text-slate-400">Shift-click or press Shift+Space to select a range.</p></div>
    {props.search}
    <div className="ml-auto flex gap-2"><button className="yomi-button yomi-button-secondary" onClick={props.onSelectAll} disabled={!props.hasVisibleBooks}>{props.allVisibleSelected ? "Deselect visible" : "Select visible"}</button><button className="yomi-button yomi-button-primary" onClick={props.onCancelSelect}>Done</button></div>
  </div>;

  const shortcuts = [["", "All"], ["smart:reading", t("reading")], ["smart:plan_to_read", t("plan_to_read")]];
  const savedViews = [
    ["smart:downloaded", t("downloaded")],
    ["smart:on_device", "On this device"],
    ["smart:on_server", "On server"],
  ];

  return <div ref={toolbarRef} className="yomi-library-tools">
    <div className="yomi-shelf-controls">
      {props.search}
      <div className="yomi-shelf-sort">
        <ThemedSelect className="yomi-shelf-sort-select" aria-label="Sort library" value={props.sortMode}
          onValueChange={(value) => props.onSortModeChange(value as LibrarySortMode)}>
          <option value="title">Title</option><option value="unread">Unread</option><option value="status">Reading status</option>
          <option value="last_read">Last read</option><option value="latest_update">Latest chapter</option>
          <option value="date_added">Date added</option><option value="total_chapters">Total chapters</option>
        </ThemedSelect>
        <button type="button" className="yomi-toolbar-button yomi-sort-direction" aria-label={props.sortDescending ? "Sort ascending" : "Sort descending"}
          data-tooltip="" onClick={() => props.onSortDirectionChange(!props.sortDescending)}>
          <ArrowUp data-descending={props.sortDescending || undefined} aria-hidden="true" />
        </button>
      </div>

      <LibraryToolbarPanel label="Filters" open={panel === "filters"} onOpenChange={setOpen("filters")} panelClass="yomi-toolbar-filter-panel"
        tooltip={filterCount ? "Filters · " + filterCount + " active" : "Filters"}
        trigger={<><SlidersHorizontal aria-hidden="true" /><span className="yomi-toolbar-label">Filters</span>{filterCount > 0 && <span className="yomi-toolbar-filter-count" aria-hidden="true">{filterCount}</span>}<ChevronDown className="yomi-toolbar-caret" aria-hidden="true" /></>}>
        <LibraryFilterChoices value={props.filterChoices} onChange={props.onFilterChoicesChange}
          perCategorySort={props.perCategorySort} onPerCategorySortChange={props.onPerCategorySortChange}
          detailFilters={props.detailFilters} onClearDetails={props.onClearDetails}>{props.bookDetails}</LibraryFilterChoices>
      </LibraryToolbarPanel>

      <LibraryToolbarPanel label="Display" open={panel === "display"} onOpenChange={setOpen("display")}
        trigger={<>{props.viewMode === "grid" ? <Grid2X2 aria-hidden="true" /> : <List aria-hidden="true" />}<span className="yomi-toolbar-label">Display</span><ChevronDown className="yomi-toolbar-caret" aria-hidden="true" /></>}>
        <header className="yomi-toolbar-panel-heading"><strong>Display</strong></header>
        <div className="yomi-display-choices">
          <fieldset><legend>Layout</legend><div className="yomi-toolbar-segment">
            <button type="button" aria-label="Grid view" aria-pressed={props.viewMode === "grid"} onClick={() => props.onViewModeChange("grid")}>Grid</button>
            <button type="button" aria-label="List view" aria-pressed={props.viewMode === "list"} onClick={() => props.onViewModeChange("list")}>List</button>
          </div></fieldset>
          {props.viewMode === "grid" && <fieldset><legend>Cover size</legend><div className="yomi-toolbar-segment">
            {(["compact", "normal", "spacious"] as const).map(density => <button type="button" key={density}
              aria-pressed={coverDensity === density} onClick={() => setCoverDensity(density)}>{density[0].toUpperCase() + density.slice(1)}</button>)}
          </div></fieldset>}
        </div>
      </LibraryToolbarPanel>

      <LibraryToolbarPanel label="Library actions" open={panel === "actions"} onOpenChange={setOpen("actions")}
        trigger={<MoreHorizontal aria-hidden="true" />}>
        <header className="yomi-toolbar-panel-heading"><strong>Library actions</strong></header>
        <div className="yomi-toolbar-actions">
          <button type="button" onClick={runAction(props.onManageCategories)}><FolderEdit aria-hidden="true" />Manage collections</button>
          <button type="button" onClick={runAction(props.onStartSelect)} disabled={!props.hasVisibleBooks}><ListChecks aria-hidden="true" />Select books</button>
          <button type="button" onClick={runAction(props.onPickBook)} disabled={!props.hasVisibleBooks}><Shuffle aria-hidden="true" />Surprise me</button>
          <LibraryUpdateButton global />
          <PullPreference />
        </div>
      </LibraryToolbarPanel>
    </div>
    <div className="yomi-shelf-collection">
      {props.serverAvailable && <div className="collection-strip" role="group" aria-label="Library views">
        {[shortcuts[0], ...props.categories.map(c => [String(c.id), shortcuts.some(([, label]) => label === c.name) ? c.name + " · Collection" : c.name]), ...shortcuts.slice(1)].map(([id, label]) => (
          <button type="button" key={id} aria-pressed={String(props.activeCategoryId ?? "") === id} data-tooltip={label}
            onClick={() => props.onCategorySelect(id || null)}>{label}</button>
        ))}
      </div>}
      <LibraryRefresh active={props.activeCategoryId} categories={props.categories} filtered={props.filtered} button />
      <ThemedSelect aria-label="Collection" id="library-collection" className="yomi-collection-select" value={props.activeCategoryId ?? ""}
        onValueChange={(value) => props.onCategorySelect(value || null)}>
        <option value="">All books</option>
        <optgroup label={t("reading_status")}>
          {shortcuts.slice(1).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          <option value="smart:completed">{t("completed")}</option>
        </optgroup>
        <optgroup label="Saved books">{savedViews.map(([id, name]) => <option key={id} value={id} disabled={id === "smart:on_server" && props.serverAvailable === false}>
          {name}{props.downloadCounts?.[id] !== undefined && <span aria-hidden="true" className="yomi-collection-count"> {props.downloadCounts[id]}</span>}
        </option>)}</optgroup>
        {props.categories.length > 0 && <optgroup label="Collections">{props.categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</optgroup>}
      </ThemedSelect>
    </div>
  </div>;
}
