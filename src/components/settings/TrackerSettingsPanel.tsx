import {currentAuthRevision, useDesktopAuthRevision} from "../../api/suwayomi/desktopAuth";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link2 } from "lucide-react";
import { useLocation } from "react-router-dom";
import { createGraphqlClient } from "../../api/graphql/client";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { useFeedback } from "../ui/FeedbackProvider";
import { useSettingsStore } from "../../stores/useSettingsStore";

const TrackerAccountSignIn = lazy(() => import("./TrackerAccountSignIn"));

export function TrackerSettingsPanel() {
  const backend = useProgressBackend();
  const profileId = useSettingsStore((state) => state.activeProfileId);
  return backend ? <TrackerAccounts key={JSON.stringify([backend.key, backend.libraryId, profileId])}
    backend={backend} profileId={profileId} /> : <p>Connect a library to manage tracker accounts.</p>;
}
function TrackerAccounts({ backend, profileId }: { backend: ProgressBackend; profileId: string }) {
  const sdk = useMemo(() => createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live"), [backend]);
  const client = useQueryClient(), { confirm, notify } = useFeedback(), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [signingIn, setSigningIn] = useState<number>();
  const section = useRef<HTMLDivElement>(null);
  const { hash } = useLocation();
  const auth = useDesktopAuthRevision();
  const queryKey = ["global-trackers", backend.key, backend.libraryId,profileId,auth];
  const query = useQuery({ queryKey, queryFn: ({ signal }) => sdk.GetTrackers(undefined, undefined, AbortSignal.any([signal, AbortSignal.timeout(15000)])),
    enabled: signingIn === undefined, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false });
  const refresh = () => Promise.all([client.invalidateQueries({ queryKey }), client.invalidateQueries({ queryKey: ["manga-trackers"] })]);
  useEffect(() => { if (hash === "#tracker-accounts" && query.isSuccess) section.current?.focus(); }, [hash, query.isSuccess]);
  const signOut = async (id: number, name: string) => {
    if (!await confirm({ title: `Sign out of ${name}?`, detail: "This signs the connected library out, including its other devices. Linked works and saved reading progress are kept.", confirmLabel: "Sign out" }) || !isSelectedLibrary(backend) || auth !== currentAuthRevision() || profileId!==useSettingsStore.getState().activeProfileId) return;
    setBusy(true); setError("");
    try {
      const result = (await sdk.LogoutTracker({ input: { trackerId: id } }, undefined, AbortSignal.timeout(15000))).logoutTracker?.tracker;
      if (result?.id !== id || result.isLoggedIn) throw new Error("Sign-out wasn't confirmed");
      await refresh();
    } catch { if (isSelectedLibrary(backend)) setError("Sign-out wasn’t confirmed. Refresh the account status before trying again."); }
    finally { setBusy(false); }
  };
  if (query.isPending) return <p role="status" className="text-xs text-slate-400">Opening tracker accounts…</p>;
  if (query.isError) return <button className="yomi-text-link text-xs" onClick={() => void query.refetch()}>Tracker accounts couldn’t be loaded. Retry</button>;
  return <div id="tracker-accounts" ref={section} tabIndex={-1} className="space-y-3">{query.data?.trackers.nodes.map((tracker) => {
    const open = signingIn === tracker.id;
    return <section key={tracker.id} aria-label={tracker.name} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 p-4">
      <div className="flex items-center gap-3"><Link2 aria-hidden="true" className="h-5 w-5 shrink-0 text-slate-400" /><div><p className="text-sm font-semibold text-slate-200">{tracker.name}</p><p className="mt-1 text-xs text-slate-400">{tracker.isTokenExpired ? "Sign-in expired" : tracker.isLoggedIn ? "Signed in" : "Not signed in"}</p></div></div>
      <div className="flex gap-3">
        {(!tracker.isLoggedIn || tracker.isTokenExpired) && <button type="button" disabled={busy || open} aria-expanded={open} className="yomi-button yomi-button-secondary"
          onClick={() => setSigningIn(tracker.id)}>{tracker.isTokenExpired ? "Sign in again" : "Sign in"}</button>}
        {tracker.isLoggedIn && <button type="button" className="yomi-text-link text-xs" disabled={busy || open} onClick={() => void signOut(tracker.id, tracker.name)}>Sign out of {tracker.name}</button>}
      </div>
      {open && <Suspense fallback={<p role="status" className="text-xs text-slate-400">Opening tracker sign-in…</p>}>
        <TrackerAccountSignIn key={tracker.id} backend={backend} profileId={profileId} account={tracker}
          onCancel={() => { setSigningIn(undefined); void refresh(); }}
          onConfirmed={() => {
            setSigningIn(undefined);
            notify("Tracker sign-in confirmed.", "success");
            void refresh();
            void import("../../api/suwayomi/trackingSync").then(({ retryTrackingAfterSignIn }) => retryTrackingAfterSignIn(backend)).catch(() => undefined);
          }} />
      </Suspense>}
    </section>;
  })}{error && <p role="alert" className="text-xs text-red-300">{error}</p>}<p className="text-xs leading-6 text-slate-400">Choose the matching edition on a book’s details page to link it. Account authentication is handled by your library and the provider.</p></div>;
}
