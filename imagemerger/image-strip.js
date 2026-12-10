export function createImageStrip(workspace, mediaStrip, state) {
  const imageElements = new WeakMap();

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
    mediaStrip.replaceChildren();
  }

  function renderImages(animateImages) {
    const fragment = document.createDocumentFragment();
    for (const item of state.layout.items) {
      const image = document.createElementNS(mediaStrip.namespaceURI, "image");
      image.setAttribute("preserveAspectRatio", "none");
      image.classList.add("preview-image", "is-placeholder");
      image.dataset.index = String(item.sourceIndex);
      image.dataset.tooltip = item.image.name;
      image.setAttribute("data-tooltip-at-pointer", "");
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

  return { clearStrip, renderImages, positionImages, updateImageInteractions };
}
