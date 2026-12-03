import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { SuwayomiSdk } from "../../api/graphql/client";
import { MangaJobStatus } from "../../api/graphql/generated/graphql";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";
import { BookLink } from "../../app/BookNavigation";

const labels: Record<MangaJobStatus, string> = {
  FAILED: "Failed",
  RUNNING: "Checking",
  PENDING: "Waiting",
  COMPLETE: "Checked",
  SKIPPED: "Skipped",
};
const priority = [MangaJobStatus.Failed, MangaJobStatus.Running, MangaJobStatus.Pending, MangaJobStatus.Complete, MangaJobStatus.Skipped];

export function LibraryUpdateResults({ backend, sdk }: { backend: ProgressBackend; sdk: SuwayomiSdk }) {
  const [open, setOpen] = useState(false);
  const results = useQuery({
    queryKey: ["library-update-results", backend.key, backend.libraryId],
    enabled: open && !backend.isDemo,
    queryFn: async ({ signal }) => {
      const response = await sdk.GetLibraryUpdateResults(undefined, undefined, AbortSignal.any([signal, AbortSignal.timeout(15_000)]));
      if (backend.libraryId) await assertLibrarySession(backend.serverBaseUrl, backend.libraryId);
      return response.libraryUpdateStatus;
    },
    retry: false,
    refetchInterval: (query) => open ? (query.state.data?.jobsInfo.isRunning ? 2_000 : 10_000) : false,
  });
  const skipped = results.data?.jobsInfo.skippedMangasCount ?? 0;
  const titles = [...(results.data?.mangaUpdates ?? [])].sort((a, b) =>
    priority.indexOf(a.status) - priority.indexOf(b.status) || a.manga.title.localeCompare(b.manga.title));
  if (backend.isDemo) return null;
  return <details className="yomi-surface mb-5 p-4" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer font-semibold">Library check results</summary>
    {results.isLoading && <p className="mt-3 text-sm text-slate-400" role="status">Loading results…</p>}
    {results.isError && <div className="mt-3 text-sm" role="alert">
      <p>Couldn’t get results from Suwayomi.</p>
      <button type="button" className="yomi-text-link mt-2" onClick={() => void results.refetch()}>Retry results</button>
    </div>}
    {skipped > 0 && <p className="mt-3 text-sm text-slate-400">{skipped} {skipped === 1 ? "book" : "books"} skipped by library rules.</p>}
    {results.isSuccess && !titles.length && !skipped && <p className="mt-3 text-sm text-slate-400">Suwayomi has no recent results to show.</p>}
    {titles.length > 0 && <ul className="mt-3 max-h-72 divide-y divide-[var(--line)] overflow-y-auto" aria-label="Results by book">
      {titles.map(({ manga, status }) => <li key={manga.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2 text-sm">
        <BookLink bookId={manga.id} className="yomi-text-link min-w-0 break-words">{manga.title}</BookLink>
        <span className={status === MangaJobStatus.Failed ? "font-semibold text-amber-300" : "text-slate-400"}>{labels[status]}</span>
      </li>)}
    </ul>}
  </details>;
}
