import type { TranslationKey } from "../locales/translations";

// Only allow destination names. Never put IDs, search drafts, accounts or book titles in browser history.
export function destinationTitle(pathname: string): TranslationKey | undefined {
  const [, route, detail] = pathname.split("/");
  switch (route) {
    case "library": case "downloads": case "history": case "statistics": case "settings": case "updates":
      return route;
    case "browse": return detail === "extensions" || detail === "extension-repos" ? "extensions" : "discover";
    case "extensions": return "extensions";
    case "manga": return "nav_details";
    case "reader": return "reader";
    case "upcoming": return "nav_upcoming";
    case "setup": return "setup_title";
  }
}
