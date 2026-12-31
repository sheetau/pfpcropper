import { applyFilter, blendFilter } from "./filter-lut.js";
import { getRotationRadians } from "./geometry.js";

const PREVIEW_RENDER_SCALE = 2;

// The preview, filter thumbnails and export must sample the same source rectangle.
export function drawCropView(ctx, image, view, width, height, cropWidth, cropHeight = cropWidth) {
  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.scale(width / cropWidth, height / cropHeight);
  ctx.rotate(getRotationRadians(view));
  ctx.scale(view.flipX, view.flipY);
  ctx.drawImage(
    image,
    -view.localOffsetX - view.width / 2,
    -view.localOffsetY - view.height / 2,
    view.width,
    view.height,
  );
  ctx.restore();
}

export function previewPixels(length) {
  return Math.max(1, Math.round(length * window.devicePixelRatio * PREVIEW_RENDER_SCALE));
}

export function createColorPreview(colorPreview, renderCurrentViewToCanvas) {
  const colorContext = colorPreview.getContext("2d", { willReadFrequently: true });
  let previewSource;
  let adjustedPixels, filteredPixels, mixedPixels;
  let cachedSource, cachedAdjustment, cachedLut;

  function render(width, height, adjust, lut, filterStrength) {
    if (colorPreview.width !== width || colorPreview.height !== height) {
      colorPreview.width = width;
      colorPreview.height = height;
      previewSource = null;
      adjustedPixels = filteredPixels = mixedPixels = null;
    }
    if (!previewSource) {
      renderCurrentViewToCanvas(colorContext, width, height);
      previewSource = colorContext.getImageData(0, 0, width, height);
    }
    const changed = previewSource !== cachedSource || adjust !== cachedAdjustment;
    let base = previewSource;
    if (adjust) {
      adjustedPixels ??= colorContext.createImageData(width, height);
      if (changed) adjust(previewSource.data, adjustedPixels.data);
      base = adjustedPixels;
    }
    cachedSource = previewSource;
    cachedAdjustment = adjust;
    let output = base;
    if (lut) {
      filteredPixels ??= colorContext.createImageData(width, height);
      if (changed || lut !== cachedLut) applyFilter(base.data, filteredPixels.data, lut);
      output = filteredPixels;
      if (filterStrength < 100) {
        mixedPixels ??= colorContext.createImageData(width, height);
        blendFilter(base.data, filteredPixels.data, mixedPixels.data, filterStrength);
        output = mixedPixels;
      }
    }
    cachedLut = lut;
    colorContext.putImageData(output, 0, 0);
  }

  return {
    render,
    invalidate() { previewSource = null; },
    clear() {
      previewSource = cachedSource = adjustedPixels = filteredPixels = mixedPixels = null;
    },
  };
}

export function createPreviewRenderer(colorPreview, previewImage, previewTargets, renderCurrentViewToCanvas) {
  const colors = createColorPreview(colorPreview, renderCurrentViewToCanvas);
  const previewContexts = new Map();
  let lastUnfilteredImageUrl;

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

  function render(size, adjust, lut, filterStrength, filterTile) {
    const transform = adjust || lut;
    colorPreview.hidden = !transform;
    previewImage.style.visibility = transform ? "hidden" : "";
    if (transform) {
      colors.render(size, size, adjust, lut, filterStrength);
    } else {
      colors.clear();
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
    colors.clear();
    colorPreview.hidden = true;
    colorPreview.width = colorPreview.height = 0;
    for (const ctx of previewContexts.values()) ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  }
  return {
    render, clear,
    get thumbnail() { return previewContexts.get(previewTargets[0])?.canvas; },
    invalidate: colors.invalidate,
  };
}
