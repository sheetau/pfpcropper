import { createColorPreview, drawCropView } from "../cropper/previews.js";
import { setupToolTitle } from "../shared/tool-title.js";
import { setupRangeControl } from "../shared/range-control.js";

export function setupPreview({ stage, area, canvas, compact, zoomRange, getImage, getView }) {
  const frame = area.parentElement;
  const overflow = document.getElementById("overflow-preview");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const stageContext = overflow.getContext("2d");
  const updateZoom = setupRangeControl(zoomRange, "%");
  const colors = createColorPreview(canvas, copyCrop);
  const light = setupToolTitle(area, (context, width) => {
    if (getImage() && canvas.width) context.drawImage(canvas, 0, 0, width, width * canvas.height / canvas.width);
  });
  let scale = 1, density = 1, dirty = true;
  let zoomPercent = 100;
  let left, top, width, height;

  function draw(context, width, height, square = false) {
    const view = getView();
    const { crop } = view;
    context.clearRect(0, 0, width, height);
    const side = Math.min(crop.width, crop.height);
    drawCropView(context, getImage(), view, width, height,
      square ? side : crop.width, square ? side : crop.height);
  }

  function invalidate() {
    colors.invalidate();
    dirty = true;
  }

  function layout({ dragScale, selection, emptyFrame, replacing } = {}) {
    const { bounds, crop } = getView();
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    // 100% fits the original. A smaller crop may be enlarged into the same
    // space, keeping the dial and all four handles inside the stage.
    const content = compact.matches ? getComputedStyle(stage) : null;
    const availableWidth = content ? parseFloat(content.width) : w - 2 * 76;
    const availableHeight = content ? parseFloat(content.height) : h - 64;
    const base = Math.min(availableWidth / bounds.width, availableHeight / bounds.height);
    const fit = Math.min(availableWidth / crop.width, availableHeight / crop.height);
    const maximum = Math.max(1, Math.ceil(100 * fit / base - 1e-7));
    const minimum = Math.min(10, maximum);
    if (emptyFrame) {
      // Keep natural size between the empty frame's contain and cover scales.
      const sx = emptyFrame.width / bounds.width, sy = emptyFrame.height / bounds.height;
      const contain = Math.min(sx, sy), cover = Math.max(sx, sy);
      const initial = Math.min(cover, Math.max(1, contain));
      zoomPercent = Math.max(minimum, Math.min(maximum, 100 * initial / base));
    } else if (replacing) {
      // Carry the visible zoom within the limits of both crops.
      zoomPercent = Math.min(zoomPercent, Number(zoomRange.max), maximum);
    }
    scale = Math.min(dragScale ?? base * zoomPercent / 100, fit);
    if (Number(zoomRange.max) !== maximum) {
      zoomRange.min = minimum;
      zoomRange.max = maximum;
    }
    zoomRange.value = scale === fit ? maximum : Math.round(100 * scale / base);
    updateZoom();

    // While drawing a new crop the image stays fixed. Move the clipping
    // rectangle over the existing bitmap until the pointer is released.
    const x = selection?.left ?? Math.min(Math.floor((w - 1) / 2), Math.round((w - crop.width * scale) / 2));
    const y = selection?.top ?? Math.min(Math.floor((h - 1) / 2), Math.round((h - crop.height * scale) / 2));
    const frameWidth = selection?.width ?? w - 2 * x;
    const frameHeight = selection?.height ?? h - 2 * y;
    density = devicePixelRatio >= 1.5 && Math.max(w, h) <= 1200 ? 2 : 1;
    left = x * density;
    top = y * density;
    width = frameWidth * density;
    height = frameHeight * density;
    Object.assign(frame.style, {
      width: frameWidth + "px", height: frameHeight + "px",
      left: x + "px", top: y + "px",
    });
    const right = x + frameWidth, bottom = y + frameHeight;
    Object.assign(overflow.style, {
      left: -x + "px", top: -y + "px", width: w + "px", height: h + "px",
      // Keep transparent pixels transparent inside the crop.
      clipPath: `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0,
        ${x}px ${y}px, ${right}px ${y}px, ${right}px ${bottom}px, ${x}px ${bottom}px, ${x}px ${y}px)`,
    });
    if (overflow.width !== w * density) overflow.width = w * density;
    if (overflow.height !== h * density) overflow.height = h * density;
    if (selection) colors.invalidate();
    else invalidate();
  }

  // Preview magnification is independent of the crop, its edit history and PNG.
  function setZoom(value) {
    zoomRange.value = Math.round(value);
    if (zoomPercent === zoomRange.valueAsNumber) return false;
    zoomPercent = zoomRange.valueAsNumber;
    layout();
    return true;
  }

  // Rasterize the image only once. The color pipeline samples an exact
  // subrectangle of that same bitmap, with no second scale or rotation.
  function copyCrop(context) {
    context.clearRect(0, 0, width, height);
    context.drawImage(overflow, left, top, width, height, 0, 0, width, height);
  }

  function render(adjust, lut, strength, tile) {
    const w = width, h = height;
    if (dirty) {
      const view = getView();
      stageContext.clearRect(0, 0, overflow.width, overflow.height);
      stageContext.save();
      stageContext.translate(left, top);
      // Snap the clip to device pixels, never the image's aspect ratio.
      const pixels = density * scale;
      drawCropView(stageContext, getImage(), view, w, h, w / pixels, h / pixels);
      stageContext.restore();
    }
    if (adjust || lut) {
      colors.render(w, h, adjust, lut, strength);
    } else {
      colors.clear();
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      copyCrop(ctx);
    }
    dirty = false;
    if (tile) {
      const side = Math.min(w, h);
      const thumb = tile.getContext("2d");
      thumb.clearRect(0, 0, tile.width, tile.height);
      thumb.drawImage(canvas, (w - side) / 2, (h - side) / 2, side, side, 0, 0, tile.width, tile.height);
    }
    light?.();
  }

  function clear() {
    colors.clear();
    zoomPercent = 100;
    frame.removeAttribute("style");
    canvas.width = canvas.height = overflow.width = overflow.height = 0;
    light?.();
  }

  return { draw, layout, invalidate, render, clear, scale: () => scale,
    setZoom, resetZoom() { zoomPercent = 100; },
    thumbnail: (context, w, h) => draw(context, w, h, true) };
}
