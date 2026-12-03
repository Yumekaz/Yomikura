import { progressBackend } from "../../api/suwayomi/backendIdentity";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { blankBorderBounds } from "./imageGeometry";

function measureBorders(image: HTMLImageElement) {
  const { naturalWidth, naturalHeight } = image;
  const scale = Math.min(1, 256 / Math.max(naturalWidth, naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(naturalHeight * scale));
  try {
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Image analysis is unavailable.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    const { x, y, width, height } = blankBorderBounds(pixels.data, canvas.width, canvas.height);
    const scaleX = naturalWidth / canvas.width, scaleY = naturalHeight / canvas.height;
    return { x: x * scaleX, y: y * scaleY, width: width * scaleX, height: height * scaleY };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

async function readablePage(url: string, signal: AbortSignal) {
  try {
    // A visible cross-origin image can come from a cached request without CORS headers.
    const response = await fetch(url, { cache: "no-store", signal });
    if (!response.ok) throw new Error("The source page could not be checked.");
    return await response.blob();
  } catch (error) {
    signal.throwIfAborted();
    const { serverBaseUrl, mockMode } = useSettingsStore.getState();
    if (!isTauri() || mockMode || new URL(url).origin !== new URL(serverBaseUrl).origin) throw error;
    const { readExportPage } = await import("./readerExport");
    return readExportPage(url, progressBackend(serverBaseUrl, false), signal);
  }
}

export async function inspectImageBorders(image: HTMLImageElement, lifetime: AbortSignal) {
  const signal = AbortSignal.any([lifetime, AbortSignal.timeout(10000)]);
  signal.throwIfAborted();
  try {
    return measureBorders(image);
  } catch (error) {
    if (!(error instanceof DOMException) || error.name !== "SecurityError") throw error;
  }
  const url = URL.createObjectURL(await readablePage(image.currentSrc, signal));
  try {
    const copy = new Image();
    copy.src = url;
    await copy.decode();
    signal.throwIfAborted();
    return measureBorders(copy);
  } finally {
    URL.revokeObjectURL(url);
  }
}
