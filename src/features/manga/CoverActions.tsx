import { useEffect, useRef, useState } from "react";
import { Download, ImagePlus, RotateCcw } from "lucide-react";
import { changeCustomCover, COVER_FILE_TYPES, exportBookCover } from "./customBookCover";

export default function CoverActions({ scope, book, title, source, custom }: {
  scope: string; book: number; title: string; source?: string; custom?: Blob;
}) {
  const input = useRef<HTMLInputElement>(null);
  const controller = useRef<AbortController>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();
  useEffect(() => () => controller.current?.abort(), []);

  const perform = async (change: File | "reset" | "export") => {
    if (controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    setMessage(undefined);
    try {
      if (change === "export") {
        const saved = await exportBookCover(scope, title, source, custom, abort.signal);
        if (saved && !abort.signal.aborted) setMessage({ text: "Cover exported." });
      } else {
        const reset = change === "reset";
        await changeCustomCover(scope, book, reset ? undefined : change, abort.signal);
        if (!abort.signal.aborted) setMessage({ text: reset ? "Original cover restored." : "Custom cover saved on this device." });
      }
    } catch (error) {
      if (!abort.signal.aborted) setMessage({ text: error instanceof Error ? error.message : "The cover action could not be completed.", error: true });
    } finally {
      controller.current = undefined;
      if (!abort.signal.aborted) setBusy(false);
    }
  };

  return <div role="group" aria-label="Cover actions" className="yomi-cover-actions">
    <input ref={input} hidden type="file" aria-label="Cover image" accept={COVER_FILE_TYPES} onChange={(event) => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file) void perform(file);
    }} />
    <button type="button" className="yomi-button yomi-button-primary" data-tooltip="Choose a cover image for this device" disabled={busy} onClick={() => input.current?.click()}><ImagePlus aria-hidden="true" />Edit cover</button>
    <button type="button" className="yomi-button yomi-button-secondary" disabled={busy || !source && !custom} onClick={() => void perform("export")}><Download aria-hidden="true" />Download cover</button>
    {custom && <button type="button" className="yomi-button yomi-button-secondary" disabled={busy}
      onClick={() => void perform("reset")}><RotateCcw aria-hidden="true" />Restore original</button>}
    {message && <p className="yomi-cover-action-status" role={message.error ? "alert" : "status"}>{message.text}</p>}
  </div>;
}
