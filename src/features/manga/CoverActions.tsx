import { useEffect, useRef, useState } from "react";
import { Download, ImagePlus, RotateCcw } from "lucide-react";
import { useFeedback } from "../../components/ui/FeedbackProvider";
import { changeCustomCover, COVER_FILE_TYPES, exportBookCover } from "./customBookCover";

export default function CoverActions({ scope, book, title, source, custom }: {
  scope: string; book: number; title: string; source?: string; custom?: Blob;
}) {
  const { notify } = useFeedback();
  const input = useRef<HTMLInputElement>(null);
  const controller = useRef<AbortController>();
  const [busy, setBusy] = useState(false);
  useEffect(() => () => controller.current?.abort(), []);

  const perform = async (change: File | "reset" | "export") => {
    if (controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    try {
      if (change === "export") {
        const saved = await exportBookCover(scope, title, source, custom, abort.signal);
        if (saved && !abort.signal.aborted) notify("Cover exported.", "success");
      } else {
        const reset = change === "reset";
        await changeCustomCover(scope, book, reset ? undefined : change, abort.signal);
        if (!abort.signal.aborted) notify(reset ? "Original cover restored." : "Custom cover saved on this device.", "success");
      }
    } catch (error) {
      if (!abort.signal.aborted) notify(error instanceof Error ? error.message : "The cover action could not be completed.", "error");
    } finally {
      controller.current = undefined;
      if (!abort.signal.aborted) setBusy(false);
    }
  };

  return <div role="group" aria-label="Cover actions" className="mt-2 flex flex-wrap justify-center gap-1">
    <input ref={input} hidden type="file" aria-label="Cover image" accept={COVER_FILE_TYPES} onChange={(event) => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file) void perform(file);
    }} />
    <button type="button" className="yomi-icon-button" data-tooltip="Choose cover for this device" aria-label="Choose cover" disabled={busy} onClick={() => input.current?.click()}><ImagePlus aria-hidden="true" /></button>
    <button type="button" className="yomi-icon-button" data-tooltip="Export displayed cover" aria-label="Export cover" disabled={busy || !source && !custom} onClick={() => void perform("export")}><Download aria-hidden="true" /></button>
    {custom && <button type="button" className="yomi-icon-button" data-tooltip="Restore original cover" aria-label="Reset cover" disabled={busy} onClick={() => void perform("reset")}><RotateCcw aria-hidden="true" /></button>}
  </div>;
}
