import { pageSignal } from "./lifecycle.js";

export function canvasToImageBlob(canvas, mimeType = "image/png") {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Could not create the output image"));
    }, mimeType);
  });
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// iPadOS can identify itself as a Mac when requesting desktop sites.
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

export function setupImageSave(button) {
  const signal = pageSignal();
  const useShare = isIOS && typeof navigator.share === "function" && typeof navigator.canShare === "function";
  if (useShare) {
    const label = button.querySelector(".download-label") ?? button;
    label.textContent = "Save";
    button.setAttribute("aria-label", "Save image");
  }

  let sharing = false;
  return async function saveImage(blob, filename) {
    if (signal.aborted || sharing) return;
    if (!useShare) {
      downloadBlob(blob, filename);
      return "downloaded";
    }

    const file = new File([blob], filename, { type: blob.type });
    const data = { files: [file] };
    if (!navigator.canShare(data)) return;
    sharing = true;
    try {
      await navigator.share(data);
      return "shared";
    } catch (error) {
      if (error.name !== "AbortError" && error.name !== "NotAllowedError") throw error;
    } finally {
      sharing = false;
    }
  };
}
