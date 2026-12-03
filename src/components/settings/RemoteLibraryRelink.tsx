import { useState } from "react";
import { relinkRemoteLibrary, remoteRelinkChoices } from "../../api/suwayomi/remoteLibraryContinuity";
import type { RemoteLibraryMove } from "../../api/suwayomi/remoteLibraryLocations";
import { useFeedback } from "../ui/FeedbackProvider";

export default function RemoteLibraryRelink({ address, disabled, move, retired, setBusy }: {
  address: string;
  disabled: boolean;
  move?: RemoteLibraryMove;
  retired: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const { confirm, notify } = useFeedback();
  const [previousAddress, setPreviousAddress] = useState("");
  const [error, setError] = useState("");
  const choices = !move ? remoteRelinkChoices(address) : [];
  const source = move?.to === address ? move.from : choices.includes(previousAddress) ? previousAddress : choices[0];
  if (!source && !move && !retired) return null;

  const relink = async () => {
    if (!source) return;
    setBusy(true);
    setError("");
    try {
      if (!await confirm({
        title: "Move saved reading data to this address?",
        detail: "Continue only after you moved the original Suwayomi library and stopped serving it at the old address. A copied server can share its marker. Pending reading progress may sync after the move. Any conflicting device copies remain under Storage → Earlier saved libraries.",
        confirmLabel: "Move saved reading data",
      })) return;
      await relinkRemoteLibrary(source, address);
      notify("Saved reading data is now linked to the current address.", "success");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The move could not finish. Saved data is retained.");
    } finally { setBusy(false); }
  };

  return <div className="mt-5 space-y-3 border-t border-white/10 pt-4">
    <h4 className="text-sm font-semibold">Library address change</h4>
    <p className="text-sm text-slate-400">{move?.from === address
      ? "Reconnect to the new address to finish the move."
      : retired ? "Changes are paused at this address because the library moved. If the original library moved back here, select its previous address to relink."
      : "Move device notes, saved chapters and queued progress here from the original library’s old address."}</p>
    {choices.length > 0 && <label className="block text-sm">
      <span>Previous server address</span>
      <select className="yomi-field mt-1 w-full" value={source} disabled={disabled} onChange={(event) => setPreviousAddress(event.target.value)}>
        {choices.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
      </select>
    </label>}
    {source && <button type="button" disabled={disabled} className="yomi-button yomi-button-secondary" onClick={() => void relink()}>
      {move ? "Resume address change" : "Move saved reading data"}
    </button>}
    {error && <p className="text-sm" role="alert">{error}</p>}
  </div>;
}
