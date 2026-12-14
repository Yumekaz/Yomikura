import { useQuery } from "@tanstack/react-query";
import { isTauri } from "../stores/useSettingsStore";

export type DiskLocation = { path: string; availableBytes: number | null };
type Locations = {
  app: DiskLocation | null;
  profile: DiskLocation | null;
  defaultLibrary: DiskLocation | null;
  portable: DiskLocation | null;
  runningLibrary: DiskLocation | null;
};

/** Display only. Never authorize setup, migration or deletion from a preview. */
export function useStorageLocations() {
  return useQuery({
    queryKey: ["desktop-storage-locations"],
    enabled: isTauri(),
    retry: false,
    gcTime: 0,
    queryFn: async () => {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<Locations>("desktop_storage_locations");
    },
  });
}

export function storageSize(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  const scale = Math.min(4, Math.floor(Math.log2(bytes) / 10));
  return Number((bytes / 1024 ** scale).toFixed(2)) + " " + ["B", "KiB", "MiB", "GiB", "TiB"][scale];
}

export function spaceLabel(location?: DiskLocation | null) {
  return location?.availableBytes == null ? "Free space unavailable" : storageSize(location.availableBytes) + " free";
}
