import { listen, onLeave } from "../shared/lifecycle.js";
import { setupControlHints } from "../shared/control-hints.js";
import { createEditHistory } from "../shared/edit-history.js";
import { setupToolTitle } from "../shared/tool-title.js";
import { setupUploadPulse } from "../shared/upload-pulse.js";
import { formatFileSize, setupImageInput, updateSourceInfo } from "../shared/image-input.js";
import { canvasToImageBlob, downloadBlob } from "../shared/image-export.js";
import { setupFileShortcuts } from "../shared/keyboard-shortcuts.js";
import { receiveImage } from "../shared/image-transfer.js";
import { setupSizeControls } from "./size-controls.js";
import { getScaleTargets, setupScale } from "./scale.js";
import { createIco, encodeDib } from "./ico.js";
import { isSvg, pastedImage, prepareImage, sampleSvg } from "./svg.js";

export function mount() {
  const sizes = [16, 20, 24, 32, 48, 64, 128, 256];
  const area = document.getElementById("icon-preview");
  const prompt = document.getElementById("upload-prompt");
  const previews = document.getElementById("previews");
  const smallPreviews = document.getElementById("small-previews");
  const guide = document.querySelector(".empty-guide");
  const info = document.querySelector(".info");
  const fileName = document.getElementById("file-name");
  const sizeOptions = document.getElementById("sizes");
  const iconCount = document.getElementById("icon-count");
  const icoSize = document.getElementById("ico-size");
  const smoothBtn = document.getElementById("smooth-btn");
  const downloadBtn = document.getElementById("download-btn");
  const dismissHint = setupControlHints();
  const border = document.querySelector(".upload-pulse");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  setupUploadPulse(border, area);

  let source, stem, worker, output;
  let draftFrame, settleTimer;
  let live = false;
  let smooth = false;
  let decoding = false;
  let frames = [];

  // Keep every preview in place when its size is toggled.
  const previewsBySize = sizes.map((size, index) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const figure = document.createElement("figure");
    const caption = document.createElement("figcaption");
    caption.textContent = size + "px";
    const tile = document.createElement("span");
    tile.className = "preview-tile";
    tile.append(canvas);
    figure.append(tile, caption);
    if (index < sizes.length - 3) smallPreviews.append(figure);
    else previews.prepend(figure);
    return { size, figure, canvas, tile };
  });
  const scale = setupScale(previewsBySize.at(-1).tile, merge => {
    renderIcons("scale");
    history.record("scale", merge);
  });

  const refreshTitle = setupToolTitle(area, ctx => {
    if (!source || decoding || (!live && !frames.length)) return;
    for (const { figure, canvas } of previewsBySize) {
      if (figure.parentElement !== previews) continue;
      ctx.globalAlpha = figure.classList.contains("is-excluded") ? 0.25 : 1;
      ctx.drawImage(canvas, figure.offsetLeft, 0);
    }
  });

  let selected;
  function updateSelection(selection) {
    selected = selection;
    previewsBySize.forEach(({ figure }, index) => {
      figure.classList.toggle("is-excluded", !selected[index]);
      figure.setAttribute("aria-hidden", String(!selected[index]));
    });
    updateOutput();
  }

  function updateOutput() {
    refreshTitle?.();
    const included = frames.filter((_, index) => selected[index]);
    previews.setAttribute("aria-busy", String(decoding || Boolean(worker && !live)));
    output = !decoding && included.length ? createIco(included) : null;
    downloadBtn.disabled = !output;
    iconCount.textContent = selected.filter(Boolean).length;
    icoSize.textContent = output ? formatFileSize(output.size) : "—";
  }

  async function makeFrame(image, index) {
    const { size, canvas } = previewsBySize[index];
    canvas.getContext("2d").putImageData(image, 0, 0);
    const blob = size === 256 ? await canvasToImageBlob(canvas) : encodeDib(image);
    return { size, blob };
  }

  function readPixels(img, extent) {
    // Trim only whole pixels in symmetric pairs. The worker handles the
    // fractional edges and transparent padding in the same pass as resizing.
    const left = Math.max(0, Math.floor((img.naturalWidth - extent) / 2));
    const top = Math.max(0, Math.floor((img.naturalHeight - extent) / 2));
    const width = img.naturalWidth - 2 * left;
    const height = img.naturalHeight - 2 * top;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, -left, -top);
    const pixels = ctx.getImageData(0, 0, width, height);
    canvas.width = 0;
    return pixels;
  }

  function cancelConversion() {
    cancelAnimationFrame(draftFrame);
    clearTimeout(settleTimer);
    worker?.terminate();
    worker = null;
    frames = [];
  }

  function renderIcons(reason) {
    cancelConversion();
    live = reason !== "file";
    const { img, file } = source;
    const extent = 100 * Math.min(img.naturalWidth, img.naturalHeight) / scale.value;
    setSourceSize(isSvg(file) ? 0 : extent + 1e-8);
    if (reason !== "scale") {
      convert(extent);
      return;
    }

    // Keep the slider responsive. Drafts are never used for export.
    updateOutput();
    draftFrame = requestAnimationFrame(() => {
      for (const { size, canvas } of previewsBySize) {
        const ctx = canvas.getContext("2d");
        const w = img.naturalWidth * size / extent;
        const h = img.naturalHeight * size / extent;
        ctx.clearRect(0, 0, size, size);
        ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
      }
    });
    settleTimer = setTimeout(() => convert(extent), 100);
  }

  async function convert(extent) {
    const { img, file } = source;
    let job;
    try {
      job = new Worker(new URL("./resize.js", import.meta.url), { type: "module" });
      worker = job;
      updateOutput();
      job.onerror = event => {
        if (worker === job) fail(event);
      };
      job.onmessage = async event => {
        if (worker !== job) return;
        job.terminate();
        try {
          if (live) {
            cancelAnimationFrame(draftFrame);
          } else {
            // A fast conversion can finish while the old pixels are still visible.
            const fades = previewsBySize.flatMap(({ canvas }) => canvas.getAnimations());
            await Promise.allSettled(fades.map(fade => fade.finished));
            if (worker !== job) return;
          }
          const result = await Promise.all(event.data.map(makeFrame));
          if (worker !== job) return;
          frames = result;
          worker = null;
          updateOutput();
        } catch (error) {
          if (worker === job) fail(error);
        }
      };
      if (isSvg(file)) {
        const samples = sampleSvg(img, sizes, extent);
        job.postMessage({ samples, sizes, smooth }, [...new Set(samples.map(image => image.data.buffer))]);
      } else {
        // Canvas drops the distinction between RGB and fully opaque RGBA.
        // The reference resizer treats alpha-bearing and indexed PNGs differently.
        if (smooth && file.type === "image/png" && source.pngAlpha === undefined) {
          const header = new Uint8Array(await file.slice(0, 26).arrayBuffer());
          if (worker !== job) return;
          source.pngAlpha = [3, 4, 6].includes(header[25]);
        }
        const image = readPixels(img, extent);
        job.postMessage({ image, sizes, extent, smooth, alpha: source.pngAlpha }, [image.data.buffer]);
      }
    } catch (error) {
      if (!job || worker === job) fail(error);
    }
  }

  function fail(error) {
    console.error("Could not convert image:", error);
    removeImage();
    alert("The image could not be converted. Try a smaller image or a different format.");
  }

  function updateUpload() {
    const loaded = Boolean(source);
    const active = loaded || decoding;
    dismissHint(area);
    if (!active) area.classList.remove("is-revealing");
    else if (!area.classList.contains("has-image") && !reducedMotion.matches) {
      area.classList.add("is-revealing");
    }
    area.classList.toggle("has-image", active);
    prompt.inert = active;
    info.hidden = !loaded;
    guide.hidden = loaded;
  }

  function finishReveal(event) {
    if (event.animationName === "crop-pulse-release") area.classList.remove("is-revealing");
  }
  border.addEventListener("animationend", finishReveal);
  border.addEventListener("animationcancel", finishReveal);
  listen(reducedMotion, "change", () => area.classList.remove("is-revealing"));

  function removeImage() {
    cancelImageLoad();
    cancelConversion();
    scale.reset();
    source = null;
    setSourceSize(0);
    decoding = false;
    for (const { canvas, size } of previewsBySize) canvas.getContext("2d").clearRect(0, 0, size, size);
    dismissHint(info);
    updateUpload();
    updateSourceInfo();
    updateOutput();
    history.record("remove");
  }

  function displayImage(asset, savedScale) {
    source = asset;
    const { img, file } = asset;
    stem = updateSourceInfo(img, file);
    fileName.setAttribute("aria-label", "Remove image " + file.name);
    scale.reset(asset.targets, savedScale);
    history.record("file");
    renderIcons("file");
  }

  const { cancelImageLoad, loadInitialFile } = setupImageInput(area, (img, file) => {
    displayImage({ img, file, targets: getScaleTargets(img) });
  }, {
    pastedImage,
    prepareImage,
    onDecoding(loading) {
      decoding = loading;
      updateUpload();
      updateOutput();
    },
  });

  const { setSourceSize, restoreSelection } = setupSizeControls(
    sizeOptions, sizes, updateSelection, () => history.record("sizes"),
  );

  function setSmooth(enabled) {
    smooth = enabled;
    smoothBtn.setAttribute("aria-pressed", String(smooth));
    smoothBtn.dataset.tooltip = smooth ? "Smooth · Switch to Detail" : "Detail · Switch to Smooth";
  }

  smoothBtn.addEventListener("click", () => {
    setSmooth(!smooth);
    if (source) renderIcons("resample");
    history.record("resample");
  });

  const history = createEditHistory({
    capture: () => ({
      assets: source ? [source] : [],
      settings: { selected, scale: scale.value, smooth },
    }),
    bytes: ({ img, file }) => file.size + (isSvg(file) ? 0 : img.naturalWidth * img.naturalHeight * 4),
    release: ({ img }) => URL.revokeObjectURL(img.src),
    restore({ assets: [asset], settings }) {
      const methodChanged = smooth !== settings.smooth;
      if (methodChanged) setSmooth(settings.smooth);
      restoreSelection(settings.selected);
      if (!asset) {
        removeImage();
        return;
      }
      cancelImageLoad();
      decoding = false;
      // Size-only edits can reuse all eight rendered frames.
      if (asset !== source) displayImage(asset, settings.scale);
      else if (scale.value !== settings.scale) scale.restore(settings.scale);
      else if (methodChanged) renderIcons("resample");
      updateUpload();
      updateOutput();
    },
  });

  receiveImage("cropper", loadInitialFile);
  onLeave(cancelConversion);
  fileName.addEventListener("click", removeImage);
  downloadBtn.addEventListener("click", () => {
    if (output) downloadBlob(output, stem + ".ico");
  });
  setupFileShortcuts(() => document.getElementById("file-input").click(), downloadBtn);
  listen(window, "keydown", event => {
    if (event.key === "Delete" && !event.isComposing) removeImage();
  });
}
