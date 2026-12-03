import { useEffect, useId, useRef, useState } from "react";
import { Share2 } from "lucide-react";

export default function ReaderImagePreview({ file, page, onClose }: { file: File; page: number; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState(false);
  const shareData = { files: [file] };
  const canShare = typeof navigator.share === "function" && navigator.canShare?.(shareData);

  useEffect(() => {
    const element = dialog.current;
    const imageUrl = URL.createObjectURL(file);
    setUrl(imageUrl);
    element?.showModal();
    return () => {
      element?.close();
      URL.revokeObjectURL(imageUrl);
    };
  }, [file]);

  const share = async () => {
    setSharing(true);
    setShareError(false);
    try { await navigator.share(shareData); }
    catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        setShareError(true);
      }
    } finally { setSharing(false); }
  };

  return <dialog ref={dialog} aria-labelledby={title} className="yomi-surface m-auto w-[calc(100%-2rem)] max-w-4xl border p-4 text-[var(--text)] backdrop:bg-black/75"
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 id={title} className="font-semibold">Page {page} image</h2>
      <div className="flex flex-wrap gap-2">
        {canShare && <button type="button" className="yomi-button yomi-button-secondary" disabled={sharing} onClick={() => void share()}><Share2 />Share page</button>}
        <button type="button" autoFocus className="yomi-button yomi-button-secondary" onClick={onClose}>Close image</button>
      </div>
    </header>
    {shareError && <p role="alert" className="mb-3 text-sm">This page could not be shared. Use Save page to keep a copy.</p>}
    <div className="max-h-[74dvh] overflow-auto overscroll-contain rounded-lg bg-black">
      {failed ? <p role="alert" className="p-4 text-slate-200">This page could not be displayed. You can still try Save page.</p>
        : url && <img src={url} alt={`Original page ${page}`} draggable={false} className="mx-auto h-auto max-w-full" onError={() => setFailed(true)} />}
    </div>
  </dialog>;
}
