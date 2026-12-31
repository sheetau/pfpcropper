import { clampCropOffset, getRotationRadians, screenVectorToLocal } from "../cropper/geometry.js";

export function initialView(image) {
  const { width, height } = image;
  return {
    width, height, coverScale: 1, manualZoom: 1, pivot: null,
    localOffsetX: 0, localOffsetY: 0, rotation: 0, flipX: 1, flipY: 1,
    bounds: { width, height }, aspect: "original",
    crop: { width, height },
  };
}

export function outputSize({ crop, coverScale }) {
  return {
    width: Math.max(1, Math.round(crop.width / coverScale)),
    height: Math.max(1, Math.round(crop.height / coverScale)),
  };
}

// Preview magnification never affects whether the entire image is visible.
export function showsWholeImage(view) {
  const half = extent(view);
  return view.rotation % 90 === 0 &&
    Math.abs(2 * half.x - view.width) < 1e-7 &&
    Math.abs(2 * half.y - view.height) < 1e-7;
}

export function selectCrop(start, rect, box, square) {
  const sx = start.crop.width / rect.width, sy = start.crop.height / rect.height;
  const dx = box.x + box.width / 2 - rect.width / 2;
  const dy = box.y + box.height / 2 - rect.height / 2;
  const offset = screenVectorToLocal(start, dx * sx, dy * sy);
  // The displayed edges are rounded to pixels independently. Enforce the
  // square in source coordinates too, so the export is exactly square.
  const width = box.width * sx, height = box.height * sy;
  const side = Math.min(width, height);
  return {
    ...start, aspect: "custom", pivot: null,
    localOffsetX: start.localOffsetX + offset.x,
    localOffsetY: start.localOffsetY + offset.y,
    crop: square ? { width: side, height: side } : { width, height },
  };
}

function extent(view, crop = view.crop) {
  const angle = getRotationRadians(view);
  const cos = Math.abs(Math.cos(angle)), sin = Math.abs(Math.sin(angle));
  return {
    x: (crop.width * cos + crop.height * sin) / 2,
    y: (crop.height * cos + crop.width * sin) / 2,
  };
}

export function clampPosition(view, snap = 0) {
  const half = extent(view);
  return clampCropOffset(view, Math.max(0, view.width / 2 - half.x),
    Math.max(0, view.height / 2 - half.y), snap);
}

// Keep the user's magnification separate from automatic rotation corrections.
export function zoomImage(view, image, percent, dx = 0, dy = 0) {
  const half = extent(view);
  const requested = Math.max(1, Math.min(10, percent / 100));
  const coverScale = Math.max(requested, 2 * half.x / image.width, 2 * half.y / image.height);
  const ratio = coverScale / view.coverScale;
  if (Math.abs(ratio - 1) < 1e-12) return view;
  const pointer = screenVectorToLocal(view, dx, dy);
  const next = {
    ...view, pivot: null, coverScale, manualZoom: requested,
    width: image.width * coverScale, height: image.height * coverScale,
    localOffsetX: (view.localOffsetX + pointer.x) * ratio - pointer.x,
    localOffsetY: (view.localOffsetY + pointer.y) * ratio - pointer.y,
  };
  clampPosition(next);
  return next;
}

// Preserve the original pivot across turns, even when a corner meets an edge.
export function fit(view, image, preservePivot = true) {
  const half = extent(view);
  const center = { x: view.localOffsetX / view.width, y: view.localOffsetY / view.height };
  view.pivot = preservePivot ? view.pivot ?? center : null;
  const min = Math.max(1, 2 * half.x / image.width, 2 * half.y / image.height);
  const target = view.pivot ? Math.min(10, Math.max(
    half.x / (image.width * Math.max(1e-9, .5 - Math.abs(view.pivot.x))),
    half.y / (image.height * Math.max(1e-9, .5 - Math.abs(view.pivot.y))),
  )) : 1;
  view.coverScale = Math.max(view.manualZoom, min, target);
  view.width = image.width * view.coverScale;
  view.height = image.height * view.coverScale;
  const origin = view.pivot ?? center;
  view.localOffsetX = origin.x * view.width;
  view.localOffsetY = origin.y * view.height;
  clampPosition(view);
}

