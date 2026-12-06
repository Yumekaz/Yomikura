import { MAX_STRIP_PAGE_GAP } from "../../stores/readerExperience";
import { useTranslation } from "../../hooks/useTranslation";

export function StripPageGap({ id, value, onChange }: { id?: string; value: number; onChange: (gap: number) => void }) {
  const { t } = useTranslation();
  const label = value === 0 ? t("reader_no_gap") : `${value} px`;
  return (
    <label className="yomi-preference-slider">
      {t("reader_gap")}
      <span aria-hidden="true">{label}</span>
      <input
        id={id}
        type="range"
        min={0}
        max={MAX_STRIP_PAGE_GAP}
        value={value}
        aria-valuetext={value === 0 ? label : t("reader_pixels", { count: value })}
        onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
      />
    </label>
  );
}
