import type { CSSProperties } from "react";
import { MAX_STRIP_PAGE_GAP } from "../../stores/readerExperience";
import { useTranslation } from "../../hooks/useTranslation";

export function StripPageGap({ id, value, onChange }: { id?: string; value: number; onChange: (gap: number) => void }) {
  const { t } = useTranslation();
  const label = value === 0 ? t("reader_no_gap") : `${value} px`;
  const progress = { "--gap-progress": (value / MAX_STRIP_PAGE_GAP * 100) + "%" } as CSSProperties;
  return (
    <label className="yomi-preference-slider yomi-gap-slider">
      {t("reader_gap")}
      <span aria-hidden="true">{label}</span>
      <span className="yomi-gap-control" style={progress}>
        <input
          id={id}
          type="range"
          min={0}
          max={MAX_STRIP_PAGE_GAP}
          value={value}
          aria-valuetext={value === 0 ? label : t("reader_pixels", { count: value })}
          onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
        />
        <span className="yomi-gap-track" aria-hidden="true">
          <span className="yomi-gap-value">{value}</span>
        </span>
      </span>
    </label>
  );
}
