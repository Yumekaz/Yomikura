import { useSettingsStore } from "../../stores/useSettingsStore";
import { useTranslation } from "../../hooks/useTranslation";
import { defaultNavigation, destinations, placeTab, type Destination, type NavigationPreferences } from "../../stores/navigationPreferences";
import { ThemedSelect } from "../ui/ThemedSelect";

export function NavigationPreferencesPanel() {
  const { t } = useTranslation();
  const navigation = useSettingsStore(state => state.experience.navigation);
  const update = useSettingsStore(state => state.updateExperience);
  const change = (patch: Partial<NavigationPreferences>) =>
    update(current => ({ navigation: { ...current.navigation, ...patch } }));
  const options = destinations.map(key => <option key={key} value={key}>{t(key)}</option>);
  return <fieldset className="yomi-appearance-section prefs-navigation">
    <legend>{t("nav_preferences")}</legend>
    <div className="yomi-preference-choice">
      <label htmlFor="nav-start">{t("nav_start")}</label>
      <ThemedSelect id="nav-start" value={navigation.start} aria-label={t("nav_start")}
        onValueChange={value => change({start:value as Destination})}>{options}</ThemedSelect>
    </div>
    <div className="prefs-nav-tabs">
      <strong>{t("nav_compact")}</strong>
      <p className="yomi-setting-description">{t("nav_remaining")}</p>
      <div className="prefs-tab-order">
        {navigation.compact.map((tab, slot) => {
          const label = t("nav_slot", { slot: slot + 1 });
          return <div key={slot}>
            <label htmlFor={"nav-slot-" + slot}>{label}</label>
            <ThemedSelect id={"nav-slot-" + slot} value={tab} aria-label={label}
              onValueChange={value => change({compact:placeTab(navigation.compact,slot,value as Destination)})}>{options}</ThemedSelect>
          </div>;
        })}
      </div>
    </div>
    {(["labels", "right", "quick"] as const).map(key => <label key={key} className="yomi-preference-toggle">
      <span><strong>{t(`nav_${key}`)}</strong></span>
      <span className="yomi-switch"><input id={"nav-" + key} type="checkbox" checked={navigation[key]} onChange={e=>change({[key]:e.target.checked})}/><span aria-hidden="true"/></span>
    </label>)}
    <button className="yomi-text-link" type="button" onClick={()=>change(defaultNavigation)}>{t("nav_reset")}</button>
  </fieldset>;
}
