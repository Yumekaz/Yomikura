import type { TranslationKey } from "../locales/translations";
import {
  Newspaper,
  Compass,
  Library,
  History,
  Settings,
  Download,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  label: TranslationKey;
  path: string;
  icon: LucideIcon;
};

const library: NavItem = { label: "library", path: "/library", icon: Library };
const discover: NavItem = { label: "discover", path: "/browse/sources", icon: Compass };
const updates: NavItem = { label: "updates", path: "/updates", icon: Newspaper };
const downloads: NavItem = { label: "downloads", path: "/downloads", icon: Download };
const history: NavItem = { label: "history", path: "/history", icon: History };
export const settingsNav: NavItem = { label: "settings", path: "/settings", icon: Settings };

export const primaryNav = [library, discover, updates, downloads];
export const desktopNav = [library, updates, history, discover, downloads];

export const browseNav: NavItem[] = [];

export const utilityNav = [history, settingsNav];
