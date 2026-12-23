import { applyFilter, blendFilter } from "./filter-lut.js";

const PREVIEW_RENDER_SCALE = 2;

export function previewPixels(length) {
  return Math.max(1, Math.round(length * window.devicePixelRatio * PREVIEW_RENDER_SCALE));
}

export function createPreviewRenderer(colorPreview, previewImage, previewTargets, renderCurrentViewToCanvas) {
  const colorContext = colorPreview.getContext("2d", { willReadFrequently: true });
  const previewContexts = new Map();
  let lastUnfilteredImageUrl;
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
    const width = previewPixels(target.clientWidth);
    const height = previewPixels(target.clientHeight);
    if (ctx.canvas.width !== width || ctx.canvas.height !== height) {
      if (ctx.canvas.width !== width) ctx.canvas.width = width;
      if (ctx.canvas.height !== height) ctx.canvas.height = height;
      lastUnfilteredImageUrl = null;
    }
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

  function render(size, adjust, lut, filterStrength, filterTile) {
    const transform = adjust || lut;
    colorPreview.hidden = !transform;
    previewImage.style.visibility = transform ? "hidden" : "";
    if (transform) {
      renderColorPreview(size, adjust, lut, filterStrength);
    } else {
      previewSource = cachedSource = null;
      adjustedPixels = filteredPixels = mixedPixels = null;
    }
    const contexts = previewTargets.map(getPreviewContext);
    if (filterTile) contexts.push(filterTile.getContext("2d"));
    const imageUrl = transform ? null : previewImage.src;
    // Draw a new image directly at each size first. Taking a canvas snapshot
    // earlier can change the browser's downsampling of small JPEG previews.
    const crops = transform || imageUrl === lastUnfilteredImageUrl ? [] : null;
    lastUnfilteredImageUrl = imageUrl;
    for (const ctx of contexts) {
      const { width, height } = ctx.canvas;
      const crop = crops?.find(canvas => canvas.width === width && canvas.height === height);
      if (crop || transform) {
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(crop ?? colorPreview, 0, 0, width, height);
      } else {
        renderCurrentViewToCanvas(ctx, width, height);
      }
      if (!crop) crops?.push(ctx.canvas);
    }
  }

  function clear() {
    lastUnfilteredImageUrl = null;
    previewSource = cachedSource = adjustedPixels = filteredPixels = mixedPixels = null;
    colorPreview.hidden = true;
    colorPreview.width = colorPreview.height = 0;
    for (const ctx of previewContexts.values()) ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  }
  return {
    render, clear,
    get thumbnail() { return previewContexts.get(previewTargets[0])?.canvas; },
    invalidate() { previewSource = null; },
  };
}
