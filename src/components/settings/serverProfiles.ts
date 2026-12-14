import {validateServerBaseUrl} from "../../config/server";
import type {ServerProfile} from "../../stores/useSettingsStore";

export function profileAddress(input: string) {
  const result = validateServerBaseUrl(input);
  if (!result.valid) throw Error(result.message);
  return result.normalizedUrl.replace(/\/+$/, "");
}

// Keep a blank recovery slot or an old invalid address from blocking repair.
export function matchesProfile(profile: ServerProfile, url: string) {
  const result = validateServerBaseUrl(profile.url);
  return result.valid && result.normalizedUrl.replace(/\/+$/, "") === url;
}

// Profile files describe addresses only. Never serialize session or device settings.
export function profileList(input: unknown): ServerProfile[] {
  if (!Array.isArray(input) || !input.length) throw Error("Choose a nonempty server profile list.");
  const ids = new Set<string>(), addresses = new Set<string>();
  return input.map(row => {
    if (!row || typeof row.id !== "string" || !row.id.trim() || typeof row.name !== "string" ||
        !row.name.trim() || typeof row.url !== "string") throw Error("Every profile needs an ID, name and server address.");
    const id = row.id.trim(), url = profileAddress(row.url);
    if (ids.has(id) || addresses.has(url)) throw Error("The list contains duplicate profile IDs or server addresses.");
    ids.add(id);
    addresses.add(url);
    return {id, name:row.name.trim(), url};
  });
}

export function importProfiles(existing: ServerProfile[], incoming: ServerProfile[], merge: boolean,
  active: string, managed: string | null) {
  const owner = existing.find(p => p.id === managed);
  const profiles = merge ? [...existing] : owner ? [owner] : [];
  let skipped = 0;
  for (const p of incoming) {
    if (p.id === managed || profiles.some(old => old.id === p.id || matchesProfile(old, p.url))) {
      skipped++;
      continue;
    }
    profiles.push(p);
  }
  if (!profiles.length || !merge && skipped === incoming.length)
    throw Error("No remote profiles to import. The managed library stays on this device.");
  const selected = profiles.find(p => p.id === active) ?? profiles[0];
  return {profiles, activeProfileId: selected.id, serverBaseUrl: selected.url, skipped};
}
