import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import type { ExperiencePreferences } from "../../stores/experiencePreferences";
import type { SourceSummary } from "./sourceGroups";

export function sourceScope(backend: ProgressBackend, profile: string) {
  return JSON.stringify([profile, backend.key, backend.libraryId]);
}
export function directoryKey(backend: ProgressBackend, profile: string) {
  return JSON.stringify([profile, backend.key]);
}
export function collectionKey(scope: string, sourceId: unknown) {
  return JSON.stringify([scope, String(sourceId)]);
}
export function sourceVisible(source: SourceSummary, visibility: string[]) {
  if (visibility.includes("hide:" + source.id)) return false;
  return source.lang === "localsourcelang" || !visibility.some(value => value.startsWith("lang:")) ||
    visibility.includes("lang:" + source.lang);
}

type Category = { id: number; name: string; default?: boolean };
export function suggestedCategories(categories: Category[], preferred?: ExperiencePreferences["sourceCollections"][string]) {
  if (!preferred) return categories.filter(c => c.default && c.id > 0).map(c => c.id);
  if (preferred.id === 0) return [];
  const category = categories.find(c => c.id === preferred.id && c.name === preferred.name);
  return category ? [category.id] : null;
}
