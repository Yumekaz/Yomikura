import { Link, Navigate, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { createGraphqlClient } from "../../api/graphql/client";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";
import { readBookShortcut, shortcutEditionMatches, shortcutLibraryMatches } from "./bookShortcuts";

export default function BookShortcutPage() {
  const location = useLocation();
  const ready = useSettingsStore((state) => state.hasHydrated);
  const connection = useSettingsStore((state) => state.connectionStatus);
  const testConnection = useSettingsStore((state) => state.testConnection);
  const backend = useProgressBackend();
  const token = location.hash.slice(1);
  const shortcut = readBookShortcut(token);
  const matches = !!shortcut && shortcutLibraryMatches(shortcut, backend);
  const connected = connection === "connected";
  const connecting = connection === "disconnected" || connection === "testing";
  const book = useQuery({
    queryKey: ["open-book-shortcut", token, backend?.key, backend?.libraryId, location.key],
    // The native shortcut can arrive before the managed server starts.
    enabled: ready && matches && connected,
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const { server, marker, id } = shortcut!;
      await assertLibrarySession(server, marker);
      const sdk = createGraphqlClient(`${server}/api/graphql`, { libraryId: marker }, "live");
      const result = await sdk.RecoverySourceBook({ id }, undefined, AbortSignal.any([signal, AbortSignal.timeout(10000)]));
      await assertLibrarySession(server, marker);
      return shortcutEditionMatches(shortcut!, result.manga);
    },
  });
  if (!ready || matches && (connecting || connected && book.isPending)) return <p className="yomi-workspace" role="status">Checking the book shortcut…</p>;
  if (matches && connected && book.data && !book.isError) return <Navigate to={`/manga/${shortcut!.id}`} replace />;
  const needsConnection = !connected || book.isError;
  return <section className="yomi-route-empty">
    <h1>Book shortcut unavailable</h1>
    <p role="status">{!shortcut ? "Open this shortcut in the Yomikura profile where you created it."
      : !matches ? "Switch to the library where you created this shortcut, then open it again."
      : needsConnection ? "Reconnect to the original library and try again."
      : "This shortcut no longer points to the original edition. Open the book in your library to create a new shortcut."}</p>
    {matches && needsConnection && <button className="yomi-button yomi-button-secondary" type="button" onClick={() => {
      if (connected) void book.refetch();
      else void testConnection();
    }}>Retry shortcut</button>}
    <Link to="/library" className="yomi-button yomi-button-primary">Open Library</Link>
  </section>;
}
