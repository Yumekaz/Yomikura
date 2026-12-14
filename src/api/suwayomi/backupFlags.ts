import type { RestoreFlags } from "./backupUpload";

export const libraryFlags: RestoreFlags = {
  includeManga:true, includeCategories:true, includeChapters:true, includeTracking:true,
  includeHistory:true, includeServerSettings:false, includeClientData:false,
};
export const archiveSections = [
  ["includeManga", "Books"],
  ["includeCategories", "Collection memberships"],
  ["includeChapters", "Chapter progress and bookmarks"],
  ["includeHistory", "Reading history"],
  ["includeTracking", "Tracker links"],
  ["includeClientData", "Client metadata"],
  ["includeServerSettings", "Server settings"],
] as const;

export function backupFlags(selection: RestoreFlags): RestoreFlags {
  const flags = {...libraryFlags};
  for (const [key] of archiveSections) flags[key] = selection[key] === true;
  if (!flags.includeManga) {
    flags.includeChapters = flags.includeTracking = flags.includeHistory = false;
  }
  if (!flags.includeManga && !flags.includeCategories && !flags.includeClientData && !flags.includeServerSettings)
    throw Error("Choose at least one section to back up.");
  return flags;
}

export function describeSections(flags: RestoreFlags) {
  return archiveSections.filter(([key]) => flags[key]).map(([key,label]) =>
    key === "includeCategories" && !flags.includeManga ? "Collections" : label).join(", ");
}
