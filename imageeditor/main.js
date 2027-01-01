import { listen, onLeave, watch } from "../shared/lifecycle.js";
import { setupControlHints } from "../shared/control-hints.js";
import { createEditHistory } from "../shared/edit-history.js";
import { setupImageInput, updateSourceInfo, formatFileSize } from "../shared/image-input.js";
import { setupUploadPulse } from "../shared/upload-pulse.js";
import { setupRangeControl } from "../shared/range-control.js";
import { setupImageCopy } from "../shared/image-copy.js";
import { setupImageSave } from "../shared/image-export.js";
import { receiveImage, sendImage } from "../shared/image-transfer.js";
import { setupPanelReveal } from "../cropper/panel-reveal.js";
import { setupImageMelt } from "../cropper/image-melt.js";
import { setupEditBackdrop } from "../cropper/edit-backdrop.js";
import { setupFilterControls } from "../cropper/filter-controls.js";
import { setupColorControls } from "../cropper/color-controls.js";
import { setupPresetMenu } from "../cropper/preset-menu.js";
import { createColorTransform } from "../cropper/color-adjustments.js";
import { createPixelTransform, encodeCrop } from "../cropper/image-export.js";
import { setupCropShortcuts } from "../cropper/shortcuts.js";
import { getCropPositionInSource, normalizeRotation, ROTATION_STOPS, snapRotationForSlider } from "../cropper/geometry.js";
import { initialView, fit, setAspect, outputSize, quarterTurn, zoomImage } from "./geometry.js";
import { setupGestures } from "./gestures.js";
import { setupPreview } from "./preview.js";

