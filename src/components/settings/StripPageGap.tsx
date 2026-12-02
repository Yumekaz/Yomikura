import { MAX_STRIP_PAGE_GAP } from "../../stores/readerExperience";

export function StripPageGap({ id, value, onChange }: { id?: string; value: number; onChange: (gap: number) => void }) {
  const label = value === 0 ? "No gap" : `${value} px`;
  return (
    <label className="yomi-preference-slider">
      Gap between long-strip pages
      <span aria-hidden="true">{label}</span>
      <input
        id={id}
        type="range"
        min={0}
        max={MAX_STRIP_PAGE_GAP}
        value={value}
        aria-valuetext={value === 0 ? label : `${value} pixels`}
        onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
      />
    </label>
  );
}
