const EVEN_ROTATION_STEP = 2;
const ROTATION_SNAP_INTERVAL = 45;
export const ROTATION_STOPS = Array.from({ length: 360 / ROTATION_SNAP_INTERVAL + 1 },
  (_, i) => i * ROTATION_SNAP_INTERVAL - 180);
const ROTATION_SNAP_THRESHOLD = 5;

export function getBaseImageSize(img, width, height) {
  const containerRatio = width / height;
  const imageRatio = img.width / img.height;

  if (imageRatio > containerRatio) {
    return { width: height * imageRatio, height };
  }

  return { width, height: width / imageRatio };
}

export function getRotationRadians(imageState) {
  return (getVisualRotation(imageState) * Math.PI) / 180;
}

export function getVisualRotation(imageState) {
  return imageState.rotation * imageState.flipX * imageState.flipY;
}

function rotateVector(x, y, radians) {
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return {
    x: x * cos - y * sin,
    y: x * sin + y * cos,
  };
}

export function screenVectorToLocal(imageState, dx, dy) {
  const rotated = rotateVector(dx, dy, -getRotationRadians(imageState));
  return {
    x: rotated.x * imageState.flipX,
    y: rotated.y * imageState.flipY,
  };
}

export function cornerTouchesImage(view, dx, dy) {
  const corner = screenVectorToLocal(view, dx, dy);
  const gapX = view.width / 2 - Math.abs(corner.x + view.localOffsetX);
  const gapY = view.height / 2 - Math.abs(corner.y + view.localOffsetY);
  return Math.min(gapX, gapY) <= 1e-7;
}

export function normalizeRotation(value) {
  return Math.max(-180, Math.min(180, value));
}

export function snapRotationForSlider(value) {
  const snappedValue =
    Math.round(value / ROTATION_SNAP_INTERVAL) * ROTATION_SNAP_INTERVAL;
  return Math.abs(snappedValue - value) <= ROTATION_SNAP_THRESHOLD
    ? snappedValue
    : value;
}

export function getNextWheelRotation(currentValue, direction) {
  const normalized = normalizeRotation(currentValue);
  if (normalized % EVEN_ROTATION_STEP !== 0) {
    return normalizeRotation(normalized + direction);
  }
  return normalizeRotation(normalized + direction * EVEN_ROTATION_STEP);
}

// Project the four crop corners onto the image's local axes. For a square
// the required half-extent is the same along both axes, including after flips.
export function getCropHalfExtent(side, imageState) {
  const angle = getRotationRadians(imageState);
  return side / 2 * (Math.abs(Math.cos(angle)) + Math.abs(Math.sin(angle)));
}

export function getCoverZoom(base, extent, centerX = 0, centerY = 0) {
  // Centers are expressed as fractions of the source size relative to its midpoint.
  return Math.max(
    extent / (base.width * (0.5 - Math.abs(centerX))),
    extent / (base.height * (0.5 - Math.abs(centerY))),
  );
}

// Constraints are expressed in preview coordinates: x + slope * y = position
// for a vertical guide, and y + slope * x = position for a horizontal guide.
function axisTargets(position, localOffset, limit, along, across) {
  const targets = [
    { position, slope: 0, guide: null },
    { position: 0, slope: 0, guide: 0 },
  ];
  if (limit > 0) {
    const edge = (localOffset < 0 ? -limit : limit) / along;
    targets.push({ position: edge, slope: across / along, guide: Math.sign(edge) });
  }
  return targets;
}

function snapCropOffset(state, limitX, limitY, distance) {
  const center = getImageCenter(state, 0, 0);
  const x = -center.x, y = -center.y;
  const horizontal = screenVectorToLocal(state, 1, 0);
  const vertical = screenVectorToLocal(state, 0, 1);
  // Associate each image edge with the screen axis most nearly perpendicular
  // to it. A single edge snap then moves along that screen axis only.
  const axesAligned = Math.abs(horizontal.x) >= Math.abs(horizontal.y);
  const xTargets = axesAligned
    ? axisTargets(x, state.localOffsetX, limitX, horizontal.x, vertical.x)
    : axisTargets(x, state.localOffsetY, limitY, horizontal.y, vertical.y);
  const yTargets = axesAligned
    ? axisTargets(y, state.localOffsetY, limitY, vertical.y, horizontal.y)
    : axisTargets(y, state.localOffsetX, limitX, vertical.x, horizontal.x);

  let best;
  for (const tx of xTargets) {
    for (const ty of yTargets) {
      const count = Number(tx.guide !== null) + Number(ty.guide !== null);
      if (!count || (best && count < best.count)) continue;
      const sx = (tx.position - tx.slope * ty.position) / (1 - tx.slope * ty.slope);
      const sy = ty.position - ty.slope * sx;
      if (Math.abs(sx - x) > distance || Math.abs(sy - y) > distance) continue;
      const localX = horizontal.x * sx + vertical.x * sy;
      const localY = horizontal.y * sx + vertical.y * sy;
      if (Math.abs(localX) > limitX + 1e-7 || Math.abs(localY) > limitY + 1e-7) continue;
      const travel = (sx - x) ** 2 + (sy - y) ** 2;
      if (!best || count > best.count || travel < best.travel) {
        best = { count, travel, localX, localY, guides: { x: tx.guide, y: ty.guide } };
      }
    }
  }
  if (!best) return;
  state.localOffsetX = best.localX;
  state.localOffsetY = best.localY;
  return best.guides;
}

export function clampImageState(imageState, extent, snapDistance = 0) {
  const limitX = Math.max(0, imageState.width / 2 - extent);
  const limitY = Math.max(0, imageState.height / 2 - extent);
  return clampCropOffset(imageState, limitX, limitY, snapDistance);
}

export function clampCropOffset(imageState, limitX, limitY, snapDistance = 0) {
  imageState.localOffsetX = Math.max(-limitX, Math.min(limitX, imageState.localOffsetX));
  imageState.localOffsetY = Math.max(-limitY, Math.min(limitY, imageState.localOffsetY));
  if (snapDistance) return snapCropOffset(imageState, limitX, limitY, snapDistance);
}

function getImagePixelScale(currentImage, imageState) {
  if (!currentImage || !imageState.width) return 1;
  return currentImage.width / imageState.width;
}

export function getOutputResolution(currentImage, imageState, cropperWidth) {
  return Math.max(
    1,
    Math.round(cropperWidth * getImagePixelScale(currentImage, imageState)),
  );
}

export function getCropPositionInSource(currentImage, imageState) {
  if (!currentImage) return null;

  const scale = getImagePixelScale(currentImage, imageState);
  return {
    x: Math.max(
      0,
      Math.min(
        currentImage.width,
        currentImage.width / 2 + imageState.localOffsetX * scale,
      ),
    ),
    y: Math.max(
      0,
      Math.min(
        currentImage.height,
        currentImage.height / 2 + imageState.localOffsetY * scale,
      ),
    ),
  };
}

export function getImageCenter(imageState, centerX, centerY) {
  const flippedOffset = {
    x: imageState.localOffsetX * imageState.flipX,
    y: imageState.localOffsetY * imageState.flipY,
  };
  const rotatedOffset = rotateVector(
    flippedOffset.x,
    flippedOffset.y,
    getRotationRadians(imageState),
  );
  return { x: centerX - rotatedOffset.x, y: centerY - rotatedOffset.y };
}
