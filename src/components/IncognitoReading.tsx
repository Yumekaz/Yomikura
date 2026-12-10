import { EyeOff } from "lucide-react";
import { useSettingsStore } from "../stores/useSettingsStore";

export function IncognitoSwitch() {
  const enabled = useSettingsStore((state) => state.experience.incognito);
  const updateExperience = useSettingsStore((state) => state.updateExperience);
  return (
    <button type="button" role="switch" aria-checked={enabled} aria-label="Incognito reading" data-tooltip="" data-tooltip-side="right"
      className="yomi-incognito-switch" onClick={() => updateExperience((current) => ({ incognito: !current.incognito }))}>
      <EyeOff aria-hidden="true" />
      <span className="yomi-incognito-label">Incognito</span>
      <span className="yomi-incognito-track" aria-hidden="true" />
    </button>
  );
}

export function IncognitoBanner() {
  const enabled = useSettingsStore((state) => state.experience.incognito);
  const updateExperience = useSettingsStore((state) => state.updateExperience);
  if (!enabled) return null;
  return (
    <div className="yomi-incognito-banner">
      <EyeOff aria-hidden="true" />
      <p role="status">Incognito reading is on. New progress, history, and automatic tracking are paused.</p>
      <button type="button" onClick={() => {
        updateExperience({ incognito: false });
        const switchControl = document.querySelector<HTMLButtonElement>(".yomi-sidebar .yomi-incognito-switch");
        const focusTarget = switchControl?.getClientRects().length ? switchControl : document.getElementById("main-content");
        focusTarget?.focus({ preventScroll: true });
      }}>Turn off<span className="sr-only"> Incognito</span></button>
    </div>
  );
}
