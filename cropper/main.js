import { listen, onLeave } from "../shared/lifecycle.js";
import { setupControlHints } from "../shared/control-hints.js";
import { setupToolTitle } from "../shared/tool-title.js";
import { setupUploadPulse } from "../shared/upload-pulse.js";
import { createEditHistory } from "../shared/edit-history.js";
import { setupCropShortcuts } from "./shortcuts.js";
import { downloadBlob } from "../shared/image-export.js";
import { setupEditBackdrop } from "./edit-backdrop.js";
import { DRAG_SNAP_DISTANCE } from "../shared/snap-guides.js";
import { createPreviewRenderer } from "./previews.js";
import { formatFileSize, setupImageInput, updateSourceInfo } from "../shared/image-input.js";
import { setupRangeControl } from "../shared/range-control.js";
import { ZOOM_STEP } from "../shared/range-steps.js";
import { setupImageCopy } from "../shared/image-copy.js";
import { openInIco } from "../shared/crop-transfer.js";
import { createColorTransform } from "./color-adjustments.js";
import { setupFilterControls } from "./filter-controls.js";
import { applyFilter, blendFilter } from "./filter-lut.js";
import { setupEditTabs } from "./edit-tabs.js";
import { setupColorControls } from "./color-controls.js";
import { setupPanelReveal } from "./panel-reveal.js";
import { setupImageMelt } from "./image-melt.js";
import { encodeCrop } from "./image-export.js";
import { setupFramePresets } from "./frame-presets.js";
import { getSquirclePath } from "./preview-shape.js";
import {
  clampImageState,
  getBaseImageSize,
  getCropPositionInSource,
  getCropHalfExtent,
  getCoverZoom,
  getImageCenter,
  getNextWheelRotation,
  getOutputResolution,
  getRotationRadians,
  getVisualRotation,
  normalizeRotation,
  ROTATION_STOPS,
  screenVectorToLocal,
  snapRotationForSlider,
} from "./geometry.js";

