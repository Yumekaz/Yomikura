import { Link } from "react-router-dom";
import { useSettingsStore } from "../stores/useSettingsStore";

export function ReadingModeNotice() {
  const downloadedOnly = useSettingsStore((state) => state.experience.downloadedOnly);
  const updateExperience = useSettingsStore((state) => state.updateExperience);
  if (!downloadedOnly) return null;
  return (
    <div className="yomi-reading-mode-notice">
      <p role="status">Downloaded books only.</p>
      <div>
        <button type="button" className="yomi-text-link" onClick={() => updateExperience({ downloadedOnly: false })}>Show all books</button>
        <Link className="yomi-text-link" to="/settings/privacy">Reading preferences</Link>
      </div>
    </div>
  );
}
