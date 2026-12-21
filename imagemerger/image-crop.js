import { clampCropOffset, getRotationRadians, screenVectorToLocal } from "../cropper/geometry.js";
import { MAX_ZOOM } from "./viewport.js";

// Width and height describe the visible rectangle in source pixels after
// rotation. The center stays in the original image's local coordinates.
export function fullCrop({ width, height }) {
  return { width, height, localOffsetX: 0, localOffsetY: 0, rotation: 0, flipX: 1, flipY: 1 };
}

function sideways(crop) {
  return crop.rotation % 180 !== 0;
}

export function coverScale(image, crop) {
  return sideways(crop)
    ? Math.min(image.height / crop.width, image.width / crop.height)
    : Math.min(image.width / crop.width, image.height / crop.height);
}

export function moveCrop(image, crop, dx, dy, snapDistance = 0, setSnaps) {
  const delta = screenVectorToLocal(crop, dx, dy);
  const rotated = sideways(crop);
  const limitX = Math.max(0, (image.width - (rotated ? crop.height : crop.width)) / 2);
  const limitY = Math.max(0, (image.height - (rotated ? crop.width : crop.height)) / 2);
  const next = {
    ...crop,
    localOffsetX: crop.localOffsetX + delta.x,
    localOffsetY: crop.localOffsetY + delta.y,
  };
  const guides = clampCropOffset(next, limitX, limitY, snapDistance);
  setSnaps?.(guides);
  return next;
}

export function zoomCrop(image, crop, factor, x = 0, y = 0, dx = 0, dy = 0) {
  const limit = coverScale(image, crop);
  const scale = Math.max(limit / MAX_ZOOM, Math.min(limit, 1 / factor));
  const width = crop.width * scale, height = crop.height * scale;
  return moveCrop(
    image, { ...crop, width, height },
    (crop.width - width) * x - width * dx,
    (crop.height - height) * y - height * dy,
  );
}

// Preserve the zoom relative to a full cover when changing presets or rotating.
function refit(image, crop, next) {
  const scale = coverScale(image, next) / coverScale(image, crop);
  return moveCrop(image, { ...next, width: next.width * scale, height: next.height * scale }, 0, 0);
}

export function rotateCrop(image, crop, direction = 1) {
  const rotation = (crop.rotation + direction * 90 * crop.flipX * crop.flipY + 360) % 360;
  return refit(image, crop, { ...crop, rotation });
}

export function setCropRatio(image, crop, ratio) {
  return refit(image, crop, { ...crop, width: ratio, height: 1 });
}

export function resizeCrop(image, crop, horizontal, length, edge) {
  const axis = horizontal ? "width" : "height";
  const alongWidth = horizontal !== sideways(crop);
  const maximum = alongWidth ? image.width : image.height;
  const cross = alongWidth ? image.height : image.width;
  // Stop at the zoom limit only if the moving edge determines the cover scale.
  const crossLength = horizontal ? crop.height : crop.width;
  const minimum = crossLength * MAX_ZOOM < cross - 1e-7 ? maximum / MAX_ZOOM : Math.min(1, crop[axis]);
  const size = Math.min(maximum, Math.max(minimum, length));
  const delta = edge * (size - crop[axis]) / 2;
  // Keep the opposite edge fixed until the crop reaches the source boundary.
  return moveCrop(image, { ...crop, [axis]: size }, horizontal ? delta : 0, horizontal ? 0 : delta);
}

// SVG and PNG use the same affine transform, including the rounded frame size.
export function cropMatrix(image, crop, width, height) {
  const angle = getRotationRadians(crop);
  const cos = Math.round(Math.cos(angle)), sin = Math.round(Math.sin(angle));
  const a = cos * crop.flipX * width / crop.width;
  const b = sin * crop.flipX * height / crop.height;
  const c = -sin * crop.flipY * width / crop.width;
  const d = cos * crop.flipY * height / crop.height;
  const x = image.width / 2 + crop.localOffsetX, y = image.height / 2 + crop.localOffsetY;
  return [a, b, c, d, width / 2 - a * x - c * y, height / 2 - b * x - d * y];
}
