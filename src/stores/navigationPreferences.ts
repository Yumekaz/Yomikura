// Persist route identifiers, never arbitrary URLs or book/search data.
export const destinations = ["library", "updates", "history", "discover", "downloads"] as const;
export type Destination = typeof destinations[number];
export const startRoutes: Record<Destination, string> = {
  library: "/library", updates: "/updates", history: "/history", discover: "/browse/sources", downloads: "/downloads",
};
export interface NavigationPreferences {
  start: Destination;
  compact: Destination[];
  right: boolean;
  labels: boolean;
  quick: boolean;
}
export const defaultNavigation: NavigationPreferences = {
  start: "library", compact: ["library", "discover", "updates", "downloads"],
  right: false, labels: true, quick: true,
};

export function normalizeNavigation(value?: Partial<NavigationPreferences>): NavigationPreferences {
  const compact = value?.compact;
  return {
    start: value?.start && destinations.includes(value.start) ? value.start : "library",
    compact: Array.isArray(compact) && compact.length === 4 && new Set(compact).size === 4 &&
      compact.every(item => destinations.includes(item)) ? [...compact] : [...defaultNavigation.compact],
    right: value?.right === true, labels: value?.labels !== false, quick: value?.quick !== false,
  };
}

export function placeTab(tabs: Destination[], slot: number, next: Destination) {
  const updated = [...tabs];
  const prior = tabs.indexOf(next);
  if (prior >= 0) updated[prior] = tabs[slot];
  updated[slot] = next;
  return updated;
}
