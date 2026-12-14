import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { assertExportBackend, readExportPage } from "./readerExport";

export interface SpreadPage { url: string; page: number }

/** Input is the displayed order. Original page and chapter exports never use this canvas. */
export async function joinSpread(pages: SpreadPage[], backend: ProgressBackend, signal: AbortSignal) {
  if (pages.length !== 2 || Math.abs(pages[0].page - pages[1].page) !== 1) throw new Error("Open a two-page spread first.");
  const images: HTMLImageElement[] = [];
  const canvas = document.createElement("canvas");
  const check = () => assertExportBackend(backend,signal);
  let width = 0, height = 0;
  try {
    for (const page of pages) {
      check();
      const blob = await readExportPage(page.url,backend,signal,32 * 1024 * 1024);
      check();
      const image = new Image();
      images.push(image);
      image.src = URL.createObjectURL(blob);
      await image.decode();
      check();
      width += image.naturalWidth;
      height = Math.max(height,image.naturalHeight);
      if (!image.naturalWidth || !image.naturalHeight || width > 8192 || height > 8192 || width * height > 16000000)
        throw new Error("This spread is too large. Save each page separately.");
    }
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Cannot prepare the spread on this device.");
    context.drawImage(images[0],0,Math.floor((height-images[0].naturalHeight)/2));
    context.drawImage(images[1],images[0].naturalWidth,Math.floor((height-images[1].naturalHeight)/2));
    const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve,"image/png"));
    check();
    if (!png || png.size > 64 * 1024 * 1024) throw new Error("Could not create the spread. Save each page separately.");
    return png;
  } finally {
    canvas.width = canvas.height = 0;
    for (const image of images) { URL.revokeObjectURL(image.src); image.removeAttribute("src"); }
  }
}
