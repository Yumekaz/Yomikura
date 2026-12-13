import { groupLabels, type Grouping } from "./libraryFacets";
import { CollectionBar, CollectionPicker, type Shelf } from "./CollectionBar";
import { LibraryRefresh, PullPreference } from "../../components/library/RefreshActions";
import { useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { ArrowUp, FolderEdit, Grid2X2, List, ListChecks, MoreHorizontal, Shuffle, SlidersHorizontal, X } from "lucide-react";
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
  groupViews: Shelf[];
  grouping: Grouping;
  onGroupChange: (value: Grouping) => void;
  canScope: boolean;
  shuffle: () => void;
  search: ReactNode;
  count: number;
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
    const updateScrollState = () => {
      toolbar.toggleAttribute("data-scrolled", window.scrollY > 0);
      toolbar.toggleAttribute("data-deep", window.scrollY > 190);
    };
    updateScrollState();
    window.addEventListener("scroll", updateScrollState, { passive: true });
    return () => window.removeEventListener("scroll", updateScrollState);
  }, [props.isSelectMode]);
  const setOpen = (name: Panel) => (open: boolean) => setPanel(current => open ? name : current === name ? null : current);
  const runAction = (action?: () => void) => (event: MouseEvent<HTMLButtonElement>) => {
    event.currentTarget.closest(".yomi-toolbar-anchor")?.querySelector("button")?.focus({ preventScroll: true });
    setPanel(null);
    action?.();
  };
  const coverDensity = useSettingsStore(state => state.coverDensity);
  const setCoverDensity = useSettingsStore(state => state.setCoverDensity);
  const { experience, updateExperience } = useSettingsStore();
  const filterCount = activeLibraryFilterCount(props.filterChoices) + props.detailFilters;

  if (props.isSelectMode) return <div className="yomi-selection-bar flex-wrap">
    <button className="yomi-icon-button" onClick={props.onCancelSelect} aria-label="Cancel selection"><X /></button>
    <div><strong role="status">{props.selectedCount} selected{props.hiddenSelectionCount ? " · " + props.hiddenSelectionCount + " hidden and excluded from actions" : ""}</strong><p className="mt-1 text-xs text-slate-400">Shift-click or press Shift+Space to select a range.</p></div>
    {props.search}
    <div className="ml-auto flex gap-2"><button className="yomi-button yomi-button-secondary" onClick={props.onSelectAll} disabled={!props.hasVisibleBooks}>{props.allVisibleSelected ? "Deselect visible" : "Select visible"}</button><button className="yomi-button yomi-button-primary" onClick={props.onCancelSelect}>Done</button></div>
  </div>;

  const reading = t("reading_status");
  const smart = [
    {id:"smart:reading",name:t("reading"),group:reading},
    {id:"smart:plan_to_read",name:t("plan_to_read"),group:reading},
    {id:"smart:completed",name:t("completed"),group:reading},
  ];
  const saved = [
    {id:"smart:downloaded",name:t("downloaded"),group:"Saved books"},
    {id:"smart:on_device",name:"On this device",group:"Saved books"},
    {id:"smart:on_server",name:"On server",group:"Saved books",disabled:!props.serverAvailable},
  ];
  const custom = props.categories.map(c => ({id:String(c.id),name:c.name,group:"Collections"}));
  const all = {id:"",name:"All books"};
  const views: Shelf[] = [{id:"",name:"All"},...custom.map(c => smart.some(v => v.name===c.name) || c.name==="All" ? {...c,name:c.name+" · Collection"} : c),
    ...smart,...saved.filter(v=>!v.disabled)];
  const shared = {active:String(props.activeCategoryId ?? ""),select:props.onCategorySelect,counts:props.downloadCounts ?? {}};
  return <div ref={toolbarRef} className="yomi-library-tools">
    <CollectionBar {...shared} views={props.grouping === "collections" ? views : [views[0], ...props.groupViews]} />
    <div className="yomi-shelf-controls">
      <CollectionPicker {...shared} views={[all,...props.groupViews,...smart,...saved,...custom]} manage={props.serverAvailable ? props.onManageCategories : undefined} />
      <small className="shelf-total">{props.count} {props.count === 1 ? "title" : "titles"}</small>
      <div className="shelf-find">{props.search}</div>
      <LibraryRefresh active={props.activeCategoryId} categories={props.categories} filtered={props.filtered} button />
      <div className="yomi-shelf-sort">
        <ThemedSelect className="yomi-shelf-sort-select" aria-label="Sort library" value={props.sortMode}
          onValueChange={(value) => props.onSortModeChange(value as LibrarySortMode)}>
          <option value="title">Title</option><option value="unread">Unread</option><option value="status">Reading status</option>
          <option value="last_read">Last read</option><option value="latest_update">Latest chapter</option>
          <option value="last_fetched">Last fetched</option><option value="shuffle">Shuffle</option>
          <option value="date_added">Date added</option><option value="total_chapters">Total chapters</option>
        </ThemedSelect>
        <button type="button" className="yomi-toolbar-button yomi-sort-direction" aria-label={props.sortDescending ? "Sort ascending" : "Sort descending"}
          data-tooltip="" onClick={() => props.onSortDirectionChange(!props.sortDescending)}>
          <ArrowUp data-descending={props.sortDescending || undefined} aria-hidden="true" />
        </button>
      </div>

      <LibraryToolbarPanel label="Filters" open={panel === "filters"} onOpenChange={setOpen("filters")} panelClass="yomi-toolbar-filter-panel"
        tooltip={filterCount ? "Filters · " + filterCount + " active" : "Filters"}
        trigger={<><SlidersHorizontal aria-hidden="true" /><span className="yomi-toolbar-label">Filters</span>{filterCount > 0 && <span className="yomi-toolbar-filter-count" aria-hidden="true">{filterCount}</span>}</>}>
        <LibraryFilterChoices canScope={props.canScope} value={props.filterChoices} onChange={props.onFilterChoicesChange}
          perCategorySort={props.perCategorySort} onPerCategorySortChange={props.onPerCategorySortChange}
          detailFilters={props.detailFilters} onClearDetails={props.onClearDetails}>{props.bookDetails}</LibraryFilterChoices>
      </LibraryToolbarPanel>

      <LibraryToolbarPanel label="Display" open={panel === "display"} onOpenChange={setOpen("display")}
        trigger={<>{props.viewMode === "grid" ? <Grid2X2 aria-hidden="true" /> : <List aria-hidden="true" />}</>}>
        <header className="yomi-toolbar-panel-heading"><strong>Display</strong></header>
        <div className="yomi-display-choices">
          <label className="text-xs text-slate-300">Group tabs by
            <ThemedSelect className="yomi-field mt-1 w-full" aria-label="Group tabs by" value={props.grouping}
              onValueChange={value => props.onGroupChange(value as Grouping)}>
              {Object.entries(groupLabels).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
            </ThemedSelect>
          </label>
          <fieldset><legend>Layout</legend><div className="yomi-toolbar-segment">
            <button type="button" aria-label="Grid view" aria-pressed={props.viewMode === "grid"} onClick={() => props.onViewModeChange("grid")}>Grid</button>
            <button type="button" aria-label="List view" aria-pressed={props.viewMode === "list"} onClick={() => props.onViewModeChange("list")}>List</button>
          </div></fieldset>
          {props.viewMode === "grid" && <fieldset><legend>Cover size</legend><div className="yomi-toolbar-segment">
            {(["compact", "normal", "spacious"] as const).map(density => <button type="button" key={density}
              aria-pressed={coverDensity === density} onClick={() => setCoverDensity(density)}>{density[0].toUpperCase() + density.slice(1)}</button>)}
          </div></fieldset>}
          {props.viewMode === "grid" && <label className="yomi-filter-sort-setting"><input type="checkbox" checked={!experience.hideUnreadBadge}
            onChange={e => updateExperience({ hideUnreadBadge: !e.target.checked })} />Unread badges on covers</label>}
        </div>
      </LibraryToolbarPanel>

      <LibraryToolbarPanel label="Library actions" open={panel === "actions"} onOpenChange={setOpen("actions")}
        trigger={<MoreHorizontal aria-hidden="true" />}>
        <header className="yomi-toolbar-panel-heading"><strong>Library actions</strong></header>
        <div className="yomi-toolbar-actions">
          <button type="button" onClick={runAction(props.onManageCategories)}><FolderEdit aria-hidden="true" />Manage collections</button>
          <button type="button" onClick={runAction(props.onStartSelect)} disabled={!props.hasVisibleBooks}><ListChecks aria-hidden="true" />Select books</button>
          <button type="button" onClick={runAction(props.onPickBook)} disabled={!props.hasVisibleBooks}><Shuffle aria-hidden="true" />Surprise me</button>
          {props.sortMode === "shuffle" && <button type="button" onClick={runAction(props.shuffle)}><Shuffle />Shuffle again</button>}
          <LibraryUpdateButton global />
          <PullPreference />
        </div>
      </LibraryToolbarPanel>
    </div>
  </div>;
}
