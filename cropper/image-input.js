export function setupImageInput(cropperArea, onImageLoaded) {
  const fileInput = document.getElementById("file-input");
  const newFileBtn = document.getElementById("new-file-btn");
  let imageLoadVersion = 0;

  function handleFile(file) {
    if (!file.type.match("image.*")) {
      alert("please select image file.");
      return;
    }

    const reader = new FileReader();
    const version = ++imageLoadVersion;
    reader.onload = (e) => {
      if (version !== imageLoadVersion) return;
      const img = new Image();
      img.onload = () => {
        if (version !== imageLoadVersion) return;
        onImageLoaded(img, file);
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  }

  newFileBtn.addEventListener("click", () => {
    fileInput.click();
  });

  let fileDragDepth = 0;
  window.addEventListener("dragenter", (event) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    fileDragDepth++;
    cropperArea.classList.add("is-file-over");
  });

  window.addEventListener("dragover", (event) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  });

  window.addEventListener("dragleave", () => {
    if (fileDragDepth === 0) return;
    fileDragDepth--;
    if (fileDragDepth === 0) cropperArea.classList.remove("is-file-over");
  });

  window.addEventListener("drop", (event) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    fileDragDepth = 0;
    cropperArea.classList.remove("is-file-over");
    const file = event.dataTransfer.files[0];
    if (file) handleFile(file);
  });

  cropperArea.addEventListener("click", () => {
    if (!cropperArea.classList.contains("has-image")) {
      fileInput.click();
    }
  });

  fileInput.addEventListener("change", () => {
    if (fileInput.files && fileInput.files[0]) {
      handleFile(fileInput.files[0]);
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
}
