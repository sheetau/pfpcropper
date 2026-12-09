import { downloadBlob } from "../shared/image-export.js";
import { createPreviewRenderer } from "./previews.js";
import { setupImageInput } from "./image-input.js";
import { setupRangeControl } from "./range-control.js";
import { setupImageCopy } from "../shared/image-copy.js";
import { createColorTransform } from "./color-adjustments.js";
import { setupFilterControls } from "./filter-controls.js";
import { applyFilter, blendFilter } from "./filter-lut.js";
import { setupColorControls } from "./color-controls.js";
import { encodeCrop } from "./image-export.js";
import { setupFramePresets } from "./frame-presets.js";
import { getSquirclePath } from "./preview-shape.js";
import {
  clampImageState,
  getBaseImageSize,
  getCropPositionInSource,
  getImageCenter,
  getNextWheelRotation,
  getOutputResolution,
  getRotationRadians,
  getVisualRotation,
  isDiagonalRotation,
  normalizeRotation,
  screenVectorToLocal,
  snapRotationForSlider,
} from "./geometry.js";

const cropperArea = document.getElementById("cropper");
const cropperBorder = document.getElementById("cropper-border");
const previewImage = document.getElementById("preview-image");
const colorPreview = document.getElementById("color-preview");
const cropEdgeHint = document.getElementById("crop-edge-hint");
const uploadPrompt = document.getElementById("upload-prompt");
const fileName = document.getElementById("file-name");
const fileStem = document.getElementById("file-stem");
const fileExtension = document.getElementById("file-extension");
const zoomRange = document.getElementById("zoom-range");
const rotationRange = document.getElementById("rotation-range");
const prevRange = document.getElementById("prev-radius");
const flipHBtn = document.getElementById("flip-h-btn");
const flipVBtn = document.getElementById("flip-v-btn");
const centerBtn = document.getElementById("center-btn");
const resetBtn = document.getElementById("reset-btn");
const downloadBtn = document.getElementById("download-btn");
const copyBtn = document.getElementById("copy-btn");
const dimensions = document.getElementById("dimensions");
const fileSize = document.getElementById("size");
const cropDimensions = document.getElementById("c-dimensions");
const cropPosition = document.getElementById("c-position");
const cropFileSize = document.getElementById("c-size");

const discord = document.querySelector(".discord");
const discord2 = document.querySelector(".discord2");
const discordServer = document.querySelector(".discord-server");
const insta = document.querySelector(".insta");
const previewTargets = [discord, discord2, discordServer, insta];
const previews = createPreviewRenderer(colorPreview, previewImage, previewTargets, renderCurrentViewToCanvas);
const MAX_COLOR_PREVIEW_SIZE = 1024;
const CROP_SIZE_DEBOUNCE_MS = 120;

let savedRadius = localStorage.getItem("cropperRadius") || "50";
prevRange.value = savedRadius;

let imageName = "";
let isDragging = false;
let startX = 0;
let startY = 0;
let startLocalOffsetX = 0;
let startLocalOffsetY = 0;
let currentImage = null;
let lastTouchDistance = null;
let cropSizeUpdateTimeout = null;
let cachedExport = null;
let pendingColorSettings = null;
let colorTransform = null;
let activeLut = null;
let filterStrength = 100;
let lastEdgeHintSignature = "";
const imageState = {
  zoom: 1,
  rotation: 0,
  width: 0,
  height: 0,
  localOffsetX: 0,
  localOffsetY: 0,
  flipX: 1,
  flipY: 1,
};

const framePresets = setupFramePresets();
let initialFrameUrl;

function getCropperMetrics() {
  return {
    width: cropperArea.offsetWidth,
    height: cropperArea.offsetHeight,
    centerX: cropperArea.offsetWidth / 2,
    centerY: cropperArea.offsetHeight / 2,
    previewRadius:
      Math.min(cropperArea.offsetWidth, cropperArea.offsetHeight) / 2,
  };
}

function refreshImageSize() {
  if (!currentImage) return;
  const base = getBaseImageSize(currentImage, cropperArea.offsetWidth, cropperArea.offsetHeight);
  imageState.width = base.width * imageState.zoom;
  imageState.height = base.height * imageState.zoom;
}

