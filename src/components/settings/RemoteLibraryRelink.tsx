import { useEffect, useRef, useState } from "react";
import { YomikuraLibraryIdentityDocument } from "../../api/graphql/generated/graphql";
import { parseLibraryIdentity } from "../../api/suwayomi/libraryIdentity";
import { rememberedLibrary } from "../../api/suwayomi/librarySession";
import { validateServerBaseUrl } from "../../config/server";
import { useSettingsStore, managedProfileId } from "../../stores/useSettingsStore";
import { relinkRemoteLibrary, remoteRelinkChoices } from "../../api/suwayomi/remoteLibraryContinuity";
import type { RemoteLibraryMove } from "../../api/suwayomi/remoteLibraryLocations";
import { useFeedback } from "../ui/FeedbackProvider";

// Check one explicitly entered address. Never forward the current sign-in,
// follow a redirect, enroll a new server, or merge data using a marker alone.
function CompareAddress({address}: {address:string}) {
  const [url, setUrl] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController>();
  useEffect(() => () => request.current?.abort(), []);
  function cancel() {
    request.current?.abort();
    setBusy(false);
    setMessage("");
  }
  async function compare() {
    const target = validateServerBaseUrl(url);
    if (!target.valid) { setMessage(target.message); return; }
    const other = target.normalizedUrl.replace(/\/+$/, "");
    if (address === other) {setMessage("This is the current address."); return;}
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setMessage("");
    try {
      const expected = rememberedLibrary(address)?.marker;
      const response = await fetch(other + "/api/graphql", {
        method:"POST", credentials:"omit", cache:"no-store", referrerPolicy:"no-referrer", redirect:"error",
        headers:{"Content-Type":"application/json"},
        signal: AbortSignal.any([controller.signal,AbortSignal.timeout(8000)]),
        body: JSON.stringify({query:YomikuraLibraryIdentityDocument,operationName:"YomikuraLibraryIdentity"}),
      });
      const result = await response.json();
      if (!response.ok || result.errors?.length || !expected || expected !== rememberedLibrary(address)?.marker) throw Error();
      const identity = parseLibraryIdentity(result.data);
      if (controller.signal.aborted) return;
      setMessage(!identity ? "No library marker found. Nothing changed." : identity.marker === expected
        ? "The markers match. Copies can share a marker. Use separate profiles for two active addresses."
        : "Different library marker. Keep these libraries separate.");
    } catch {
      if (!controller.signal.aborted) setMessage("Couldn’t compare addresses. Check reachability or sign in with a separate profile.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return <details className="mt-4 text-sm" onToggle={e=>{if(!e.currentTarget.open)cancel();}}>
    <summary className="cursor-pointer font-semibold">Compare another address</summary>
    <p className="my-2 text-slate-400">Check a LAN or remote address without sending your sign-in or moving saved data.</p>
    <label>Alternate server address<input type="url" className="yomi-field my-2 w-full" value={url}
      autoComplete="off" onChange={e=>{cancel();setUrl(e.target.value);}}/></label>
    <button type="button" className="yomi-button yomi-button-secondary" disabled={!url.trim()}
      onClick={()=>busy ? cancel() : void compare()}>{busy ? "Cancel check" : "Compare library markers"}</button>
    {message && <p role="status" className="mt-2">{message}</p>}
  </details>;
}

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
  const profile = useSettingsStore(state => state.activeProfileId);
  const owner = useSettingsStore(managedProfileId);
  const comparison = !disabled && !move && !retired && profile !== owner
    ? <CompareAddress key={profile+":"+address} address={address}/> : null;
  if (!source && !move && !retired) return comparison;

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
    {comparison}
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
