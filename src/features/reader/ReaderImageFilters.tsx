import { useId } from "react";
import { useTranslation } from "../../hooks/useTranslation";
import type { ImageFilters } from "../../stores/useSettingsStore";

export default function ReaderImageFilters({ imageFilters, setImageFilters, cropBorders, setCropBorders }: {
  imageFilters: ImageFilters;
  setImageFilters: (filters: Partial<ImageFilters>) => void;
  cropBorders: boolean;
  setCropBorders: (enabled: boolean) => void;
}) {
  const { t } = useTranslation();
  const cropHint = useId();
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-300">{t("reader_crop")}</span>
        <button
          type="button"
          onClick={() => setCropBorders(!cropBorders)}
          aria-label={t("reader_crop")}
          aria-describedby={cropHint}
          aria-pressed={cropBorders}
          className="yomi-reader-switch"
        >
          <span aria-hidden="true" />
        </button>
      </div>

      <p id={cropHint} className="text-xs text-slate-400">{t("reader_crop_hint")}</p>
      {([
        ["grayscale", "reader_grayscale", 0, 100],
        ["invert", "reader_invert", 0, 100],
        ["brightness", "reader_brightness", 50, 150],
        ["contrast", "reader_contrast", 50, 150],
      ] as const).map(([key, label, min, max]) => (
        <label className="flex flex-col gap-1.5" key={key}>
          <span className="flex items-center justify-between text-xs text-slate-400">
            {t(label)}<span aria-hidden="true">{imageFilters[key]}%</span>
          </span>
          <input
            type="range"
            aria-label={t(label)}
            aria-valuetext={imageFilters[key] + "%"}
            min={min}
            max={max}
            value={imageFilters[key]}
            onChange={(event) => setImageFilters({ [key]: event.currentTarget.valueAsNumber })}
            className="w-full h-1 bg-ink-950 rounded-lg appearance-none cursor-pointer accent-yomi-jade"
          />
        </label>
      ))}
    </div>
  );
}