export function mount() {
  const dismissHint = setupControlHints();
  const cropperArea = document.getElementById("cropper");
  const cropperBorder = document.getElementById("cropper-border");
  const setUploadContour = setupUploadPulse(cropperBorder, cropperArea);
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const skipUploadEffects = matchMedia(`(max-width: 900px), (hover: none) and (pointer: coarse), ${reducedMotion.media}`);
  const panelReveal = setupPanelReveal(cropperArea, skipUploadEffects);
  const cornerLines = document.querySelectorAll("#placeholder line");
  const previewImage = document.getElementById("preview-image");
  const colorPreview = document.getElementById("color-preview");
  const imageMelt = setupImageMelt(cropperArea, skipUploadEffects, renderCurrentViewToCanvas, colorPreview);
  const colorInputs = [...document.querySelectorAll('#color-panel input[type="range"]')];
  const backdropSurface = document.getElementById("crop-backdrop");
  const uploadPrompt = document.getElementById("upload-prompt");
  const zoomRange = document.getElementById("zoom-range");
  const rotationRange = document.getElementById("rotation-range");
  const prevRange = document.getElementById("prev-radius");
  const flipHBtn = document.getElementById("flip-h-btn");
  const flipVBtn = document.getElementById("flip-v-btn");
  const centerBtn = document.getElementById("center-btn");
  const resetBtn = document.getElementById("reset-btn");
  const downloadBtn = document.getElementById("download-btn");
  const copyBtn = document.getElementById("copy-btn");
  const sendToIcoBtn = document.getElementById("send-to-ico-btn");
  const cropDimensions = document.getElementById("c-dimensions");
  const cropPosition = document.getElementById("c-position");
  const cropFileSize = document.getElementById("c-size");

  const discord = document.querySelector(".discord");
  const discord2 = document.querySelector(".discord2");
  const discordServer = document.querySelector(".discord-server");
  const insta = document.querySelector(".insta");
  const previewTargets = [discord, discord2, discordServer, insta];
  const previews = createPreviewRenderer(colorPreview, previewImage, previewTargets, renderCurrentViewToCanvas);
  const refreshTitle = setupToolTitle(cropperArea, (ctx, width) => {
    const crop = previews.thumbnail;
    if (!currentImage || !crop) return;
    if (previewPath) ctx.clip(new Path2D(previewPath));
    ctx.drawImage(crop, 0, 0, width, width);
  });
  const MAX_COLOR_PREVIEW_SIZE = 1024;
  const CROP_SIZE_DEBOUNCE_MS = 120;
  const DISCORD_SERVER_RADIUS = 27;

  let savedRadius = localStorage.getItem("cropperRadius") || "50";
  let previewRadius;
  let previewPath;
  prevRange.value = savedRadius;

  let imageName = "";
  let drag = null;
  let currentImage = null;
  let currentAsset = null;
  let lastTouchDistance = null;
  let cropSizeUpdateTimeout = null;
  let cachedExport = null;
  let pendingColorSettings = null;
  let colorTransform = null;
  let activeLut = null;
  let filterStrength = 100;
  let manualZoom = 1;
  let rotationCenter = null;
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

  const backdrop = setupEditBackdrop({
    surface: backdropSurface,
    guides: document.getElementById("crop-guides"),
    controls: [cropperArea, zoomRange, rotationRange],
    hasImage: () => Boolean(currentImage),
  });

  const framePresets = setupFramePresets(() => history.record("frame", true));
  let initialFrameUrl;

  function getBaseSize() {
    return getBaseImageSize(currentImage, cropperArea.offsetWidth, cropperArea.offsetHeight);
  }

  function cropHalfExtent() {
    return getCropHalfExtent(cropperArea.offsetWidth, imageState);
  }

  function setEffectiveZoom(zoom, base) {
    imageState.zoom = zoom;
    imageState.width = base.width * zoom;
    imageState.height = base.height * zoom;
    zoomRange.value = Math.round(zoom * 100);
    updateZoomSlider();
  }

  function fitRotation() {
    // Preserve the source point through a rotation gesture, even if the zoom cap
    // temporarily forces the displayed crop center away from that point.
    rotationCenter ??= {
      x: imageState.localOffsetX / imageState.width,
      y: imageState.localOffsetY / imageState.height,
    };
    const base = getBaseSize();
    const extent = cropHalfExtent();
    const needed = getCoverZoom(base, extent, rotationCenter.x, rotationCenter.y);
    setEffectiveZoom(Math.min(Number(zoomRange.max) / 100, Math.max(manualZoom, needed)), base);
    imageState.localOffsetX = rotationCenter.x * imageState.width;
    imageState.localOffsetY = rotationCenter.y * imageState.height;
    clampImageState(imageState, extent);
  }

  function setRotationValue(value) {
    rotationRange.value = value;
    imageState.rotation = value;
    backdrop.setAngle(value);
    updateRotationSlider();
  }

  function applyPreviewRadius(radius) {
    const numericRadius = Number(radius);

    const width = cropperArea.offsetWidth;
    const height = cropperArea.offsetHeight;
    if (!width || !height) return;

    const path = getSquirclePath(width, height, numericRadius);
    if (path === previewPath) return;
    const clipPath = `path("${path}")`;
    const revealing = cropperArea.classList.contains("is-revealing");
    const morph = previewRadius !== undefined && !reducedMotion.matches &&
      (numericRadius !== previewRadius || revealing);
    if (morph) {
      // Retarget from the visible contour when several inputs arrive mid-morph.
      const start = getComputedStyle(cropperArea).clipPath;
      const overshoot = numericRadius + (numericRadius - previewRadius) * .0978;
      const peak = overshoot > 50 ? 100 - overshoot : Math.abs(overshoot);
      cropperArea.style.setProperty("--empty-clip", start);
      cropperArea.style.setProperty("--image-clip", clipPath);
      cropperArea.style.setProperty("--peak-clip", `path("${getSquirclePath(width, height, peak)}")`);
      if (revealing) {
        const startRadius = getComputedStyle(cropperBorder).borderTopLeftRadius;
        cropperBorder.style.setProperty("--corner-start", startRadius);
        cropperBorder.style.setProperty("--corner-end", `${numericRadius}%`);
        cropperBorder.style.setProperty("--corner-peak", `${peak}%`);
      }
      cropperArea.classList.add("is-morphing");
      for (const element of revealing ? [cropperArea, cropperBorder] : [cropperArea]) {
        const motion = element.getAnimations().find(anim => anim.animationName === "upload-corner-morph");
        if (motion) motion.currentTime = 0;
      }
    }
    previewRadius = numericRadius;
    previewPath = path;
    cropperArea.style.setProperty("--preview-radius", numericRadius);
    refreshTitle?.();
    cropperArea.style.clipPath = clipPath;
    if (!morph) finishCornerMorph();
  }

  function renderPreviewImage() {
    const halfWidth = cropperArea.offsetWidth / 2;
    const halfHeight = cropperArea.offsetHeight / 2;
    const center = getImageCenter(imageState, halfWidth, halfHeight);
    for (const line of cornerLines) {
      const corner = screenVectorToLocal(
        imageState, line.x2.baseVal.value * halfWidth, line.y2.baseVal.value * halfHeight,
      );
      const gapX = imageState.width / 2 - Math.abs(corner.x + imageState.localOffsetX);
      const gapY = imageState.height / 2 - Math.abs(corner.y + imageState.localOffsetY);
      line.classList.toggle("is-touching", Math.min(gapX, gapY) <= 1e-7);
    }
    const transform = `translate(-50%, -50%) rotate(${getVisualRotation(imageState)}deg) scale(${imageState.flipX}, ${imageState.flipY})`;
    for (const surface of [previewImage, backdropSurface]) {
      surface.style.left = `${center.x}px`;
      surface.style.top = `${center.y}px`;
    }
    // Keep the source at its intrinsic size. A fractional layout width can
    // snap before centering, whereas the canvas scales about the exact centre.
    previewImage.style.transform = `${transform} scale(${imageState.width / currentImage.width})`;
    backdropSurface.style.width = `${imageState.width}px`;
    backdropSurface.style.height = `${imageState.height}px`;
    backdropSurface.style.transform = transform;
  }

  function renderCurrentViewToCanvas(ctx, width, height) {
    ctx.clearRect(0, 0, width, height);
    if (!currentImage) return;

    const scale = width / cropperArea.offsetWidth;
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
    if (!currentImage || currentCachedExport()) return;
    clearTimeout(cropSizeUpdateTimeout);
    cropSizeUpdateTimeout = setTimeout(getCropExport, CROP_SIZE_DEBOUNCE_MS);
  }

  function applyImageState() {
    previews.invalidate();
    filters.invalidate();
    renderPreviewImage();
    updateCropInfo();
  }

  function updateZoom(percent, anchorX = cropperArea.offsetWidth / 2, anchorY = cropperArea.offsetHeight / 2) {
    if (!currentImage) return;
    const base = getBaseSize();
    const extent = cropHalfExtent();
    const minimum = getCoverZoom(base, extent);
    const requested = Math.max(Number(zoomRange.min), Math.min(Number(zoomRange.max), percent)) / 100;
    const zoom = Math.max(requested, minimum);
    const ratio = zoom / imageState.zoom;
    const changed = Math.abs(ratio - 1) > 1e-12;
    // Hitting either limit must not turn a rotation correction into a manual zoom.
    if (requested < minimum) manualZoom = Math.min(manualZoom, requested);
    else if (changed) manualZoom = requested;
    setEffectiveZoom(zoom, base);
    if (!changed) { history.record("zoom", true); return; }

    const pointer = screenVectorToLocal(imageState, anchorX - cropperArea.offsetWidth / 2, anchorY - cropperArea.offsetHeight / 2);
    imageState.localOffsetX = (imageState.localOffsetX + pointer.x) * ratio - pointer.x;
    imageState.localOffsetY = (imageState.localOffsetY + pointer.y) * ratio - pointer.y;
    clampImageState(imageState, extent);
    rotationCenter = null;
    applyImageState();
    syncPreviews();
    backdrop.changed();
    history.record("zoom", true);
  }

  function updateRotation(value, options = {}) {
    if (!currentImage) return;
    const nextValue = options.fromSlider
      ? snapRotationForSlider(value)
      : value;
    const angle = normalizeRotation(nextValue);
    const changed = angle !== imageState.rotation;
    setRotationValue(angle);
    if (!changed) return;
    fitRotation();
    backdrop.changed();
    applyImageState();
    syncPreviews();
    history.record("rotate", true);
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

  function beginDrag(clientX, clientY, shiftKey) {
    imageMelt.finish();
    drag = {
      startX: clientX, startY: clientY, clientX, clientY,
      offsetX: imageState.localOffsetX, offsetY: imageState.localOffsetY,
    };
    if (shiftKey) continueDrag(clientX, clientY, true);
  }

  function continueDrag(clientX, clientY, shiftKey) {
    if (!drag) return;
    drag.clientX = clientX;
    drag.clientY = clientY;
    const deltaX = clientX - drag.startX;
    const deltaY = clientY - drag.startY;
    const localDelta = screenVectorToLocal(imageState, deltaX, deltaY);

    const previousX = imageState.localOffsetX;
    const previousY = imageState.localOffsetY;
    imageState.localOffsetX = drag.offsetX - localDelta.x;
    imageState.localOffsetY = drag.offsetY - localDelta.y;
    const snaps = clampImageState(imageState, cropHalfExtent(), shiftKey ? DRAG_SNAP_DISTANCE : 0);
    if (imageState.localOffsetX === previousX && imageState.localOffsetY === previousY) {
      backdrop.setSnaps(snaps);
      return;
    }
    rotationCenter = null;
    backdrop.changed(snaps);
    applyImageState();
    syncPreviews();
    history.record("move", true);
  }

  const updateZoomSlider = setupRangeControl(zoomRange, "%");
  const updateRotationSlider = setupRangeControl(rotationRange, "°", ROTATION_STOPS);
  const updateRadiusSlider = setupRangeControl(prevRange, "%", [DISCORD_SERVER_RADIUS]);
  const filters = setupFilterControls(renderCurrentViewToCanvas, syncPreviews, (lut, strength, edit) => {
    if (activeLut !== lut || filterStrength !== strength) {
      activeLut = lut;
      filterStrength = strength;
      scheduleCropSizeUpdate();
    }
    syncPreviews();
    if (edit) history.record(edit, edit !== "select");
  });
  const { setColors, snapshot: colorSnapshot } = setupColorControls(colorInputs, (settings, edit) => {
    pendingColorSettings = settings;
    if (edit) history.record(edit, true);
    syncPreviews();
    scheduleCropSizeUpdate();
  });
  setupEditTabs(tab => filters.setVisible(tab === "filter-tab"));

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
    if (e.button !== 0 || !cropperArea.classList.contains("has-image")) return;
    beginDrag(e.clientX, e.clientY, e.shiftKey);
    e.preventDefault();
  });

  listen(document, "mousemove", (e) => {
    continueDrag(e.clientX, e.clientY, e.shiftKey);
  });

  function updateDragModifier(event) {
    if (drag && event.key === "Shift" && !event.repeat) {
      continueDrag(drag.clientX, drag.clientY, event.shiftKey);
    }
  }
  listen(window, "keydown", updateDragModifier);
  listen(window, "keyup", updateDragModifier);

  listen(document, "mouseup", () => {
    drag = null;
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
        beginDrag(e.touches[0].clientX, e.touches[0].clientY, e.shiftKey);
      } else if (e.touches.length === 2) {
        drag = null;
        lastTouchDistance = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY,
        );
      }

      e.preventDefault();
    },
    { passive: false },
  );

  listen(document,
    "touchmove",
    (e) => {
      if (
        !cropperArea.contains(e.target) ||
        !cropperArea.classList.contains("has-image")
      )
        return;

      if (e.touches.length === 1 && drag) {
        continueDrag(e.touches[0].clientX, e.touches[0].clientY, e.shiftKey);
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
            updateZoom(zoomRange.valueAsNumber + delta, centerX, centerY);
          }
        }

        lastTouchDistance = currentDistance;
      }

      e.preventDefault();
    },
    { passive: false },
  );

  function endTouch(event) {
    drag = null;
    lastTouchDistance = null;
    if (event.touches.length === 1 && cropperArea.contains(event.target)) {
      beginDrag(event.touches[0].clientX, event.touches[0].clientY, event.shiftKey);
    }
  }
  listen(document, "touchend", endTouch);
  listen(document, "touchcancel", endTouch);
  listen(window, "blur", () => {
    drag = null;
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

    const delta = e.deltaY > 0 ? -ZOOM_STEP : ZOOM_STEP;
    updateZoom(zoomRange.valueAsNumber + delta, mouseX, mouseY);
  }, { passive: false });

  zoomRange.addEventListener("input", () => updateZoom(zoomRange.valueAsNumber));

  let rotationFromKeyboard = false;
  rotationRange.addEventListener("keydown", () => { rotationFromKeyboard = true; });
  rotationRange.addEventListener("pointerdown", () => { rotationFromKeyboard = false; });
  rotationRange.addEventListener("input", event => {
    updateRotation(rotationRange.valueAsNumber, { fromSlider: !rotationFromKeyboard && event.detail?.source !== "wheel" });
  });

  flipHBtn.addEventListener("click", () => {
    toggleFlip("x");
    history.record("flip");
  });

  flipVBtn.addEventListener("click", () => {
    toggleFlip("y");
    history.record("flip");
  });

  centerBtn.addEventListener("click", () => {
    centerImage();
    backdrop.changed({ x: 0, y: 0 });
    history.record("center");
  });
  resetBtn.addEventListener("click", () => {
    framePresets.setUrl(initialFrameUrl);
    resetImageEdits();
    history.record("reset");
  });

  listen(window, "resize", () => {
    if (!cropperArea.classList.contains("has-image")) return;
    imageMelt.finish();
    const previousWidth = imageState.width;
    setEffectiveZoom(imageState.zoom, getBaseSize());
    const scale = imageState.width / previousWidth;
    imageState.localOffsetX *= scale;
    imageState.localOffsetY *= scale;
    clampImageState(imageState, cropHalfExtent());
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
  }

  prevRange.addEventListener("input", event => {
    if (!event.detail?.source && Math.abs(prevRange.valueAsNumber - DISCORD_SERVER_RADIUS) <= 1) {
      prevRange.value = DISCORD_SERVER_RADIUS;
    }
    if (prevRange.value === savedRadius) return;
    savePreviewRadius(prevRange.value);
    history.record("radius", true);
  });
  for (const target of previewTargets) {
    target.addEventListener("click", () => {
      savePreviewRadius(target === discordServer ? DISCORD_SERVER_RADIUS : 50);
      history.record("radius", true);
    });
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

  // Only inputs that affect the encoded pixels belong here. Guides, preview
  // radius and Discord frames do not change the square export.
  function getExportInputs() {
    const { width, height, localOffsetX, localOffsetY, rotation, flipX, flipY } = imageState;
    const lut = filterStrength ? activeLut : null;
    return [
      currentImage, cropperArea.offsetWidth, width, height, localOffsetX, localOffsetY, rotation, flipX, flipY,
      colorSnapshot(), lut, lut ? filterStrength : 0,
    ];
  }

  function currentCachedExport() {
    if (cachedExport && !getExportInputs().every((value, index) => value === cachedExport.inputs[index])) {
      cachedExport = null;
    }
    return cachedExport;
  }

  function encodeCurrentCrop(type, cancelled) {
    return encodeCrop(
      renderCurrentViewToCanvas,
      getOutputResolution(currentImage, imageState, cropperArea.offsetWidth),
      type,
      exportTransform(),
      cancelled,
    );
  }

  function getCropExport(requested = false) {
    clearTimeout(cropSizeUpdateTimeout);
    cropSizeUpdateTimeout = null;
    if (currentCachedExport()) {
      if (requested) cachedExport.requested = true;
      return cachedExport;
    }
    const job = { requested, inputs: getExportInputs() };
    cachedExport = job;
    job.blob = encodeCurrentCrop(
      currentAsset.file.type === "image/png" ? "image/png" : "image/jpeg",
      () => cachedExport !== job && !job.requested,
    );
    job.blob.then(blob => {
      if (cachedExport === job && blob) cropFileSize.textContent = formatFileSize(blob.size);
    }, () => {
      if (cachedExport === job) {
        cachedExport = null;
        cropFileSize.textContent = "N/A";
      }
    });
    return job;
  }

  setupImageCopy({
    copyButton: copyBtn,
    status: document.getElementById("image-copy-status"),
    canCopy: () => Boolean(currentImage) && !downloadBtn.disabled,
    createBlob: () => getCropExport(true).blob,
  });

  downloadBtn.addEventListener("click", async () => {
    const name = getDownloadFileName(currentAsset.file.type === "image/png" ? "png" : "jpg");
    try {
      const blob = await getCropExport(true).blob;
      downloadBlob(blob, name);
    } catch (error) {
      console.error("Could not export image:", error);
      alert("The image could not be downloaded.");
    }
  });

  sendToIcoBtn.addEventListener("click", () => {
    const url = document.getElementById("ico-converter-link").href;
    openInIco(url, getDownloadFileName("png"), () => {
      // Reuse the PNG export when possible and avoid a JPEG round trip otherwise.
      if (currentAsset.file.type === "image/png") return getCropExport(true).blob;
      return encodeCurrentCrop("image/png");
    });
  });

  const { cancelImageLoad } = setupImageInput(cropperArea, (img, file) => {
    currentAsset = { img, file };
    displayImage(img, file);
    history.record("file");
  });

  function finishImageReveal() {
    if (!cropperArea.classList.contains("is-revealing")) return;
    cropperArea.classList.remove("is-revealing");
    cropperBorder.style.removeProperty("--corner-start");
    cropperBorder.style.removeProperty("--corner-end");
    cropperBorder.style.removeProperty("--corner-peak");
    if (!cropperArea.classList.contains("is-morphing")) setUploadContour(previewPath);
  }

  function finishCornerMorph() {
    cropperArea.classList.remove("is-morphing");
    cropperArea.style.removeProperty("--empty-clip");
    cropperArea.style.removeProperty("--image-clip");
    cropperArea.style.removeProperty("--peak-clip");
    if (previewPath && !cropperArea.classList.contains("is-revealing")) setUploadContour(previewPath);
  }

  cropperBorder.addEventListener("animationend", event => {
    if (event.animationName === "crop-pulse-release") finishImageReveal();
  });
  cropperArea.addEventListener("animationend", event => {
    if (event.animationName === "upload-corner-morph" &&
        !cropperArea.getAnimations().some(anim => anim.animationName === event.animationName && anim.playState === "running")) {
      finishCornerMorph();
    }
  });
  listen(reducedMotion, "change", () => {
    if (reducedMotion.matches) {
      finishImageReveal();
      finishCornerMorph();
    }
  });
  listen(window, "dragenter", event => {
    if (event.dataTransfer?.types.includes("Files")) {
      finishImageReveal();
      finishCornerMorph();
    }
  });

  function displayImage(img, file) {
    if (currentImage && currentImage !== img) imageMelt.prepare();
    finishImageReveal();
    if (!currentImage && !reducedMotion.matches) {
      const { offsetWidth: width, offsetHeight: height } = cropperArea;
      const radius = parseFloat(getComputedStyle(cropperArea).borderTopLeftRadius);
      if (width && height) {
        previewRadius = radius * 100 / Math.min(width, height);
        previewPath = getSquirclePath(width, height, previewRadius, 0);
        cropperArea.style.clipPath = `path("${previewPath}")`;
        cropperArea.classList.add("is-revealing");
      }
    }
    currentImage = img;
    imageName = file.name;
    updateSourceInfo(img, file);
    dismissHint(uploadPrompt);
    uploadPrompt.style.display = "none";
    panelReveal.show();
    initialFrameUrl = framePresets.getUrl();
    previewImage.style.display = "block";
    previewImage.src = img.src;

    downloadBtn.disabled = false;
    copyBtn.disabled = false;
    sendToIcoBtn.disabled = false;
    zoomRange.disabled = false;
    rotationRange.disabled = false;
    prevRange.disabled = false;
    centerBtn.disabled = false;
    resetBtn.disabled = false;
    resetImageEdits();
  }

  function resetImageEdits() {
    backdrop.reset();
    setColors();
    filters.reset();

    manualZoom = 1;
    setEffectiveZoom(manualZoom, getBaseSize());
    setRotationValue(0);
    imageState.flipX = 1;
    imageState.flipY = 1;
    syncFlipButtons();
    prevRange.value = savedRadius;
    applyPreviewRadius(savedRadius);
    updateRadiusSlider();
    centerImage();
  }

  function centerImage() {
    rotationCenter = null;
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

  let syncFrame;
  function syncPreviews() {
    if (syncFrame || !currentImage) return;
    syncFrame = requestAnimationFrame(() => {
      syncFrame = 0;
      if (!currentImage) return;
      const adjust = currentColorTransform();
      const lut = filterStrength ? activeLut : null;
      const size = adjust || lut ? getColorPreviewSize() : 0;
      const filterTile = filters.preparePreviews(adjust);
      previews.render(size, adjust, lut, filterStrength, filterTile);
      refreshTitle?.();
      imageMelt.previewReady();
    });
  }

  function clearCrop() {
    imageMelt.finish();
    panelReveal.finish();
    cancelImageLoad();
    currentAsset = currentImage = null;
    drag = lastTouchDistance = null;
    manualZoom = 1;
    rotationCenter = null;
    initialFrameUrl = undefined;
    backdrop.reset();
    imageState.flipX = imageState.flipY = 1;
    syncFlipButtons();
    setRotationValue(0);
    setColors();
    filters.reset();
    finishImageReveal();
    finishCornerMorph();
    previewRadius = previewPath = undefined;
    cropperArea.style.removeProperty("clip-path");
    setUploadContour(null);
    cropperArea.classList.remove("has-image");
    uploadPrompt.style.display = "";
    previewImage.removeAttribute("src");
    previewImage.style.display = "none";
    previews.clear();
    refreshTitle?.();
    cachedExport = null;
    clearTimeout(cropSizeUpdateTimeout);
    imageName = "";
    updateSourceInfo();
    for (const field of [cropFileSize, cropDimensions, cropPosition]) field.textContent = "";
    for (const control of [downloadBtn, copyBtn, sendToIcoBtn, resetBtn, centerBtn, zoomRange, rotationRange, prevRange, ...colorInputs]) control.disabled = true;
    zoomRange.value = zoomRange.defaultValue;
    updateZoomSlider();
    Object.assign(imageState, { width: 0, height: 0, zoom: 1, localOffsetX: 0, localOffsetY: 0 });
    filters.invalidate();
  }

  onLeave(() => {
    cachedExport = null;
    cancelAnimationFrame(syncFrame);
    clearTimeout(cropSizeUpdateTimeout);
    panelReveal.finish();
    backdrop.reset();
    previews.clear();
  });

  const history = createEditHistory({
    capture: () => ({
      assets: currentAsset ? [currentAsset] : [],
      settings: {
        radius: savedRadius, frame: framePresets.getUrl(), initialFrameUrl,
        zoom: imageState.zoom, manualZoom, rotation: imageState.rotation, rotationCenter,
        flipX: imageState.flipX, flipY: imageState.flipY,
        x: imageState.width ? imageState.localOffsetX / imageState.width : 0,
        y: imageState.height ? imageState.localOffsetY / imageState.height : 0,
        colors: colorSnapshot(),
        filter: filters.snapshot(),
      },
    }),
    bytes: ({ img, file }) => file.size + img.naturalWidth * img.naturalHeight * 4,
    release: ({ img }) => URL.revokeObjectURL(img.src),
    restore({ assets: [asset], settings }) {
      cancelImageLoad();
      if (!asset) {
        clearCrop();
        framePresets.setUrl(settings.frame);
        prevRange.value = savedRadius = settings.radius;
        localStorage.setItem("cropperRadius", savedRadius);
        updateRadiusSlider();
        return;
      }
      drag = null;
      lastTouchDistance = null;
      backdrop.reset();
      if (asset !== currentAsset) displayImage(asset.img, asset.file);
      currentAsset = asset;
      currentImage = asset.img;
      initialFrameUrl = settings.initialFrameUrl;
      framePresets.setUrl(settings.frame);
      setColors(settings.colors);
      filters.restore(settings.filter);
      imageState.flipX = settings.flipX;
      imageState.flipY = settings.flipY;
      manualZoom = settings.manualZoom;
      rotationCenter = settings.rotationCenter;
      syncFlipButtons();
      setRotationValue(settings.rotation);
      savePreviewRadius(settings.radius);
      setEffectiveZoom(settings.zoom, getBaseSize());
      imageState.localOffsetX = settings.x * imageState.width;
      imageState.localOffsetY = settings.y * imageState.height;
      applyImageState();
      syncPreviews();
    },
  });

  setupCropShortcuts({
    hasImage: () => Boolean(currentImage),
    cycleFilter: filters.cycle,
    cycleFrame: framePresets.cycle,
    remove() {
      clearCrop();
      history.record("remove");
      uploadPrompt.focus();
    },
    move(dx, dy) {
      beginDrag(0, 0, false);
      continueDrag(dx, dy, false);
      drag = null;
    },
    rotate: step => updateRotation(imageState.rotation + step),
    zoom: step => updateZoom(zoomRange.valueAsNumber + step),
  });
}
