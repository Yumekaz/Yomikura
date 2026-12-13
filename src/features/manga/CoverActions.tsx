import { useEffect, useRef, useState } from "react";
import { Download, ImagePlus, RotateCcw } from "lucide-react";
import { changeCustomCover, COVER_FILE_TYPES, exportBookCover } from "./customBookCover";

export default function CoverActions({ scope, book, title, source, custom }: {
  scope: string; book: number; title: string; source?: string; custom?: Blob;
}) {
  const [preview, setPreview] = useState<File>();
  const [url,setUrl] = useState("");
  useEffect(() => {
    if (!preview) return;
    const src = URL.createObjectURL(preview); setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [preview]);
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
        if (!abort.signal.aborted) setPreview(undefined);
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
    <button type="button" className="yomi-button yomi-button-secondary" disabled={busy}
      onPaste={event => {
        const file = event.clipboardData.files[0];
        if (file && COVER_FILE_TYPES.split(",").includes(file.type) && file.size <= 2097152) {
          setPreview(file); setMessage(undefined);
        } else setMessage({error:true,text:"Paste a copied image up to 2 MB."});
      }} onClick={async event => {
        event.currentTarget.focus();
        try {
          const [item] = await navigator.clipboard.read();
          const type = item.types.find(mime => COVER_FILE_TYPES.split(",").includes(mime));
          if (!type) throw new Error();
          const blob = await item.getType(type);
          if (blob.size > 2097152) throw new Error();
          setPreview(new File([blob],"cover",{type})); setMessage(undefined);
        } catch { setMessage({error:true,text:"Copy an image up to 2 MB and press Ctrl+V here, or choose a file."}); }
      }}>Paste image</button>
    {preview && <div className="w-full space-y-2">
      <img src={url} alt="Proposed cover" className="mx-auto max-h-40" />
      <button type="button" disabled={busy} className="yomi-button yomi-button-primary" onClick={()=>void perform(preview)}>Use this image</button>
      <button type="button" disabled={busy} className="yomi-text-link ml-3" onClick={()=>setPreview(undefined)}>Discard preview</button>
    </div>}
    {message && <p className="yomi-cover-action-status" role={message.error ? "alert" : "status"}>{message.text}</p>}
  </div>;
}
