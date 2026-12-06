import type { ComponentType } from "react";
import type { TranslationKey } from "../locales/translations";
import {
  Clock3,
  Compass,
  Library,
  History,
  Settings,
  Download,
  ChartNoAxesCombined,
} from "lucide-react";

export type NavItem = {
  label: TranslationKey;
  path: string;
  icon: ComponentType<{ className?: string }>;
};

export const primaryNav: NavItem[] = [
  { label: "library", path: "/library", icon: Library },
  { label: "discover", path: "/browse/sources", icon: Compass },
  { label: "updates", path: "/updates", icon: Clock3 },
  { label: "downloads", path: "/downloads", icon: Download },
];

export const browseNav: NavItem[] = [];

export const utilityNav: NavItem[] = [
  { label: "history", path: "/history", icon: History },
  { label: "statistics", path: "/statistics", icon: ChartNoAxesCombined },
  { label: "settings", path: "/settings", icon: Settings },
];
