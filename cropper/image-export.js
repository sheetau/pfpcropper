import { canvasToImageBlob } from "../shared/image-export.js";
import { applyFilter, blendFilter } from "./filter-lut.js";

export function createPixelTransform(adjust, lut, strength) {
  if (!lut || !strength) return adjust;
  let scratch;
  return pixels => {
    adjust?.(pixels);
    if (strength === 100) {
      applyFilter(pixels, pixels, lut);
    } else {
      if (scratch?.length !== pixels.length) scratch = new Uint8ClampedArray(pixels.length);
      applyFilter(pixels, scratch, lut);
      blendFilter(pixels, scratch, pixels, strength);
    }
  };
}

export async function encodeCrop(drawCrop, width, height, mimeType, transform, cancelled) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: Boolean(transform) });
  drawCrop(ctx, width, height);
  if (transform) {
    // Bound temporary pixel storage and yield between batches on large exports.
    const rows = Math.max(1, Math.floor(131072 / width));
    let batchStart = performance.now();
    for (let top = 0; top < height; top += rows) {
      const pixels = ctx.getImageData(0, top, width, Math.min(rows, height - top));
      transform(pixels.data);
      ctx.putImageData(pixels, 0, top);
      if (performance.now() - batchStart > 8 && top + rows < height) {
        await new Promise(resolve => setTimeout(resolve, 0));
        if (cancelled?.()) return null;
        batchStart = performance.now();
      }
    }
  }
  return canvasToImageBlob(canvas, mimeType);
}
