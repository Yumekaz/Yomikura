import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useModalFocus } from "../../hooks/useModalFocus";
import { useDownloadStore } from "../../stores/useDownloadStore";
import { useFeedback } from "../../components/ui/FeedbackProvider";
import { removeCopies, type Removal, type LocationChoice } from "./manualRemoval";

export default function RemoveCopies({ review, close }: {review: Removal; close: (removed?: number[]) => void}) {
  const { notify } = useFeedback();
  const client = useQueryClient();
  const running = useRef<AbortController>();
  const [busy, setBusy] = useState(false);
  const stop = useRef(false);
  const [progress, setProgress] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const cancel = useRef<HTMLButtonElement>(null);
  const modal = useModalFocus(true, () => { if (!busy) close(); }, cancel);
  useLayoutEffect(() => () => running.current?.abort(), []);
  const device = review.targets.filter(t => t.device).length;
  const server = review.targets.filter(t => t.server).length;
  const submit = async (choice: LocationChoice) => {
    if (running.current) return;
    const controller = new AbortController();
    running.current = controller;
    setBusy(true);
    try {
      const result = await removeCopies(review, choice, controller.signal, name => {
        if (stop.current) return false;
        setProgress(name);
        return true;
      });
      await useDownloadStore.getState().loadCachedChapters();
      if (controller.signal.aborted) return;
      const summary = [
        choice !== "server" && (result.deviceCount === 1 ? "1 device copy removed" : result.deviceCount + " device copies removed"),
        choice !== "device" && result.serverCount + " confirmed by server",
      ].filter(Boolean).join(" · ");
      if (result.failures.length) setErrors([summary, ...result.failures]);
      else { notify(summary, "success"); close(result.removed); }
    } catch {
      if (!controller.signal.aborted) setErrors(["Removal could not be verified. Refresh Downloads before retrying."]);
    } finally {
      for (const key of ["manga","library","downloads","server-copies","updates","library-insights-device"]) {
        void client.invalidateQueries({queryKey:[key]});
      }
      if (!controller.signal.aborted) setBusy(false);
    }
  };
  return createPortal(<div className="fixed inset-0 z-[90] grid place-items-center bg-black/60 p-4 backdrop-blur-sm">
    <div {...modal} role="alertdialog" aria-modal="true" aria-labelledby="remove-copy-title"
      className="yomi-surface max-h-[86dvh] w-full max-w-lg space-y-4 overflow-auto p-5">
      <h2 id="remove-copy-title" className="font-display text-2xl">{errors.length ? "Review downloads" : "Remove downloads?"}</h2>
      {errors.length ? <div role="alert">{errors.map((line,i) => <p key={i}>{line}</p>)}</div> : <>
        <p className="text-sm">Your books, bookmarks and reading progress stay intact. Choose which copies to remove.</p>
        {!!server && <p className="text-sm">Removing a server copy affects everyone using this server.</p>}
        <ul className="max-h-[28dvh] overflow-auto text-sm">{review.targets.map(t =>
          <li key={t.id} className="border-b border-white/10 py-2">{t.mangaTitle} · {t.name}{t.scanlator && " · " + t.scanlator}
            <small className="block text-slate-400">{t.device && t.server ? "Device and server" : t.device ? "This device" : "Server"}</small></li>)}</ul>
      </>}
      <div className="flex flex-wrap justify-end gap-2">
        <button ref={cancel} className="yomi-button yomi-button-secondary" disabled={busy} onClick={() => close()}>{errors.length ? "Close" : "Cancel"}</button>
        {!errors.length && <>
          {!!device && <button className="yomi-button yomi-button-secondary" disabled={busy} onClick={() => void submit("device")}>Remove from this device ({device})</button>}
          {!!server && <button className="yomi-button yomi-button-secondary" disabled={busy} onClick={() => void submit("server")}>Remove from server ({server})</button>}
          {!!device && !!server && <button className="yomi-button yomi-button-primary" disabled={busy} onClick={() => void submit("both")}>{review.targets.every(t => t.device && t.server) ? "Remove both" : "Remove all listed copies"}</button>}
        </>}
      </div>
      {busy && <div className="space-y-2 text-sm">
        <p role="status" className="break-words">Checking downloads · {progress}</p>
        {review.targets.length > 1 && <button className="yomi-text-link" onClick={() => {stop.current = true; setProgress("Stopping…");}}>Stop after current chapter</button>}
      </div>}
    </div>
  </div>, document.querySelector(".yomi-privacy-content") ?? document.body);
}
