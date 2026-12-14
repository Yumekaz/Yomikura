import { isMetadataSnapshot } from "../api/suwayomi/libraryMetadata";
import { useEffect, useMemo, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createGraphqlClient } from "../api/graphql/client";
import { useProgressBackend } from "./useProgressSynchronization";
import { isSelectedLibrary, libraryCheckStartedAt } from "../api/suwayomi/libraryUpdateState";
import type { ProgressBackend } from "../api/suwayomi/backendIdentity";
import { useSettingsStore } from "../stores/useSettingsStore";

type Collection = { id: number | string; name: string };
const requesting = new Set<string>();

export function useLibraryUpdate() {
  const backend = useProgressBackend();
  const connected = useSettingsStore((state) => state.mockMode || state.connectionStatus === "connected");
  const queryClient = useQueryClient();
  const observed = useRef<{ scope: string; running: boolean; startedAt?: number; finished: number; skipped: number }>();
  const scope = JSON.stringify([backend?.key, backend?.libraryId]);

  const sdk = useMemo(() => {
    return backend ? createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live") : undefined;
  }, [backend]);

  const { data: statusData, refetch: refetchStatus, isError: isStatusError, isPending: isStatusLoading } = useQuery({
    queryKey: ["library-update-status", backend?.key, backend?.libraryId],
    queryFn: ({ signal }) => sdk!.GetLibraryUpdateStatus(undefined, undefined, AbortSignal.any([signal, AbortSignal.timeout(15000)])),
    enabled: !!backend && connected,
    refetchInterval: (query) =>
      query.state.data?.libraryUpdateStatus?.jobsInfo?.isRunning ? 2000 : 30_000,
  });

  const jobsInfo = statusData?.libraryUpdateStatus?.jobsInfo;
  const isRunning = jobsInfo?.isRunning ?? false;
  const finishedJobs = jobsInfo?.finishedJobs ?? 0;
  const totalJobs = jobsInfo?.totalJobs ?? 0;
  const skipped = jobsInfo?.skippedMangasCount ?? 0;
  const startedAt = libraryCheckStartedAt(statusData?.lastUpdateTimestamp?.timestamp);

  const start = useMutation({
    mutationFn: async ({ backend, category, current }: { backend: ProgressBackend; category?: Collection; current?: () => boolean }) => {
      if (!isSelectedLibrary(backend)) throw new Error("The selected library changed. Try again in its update screen.");
      const target = createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live");
      let categories: number[] | undefined;
      if (category) {
        const id = Number(category.id);
        const list = await target.GetCategories(undefined, undefined, AbortSignal.timeout(15000));
        if (isMetadataSnapshot(list) || String(id) !== String(category.id) || !Number.isSafeInteger(id) || id < 0 || !list.categories.nodes.some(c => c.id === id && c.name === category.name))
          throw new Error("Collection changed. Reload your library.");
        categories = [id];
      }
      const status = await target.GetLibraryUpdateStatus(undefined, undefined, AbortSignal.timeout(15000));
      if (!isSelectedLibrary(backend)) throw new Error("The selected library changed. Try again in its update screen.");
      if (current && !current()) throw new Error("Refresh scope changed.");
      if (status.libraryUpdateStatus.jobsInfo.isRunning) return;
      const result = await target.UpdateLibrary({ input: categories ? { categories } : {} }, undefined, AbortSignal.timeout(35000));
      if (!result.updateLibrary?.updateStatus?.jobsInfo) throw new Error("The library did not confirm the update request.");
      return result;
    },
    onSuccess: (result, { backend }) => {
      void queryClient.invalidateQueries({ queryKey: ["library-update-status", backend.key] });
      void queryClient.invalidateQueries({ queryKey: ["library-update-results", backend.key] });
      if (result && !result.updateLibrary?.updateStatus.jobsInfo.isRunning) {
        void queryClient.invalidateQueries({ queryKey: ["updates", backend.key, backend.libraryId] });
        void queryClient.invalidateQueries({ queryKey: ["library"] });
        void queryClient.invalidateQueries({ queryKey: ["manga"] });
      }
    },
  });
  const stop = useMutation({ mutationFn: async (backend: ProgressBackend) => {
    if (!isSelectedLibrary(backend)) throw new Error("The selected library changed. Open its update screen again.");
    const id = crypto.randomUUID(), result = await createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live").StopLibraryUpdate({ input: { clientMutationId: id } }, undefined, AbortSignal.timeout(15000));
    if (result.updateStop?.clientMutationId !== id) throw new Error("The library did not confirm the stop request.");
  }, onSuccess: (_result, backend) => {
    void queryClient.invalidateQueries({ queryKey: ["library-update-status", backend.key] });
    void queryClient.invalidateQueries({ queryKey: ["library-update-results", backend.key] });
  } });

  useEffect(() => {
    if (!statusData || !backend) return;
    const previous = observed.current;
    observed.current = { scope, running: isRunning, startedAt, finished: finishedJobs, skipped };
    if (previous?.scope === scope && !isRunning &&
      (previous.running || previous.startedAt !== startedAt || previous.finished !== finishedJobs || previous.skipped !== skipped)) {
      queryClient.invalidateQueries({ queryKey: ["library"] });
      queryClient.invalidateQueries({ queryKey: ["updates"] });
      queryClient.invalidateQueries({ queryKey: ["library-update-results", backend.key] });
      queryClient.invalidateQueries({ queryKey: ["library-insights", backend.key] });
      queryClient.invalidateQueries({ queryKey: ["release-sample", backend.key] });
      queryClient.invalidateQueries({ queryKey: ["release-estimates", backend.key] });
      queryClient.invalidateQueries({ queryKey: ["manga"] });
      queryClient.invalidateQueries({ queryKey: ["manga-chapters"] });
    }
  }, [backend, scope, isRunning, startedAt, finishedJobs, skipped, queryClient, statusData]);

  const request = async (category?: Collection, current?: () => boolean) => {
    if (!backend || !connected || !statusData || isStatusError) throw new Error("Library status unavailable.");
    if (isRunning || requesting.has(scope)) return;
    requesting.add(scope);
    try { return await start.mutateAsync({ backend, category, current }); }
    finally { requesting.delete(scope); }
  };
  return {
    backend,
    completedCheck: connected && !isStatusError && !isRunning && totalJobs > 0 && finishedJobs === totalJobs ? startedAt : undefined,
    isRunning,
    isStarting: start.isPending,
    isStopping: stop.isPending,
    finishedJobs,
    totalJobs,
    skipped,
    startedAt,
    error: start.isError && start.variables && isSelectedLibrary(start.variables.backend) ? start.error : stop.isError && stop.variables && isSelectedLibrary(stop.variables) ? stop.error : null,
    stopped: stop.isSuccess && !!stop.variables && isSelectedLibrary(stop.variables),
    statusError: isStatusError || !!backend && !connected,
    statusLoading: !!backend && connected && isStatusLoading,
    retryStatus: () => void refetchStatus(),
    stopUpdate: () => { if (backend) stop.mutate(backend); },
    request,
    startUpdate: () => { void request().catch(() => {}); },
    canUpdate: !!backend && connected && !!statusData && !isStatusError && !isRunning && !start.isPending,
  };
}