export function setAspect(view, image, aspect) {
  view.aspect = aspect;
  if (aspect === "custom") return;
  const { width, height } = view.bounds;
  const [w, h] = aspect === "original" ? [width, height] : aspect.split(":").map(Number);
  const scale = Math.min(width / w, height / h);
  view.crop = { width: w * scale, height: h * scale };
  if (aspect === "original") {
    view.localOffsetX = view.localOffsetY = 0;
  }
  // A larger preset can grow past a panned edge. Slide it back into the image
  // instead of magnifying it around the previous off-center rotation pivot.
  fit(view, image, false);
}

export function quarterTurn(view, image, degrees) {
  const { crop, bounds, flipX, flipY } = view;
  view.rotation = wrap(view.rotation + degrees * flipX * flipY);
  view.bounds = { width: bounds.height, height: bounds.width };
  view.crop = { width: crop.height, height: crop.width };
  if (view.aspect.includes(":")) view.aspect = view.aspect.split(":").reverse().join(":");
  fit(view, image);
}

export function wrap(degrees) {
  return degrees > 180 ? degrees - 360 : degrees < -180 ? degrees + 360 : degrees;
}

// Keep the frame centered: each pixel of pointer travel changes its span by
// two pixels. Alt changes the anchor in the source, never the handle speed.
export function resize(start, handle, dx, dy, shift, alt) {
  const { crop } = start;
  const { x, y } = handle;
  const linked = shift || start.aspect.includes(":");
  let dw = 2 * x * dx, dh = 2 * y * dy;
  const minW = Math.min(start.coverScale, crop.width), minH = Math.min(start.coverScale, crop.height);
  if (linked) {
    const w = x ? crop.width : 0, h = y ? crop.height : 0;
    const scale = Math.max(minW / crop.width - 1, minH / crop.height - 1,
      (w * dw + h * dh) / (w * w + h * h));
    dw = crop.width * scale;
    dh = crop.height * scale;
  } else {
    dw = Math.max(minW - crop.width, dw);
    dh = Math.max(minH - crop.height, dh);
  }

  // Only the transformed image limits the crop. A blocked corner may slide
  // along an edge, and shrinking one axis can free space on the other.
  const half = extent(start);
  const horizontal = screenVectorToLocal(start, 0.5, 0);
  const vertical = screenVectorToLocal(start, 0, 0.5);
  const anchorX = alt ? 0 : x, anchorY = alt ? 0 : y;
  let travelX = 1, travelY = 1;
  function constrain(axis, size, offset) {
    for (const sign of [-1, 1]) {
      const room = Math.max(0, size / 2 - half[axis] - sign * offset);
      const a = horizontal[axis], b = vertical[axis];
      const w = (Math.abs(a) + sign * anchorX * a) * dw;
      const h = (Math.abs(b) + sign * anchorY * b) * dh;
      if (w + h <= room + 1e-7) continue;
      const available = room - Math.min(w, 0) - Math.min(h, 0);
      const travel = available / (Math.max(w, 0) + Math.max(h, 0));
      if (linked || w > 1e-7) travelX = Math.min(travelX, travel);
      if (linked || h > 1e-7) travelY = Math.min(travelY, travel);
    }
  }
  constrain("x", start.width, start.localOffsetX);
  constrain("y", start.height, start.localOffsetY);
  dw *= travelX;
  dh *= travelY;
  if (!dw && !dh) return start;
  const delta = screenVectorToLocal(start, anchorX * dw / 2, anchorY * dh / 2);
  return {
    ...start, pivot: null,
    aspect: start.aspect.includes(":") ? start.aspect : "custom",
    localOffsetX: start.localOffsetX + delta.x,
    localOffsetY: start.localOffsetY + delta.y,
    crop: { width: crop.width + dw, height: crop.height + dh },
  };
}
