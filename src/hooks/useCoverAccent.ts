import { useCallback, useState } from "react";

const cachedColors = new Map<string, string>();
const maxCachedCovers = 160;

type Shade = { weight: number; red: number; green: number; blue: number };

function sampleTopShade(image: HTMLImageElement) {
  const canvas = document.createElement("canvas");
  canvas.width = 40;
  canvas.height = 24;
  const context = canvas.getContext("2d");
  if (!context || !image.naturalWidth || !image.naturalHeight) return;

  context.imageSmoothingEnabled = false;
  const top = Math.max(1, Math.floor(image.naturalHeight * .3));
  context.drawImage(image, 0, 0, image.naturalWidth, top, 0, 0, canvas.width, canvas.height);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const shades = new Map<number, Shade>();
  for (let index = 0; index < data.length; index += 4) {
    const red = data[index], green = data[index + 1], blue = data[index + 2], alpha = data[index + 3];
    const light = Math.max(red, green, blue), dark = Math.min(red, green, blue);
    const chroma = light - dark;
    if (alpha < 128 || light <= 28 || dark >= 228 || chroma < 10) continue;

    // Group similar shades before averaging so unrelated hues do not mix into gray.
    const shade = (red >> 5) * 64 + (green >> 5) * 8 + (blue >> 5);
    const weight = alpha / 255 * (.6 + chroma / 255);
    const entry = shades.get(shade) ?? { weight: 0, red: 0, green: 0, blue: 0 };
    entry.weight += weight;
    entry.red += red * weight;
    entry.green += green * weight;
    entry.blue += blue * weight;
    shades.set(shade, entry);
  }
  let dominant: Shade | undefined;
  for (const entry of shades.values()) {
    if (!dominant || entry.weight > dominant.weight) dominant = entry;
  }
  if (!dominant) return;
  const { red, green, blue, weight } = dominant;
  return "rgb(" + [red, green, blue].map(channel => Math.round(channel / weight)).join(", ") + ")";
}

export function useCoverAccent(coverKey: string | undefined) {
  const [sample, setSample] = useState<{ key: string; color: string }>();
  const sampleCover = useCallback((image: HTMLImageElement) => {
    if (!coverKey || cachedColors.has(coverKey)) return;
    try {
      const color = sampleTopShade(image);
      if (!color) return;
      cachedColors.set(coverKey, color);
      if (cachedColors.size > maxCachedCovers) {
        const oldest = cachedColors.keys().next().value;
        if (oldest !== undefined) cachedColors.delete(oldest);
      }
      setSample({ key: coverKey, color });
    } catch {
      // A cross-origin image can display even when the browser prohibits pixel reads.
    }
  }, [coverKey]);

  const sampleCoverBlob = useCallback(async (blob: Blob, signal: AbortSignal) => {
    if (!coverKey || cachedColors.has(coverKey) || signal.aborted) return;
    const url = URL.createObjectURL(blob);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      if (!signal.aborted) sampleCover(image);
    } catch {
      // Keep the palette wash if the already-fetched cover cannot be decoded.
    } finally {
      URL.revokeObjectURL(url);
    }
  }, [coverKey, sampleCover]);

  const color = coverKey ? cachedColors.get(coverKey) ?? (sample?.key === coverKey ? sample.color : undefined) : undefined;
  return { color, sampleCover, sampleCoverBlob };
}
