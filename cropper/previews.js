import { applyFilter, blendFilter } from "./filter-lut.js";

const PREVIEW_RENDER_SCALE = 2;

export function createPreviewRenderer(colorPreview, previewImage, previewTargets, renderCurrentViewToCanvas) {
  const colorContext = colorPreview.getContext("2d", { willReadFrequently: true });
  const previewContexts = new Map();
  let previewSource;
  let adjustedPixels, filteredPixels, mixedPixels;
  let cachedSource, cachedAdjustment, cachedLut;

  function getPreviewContext(target) {
    let ctx = previewContexts.get(target);
    if (!ctx) {
      const canvas = document.createElement("canvas");
      canvas.className = "preview-surface";
      target.prepend(canvas);
      ctx = canvas.getContext("2d");
      previewContexts.set(target, ctx);
    }
    const scale = window.devicePixelRatio * PREVIEW_RENDER_SCALE;
    const width = Math.max(1, Math.round(target.clientWidth * scale));
    const height = Math.max(1, Math.round(target.clientHeight * scale));
    if (ctx.canvas.width !== width) ctx.canvas.width = width;
    if (ctx.canvas.height !== height) ctx.canvas.height = height;
    return ctx;
  }

  function renderColorPreview(size, adjust, lut, filterStrength) {
    if (colorPreview.width !== size || colorPreview.height !== size) {
      colorPreview.width = colorPreview.height = size;
      previewSource = null;
      adjustedPixels = filteredPixels = mixedPixels = null;
    }
    if (!previewSource) {
      renderCurrentViewToCanvas(colorContext, size, size);
      previewSource = colorContext.getImageData(0, 0, size, size);
    }
    const changed = previewSource !== cachedSource || adjust !== cachedAdjustment;
    let base = previewSource;
    if (adjust) {
      adjustedPixels ??= colorContext.createImageData(size, size);
      if (changed) adjust(previewSource.data, adjustedPixels.data);
      base = adjustedPixels;
    }
    cachedSource = previewSource;
    cachedAdjustment = adjust;
    let output = base;
    if (lut) {
      filteredPixels ??= colorContext.createImageData(size, size);
      if (changed || lut !== cachedLut) applyFilter(base.data, filteredPixels.data, lut);
      output = filteredPixels;
      if (filterStrength < 100) {
        mixedPixels ??= colorContext.createImageData(size, size);
        blendFilter(base.data, filteredPixels.data, mixedPixels.data, filterStrength);
        output = mixedPixels;
      }
    }
    cachedLut = lut;
    colorContext.putImageData(output, 0, 0);
  }

  function render(size, adjust, lut, filterStrength) {
    const transform = adjust || lut;
    colorPreview.hidden = !transform;
    previewImage.style.visibility = transform ? "hidden" : "";
    if (transform) {
      renderColorPreview(size, adjust, lut, filterStrength);
    } else {
      previewSource = cachedSource = null;
      adjustedPixels = filteredPixels = mixedPixels = null;
    }
    for (const target of previewTargets) {
      const ctx = getPreviewContext(target);
      const { width, height } = ctx.canvas;
      if (transform) {
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(colorPreview, 0, 0, width, height);
      } else {
        renderCurrentViewToCanvas(ctx, width, height);
      }
    }
  }

  return { render, invalidate() { previewSource = null; } };
}
