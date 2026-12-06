import { lazy, Suspense, useState } from "react";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { rememberedLibrary, separateLibrarySession } from "../../api/suwayomi/librarySession";
import { progressBackend } from "../../api/suwayomi/backendIdentity";
import { prepareLocalProgress } from "../../api/suwayomi/prepareLocalProgress";
import { useFeedback } from "../ui/FeedbackProvider";
import { pendingRemoteLibraryMove, retiredRemoteLibrary } from "../../api/suwayomi/remoteLibraryLocations";
import { normalizeCacheServerUrl } from "../../api/suwayomi/offlineCache";

const RemoteLibraryRelink = lazy(() => import("./RemoteLibraryRelink"));

export default function LibraryIdentityPanel() {
  const { mockMode, serverBaseUrl, connectionStatus } = useSettingsStore();
  const { confirm } = useFeedback();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState("");
  if (mockMode) return null;
  const disabled = busy || connectionStatus !== "connected";
  const address = normalizeCacheServerUrl(serverBaseUrl);
  const move = pendingRemoteLibraryMove(address);
  const retired = connectionStatus === "connected" && retiredRemoteLibrary(address, rememberedLibrary(address)?.marker);

  const prepare = async () => {
    setBusy(true); setError(""); setSummary("");
    try {
      const { prepared, needsReview } = await prepareLocalProgress(progressBackend(serverBaseUrl));
      const matched = prepared === 1 ? "Prepared 1 Local chapter." : `Prepared ${prepared} Local chapters.`;
      const retained = needsReview === 1 ? "1 chapter still needs review." : `${needsReview} chapters still need review.`;
      setSummary(prepared || needsReview ? `${matched}${needsReview ? ` ${retained}` : ""}` : "No queued Local progress needed preparation.");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The check could not finish. Pending progress is retained.");
    } finally { setBusy(false); }
  };
  const separate = async () => {
    if (!await confirm({
      title: "Keep this library separate?",
      detail: "Give the connected library a fresh marker? Its books and server progress stay intact. Earlier device notes, saved pages and pending updates remain available for review. Other Yomikura clients using this server must reconnect. Use this when a restored or copied server should be treated as a different library.",
      confirmLabel: "Separate saved data",
    })) return;
    setBusy(true); setError(""); setSummary("");
    try { await separateLibrarySession(serverBaseUrl); }
    catch (problem) { setError(problem instanceof Error ? problem.message : "This library could not be separated. Earlier data is retained."); }
    finally { setBusy(false); }
  };
  return <section className="yomi-content-surface p-5">
    <h3 className="font-semibold">Keep saved reading data together</h3>
    <p className="my-3 text-sm text-slate-400">Yomikura checks a library marker before syncing. Restoring or copying a server can copy that marker too. If this is a different library using an old address, give it a fresh marker. Earlier device copies remain in Storage → Earlier saved libraries.</p>
    <button type="button" disabled={disabled || !!move} className="yomi-button yomi-button-secondary" onClick={() => void separate()}>Separate this library’s saved data</button>
    {(connectionStatus === "connected" || move) && <Suspense fallback={null}>
      <RemoteLibraryRelink address={address} disabled={disabled} move={move} retired={retired} setBusy={setBusy} />
    </Suspense>}
    <div className="mt-5 border-t border-white/10 pt-4">
      <h4 className="text-sm font-semibold">Local progress before a server upgrade</h4>
      <p className="my-3 text-sm text-slate-400">Match queued updates to their original files while the old Suwayomi server is running. Updates that can’t be matched remain on this device for review.</p>
      <button type="button" disabled={disabled || !!move || retired} className="yomi-button yomi-button-secondary" onClick={() => void prepare()}>Prepare Local progress</button>
      {summary && <p className="mt-3 text-sm" role="status">{summary}</p>}
    </div>
    {error && <p className="mt-3 text-sm" role="alert">{error}</p>}
  </section>;
}
