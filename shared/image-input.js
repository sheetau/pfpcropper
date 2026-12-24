import { listen, onLeave } from "./lifecycle.js";

export function formatFileSize(bytes) {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(2)} MB`
    : `${(bytes / 1024).toFixed(2)} KB`;
}

export function updateSourceInfo(img, file) {
  const name = file?.name || "";
  const dot = name.lastIndexOf(".");
  const split = dot > 0 && dot < name.length - 1 ? dot : name.length;
  const stem = name.slice(0, split);
  document.getElementById("file-stem").textContent = stem || "...";
  document.getElementById("file-extension").textContent = name.slice(split);
  document.getElementById("file-name").dataset.tooltip = name ? name + " · Remove image" : "";
  document.getElementById("size").textContent = file ? formatFileSize(file.size) : "";
  document.getElementById("dimensions").textContent = img ? `${img.naturalWidth} x ${img.naturalHeight}` : "";
  return stem;
}

export function setupImageInput(area, onImageLoaded, { onDecoding, pastedImage, prepareImage } = {}) {
  const fileInput = document.getElementById("file-input");
  const newFileBtn = document.getElementById("new-file-btn");
  let imageLoadVersion = 0, pending;
  function cancelImageLoad() {
    imageLoadVersion++;
    if (!pending) return;
    pending.onload = pending.onerror = null;
    URL.revokeObjectURL(pending.src);
    pending.src = "data:,";
    pending = null;
  }
  onLeave(cancelImageLoad);

  async function handleFile(file) {
    if (!file.type.startsWith("image/")) {
      alert("Please select an image file.");
      return;
    }

    cancelImageLoad();
    const version = imageLoadVersion;
    onDecoding?.(true);
    function failed() {
      if (version !== imageLoadVersion) return;
      onDecoding?.(false);
      alert("The image could not be opened.");
    }
    let blob = file;
    if (prepareImage) {
      try {
        blob = await prepareImage(file);
      } catch {
        failed();
        return;
      }
      if (version !== imageLoadVersion) return;
    }
    const img = new Image();
    pending = img;
    const url = URL.createObjectURL(blob);
    img.onload = () => {
      img.onload = img.onerror = null;
      pending = null;
      onImageLoaded(img, file);
      onDecoding?.(false);
    };
    img.onerror = () => {
      img.onload = img.onerror = null;
      pending = null;
      URL.revokeObjectURL(url);
      failed();
    };
    img.src = url;
  }

  newFileBtn.addEventListener("click", () => {
    fileInput.click();
  });

  let fileDragDepth = 0;
  listen(window, "dragenter", (event) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    fileDragDepth++;
    area.classList.add("is-file-over");
  });

  listen(window, "dragover", (event) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  });

  listen(window, "dragleave", () => {
    if (fileDragDepth === 0) return;
    fileDragDepth--;
    if (fileDragDepth === 0) area.classList.remove("is-file-over");
  });

  listen(window, "drop", (event) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    fileDragDepth = 0;
    area.classList.remove("is-file-over");
    const file = event.dataTransfer.files[0];
    if (file) handleFile(file);
  });

  area.addEventListener("click", () => {
    if (!area.classList.contains("has-image")) {
      fileInput.click();
    }
  });

  fileInput.addEventListener("change", () => {
    if (fileInput.files && fileInput.files[0]) {
      handleFile(fileInput.files[0]);
      fileInput.value = "";
    }
  });

  listen(window, "paste", (event) => {
    const data = event.clipboardData;
    if (!data) return;
    const file = pastedImage?.(data) ?? Array.from(data.items)
      .find(
        (item) => item.kind === "file" && item.type.startsWith("image/"),
      )
      ?.getAsFile();
    if (!file) return;
    event.preventDefault();
    handleFile(file);
  });
  return {
    cancelImageLoad,
    loadInitialFile(file) {
      // A manual upload or removal takes priority over an incoming crop.
      if (!imageLoadVersion) handleFile(file);
    },
  };
}
