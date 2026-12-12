import { useSettingsStore } from "../stores/useSettingsStore";
import { paletteFor, type PaletteId } from "../theme/palettes";

export function BrandLogo({ className = "" }: { className?: string }) {
  const palette = useSettingsStore((state) => state.colorPalette);
  return <img src={`identity/logo-${paletteFor(palette).id}.webp`} alt="" aria-hidden="true" className={`yomi-logo-image ${className}`} width={64} height={64} decoding="async" />;
}

/** Decorative companion. It never appears over a comic or carries information. */
export function ReadingSpirit({ mood = "reading", className = "" }: { mood?: "reading" | "resting"; className?: string }) {
  const palette = useSettingsStore((state) => state.colorPalette);
  const visible = useSettingsStore((state) => state.showReadingSpirit);
  if (!visible) return null;
  return <img src={mood === "resting" ? "identity/spirit-resting.webp" : `identity/spirit-reading-${paletteFor(palette).id}.webp`} alt="" aria-hidden="true" className={`yomi-reading-spirit ${className}`} width={180} height={180} decoding="async" />;
}

/** One painted environment, blended into the sidebar rather than a cutout. */
export function SidebarCompanion() {
  const palette = useSettingsStore((state) => state.colorPalette);
  const visible = useSettingsStore((state) => state.showReadingSpirit);
  const incognito = useSettingsStore((state) => state.experience.incognito);
  if (!visible) return null;
  const id = paletteFor(palette).id;
  const night = incognito ? `sidebar-incognito-${id}` : `sidebar-${id}-dark`;
  const day = incognito ? `sidebar-incognito-${id}-light` : `sidebar-${id}-light`;
  const size = incognito ? 768 : 384;
  return <figure className="yomi-sidebar-companion" aria-hidden="true">
    <div className="yomi-sidebar-scene">
      <img className="yomi-sidebar-scene-dark" src={`identity/${night}.webp`} alt="" width={size} height={size} decoding="async" />
      <img className="yomi-sidebar-scene-light" src={`identity/${day}.webp`} alt="" width={size} height={size} decoding="async" />
    </div>
    <figcaption>{incognito ? "Reading quietly." : "Between the pages."}</figcaption>
  </figure>;
}

export function SanctuaryArt({ appearance, pureBlack, preview }: { preview?: PaletteId; appearance: "light" | "dark" | "system" | "black"; pureBlack: boolean }) {
  const palette = useSettingsStore((state) => state.colorPalette);
  const id = preview ?? palette;
  const night = id === "ember" ? "sanctuary-ember" : `sanctuary-${id}-dark`;
  const day = `sanctuary-${id}-day`;
  return <picture className={preview ? "room-thumbnail" : "yomi-sanctuary-art"} data-lighting={appearance} data-pure-black={pureBlack || undefined} aria-hidden="true">
    {appearance === "system" && <source media="(prefers-color-scheme: light)" srcSet={`identity/${day}.webp`} />}
    <img src={`identity/${appearance === "light" ? day : night}.webp`} alt="" />
  </picture>;
}