function setZoomValue(value) {
  zoomRange.value = value;
  imageState.zoom = value / 100;
  updateZoomSlider();
}

function setRotationValue(value) {
  rotationRange.value = value;
  imageState.rotation = value;
  updateRotationSlider();
}

function applyPreviewRadius(radius) {
  const numericRadius = Number(radius);
  cropperBorder.style.borderRadius = `${numericRadius}%`;

  const width = cropperArea.offsetWidth;
  const height = cropperArea.offsetHeight;
  if (!width || !height) return;

  const path = getSquirclePath(width, height, numericRadius);
  const clipPath = `path("${path}")`;
  cropperArea.style.clipPath = clipPath;
  cropperArea.style.webkitClipPath = clipPath;
}

function canShowEdgeHint() {
  return prevRange.value !== prevRange.max;
}

function getEdgeHintSignature() {
  return [
    imageState.width,
    imageState.height,
    imageState.localOffsetX,
    imageState.localOffsetY,
    imageState.rotation,
    imageState.flipX,
    imageState.flipY,
  ]
    .map((value) => Math.round(value * 100) / 100)
    .join(",");
}

function showEdgeHint(signature) {
  if (signature === lastEdgeHintSignature) return;
  lastEdgeHintSignature = signature;

  cropEdgeHint.classList.remove("is-visible");
  cropEdgeHint.offsetWidth;
  cropEdgeHint.classList.add("is-visible");
}

function hideEdgeHint() {
  lastEdgeHintSignature = "";
  cropEdgeHint.classList.remove("is-visible");
}

function renderPreviewImage() {
  const { centerX, centerY } = getCropperMetrics();
  const { x: imageCenterX, y: imageCenterY } = getImageCenter(imageState, centerX, centerY);

  previewImage.style.width = `${imageState.width}px`;
  previewImage.style.height = `${imageState.height}px`;
  previewImage.style.left = `${imageCenterX}px`;
  previewImage.style.top = `${imageCenterY}px`;
  previewImage.style.transform = `translate(-50%, -50%) rotate(${getVisualRotation(imageState)}deg) scale(${imageState.flipX}, ${imageState.flipY})`;
  previewImage.style.transformOrigin = "center center";
}

function renderCurrentViewToCanvas(ctx, width, height) {
  if (!currentImage) return;

  const scale = width / cropperArea.offsetWidth;
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.scale(scale, scale);
  ctx.rotate(getRotationRadians(imageState));
  ctx.scale(imageState.flipX, imageState.flipY);
  ctx.drawImage(
    currentImage,
    -imageState.localOffsetX - imageState.width / 2,
    -imageState.localOffsetY - imageState.height / 2,
    imageState.width,
    imageState.height,
  );
  ctx.restore();
}

