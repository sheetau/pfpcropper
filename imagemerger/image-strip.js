const TOOLTIP_OFFSET = 12;
const TOOLTIP_DELAY = 600;

export function createImageStrip(workspace, mediaStrip, state) {
  const imageTooltip = document.getElementById("image-tooltip");
  const imageElements = new WeakMap();
  let tooltipTarget = null;
  let tooltipTimer = null;

  function loadDisplayImage(element) {
    const image = imageElements.get(element);
    if (!image || element.getAttribute("href") === image.url) return;
    element.classList.add("is-placeholder");
    element.addEventListener("load", () => element.classList.remove("is-placeholder"), { once: true });
    element.setAttribute("href", image.url);
  }

  function unloadDisplayImage(element) {
    if (!element.hasAttribute("href")) return;
    element.classList.add("is-placeholder");
    element.removeAttribute("href");
  }

  const imageObserver =
    "IntersectionObserver" in window
      ? new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              if (entry.isIntersecting) loadDisplayImage(entry.target);
              else unloadDisplayImage(entry.target);
            }
          },
          { root: workspace, rootMargin: "50%" },
        )
      : null;

  function updateImageInteractions() {
    const fullscreen = Boolean(document.fullscreenElement);
    const reorderable = state.images.length > 0 && !fullscreen && !state.readingMode;
    mediaStrip.dataset.reorderable = String(reorderable);
    for (const image of mediaStrip.children) {
      image.tabIndex = -1;
      image.toggleAttribute("aria-disabled", fullscreen && !state.readingMode);
    }
  }

  function hideImageTooltip() {
    clearTimeout(tooltipTimer);
    tooltipTimer = null;
    tooltipTarget = null;
    imageTooltip.classList.remove("is-visible");
    imageTooltip.setAttribute("aria-hidden", "true");
  }

  function positionImageTooltip(clientX, clientY) {
    imageTooltip.style.left = "0";
    imageTooltip.style.top = "0";
    const rect = imageTooltip.getBoundingClientRect();
    const left = Math.max(
      TOOLTIP_OFFSET,
      Math.min(window.innerWidth - rect.width - TOOLTIP_OFFSET, clientX + TOOLTIP_OFFSET),
    );
    const top = Math.max(
      TOOLTIP_OFFSET,
      Math.min(window.innerHeight - rect.height - TOOLTIP_OFFSET, clientY + TOOLTIP_OFFSET),
    );
    imageTooltip.style.left = `${left}px`;
    imageTooltip.style.top = `${top}px`;
  }

  function updateImageTooltip(event) {
    const image = event.target instanceof Element ? event.target.closest("#media-strip .preview-image") : null;
    hideImageTooltip();
    if (!image || document.body.classList.contains("is-cursor-hidden") || state.reorder?.active || state.pan) {
      return;
    }
    tooltipTarget = image;
    const clientX = event.clientX;
    const clientY = event.clientY;
    tooltipTimer = setTimeout(() => {
      tooltipTimer = null;
      if (
        tooltipTarget !== image ||
        !image.isConnected ||
        document.body.classList.contains("is-cursor-hidden") ||
        state.reorder?.active ||
        state.pan
      ) {
        hideImageTooltip();
        return;
      }
      imageTooltip.textContent = imageElements.get(image)?.name || "";
      imageTooltip.classList.add("is-visible");
      imageTooltip.setAttribute("aria-hidden", "false");
      positionImageTooltip(clientX, clientY);
    }, TOOLTIP_DELAY);
  }

  function positionImages() {
    const pixelRatio = window.devicePixelRatio || 1;
    const scale = state.zoom * pixelRatio;
    if (state.layout.previewScale !== scale) {
      // Round shared edges in device pixels before deriving each image's size.
      state.layout.items.forEach((item, index) => {
        const image = mediaStrip.children[index];
        const left = Math.round(item.x * scale);
        const top = Math.round(item.y * scale);
        image.setAttribute("x", left);
        image.setAttribute("y", top);
        image.setAttribute("width", Math.round((item.x + item.width) * scale) - left);
        image.setAttribute("height", Math.round((item.y + item.height) * scale) - top);
      });
      state.layout.previewScale = scale;
    }
    const x = Math.round(state.translateX * pixelRatio);
    const y = Math.round(state.translateY * pixelRatio);
    mediaStrip.setAttribute("transform", `scale(${1 / pixelRatio}) translate(${x} ${y})`);
  }

  function clearStrip() {
    imageObserver?.disconnect();
    hideImageTooltip();
    mediaStrip.replaceChildren();
  }

  function renderImages(animateImages) {
    const fragment = document.createDocumentFragment();
    for (const item of state.layout.items) {
      const image = document.createElementNS(mediaStrip.namespaceURI, "image");
      image.setAttribute("preserveAspectRatio", "none");
      image.classList.add("preview-image", "is-placeholder");
      image.dataset.index = String(item.sourceIndex);
      if (!animateImages) image.classList.add("no-page-transition");
      imageElements.set(image, item.image);
      if (state.readingMode) {
        image.setAttribute("role", "img");
        image.setAttribute("aria-label", `Image ${item.sourceIndex + 1}: ${item.image.name}`);
      } else {
        image.setAttribute("role", "button");
        image.setAttribute("aria-label", `Replace image ${item.sourceIndex + 1}: ${item.image.name}`);
      }
      fragment.append(image);
    }
    mediaStrip.append(fragment);
    for (const image of mediaStrip.children) {
      if (imageObserver) imageObserver.observe(image);
      else loadDisplayImage(image);
    }

    updateImageInteractions();
  }

  return { clearStrip, renderImages, positionImages, updateImageInteractions, hideImageTooltip, updateImageTooltip };
}
