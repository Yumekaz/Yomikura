import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { spaceLabel, storageSize, useStorageLocations, type DiskLocation } from "../../hooks/useStorageLocations";
import "./storageLocations.css";

function Place({ name, location, detail }: { name: string; location?: DiskLocation | null; detail: string }) {
  return <div className="storage-place">
    <dt>{name}</dt>
    <dd>{location && <bdi>{location.path}</bdi>}<small>{detail}</small></dd>
    {location && <dd className="storage-free">{spaceLabel(location)}</dd>}
  </div>;
}

export function StorageLocations({ chapters }: { chapters: readonly { totalSizeBytes?: number }[] }) {
  const desktop = isTauri();
  const { activeProfileId, managedLibraryProfileId, serverDataPath, mockMode } = useSettingsStore();
  const { data, refetch, isFetching, isError } = useStorageLocations();
  const managed = desktop && !mockMode && managedLibraryProfileId === activeProfileId && serverDataPath;
  const active = data?.runningLibrary;
  const library = managed ? active?.path === managed ? active : { path: managed, availableBytes: null } : null;
  const measured = chapters.filter(c => c.totalSizeBytes && c.totalSizeBytes > 0);
  const bytes = measured.reduce((sum, chapter) => sum + chapter.totalSizeBytes!, 0);
  return <section className="storage-map" aria-labelledby="storage-locations-heading">
    <header><h2 id="storage-locations-heading">Where your books live</h2>
      {desktop && <button type="button" disabled={isFetching} onClick={() => void refetch()}>{isFetching ? "Checking…" : "Refresh space"}</button>}
    </header>
    {desktop && isError && <p role="status">Windows storage details are unavailable. Refresh to try again.</p>}
    <dl>
      <Place name={desktop ? "Offline copies on this PC" : "Offline copies in this browser"}
        location={desktop ? data?.profile : null}
        detail={desktop ? "Device copies use the WebView2 data folder, separately from the library folder." :
          "Saved for this site. Clearing site data can remove offline chapters and unsynced changes."} />
      {!mockMode && (library
        ? <Place name={library === active ? "Managed library" : "Saved library location"} location={library} detail="Suwayomi, its database and local library files. Server downloads can have a separate location." />
        : <Place name="Suwayomi server" detail="Server downloads stay on the connected server. They are separate from copies saved on this device." />)}
      {desktop && data?.app && <Place name="Desktop application" location={data.app} detail="Changing the app location does not move your library." />}
    </dl>
    <p>{chapters.length === 0 ? "No offline chapters listed for this library." :
      <>Saved for this library <strong>{chapters.length} {chapters.length === 1 ? "chapter" : "chapters"} · {measured.length === 0 ? "Size unknown" :
        (measured.length < chapters.length ? "At least " : "") + storageSize(bytes)}</strong></>}</p>
  </section>;
}
