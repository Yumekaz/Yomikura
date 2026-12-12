import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import { useFeedback } from "../ui/FeedbackProvider";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { useLibraryUpdate } from "../../hooks/useLibraryUpdate";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import "./refresh.css";

const preference = "yomikura-pull-refresh";
function enabled() {
  try { return localStorage.getItem(preference) !== "off"; } catch { return true; }
}

export function PullPreference() {
  const { notify } = useFeedback();
  const [on, set] = useState(enabled);
  return <label className="pull-setting"><input type="checkbox" checked={on} onChange={() => {
    try { localStorage.setItem(preference, on ? "off" : "on"); set(!on); }
    catch { notify("Couldn’t save the gesture preference.", "error"); }
  }} />Pull to refresh</label>;
}

interface Props {
  label: string;
  action: () => Promise<unknown>;
  blocked?: string;
  button?: boolean;
  scope?: string;
}

export function PullRefresh(props: Props) {
  const { notify } = useFeedback();
  const { key } = useLocation();
  const backend = useProgressBackend();
  const connected = useSettingsStore(s => s.mockMode || s.connectionStatus === "connected");
  const reduced = useSettingsStore(s => s.reducedMotion);
  const [offer, setOffer] = useState(false);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const bubble = useRef<HTMLButtonElement>(null);
  const identity = JSON.stringify([key, backend?.key, backend?.libraryId, props.scope, props.label]);

  async function run() {
    setOffer(false);
    bubble.current!.removeAttribute("data-pulling");
    if (busy.current || !backend || !isSelectedLibrary(backend)) return;
    const { blocked, action } = props;
    if (!connected) return notify("Reconnect to refresh.", "info");
    if (blocked) return notify(blocked, "info");
    busy.current = true;
    setPending(true);
    try { await action(); }
    catch {
      if (isSelectedLibrary(backend)) notify("Couldn’t confirm the refresh. Try again.", "error");
    } finally { busy.current = false; setPending(false); }
  }

  const invoke = useRef(run);
  invoke.current = run;
  useEffect(() => {
    const el = bubble.current!;
    let origin: Touch | undefined, armed = false, wheel = 0, timer = 0;
    let samples = 0, rejected = false;
    const anchor = () => {
      const bar = main?.querySelector(".yomi-shelf-collection, .yomi-updates-filters, .journal-tools");
      const top = bar?.getBoundingClientRect().bottom ?? 48;
      el.style.top = Math.max(0, Math.min(top, innerHeight - 160)) + "px";
    };
    const allowed = (target: EventTarget | null) => {
      if (!(target instanceof Element) || !target.closest("#main-content") || busy.current || !enabled() ||
          window.scrollY > 0 || document.querySelector('[aria-modal="true"], [data-yomi-confirm], .yomi-select-popup, .yomi-selection-bar, .yomi-toolbar-panel:not([hidden])') ||
          target.closest('input, textarea, select, [contenteditable], [role="slider"], .yomi-shelf-collection, [inert]')) return false;
      for (let node: Element | null = target; node; node = node.parentElement) if (node.scrollTop > 0) return false;
      return true;
    };
    const paint = (distance: number) => {
      armed = distance >= 106;
      el.toggleAttribute("data-armed", armed);
      el.toggleAttribute("data-pulling", distance > 0);
      el.style.setProperty("--drop", Math.min(60, distance * .44) + "px");
      el.style.setProperty("--turn", Math.min(distance * 2.8, 360) + "deg");
    };
    function cancel() {
      origin = undefined; samples = wheel = 0; rejected = false; clearTimeout(timer);
      setOffer(false); paint(0);
    }
    function multi(e: TouchEvent) { if (e.touches.length > 1) cancel(); }
    function start(e: TouchEvent) {
      cancel();
      if (e.touches.length === 1 && allowed(e.target)) { anchor(); origin = e.touches[0]; }
    }
    function move(e: TouchEvent) {
      if (!origin) return;
      const point = e.touches[0];
      if (e.touches.length !== 1 || !e.cancelable || point.identifier !== origin.identifier) return cancel();
      const y = point.clientY - origin.clientY, x = Math.abs(point.clientX - origin.clientX);
      if (y < 0 || x > Math.max(6, y)) return cancel();
      if (y > 5) e.preventDefault();
      paint(y);
    }
    function release(e: TouchEvent) {
      if (!origin) return;
      const end = e.changedTouches[0];
      const dy = end?.clientY - origin.clientY;
      const fire = armed && end?.identifier === origin.identifier && dy >= 106 &&
        Math.abs(end.clientX - origin.clientX) < dy && !e.touches.length && allowed(e.target);
      cancel();
      if (fire) void invoke.current();
    }
    // WebView2 exposes smooth scrolling as pixels, without a reliable finger-up signal.
    // A burst starting below the top must stay rejected through its inertial tail.
    function roll(e: WheelEvent) {
      const desktop = isTauri();
      clearTimeout(timer);
      const dy = -e.deltaY;
      rejected ||= !!origin || e.ctrlKey || e.shiftKey || !!e.deltaMode ||
        Math.abs(e.deltaX) >= dy || !allowed(e.target) || (desktop && dy >= 80);
      if (rejected) { paint(0); setOffer(false); }
      else {
        if (!wheel) anchor();
        wheel += dy;
        samples++;
        paint(wheel * .8);
        if (!desktop && wheel >= 130) setOffer(true);
      }
      timer = window.setTimeout(() => {
        const fire = desktop && armed && samples >= 4 && allowed(e.target);
        cancel();
        if (fire) void invoke.current();
      }, !desktop && !rejected && wheel >= 130 ? 3500 : 180);
    }
    const main = document.getElementById("main-content");
    if (!main) return;
    cancel();
    const events = new AbortController();
    const { signal } = events;
    document.addEventListener("touchstart", multi, { capture: true, signal });
    main.addEventListener("touchstart", start, { passive: true, signal });
    main.addEventListener("touchmove", move, { passive: false, signal });
    main.addEventListener("touchcancel", cancel, { signal });
    main.addEventListener("touchend", release, { signal });
    main.addEventListener("wheel", roll, { passive: true, signal });
    window.addEventListener("blur", cancel, { signal });
    return () => {
      clearTimeout(timer);
      events.abort();
    };
  }, [identity, connected]);

  return <>
    {props.button && <button type="button" className="yomi-icon-button scope-refresh" disabled={pending}
      data-tooltip="" aria-label={props.label} onClick={run}><RefreshCw aria-hidden="true" /></button>}
    {createPortal(<button ref={bubble} type="button" className="pull-refresh" data-offer={offer || undefined}
      aria-label={props.label} data-tooltip={offer ? props.label : undefined} data-busy={pending || undefined} data-still={reduced || undefined} aria-hidden={!offer} tabIndex={offer ? 0 : -1}
      onClick={offer ? run : undefined}><RefreshCw aria-hidden="true" /></button>, document.body)}
  </>;
}