function formatFileSize(bytes) {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(2)} MB`
    : `${(bytes / 1024).toFixed(2)} KB`;
}

function updateCropInfo() {
  if (!currentImage) return;

  const outputResolution = getOutputResolution(currentImage, imageState, cropperArea.offsetWidth);
  cropDimensions.textContent = `${outputResolution} x ${outputResolution}`;

  const position = getCropPositionInSource(currentImage, imageState);
  if (position) {
    cropPosition.textContent = `${Math.round(position.x)}, ${Math.round(position.y)}`;
  }

  scheduleCropSizeUpdate();
}

function scheduleCropSizeUpdate() {
  cachedExport = null;
  if (cropSizeUpdateTimeout !== null) {
    clearTimeout(cropSizeUpdateTimeout);
  }

  cropSizeUpdateTimeout = setTimeout(async () => {
    cropSizeUpdateTimeout = null;
    const job = getCropExport();
    try {
      const blob = await job.blob;
      if (cachedExport !== job || !blob) return;
      cropFileSize.textContent = formatFileSize(blob.size);
    } catch {
      if (cachedExport === job) {
        cachedExport = null;
        cropFileSize.textContent = "N/A";
      }
    }
  }, CROP_SIZE_DEBOUNCE_MS);
}

function applyImageState() {
  previews.invalidate();
  filters.invalidate();
  const isAtEdge = clampImageState(imageState, getCropperMetrics().previewRadius);
  if (canShowEdgeHint() && isDiagonalRotation(imageState) && isAtEdge) {
    showEdgeHint(getEdgeHintSignature());
  } else if (!canShowEdgeHint()) {
    hideEdgeHint();
  } else {
    lastEdgeHintSignature = "";
  }
  renderPreviewImage();
  updateCropInfo();
}

function updateZoom(anchorX, anchorY) {
  if (!currentImage) return;

  const metrics = getCropperMetrics();
  const focusX = anchorX ?? metrics.centerX;
  const focusY = anchorY ?? metrics.centerY;
  const localPointer = screenVectorToLocal(
    imageState,
    focusX - metrics.centerX,
    focusY - metrics.centerY,
  );

  const prevWidth = imageState.width;
  const prevHeight = imageState.height;
  const normalizedX = prevWidth
    ? (imageState.localOffsetX + localPointer.x) / prevWidth
    : 0;
  const normalizedY = prevHeight
    ? (imageState.localOffsetY + localPointer.y) / prevHeight
    : 0;

  imageState.zoom = parseInt(zoomRange.value, 10) / 100;
  refreshImageSize();

  imageState.localOffsetX =
    normalizedX * imageState.width - localPointer.x;
  imageState.localOffsetY =
    normalizedY * imageState.height - localPointer.y;

  applyImageState();
}

function updateRotation(value, options = {}) {
  if (!currentImage) return;
  const nextValue = options.fromSlider
    ? snapRotationForSlider(value)
    : value;
  setRotationValue(normalizeRotation(nextValue));
  applyImageState();
  syncPreviews();
}

function updateFlipButtonState(button, isActive) {
  button.classList.toggle("is-active", isActive);
  button.setAttribute("aria-pressed", isActive ? "true" : "false");
}

function syncFlipButtons() {
  updateFlipButtonState(flipHBtn, imageState.flipX === -1);
  updateFlipButtonState(flipVBtn, imageState.flipY === -1);
}

function toggleFlip(axis) {
  if (axis === "x") {
    imageState.flipX *= -1;
  } else {
    imageState.flipY *= -1;
  }

  syncFlipButtons();
  if (!currentImage) return;
  applyImageState();
  syncPreviews();
}

function beginDrag(clientX, clientY) {
  isDragging = true;
  startX = clientX;
  startY = clientY;
  startLocalOffsetX = imageState.localOffsetX;
  startLocalOffsetY = imageState.localOffsetY;
}

function continueDrag(clientX, clientY) {
  if (!isDragging) return;
  const deltaX = clientX - startX;
  const deltaY = clientY - startY;
  const localDelta = screenVectorToLocal(imageState, deltaX, deltaY);

  imageState.localOffsetX = startLocalOffsetX - localDelta.x;
  imageState.localOffsetY = startLocalOffsetY - localDelta.y;
  applyImageState();
  syncPreviews();
}

const updateZoomSlider = setupRangeControl(zoomRange, "%");
const updateRotationSlider = setupRangeControl(rotationRange, "°");
const updateRadiusSlider = setupRangeControl(prevRange, "%");
const filters = setupFilterControls(renderCurrentViewToCanvas, (lut, strength) => {
  if (activeLut === lut && filterStrength === strength) return;
  activeLut = lut;
  filterStrength = strength;
  syncPreviews();
  scheduleCropSizeUpdate();
});
const resetColors = setupColorControls(settings => {
  pendingColorSettings = settings;
  syncPreviews();
  scheduleCropSizeUpdate();
}, tab => filters.setVisible(tab === "filter-tab"));

// Coalesce drag events, but also flush on an export made before the next paint.
function currentColorTransform() {
  if (pendingColorSettings) {
    colorTransform = createColorTransform(pendingColorSettings);
    pendingColorSettings = null;
  }
  return colorTransform;
}
syncFlipButtons();

cropperArea.addEventListener("mousedown", (e) => {
  if (!cropperArea.classList.contains("has-image")) return;
  beginDrag(e.clientX, e.clientY);
  e.preventDefault();
});

document.addEventListener("mousemove", (e) => {
  continueDrag(e.clientX, e.clientY);
});

document.addEventListener("mouseup", () => {
  isDragging = false;
});

cropperArea.addEventListener(
  "touchstart",
  (e) => {
    if (
      !cropperArea.contains(e.target) ||
      !cropperArea.classList.contains("has-image")
    )
      return;

    if (e.touches.length === 1) {
      beginDrag(e.touches[0].clientX, e.touches[0].clientY);
    } else if (e.touches.length === 2) {
      lastTouchDistance = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY,
      );
    }

    e.preventDefault();
  },
  { passive: false },
);

document.addEventListener(
  "touchmove",
  (e) => {
    if (
      !cropperArea.contains(e.target) ||
      !cropperArea.classList.contains("has-image")
    )
      return;

    if (e.touches.length === 1 && isDragging) {
      continueDrag(e.touches[0].clientX, e.touches[0].clientY);
    } else if (e.touches.length === 2) {
      const currentDistance = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY,
      );

      if (lastTouchDistance !== null) {
        const delta = currentDistance - lastTouchDistance;
        if (Math.abs(delta) > 2) {
          const rect = cropperArea.getBoundingClientRect();
          const centerX =
            (e.touches[0].clientX + e.touches[1].clientX) / 2 - rect.left;
          const centerY =
            (e.touches[0].clientY + e.touches[1].clientY) / 2 - rect.top;
          const newZoom = Math.max(
            100,
            Math.min(1000, parseInt(zoomRange.value, 10) + delta),
          );
          setZoomValue(newZoom);
          updateZoom(centerX, centerY);
          syncPreviews();
        }
      }

      lastTouchDistance = currentDistance;
    }

    e.preventDefault();
  },
  { passive: false },
);

document.addEventListener("touchend", () => {
  isDragging = false;
  lastTouchDistance = null;
});

cropperArea.addEventListener("wheel", (e) => {
  if (!cropperArea.classList.contains("has-image")) return;

  e.preventDefault();
  const rect = cropperArea.getBoundingClientRect();
  const mouseX = e.clientX - rect.left;
  const mouseY = e.clientY - rect.top;

  if (e.shiftKey) {
    const direction = e.deltaY > 0 ? -1 : 1;
    const nextRotation = getNextWheelRotation(
      parseInt(rotationRange.value, 10),
      direction,
    );
    updateRotation(nextRotation);
    return;
  }

  const delta = e.deltaY > 0 ? -20 : 20;
  const newZoom = Math.max(
    100,
    Math.min(1000, parseInt(zoomRange.value, 10) + delta),
  );
  setZoomValue(newZoom);
  updateZoom(mouseX, mouseY);
  syncPreviews();
});

zoomRange.addEventListener("input", () => {
  updateZoomSlider();
  updateZoom(cropperArea.offsetWidth / 2, cropperArea.offsetHeight / 2);
  syncPreviews();
});

rotationRange.addEventListener("input", event => {
  updateRotation(rotationRange.valueAsNumber, { fromSlider: event.detail?.source !== "wheel" });
});

flipHBtn.addEventListener("click", () => {
  toggleFlip("x");
});

flipVBtn.addEventListener("click", () => {
  toggleFlip("y");
});

centerBtn.addEventListener("click", centerImage);
resetBtn.addEventListener("click", () => {
  framePresets.setUrl(initialFrameUrl);
  resetImageEdits();
});

window.addEventListener("resize", () => {
  if (!cropperArea.classList.contains("has-image")) return;
  const previousWidth = imageState.width;
  refreshImageSize();
  const ratio = imageState.width / previousWidth;
  imageState.localOffsetX *= ratio;
  imageState.localOffsetY *= ratio;
  applyPreviewRadius(savedRadius);
  applyImageState();
  syncPreviews();
});

function savePreviewRadius(radius) {
  prevRange.value = radius;
  savedRadius = prevRange.value;
  localStorage.setItem("cropperRadius", savedRadius);
  applyPreviewRadius(savedRadius);
  updateRadiusSlider();
  if (!canShowEdgeHint()) hideEdgeHint();
}

prevRange.addEventListener("input", () => savePreviewRadius(prevRange.value));
for (const target of previewTargets) {
  target.addEventListener("click", () => savePreviewRadius(target === discordServer ? 27 : 50));
}

function getDownloadFileName(extension) {
  const outputResolution = getOutputResolution(currentImage, imageState, cropperArea.offsetWidth);
  const position = getCropPositionInSource(currentImage, imageState);
  const cropX = position ? Math.round(position.x) : 0;
  const cropY = position ? Math.round(position.y) : 0;
  const rotation = imageState.rotation ? `-r${imageState.rotation}` : "";
  const flipX = imageState.flipX === -1 ? "-fh" : "";
  const flipY = imageState.flipY === -1 ? "-fv" : "";
  const baseName = imageName.replace(/\.[^/.]+$/, "");

  return `${baseName}-x${cropX}-y${cropY}-s${outputResolution}${rotation}${flipX}${flipY}.${extension}`;
}

function exportTransform() {
  const adjust = currentColorTransform();
  const lut = activeLut, strength = filterStrength;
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

function getCropExport(requested = false) {
  if (cachedExport) {
    if (requested) cachedExport.requested = true;
    return cachedExport;
  }
  const job = { requested };
  cachedExport = job;
  job.blob = encodeCrop(
    renderCurrentViewToCanvas,
    getOutputResolution(currentImage, imageState, cropperArea.offsetWidth),
    currentImage.src.startsWith("data:image/png") ? "image/png" : "image/jpeg",
    exportTransform(),
    () => cachedExport !== job && !job.requested,
  );
  return job;
}

setupImageCopy({
  copyButton: copyBtn,
  status: document.getElementById("image-copy-status"),
  canCopy: () => Boolean(currentImage) && !downloadBtn.disabled,
  createBlob: () => getCropExport(true).blob,
});

downloadBtn.addEventListener("click", async () => {
  const name = getDownloadFileName(currentImage.src.startsWith("data:image/png") ? "png" : "jpg");
  try {
    const blob = await getCropExport(true).blob;
    downloadBlob(blob, name);
  } catch (error) {
    console.error("Could not export image:", error);
    alert("The image could not be downloaded.");
  }
});

setupImageInput(cropperArea, displayImage);

function displayImage(img, file) {
  currentImage = img;
  imageName = file.name;
  const dot = imageName.lastIndexOf(".");
  const split = dot > 0 && dot < imageName.length - 1 ? dot : imageName.length;
  fileStem.textContent = imageName.slice(0, split);
  fileExtension.textContent = imageName.slice(split);
  fileName.title = imageName;
  fileSize.textContent = formatFileSize(file.size);
  uploadPrompt.style.display = "none";
  cropperArea.classList.add("has-image");
  initialFrameUrl = framePresets.getUrl();
  previewImage.style.display = "block";
  previewImage.src = img.src;
  dimensions.textContent = `${img.width} x ${img.height}`;

  downloadBtn.disabled = false;
  copyBtn.disabled = false;
  zoomRange.disabled = false;
  rotationRange.disabled = false;
  prevRange.disabled = false;
  centerBtn.disabled = false;
  resetBtn.disabled = false;
  resetImageEdits();
}

function resetImageEdits() {
  hideEdgeHint();
  resetColors();
  filters.reset();

  setZoomValue(100);
  setRotationValue(0);
  imageState.flipX = 1;
  imageState.flipY = 1;
  syncFlipButtons();
  prevRange.value = savedRadius;
  applyPreviewRadius(savedRadius);
  updateRadiusSlider();
  refreshImageSize();
  centerImage();
}

function centerImage() {
  imageState.localOffsetX = 0;
  imageState.localOffsetY = 0;
  applyImageState();
  syncPreviews();
}

function getColorPreviewSize() {
  const width = cropperArea.offsetWidth;
  return Math.max(1, Math.min(
    MAX_COLOR_PREVIEW_SIZE,
    Math.ceil(width * window.devicePixelRatio),
    getOutputResolution(currentImage, imageState, width),
  ));
}

let syncRequested = false;
function syncPreviews() {
  if (syncRequested || !currentImage) return;
  syncRequested = true;
  requestAnimationFrame(() => {
    syncRequested = false;
    const adjust = currentColorTransform();
    const lut = filterStrength ? activeLut : null;
    const size = adjust || lut ? getColorPreviewSize() : 0;
    previews.render(size, adjust, lut, filterStrength);
  });
}
