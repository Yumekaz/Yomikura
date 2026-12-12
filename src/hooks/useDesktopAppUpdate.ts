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

  // A Tauri offer owns a native resource, including any downloaded bytes.
  // An install in flight retains its handle until the checkpoint or handoff ends.
  const current = useRef<Update | null>(null);
  const active = useRef<Update | null>(null);
  const retire = useCallback(() => {
    const previous = current.current;
    current.current = null;
    if (previous && previous !== active.current) void previous.close().catch(() => undefined);
  }, []);
  useEffect(() => () => { request.current++; retire(); }, [retire]);

  const refresh = useCallback(async () => {
    if (active.current) return;
    retire();
    const ticket = ++request.current;
    setUpdate(null);
    setError(null);
    setBlock(null);
    setChecked(true);
    setChecking(true);
    try {
      const available = await checkStableDesktopUpdate();
      if (ticket === request.current) { current.current = available; setUpdate(available); }
      else await available?.close().catch(() => undefined);
    } catch (failure) {
      if (ticket === request.current) setError(updateFailure(failure, "checking"));
    } finally {
      if (ticket === request.current) setChecking(false);
    }
  }, [retire]);

  const install = async (onProgress?: (event: DownloadEvent) => void) => {
    if (!update || current.current !== update || active.current) return;
    active.current = update;
    setInstalling(true);
    setError(null);
    setBlock(null);
    let phase: UpdatePhase = "installing";
    try {
      setBlock(await installDesktopUpdate(update, (next) => { phase = next; }, onProgress));
    } catch (failure) {
      setError(updateFailure(failure, phase));
    } finally {
      active.current = null;
      if (current.current !== update) void update.close().catch(() => undefined);
      setInstalling(false);
    }
  };

  return { update, error, block, checked, checking, installing, refresh, install };
}