export function LibraryRefresh({ active = null, categories = [], filtered = false, button = false }: {
  active?: number | string | null;
  categories?: { id: number | string; name: string }[];
  filtered?: boolean;
  button?: boolean;
}) {
  const update = useLibraryUpdate();
  const { confirm, notify } = useFeedback();
  const category = categories.find(c => String(c.id) === String(active));
  const ambiguous = filtered || active !== null && !category;
  const label = category ? "Check collection · " + category.name : ambiguous ? "Choose update scope" : "Check library";
  const guard = useRef("");
  const scope = JSON.stringify([active, category?.name, ambiguous, update.backend]);
  useEffect(() => { guard.current = scope; return () => { guard.current = ""; }; }, [scope]);
  return <PullRefresh label={label} scope={scope} button={button}
    blocked={active !== null && !category && !String(active).startsWith("smart:") ? "Collection unavailable." : update.isRunning ? "A library check is already running." : !update.canUpdate ? "Library status unavailable." : undefined}
    action={async () => {
      if (ambiguous && !await confirm({
        title: category ? "Check the full collection?" : "Check the whole library?",
        detail: "Check " + (category ? category.name : "all eligible books") + ", including books outside these results.",
        confirmLabel: category ? "Check collection" : "Check library",
      })) return;
      if (guard.current !== scope) return;
      const result = await update.request(category, () => guard.current === scope);
      if (guard.current !== scope) return;
      const jobs = result?.updateLibrary?.updateStatus.jobsInfo;
      notify(!jobs ? "A check is already active." : update.backend?.isDemo ? "Demo check complete." : "Check requested.", "info");
    }} />;
}
