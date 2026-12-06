import pkg from "../../package.json";

/** Single source of truth for the app version shown in UI. */
export const APP_VERSION = pkg.version;

export const APP_RELEASE_CHANNEL = resolveReleaseChannel(import.meta.env.VITE_YOMIKURA_RELEASE_CHANNEL);

export function resolveReleaseChannel(value: unknown) {
  return value === "stable" || value === "preview" ? value : "development";
}
