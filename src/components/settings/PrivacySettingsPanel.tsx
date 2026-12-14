import { trackerPolicy, trackingKey } from "../../api/suwayomi/trackingPolicy";
import { SettingsLink } from "../SettingsLink";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { synchronizeTracking } from "../../api/suwayomi/trackingSync";
import { DesktopSettingsPanel } from "./DesktopSettingsPanel";

export function PrivacySettingsPanel() {
  const { experience, updateExperience } = useSettingsStore(), backend = useProgressBackend();
  const profile=useSettingsStore(s=>s.activeProfileId);
  const policy=backend ? trackerPolicy(backend,{activeProfileId:profile,experience}) : {automaticProgress:true,manualProgress:false};
  const setTracking=(field:"automaticProgress"|"manualProgress",enabled:boolean)=>{
    if(!backend)return;
    updateExperience(current=>({trackingPolicies:{...current.trackingPolicies,
      [trackingKey(backend,profile)]:{...trackerPolicy(backend,{activeProfileId:profile,experience:current}),[field]:enabled}}}));
    if(enabled)void synchronizeTracking(backend).catch(()=>undefined);
  };
  return <div className="space-y-6"><section className="yomi-reader-preferences" aria-labelledby="reading-privacy-title"><h2 id="reading-privacy-title">Read on your own terms</h2><p>Choose what’s recorded and what stays in view.</p>
    <label className="yomi-preference-toggle"><span><strong>Incognito reading</strong><small>New reading progress, history and automatic tracker updates are paused. Your earlier activity stays saved; manual edits still work.</small></span><input id="privacy-incognito" type="checkbox" aria-label="Incognito reading" checked={experience.incognito} onChange={(event) => updateExperience({ incognito: event.target.checked })} /></label>
    <label className="yomi-preference-toggle"><span><strong>Downloaded books only</strong><small>Show books and chapters available on this device or downloaded on your server. Your other filters are kept for when you turn this off.</small></span><input id="privacy-downloads-only" type="checkbox" aria-label="Downloaded books only" checked={experience.downloadedOnly} onChange={(event) => updateExperience({ downloadedOnly: event.target.checked })} /></label>
    <label className="yomi-preference-toggle"><span><strong>Hide books when you switch away</strong><small>A quiet cover hides the window while it isn’t active. This is a privacy curtain; use your device’s screen lock to control access.</small></span><input id="privacy-curtain" type="checkbox" aria-label="Hide books when you switch away" checked={experience.privacyCurtain} onChange={(event) => updateExperience({ privacyCurtain: event.target.checked })} /></label>
  </section><section className="yomi-reader-preferences" aria-labelledby="tracking-policy-title"><h2 id="tracking-policy-title">Tracking preferences</h2><p>Each connected library keeps its own choice.</p><label className="yomi-preference-toggle"><span><strong>Update linked trackers after reading</strong><small>Send completed chapters after your library confirms the reading progress. Turning this off retains pending requests; manual synchronization remains available.</small></span><input type="checkbox" id="tracking-auto" aria-label="Update linked trackers after reading" checked={policy.automaticProgress} disabled={!backend} onChange={event=>setTracking("automaticProgress",event.target.checked)}/></label>
    <label className="yomi-preference-toggle"><span><strong>Update linked trackers when I mark chapters read</strong>
      <small>Includes bulk actions. Suwayomi syncs the highest read chapter. If it differs from your approved progress, review the book before syncing.</small></span>
      <input type="checkbox" id="tracking-manual" aria-label="Update linked trackers when I mark chapters read" checked={policy.manualProgress}
        disabled={!backend || !backend.libraryId || backend.isDemo} onChange={event=>setTracking("manualProgress",event.target.checked)}/></label>
    <p className="!mt-4 text-xs">{experience.incognito ? "Automatic tracking is paused while incognito reading is active." : "Link the correct edition on a book’s details page before synchronizing."} <SettingsLink to="/settings/advanced">Manage tracker accounts</SettingsLink></p></section>
  <DesktopSettingsPanel />
  <section className="yomi-reader-preferences"><h2>Your library stays yours</h2><p>Yomikura doesn’t collect analytics or reading telemetry. Sources and linked tracking providers receive the requests you choose to send. Incognito doesn’t hide those network requests, encrypt library files, or remove earlier records.</p></section></div>;
}
