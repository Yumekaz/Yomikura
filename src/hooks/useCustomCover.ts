import { useEffect, useState } from "react";
import { CUSTOM_COVER_CHANGED, customCoverStorageKey, readCoverRecord } from "../api/suwayomi/libraryMetadata";

export function useCustomCover(scope: string | undefined, book: number | undefined, ready = true) {
  const [cover, setCover] = useState<{ scope: string; book: number; blob: Blob; url: string; revision: number | string }>();
  useEffect(() => {
    if (!ready || !scope || !book) return;
    let active = true, url: string | undefined, request = 0;
    const update = async () => {
      const id = ++request;
      const record = await readCoverRecord(scope, customCoverStorageKey(book));
      const blob = record?.value;
      if (!active || id !== request) return;
      if (url) URL.revokeObjectURL(url);
      url = blob && URL.createObjectURL(blob);
      setCover(blob && url ? { scope, book, blob, url, revision: record?.savedAt ?? url } : undefined);
    };
    const changed = (event: Event) => {
      const target = (event as CustomEvent<{ scope: string; book: number }>).detail;
      if (target?.scope === scope && target.book === book) void update();
    };
    window.addEventListener(CUSTOM_COVER_CHANGED, changed);
    void update();
    return () => {
      active = false;
      window.removeEventListener(CUSTOM_COVER_CHANGED, changed);
      if (url) URL.revokeObjectURL(url);
    };
  }, [scope, book, ready]);
  return ready && cover && cover.scope === scope && cover.book === book ? cover : undefined;
}