export function mount() {
  const byId = id => document.getElementById(id);
  const dismissHint = setupControlHints();
  const area = byId("cropper");
  const stage = document.querySelector(".editor-stage");
  const frame = byId("crop-backdrop");
  const prompt = byId("upload-prompt");
  const canvas = byId("color-preview");
  const border = byId("cropper-border");
  const aspect = byId("aspect");
  const zoomRange = byId("zoom-range");
  const previewRange = byId("preview-zoom-range");
  const updateImageZoom = setupRangeControl(zoomRange, "%");
  const rotation = byId("rotation-range");
  const updateRotation = setupRangeControl(rotation, "°", ROTATION_STOPS, snapRotationForSlider);
  const download = byId("download-btn");
  const copy = byId("copy-btn");
  const send = byId("send-to-merger-btn");
  const undo = byId("undo-btn"), redo = byId("redo-btn");
  const disabledWhenEmpty = [download, copy, send, zoomRange, previewRange, rotation, byId("center-btn"), byId("reset-btn")];
  const skip = matchMedia("(max-width: 900px), (hover: none) and (pointer: coarse), (prefers-reduced-motion: reduce)");
  setupUploadPulse(border, area);
  const panel = setupPanelReveal(area, skip);
  let asset, view, adjust, lut, pendingFrame, exportTimer, cached;
  let strength = 100, replacePending = false;
  const compact = matchMedia("(max-width: 900px)");
  const preview = setupPreview({
    stage, area, canvas, compact, zoomRange: previewRange,
    getImage: () => asset?.img, getView: () => view,
  });
  const surface = area.parentElement;
  const melt = setupImageMelt(area, skip, preview.draw, canvas);
  const backdrop = setupEditBackdrop({
    surface: frame, guides: byId("crop-guides"), controls: [rotation, zoomRange],
    hasImage: () => Boolean(asset),
  });

  function redraw() {
    if (pendingFrame || !asset) return;
    pendingFrame = requestAnimationFrame(() => {
      pendingFrame = null;
      if (!asset) return;
      const tile = filters.preparePreviews(adjust);
      preview.render(adjust, strength ? lut : null, strength, tile);
      if (replacePending) {
        replacePending = false;
        melt.previewReady();
        syncFrameWithInk();
      }
    });
  }

  // Size, download, clipboard and transfer share a single full-resolution PNG.
  function png(requested = true) {
    clearTimeout(exportTimer);
    if (!cached) {
      const { width, height } = outputSize(view);
      const job = { requested };
      cached = job;
      job.blob = encodeCrop(preview.draw, width, height, "image/png",
        createPixelTransform(adjust, lut, strength), () => cached !== job && !job.requested);
      job.blob.then(blob => {
        if (cached === job && blob) byId("c-size").textContent = formatFileSize(blob.size);
      }, () => {
        if (cached === job) {
          cached = null;
          byId("c-size").textContent = "N/A";
        }
      });
    }
    if (requested) cached.requested = true;
    return cached.blob;
  }

  function changed(edit, merge = true) {
    if (!asset) return;
    cached = null;
    clearTimeout(exportTimer);
    exportTimer = setTimeout(() => png(false), 220);
    redraw();
    if (edit) history.record(edit, merge);
  }

  const filters = setupFilterControls(preview.thumbnail, redraw, (next, value, edit) => {
    lut = next;
    strength = value;
    changed(edit, edit !== "select");
  });
  const inputs = [...document.querySelectorAll("#color-panel input")];
  for (const input of inputs) {
    const [shortcut] = input.dataset.keys.split("\n");
    function orientSlider() {
      input.parentElement.classList.toggle("range-vertical", compact.matches);
      input.setAttribute("aria-orientation", compact.matches ? "vertical" : "horizontal");
      input.dataset.keys = shortcut + (compact.matches ? "\n↑ / ↓" : "\n← / →");
    }
    orientSlider();
    listen(compact, "change", orientSlider);
  }
  const colors = setupColorControls(inputs, (settings, edit) => {
    adjust = createColorTransform(settings);
    changed(edit);
  });

  function commit(next, edit, snaps, layout) {
    const layoutChanged = view?.crop !== next.crop;
    view = next;
    const { width, height } = outputSize(view);
    const center = getCropPositionInSource(asset.img, view);
    byId("c-dimensions").textContent = width + " x " + height;
    byId("c-position").textContent = Math.round(center.x) + ", " + Math.round(center.y);
    const index = aspects.findIndex(item => item.value === view.aspect);
    const preset = aspects[index];
    if (aspect.value !== preset.value) {
      aspect.value = preset.value;
      byId("aspect-name").textContent = preset.name;
      aspect.setAttribute("aria-label", "Crop aspect ratio, " + preset.name);
      menu.setCurrent(index);
    }
    rotation.value = view.rotation;
    updateRotation();
    syncImageZoom();
    backdrop.setAngle(view.rotation);
    gestures.showContacts(view);
    for (const [id, value] of [["flip-h-btn", view.flipX], ["flip-v-btn", view.flipY]]) {
      byId(id).classList.toggle("is-active", value < 0);
      byId(id).setAttribute("aria-pressed", String(value < 0));
    }
    if (edit) {
      finishMotion();
      backdrop.changed(snaps);
    }
    if (layoutChanged) preview.layout(layout);
    else preview.invalidate();
    filters.invalidate();
    changed(edit, ["move", "resize", "rotate", "zoom"].includes(edit));
  }

  function rotate(value, start = view) {
    const next = { ...start, rotation: normalizeRotation(value) };
    fit(next, asset.img);
    commit(next, "rotate");
  }
  function turn(degrees) {
    const next = { ...view };
    quarterTurn(next, asset.img, degrees);
    commit(next, "turn");
  }
  function fitPreview() {
    if (!asset) return;
    preview.layout();
    redraw();
  }
  function settleFrame() {
    const previous = surface.getBoundingClientRect();
    const previousScale = preview.scale();
    fitPreview();
    animateFrame(previous, previousScale);
  }
  function syncImageZoom() {
    const percent = Math.round(view.coverScale * 100);
    zoomRange.max = Math.max(1000, percent);
    zoomRange.value = percent;
    updateImageZoom();
  }
  function zoomSource(percent, dx, dy) {
    const next = zoomImage(view, asset.img, percent, dx, dy);
    if (next === view) syncImageZoom();
    else commit(next, "zoom");
  }
  function zoomPreview(percent) {
    if (!preview.setZoom(percent)) return;
    finishMotion();
    redraw();
  }
  const gestures = setupGestures({
    stage, area, frame, backdrop, commit, rotate, view: () => view,
    zoomPercent: () => previewRange.valueAsNumber,
    scale: preview.scale, finishMotion, settleFrame, zoomPreview, zoomSource,
  });
  rotation.addEventListener("input", () => rotate(rotation.valueAsNumber));
  zoomRange.addEventListener("input", () => zoomSource(zoomRange.valueAsNumber));
  for (const event of ["input", "dragcancel"]) {
    previewRange.addEventListener(event, () => zoomPreview(previewRange.valueAsNumber));
  }
  const aspects = [
    { value: "original", name: "Original" },
    { value: "custom", name: "Custom" },
    ...["1:1", "4:3", "3:2", "5:4", "16:9", "21:9", "3:4", "2:3", "4:5", "9:16", "9:21"]
      .map(value => ({ value, name: value })),
  ];
  const menu = setupPresetMenu(aspect, byId("aspect-menu"), aspects, ({ value }) => {
    const next = { ...view };
    setAspect(next, asset.img, value);
    commit(next, "aspect");
    if (value === "custom") gestures.show();
  });
  byId("turn-left-btn").onclick = () => turn(-90);
  byId("turn-right-btn").onclick = () => turn(90);
  byId("flip-h-btn").onclick = () => commit({ ...view, flipX: -view.flipX }, "flip");
  byId("flip-v-btn").onclick = () => commit({ ...view, flipY: -view.flipY }, "flip");
  byId("center-btn").onclick = () => {
    const next = { ...view, localOffsetX: 0, localOffsetY: 0, pivot: null };
    fit(next, asset.img);
    commit(next, "center", { x: 0, y: 0 });
  };
  byId("reset-btn").onclick = () => {
    preview.resetZoom();
    colors.setColors();
    filters.reset();
    commit(initialView(asset.img), "reset");
  };

  // Wait for the ink worker to swap the still for the live canvas. If the
  // still is simply removed, CSS falls back to the regular frame transition.
  const inkStart = watch(new MutationObserver(resumeFrame));
  function syncFrameWithInk() {
    if (!surface.classList.contains("is-waiting-for-ink")) return;
    if (area.classList.contains("is-melting")) inkStart.observe(area, { childList: true });
    else resumeFrame();
  }
  function resumeFrame() {
    inkStart.disconnect();
    surface.classList.remove("is-waiting-for-ink");
  }
  function animateFrame(previous, previousScale) {
    if (skip.matches) return;
    const rect = surface.getBoundingClientRect();
    const left = previous.left - rect.left, top = previous.top - rect.top;
    if (area.classList.contains("is-revealing")) {
      if (!left && !top && previous.width === rect.width && previous.height === rect.height) return;
      surface.style.setProperty("--frame-width", previous.width + "px");
      surface.style.setProperty("--frame-height", previous.height + "px");
      surface.style.setProperty("--frame-start", `translate(${left}px, ${top}px)`);
    } else {
      const dx = left + (previous.width - rect.width) / 2;
      const dy = top + (previous.height - rect.height) / 2;
      const x = previousScale ? previousScale / preview.scale() : previous.width / rect.width;
      const y = previousScale ? x : previous.height / rect.height;
      if (x === 1 && y === 1 && !dx && !dy) return;
      surface.style.setProperty("--frame-start", `translate(${dx}px, ${dy}px) scale(${x}, ${y})`);
      if (replacePending) surface.classList.add("is-waiting-for-ink");
    }
    surface.classList.add("is-resizing");
  }
  function endResize() {
    resumeFrame();
    surface.classList.remove("is-resizing");
    surface.style.removeProperty("--frame-start");
    surface.style.removeProperty("--frame-width");
    surface.style.removeProperty("--frame-height");
  }
  surface.addEventListener("animationend", event => {
    if (event.target === surface) endResize();
  });
  function endReveal() {
    endResize();
    area.classList.remove("is-revealing");
  }
  function finishMotion() {
    endReveal();
    melt.finish();
  }
  border.addEventListener("animationend", event => {
    if (event.animationName === "crop-pulse-release") endReveal();
  });
  listen(skip, "change", endReveal);
  function display(next, settings) {
    let previous, layout;
    gestures.clear(next === asset);
    if (next !== asset) {
      if (!skip.matches) previous = surface.getBoundingClientRect();
      if (asset) {
        layout = { replacing: true };
        melt.prepare();
        endReveal();
      } else {
        if (!settings) layout = { emptyFrame: previous ?? surface.getBoundingClientRect() };
        if (previous) area.classList.add("is-revealing");
      }
      replacePending = true;
      asset = next;
      dismissHint(prompt);
      prompt.style.display = "none";
      panel.show();
      updateSourceInfo(asset.img, asset.file);
      byId("c-size").textContent = "…";
      for (const control of disabledWhenEmpty) control.disabled = false;
      filters.setVisible(true);
    }
    colors.setColors(settings?.colors);
    if (settings) filters.restore(settings.filter);
    else filters.reset();
    // Color-only history entries share the same immutable crop. Restoring
    // their controls already schedules a redraw using the cached pixels.
    if (!settings || settings.view !== view) {
      commit(settings?.view ?? initialView(asset.img), undefined, undefined, layout);
    }
    if (previous) animateFrame(previous);
  }

  const input = setupImageInput(area, (img, file) => {
    display({ img, file });
    history.record("file");
  });
  function clear() {
    menu.close();
    gestures.clear();
    finishMotion();
    panel.finish();
    clearTimeout(exportTimer);
    cached = asset = view = null;
    replacePending = false;
    filters.setVisible(false);
    filters.reset();
    colors.setColors();
    preview.clear();
    area.classList.remove("has-image");
    prompt.style.display = "";
    updateSourceInfo();
    for (const control of [...disabledWhenEmpty, ...inputs]) control.disabled = true;
  }
  function remove() {
    input.cancelImageLoad();
    clear();
    history.record("remove");
    prompt.focus();
  }
  byId("file-name").onclick = remove;
  const history = createEditHistory({
    capture: () => ({
      assets: asset ? [asset] : [],
      settings: view ? { view, colors: colors.snapshot(), filter: filters.snapshot() } : {},
    }),
    bytes: ({ img, file }) => file.size + img.width * img.height * 4,
    release: ({ img }) => URL.revokeObjectURL(img.src),
    restore({ assets: [previous], settings }) {
      input.cancelImageLoad();
      if (previous) display(previous, settings);
      else clear();
    },
    onChange(canUndo, canRedo) {
      undo.disabled = !canUndo;
      redo.disabled = !canRedo;
    },
  });
  undo.onclick = history.undo;
  redo.onclick = history.redo;
  setupCropShortcuts({
    hasImage: () => Boolean(asset), move: gestures.move, remove, turn,
    toggleCrop: gestures.toggle, cycleFilter: filters.cycle,
    rotate: step => rotate(view.rotation + step),
    zoom: gestures.zoom,
  });
  const filename = () => asset.file.name.replace(/\.[^.]+$/, "") + "-edited.png";
  const saveImage = setupImageSave(download);
  download.onclick = async () => {
    const name = filename();
    try { await saveImage(await png(), name); }
    catch { alert("The image could not be saved."); }
  };
  setupImageCopy({ copyButton: copy, status: byId("image-copy-status"),
    canCopy: () => Boolean(asset), createBlob: () => png() });
  send.onclick = () => sendImage(byId("image-merger-link"), "editor", filename(), () => png());
  receiveImage("merger", input.loadInitialFile);

  // Mobile gutters may change while the content stays at its maximum width.
  watch(new ResizeObserver(fitPreview)).observe(stage, { box: "border-box" });
  onLeave(() => {
    cancelAnimationFrame(pendingFrame);
    clearTimeout(exportTimer);
    cached = null;
    panel.finish();
    backdrop.pin(false);
    preview.clear();
  });
}
