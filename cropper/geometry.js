const EVEN_ROTATION_STEP = 2;
const ROTATION_SNAP_INTERVAL = 45;
const ROTATION_SNAP_THRESHOLD = 5;
const EDGE_EPSILON = 0.01;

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

export function isDiagonalRotation(imageState) {
  const rotation = Math.abs(getVisualRotation(imageState)) % 90;
  return rotation > EDGE_EPSILON && 90 - rotation > EDGE_EPSILON;
}

export function clampImageState(imageState, previewRadius) {
  const maxOffsetX = Math.max(0, imageState.width / 2 - previewRadius);
  const maxOffsetY = Math.max(0, imageState.height / 2 - previewRadius);
  const nextOffsetX = Math.max(
    -maxOffsetX,
    Math.min(maxOffsetX, imageState.localOffsetX),
  );
  const nextOffsetY = Math.max(
    -maxOffsetY,
    Math.min(maxOffsetY, imageState.localOffsetY),
  );

  imageState.localOffsetX = nextOffsetX;
  imageState.localOffsetY = nextOffsetY;

  return (
    Math.abs(Math.abs(nextOffsetX) - maxOffsetX) <= EDGE_EPSILON ||
    Math.abs(Math.abs(nextOffsetY) - maxOffsetY) <= EDGE_EPSILON
  );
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
