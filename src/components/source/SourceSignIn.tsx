import type { MouseEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { createGraphqlClient } from "../../api/graphql/client";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";
import { isCurrentProgressBackend } from "../../api/suwayomi/progressSync";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { useTranslation } from "../../hooks/useTranslation";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { safeExternalUrl } from "../../utils/externalNavigation";

export default function SourceSignIn({ sourceId }: { sourceId: unknown }) {
  const backend = useProgressBackend();
  const profileId = useSettingsStore((state) => state.activeProfileId);
  const { t } = useTranslation();
  const id = typeof sourceId === "string" || typeof sourceId === "number" ? String(sourceId) : "";
  const signIn = useQuery({
    queryKey: ["source-sign-in", backend?.key, backend?.libraryId, profileId, id],
    enabled: !!backend?.libraryId && !backend.isDemo && /^-?\d+$/.test(id) && id !== "0",
    retry: false,
    queryFn: async ({ signal }) => {
      if (!backend?.libraryId) throw new Error("Reconnect your library before opening source sign-in.");
      const { serverBaseUrl, libraryId } = backend;
      const data = await createGraphqlClient(serverBaseUrl + "/api/graphql", { signal, libraryId }, "live").GetSourceSignIn({ id });
      await assertLibrarySession(serverBaseUrl, libraryId);
      const site = String(data.source.id) === id && safeExternalUrl(data.source.homeUrl);
      if (!site) return null;
      return { enabled: data.settings.kcefEnabled, url: serverBaseUrl + "/api/v1/webview#" + encodeURIComponent(site) };
    },
  });
  if (!backend || !signIn.data) return null;
  if (!signIn.data.enabled) {
    return <p className="mt-4 text-sm text-slate-300">{t("source_sign_in_unavailable")}</p>;
  }
  const checkProfile = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!isCurrentProgressBackend(backend) || useSettingsStore.getState().activeProfileId !== profileId) event.preventDefault();
  };
  return (
    <div className="mt-4 space-y-2">
      <a className="yomi-button yomi-button-secondary" href={signIn.data.url} target="_blank" rel="noopener noreferrer"
        onClick={checkProfile} onAuxClick={checkProfile}>{t("source_sign_in")}</a>
      <p className="text-sm text-slate-300">{t("source_sign_in_retry")}</p>
    </div>
  );
}
