import { useSettingsStore } from "../../stores/useSettingsStore";
import { lazy, Suspense, type ComponentProps } from "react";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";

const Dialog = lazy(async () => ({ default: (await import("./AddToLibraryDialog")).AddToLibraryDialog }));

export function LibraryEntryDialog(props: ComponentProps<typeof Dialog>) {
  const backend = useProgressBackend();
  const profile = useSettingsStore(s => s.activeProfileId);
  if (!backend) return null;
  return <Suspense fallback={<p role="status">Opening library choices…</p>}>
    <Dialog key={JSON.stringify([profile, backend.key, backend.libraryId, props.mangaId])} {...props} />
  </Suspense>;
}
