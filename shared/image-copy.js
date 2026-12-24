import { listen, onLeave } from "./lifecycle.js";
import { canvasToImageBlob } from "./image-export.js";

async function clipboardPNG(blob) {
  if (blob.type === "image/png") return blob;
  // Decode the actual JPEG export to preserve its background and compression.
  const image = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas is unavailable");
    context.drawImage(image, 0, 0);
    return await canvasToImageBlob(canvas);
  } finally {
    image.close();
  }
}

export function setupImageCopy({ canCopy, createBlob, status, copyButton }) {
  let timer;
  let copying = false;

  onLeave(() => clearTimeout(timer));

  function showResult(success) {
    clearTimeout(timer);
    status.textContent = success ? "Image copied to clipboard." : "The image could not be copied to the clipboard.";
    copyButton.classList.toggle("is-copied", success);
    copyButton.classList.toggle("copy-failed", !success);
    timer = setTimeout(() => {
      copyButton.classList.remove("is-copied", "copy-failed");
      status.textContent = "";
    }, 2000);
  }

  async function copyImage() {
    if (copying || !canCopy()) return;
    copying = true;
    try {
      if (!window.navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
        throw new Error("Image clipboard access is unavailable");
      }
      // Start the write during the user gesture, before asynchronous rendering.
      const png = Promise.resolve().then(createBlob).then(clipboardPNG);
      png.catch(() => {});
      await window.navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
      showResult(true);
    } catch (error) {
      console.error("Could not copy image:", error);
      showResult(false);
    } finally {
      copying = false;
    }
  }

  copyButton.addEventListener("click", copyImage);
  listen(document, "keydown", (event) => {
    if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "c") return;
    const target = event.target;
    if (target instanceof Element && (target.closest('textarea, select, input:not([type="range"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]), [role="textbox"]') || target.isContentEditable)) return;
    if (window.getSelection()?.toString() || !canCopy()) return;
    event.preventDefault();
    if (!event.repeat) copyImage();
  });
}
