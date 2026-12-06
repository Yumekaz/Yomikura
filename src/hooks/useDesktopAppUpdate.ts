import { useCallback, useEffect, useRef, useState } from "react";
import type { DownloadEvent, Update } from "@tauri-apps/plugin-updater";
import { checkStableDesktopUpdate, installDesktopUpdate, type UpdateBlock } from "../utils/desktopUpdate";
import { updateFailure, type UpdatePhase } from "../utils/updateFailure";

export function useDesktopAppUpdate() {
  const [update, setUpdate] = useState<Update | null>(null);
  const [error, setError] = useState<ReturnType<typeof updateFailure> | null>(null);
  const [block, setBlock] = useState<UpdateBlock | null>(null);
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);
  const [installing, setInstalling] = useState(false);
  const request = useRef(0);

  useEffect(() => () => { request.current++; }, []);

  const refresh = useCallback(async () => {
    const ticket = ++request.current;
    setUpdate(null);
    setError(null);
    setBlock(null);
    setChecked(true);
    setChecking(true);
    try {
      const available = await checkStableDesktopUpdate();
      if (ticket === request.current) setUpdate(available);
      else await available?.close().catch(() => undefined);
    } catch (failure) {
      if (ticket === request.current) setError(updateFailure(failure, "checking"));
    } finally {
      if (ticket === request.current) setChecking(false);
    }
  }, []);

  const install = async (onProgress?: (event: DownloadEvent) => void) => {
    if (!update) return;
    setInstalling(true);
    setError(null);
    setBlock(null);
    let phase: UpdatePhase = "installing";
    try {
      setBlock(await installDesktopUpdate(update, (next) => { phase = next; }, onProgress));
    } catch (failure) {
      setError(updateFailure(failure, phase));
    } finally {
      setInstalling(false);
    }
  };

  return { update, error, block, checked, checking, installing, refresh, install };
}
