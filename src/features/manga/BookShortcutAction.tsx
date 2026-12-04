import { useState } from "react";
import { Link2 } from "lucide-react";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { createGraphqlClient } from "../../api/graphql/client";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";
import { useFeedback } from "../../components/ui/FeedbackProvider";
import { isTauri } from "../../stores/useSettingsStore";
import { discardBookShortcut, saveBookShortcut } from "./bookShortcuts";

export default function BookShortcutAction({ id, title }: { id: number; title: string }) {
  const backend = useProgressBackend();
  const { notify } = useFeedback();
  const [working, setWorking] = useState(false);
  const [link, setLink] = useState("");
  const windows = isTauri() && /Windows/i.test(navigator.userAgent);
  const label = windows ? "Save Windows book shortcut" : "Create book shortcut link";
  const create = async () => {
    if (working || !backend?.libraryId) return;
    const { serverBaseUrl, libraryId } = backend;
    let token: string | undefined;
    setWorking(true);
    try {
      await assertLibrarySession(serverBaseUrl, libraryId);
      const sdk = createGraphqlClient(`${serverBaseUrl}/api/graphql`, { libraryId }, "live");
      const { manga } = await sdk.RecoverySourceBook({ id }, undefined, AbortSignal.timeout(10000));
      await assertLibrarySession(serverBaseUrl, libraryId);
      if (!manga || manga.id !== id || manga.title !== title) throw new Error("The displayed book changed.");
      token = saveBookShortcut(backend, manga);
      if (windows) {
        const { invoke } = await import("@tauri-apps/api/core");
        const saved = await invoke<boolean>("save_book_shortcut", { token, title });
        if (saved) notify("Book shortcut saved.", "success");
        else discardBookShortcut(token);
      } else {
        setLink(new URL(`open-book#${token}`, document.baseURI).href);
      }
    } catch {
      if (token) discardBookShortcut(token);
      notify("The shortcut couldn’t be created. Reconnect to this library and try again.", "error");
    } finally {
      setWorking(false);
    }
  };

  if (!backend?.libraryId || backend.isDemo) return null;
  return <div className="mt-3">
    {!link && <button className="yomi-button yomi-button-secondary" type="button" disabled={working} onClick={() => void create()}>
      <Link2 aria-hidden="true" />{label}
    </button>}
    {link && <div className="mt-3 max-w-lg">
      <label className="text-sm" htmlFor="book-shortcut-link">Book shortcut link</label>
      <input className="yomi-input mt-1 w-full" id="book-shortcut-link" readOnly value={link} onFocus={(event) => event.currentTarget.select()} />
      <p className="mt-2 text-sm">Save this address as a bookmark. It opens this edition in this browser profile when its library is connected.</p>
      <button type="button" className="yomi-button yomi-button-secondary mt-2" onClick={async () => {
        try { await navigator.clipboard.writeText(link); notify("Book shortcut link copied.", "success"); }
        catch { document.getElementById("book-shortcut-link")?.focus(); }
      }}>Copy shortcut link</button>
    </div>}
  </div>;
}
