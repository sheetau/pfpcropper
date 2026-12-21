import { canvasToImageBlob } from "../shared/image-export.js";

export async function encodeCrop(drawCrop, size, mimeType, transform, cancelled) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: Boolean(transform) });
  drawCrop(ctx, size, size);
  if (transform) {
    // Bound temporary pixel storage and yield between batches on large exports.
    const rows = Math.max(1, Math.floor(131072 / size));
    let batchStart = performance.now();
    for (let top = 0; top < size; top += rows) {
      const pixels = ctx.getImageData(0, top, size, Math.min(rows, size - top));
      transform(pixels.data);
      ctx.putImageData(pixels, 0, top);
      if (performance.now() - batchStart > 8 && top + rows < size) {
        await new Promise(resolve => setTimeout(resolve, 0));
        if (cancelled?.()) return null;
        batchStart = performance.now();
      }
    }
  }
  return canvasToImageBlob(canvas, mimeType);
}
