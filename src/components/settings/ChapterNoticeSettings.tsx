import { useTranslation } from "../../hooks/useTranslation";
import type { ChapterNoticePreferences } from "../../stores/chapterNoticePreferences";
import { useSettingsStore } from "../../stores/useSettingsStore";

export default function ChapterNoticeSettings() {
  const { t } = useTranslation();
  const { experience: { chapterNotices: value }, updateExperience } = useSettingsStore();
  const change = (patch: Partial<ChapterNoticePreferences>) => updateExperience((current) => ({ chapterNotices: { ...current.chapterNotices, ...patch } }));
  return <section className="yomi-reader-preferences" aria-labelledby="chapter-notice-title">
    <h2 id="chapter-notice-title">Chapter notices</h2>
    <p>Show an in-app notice when a library check finds new unread chapters. Updates → Release filters controls which chapters count. Notices run while Yomikura is open.</p>
    <label className="yomi-preference-toggle"><span><strong>New chapter notices</strong></span><input type="checkbox" checked={value.enabled} onChange={(event) => change({ enabled: event.target.checked })} /></label>
    <label className="yomi-preference-toggle">
      <span><strong>{t("unread_badge")}</strong><small>{t("unread_badge_hint")}</small></span>
      <input type="checkbox" checked={value.showBadge} onChange={(event) => change({ showBadge: event.target.checked })} />
    </label>
    {(value.enabled || value.showBadge) && <>
      <div className="yomi-preference-grid mt-3">
        <label className="yomi-preference-choice">Quiet hours start<input className="yomi-field" type="time" value={value.quietFrom} onChange={(event) => change({ quietFrom: event.target.value })} /></label>
        <label className="yomi-preference-choice">Quiet hours end<input className="yomi-field" type="time" value={value.quietUntil} onChange={(event) => change({ quietUntil: event.target.value })} /></label>
      </div>
      <p className="mt-2 text-xs">Enter both times to delay notices and hide badges. The schedule uses your device’s local time.</p>
      <label className="yomi-preference-toggle"><span><strong>Pause notice checks during Data Saver</strong><small>Applies when your browser or WebView reports Data Saver. Suwayomi keeps its server schedule.</small></span><input type="checkbox" checked={value.respectDataSaver} onChange={(event) => change({ respectDataSaver: event.target.checked })} /></label>
    </>}
  </section>;
}
