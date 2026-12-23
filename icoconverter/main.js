import { setupControlHints } from "../shared/control-hints.js";
import { setupToolTitle } from "../shared/tool-title.js";
import { setupUploadPulse } from "../shared/upload-pulse.js";
import { formatFileSize, setupImageInput, updateSourceInfo } from "../shared/image-input.js";
import { canvasToImageBlob, downloadBlob } from "../shared/image-export.js";
import { setupFileShortcuts } from "../shared/keyboard-shortcuts.js";
import { receiveCrop } from "../shared/crop-transfer.js";
import { setupSizeControls } from "./size-controls.js";
import { createIco, encodeDib } from "./ico.js";
import { isSvg, pastedImage, prepareImage, sampleSvg } from "./svg.js";

const sizes = [16, 20, 24, 32, 48, 64, 128, 256];
const area = document.getElementById("icon-preview");
const prompt = document.getElementById("upload-prompt");
const previews = document.getElementById("previews");
const smallPreviews = document.getElementById("small-previews");
const guide = document.querySelector(".empty-guide");
const info = document.querySelector(".info");
const fileName = document.getElementById("file-name");
const sizeOptions = document.getElementById("sizes");
const fit = document.getElementById("fit");
const iconCount = document.getElementById("icon-count");
const icoSize = document.getElementById("ico-size");
const downloadBtn = document.getElementById("download-btn");
const dismissHint = setupControlHints();
const border = document.querySelector(".upload-pulse");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
setupUploadPulse(border, area);

let source, worker, output;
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
  return { size, figure, canvas };
});

const refreshTitle = setupToolTitle(area, ctx => {
  if (!frames.length || decoding) return;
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
  previews.setAttribute("aria-busy", String(decoding || Boolean(worker)));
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

function readPixels(img, width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, -Math.floor((img.naturalWidth - width) / 2), -Math.floor((img.naturalHeight - height) / 2));
  const pixels = ctx.getImageData(0, 0, width, height);
  canvas.width = 0;
  return pixels;
}

function convert() {
  if (!source) return;
  worker?.terminate();
  frames = [];
  const { img, file } = source;
  const vector = isSvg(file);
  const { naturalWidth, naturalHeight } = img;
  const crop = fit.querySelector(":checked").value === "cover";
  const side = Math.min(naturalWidth, naturalHeight);
  const width = crop ? side : naturalWidth;
  const height = crop ? side : naturalHeight;
  setSourceSize(vector ? 0 : Math.max(width, height));
  try {
    const job = new Worker(new URL("./resize.js", import.meta.url), { type: "module" });
    worker = job;
    updateOutput();
    job.onerror = event => {
      if (worker === job) fail(event);
    };
    job.onmessage = async event => {
      if (worker !== job) return;
      job.terminate();
      try {
        // A fast conversion can finish while the old pixels are still visible.
        const fades = previewsBySize.flatMap(({ canvas }) => canvas.getAnimations());
        await Promise.allSettled(fades.map(fade => fade.finished));
        if (worker !== job) return;
        const result = await Promise.all(event.data.map(makeFrame));
        if (worker !== job) return;
        frames = result;
        worker = null;
        updateOutput();
      } catch (error) {
        if (worker === job) fail(error);
      }
    };
    if (vector) {
      const samples = sampleSvg(img, sizes, crop);
      job.postMessage({ samples, sizes }, [...new Set(samples.map(image => image.data.buffer))]);
    } else {
      const image = readPixels(img, width, height);
      job.postMessage({ image, sizes }, [image.data.buffer]);
    }
  } catch (error) {
    fail(error);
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
  fit.disabled = loaded && source.img.naturalWidth === source.img.naturalHeight;
  info.hidden = !loaded;
  guide.hidden = loaded;
}

function finishReveal(event) {
  if (event.animationName === "crop-pulse-release") area.classList.remove("is-revealing");
}
border.addEventListener("animationend", finishReveal);
border.addEventListener("animationcancel", finishReveal);
reducedMotion.addEventListener("change", () => area.classList.remove("is-revealing"));

function removeImage() {
  cancelImageLoad();
  worker?.terminate();
  worker = null;
  if (source) URL.revokeObjectURL(source.img.src);
  source = null;
  setSourceSize(0);
  decoding = false;
  frames = [];
  for (const { canvas, size } of previewsBySize) canvas.getContext("2d").clearRect(0, 0, size, size);
  dismissHint(info);
  updateUpload();
  updateSourceInfo();
  updateOutput();
}

const { cancelImageLoad, loadInitialFile } = setupImageInput(area, (img, file) => {
  if (source) URL.revokeObjectURL(source.img.src);
  const stem = updateSourceInfo(img, file);
  source = { img, file, stem };
  fileName.setAttribute("aria-label", "Remove image " + file.name);
  convert();
}, {
  pastedImage,
  prepareImage,
  onDecoding(loading) {
    decoding = loading;
    updateUpload();
    updateOutput();
  },
});

const setSourceSize = setupSizeControls(sizeOptions, sizes, updateSelection);
receiveCrop(loadInitialFile);
fit.addEventListener("change", convert);
fileName.addEventListener("click", removeImage);
downloadBtn.addEventListener("click", () => {
  if (output) downloadBlob(output, source.stem + ".ico");
});
setupFileShortcuts(() => document.getElementById("file-input").click(), downloadBtn);
window.addEventListener("keydown", event => {
  if (event.key === "Delete" && !event.isComposing) removeImage();
});
