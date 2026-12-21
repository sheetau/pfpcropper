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

export function setupImageInput(area, onImageLoaded, onDecoding) {
  const fileInput = document.getElementById("file-input");
  const newFileBtn = document.getElementById("new-file-btn");
  let imageLoadVersion = 0;

  function handleFile(file) {
    if (!file.type.startsWith("image/")) {
      alert("Please select an image file.");
      return;
    }

    const version = ++imageLoadVersion;
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      if (version !== imageLoadVersion) {
        URL.revokeObjectURL(url);
        return;
      }
      onImageLoaded(img, file);
      onDecoding?.(false);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      if (version === imageLoadVersion) {
        onDecoding?.(false);
        alert("The image could not be opened.");
      }
    };
    onDecoding?.(true);
    img.src = url;
  }

  newFileBtn.addEventListener("click", () => {
    fileInput.click();
  });

  let fileDragDepth = 0;
  window.addEventListener("dragenter", (event) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    fileDragDepth++;
    area.classList.add("is-file-over");
  });

  window.addEventListener("dragover", (event) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  });

  window.addEventListener("dragleave", () => {
    if (fileDragDepth === 0) return;
    fileDragDepth--;
    if (fileDragDepth === 0) area.classList.remove("is-file-over");
  });

  window.addEventListener("drop", (event) => {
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

  window.addEventListener("paste", (event) => {
    const file = Array.from(event.clipboardData?.items || [])
      .find(
        (item) => item.kind === "file" && item.type.startsWith("image/"),
      )
      ?.getAsFile();
    if (!file) return;
    event.preventDefault();
    handleFile(file);
  });
  return {
    cancelImageLoad() { imageLoadVersion++; },
    loadInitialFile(file) {
      // A manual upload or removal takes priority over an incoming crop.
      if (!imageLoadVersion) handleFile(file);
    },
  };
}
