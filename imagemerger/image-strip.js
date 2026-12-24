import { watch } from "../shared/lifecycle.js";
import { cropMatrix } from "./image-crop.js";
import { pixelRect } from "./layout.js";

export function createImageStrip(workspace, mediaStrip, state) {
  const imageElements = new WeakMap();
  const positions = new WeakMap();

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

  if (imageObserver) watch(imageObserver);

  function updateImageInteractions(start = 0) {
    const reorderable = state.images.length > 0 && !document.fullscreenElement && !state.readingMode;
    mediaStrip.dataset.reorderable = String(reorderable);
    for (let i = start; i < mediaStrip.children.length; i++) {
      const frame = mediaStrip.children[i];
      const { image, sourceIndex } = state.layout.items[i];
      frame.dataset.index = String(sourceIndex);
      frame.setAttribute("role", reorderable ? "button" : "img");
      frame.setAttribute("aria-label", `${reorderable ? "Select image" : "Image"} ${sourceIndex + 1}: ${image.name}`);
      if (reorderable) frame.tabIndex = -1;
      else frame.removeAttribute("tabindex");
    }
  }

  function positionItem(index) {
    const item = state.layout.items[index];
    const frame = mediaStrip.children[index];
    const image = frame.firstElementChild;
    const box = pixelRect(item, state.layout.previewScale);
    const previous = positions.get(frame);
    const { x, y, width, height } = box;
    if (x !== previous?.x) frame.setAttribute("x", x);
    if (y !== previous?.y) frame.setAttribute("y", y);
    positions.set(frame, { ...box, crop: item.crop });
    if (width === previous?.width && height === previous.height && item.crop === previous.crop) return;
    if (width !== previous?.width) frame.setAttribute("width", width);
    if (height !== previous?.height) frame.setAttribute("height", height);
    if (item.crop) {
      if (!previous?.crop) {
        image.setAttribute("width", item.image.width);
        image.setAttribute("height", item.image.height);
      }
      image.setAttribute("transform", `matrix(${cropMatrix(item.image, item.crop, width, height).join(" ")})`);
    } else {
      image.removeAttribute("transform");
      image.setAttribute("width", width);
      image.setAttribute("height", height);
    }
  }

  function positionImages() {
    const pixelRatio = window.devicePixelRatio || 1;
    const scale = state.zoom * pixelRatio;
    if (state.layout.previewScale !== scale) {
      state.layout.previewScale = scale;
      for (let i = 0; i < state.layout.items.length; i++) positionItem(i);
    }
    const x = Math.round(state.translateX * pixelRatio);
    const y = Math.round(state.translateY * pixelRatio);
    mediaStrip.setAttribute("transform", `scale(${1 / pixelRatio}) translate(${x} ${y})`);
  }

  function clearStrip() {
    imageObserver?.disconnect();
    mediaStrip.replaceChildren();
  }

  function renderImages({ animateImages = true, start = 0, count = state.layout.items.length } = {}) {
    const fragment = document.createDocumentFragment();
    for (let i = start; i < start + count; i++) {
      const item = state.layout.items[i];
      const frame = document.createElementNS(mediaStrip.namespaceURI, "svg");
      frame.setAttribute("overflow", "hidden");
      const image = document.createElementNS(mediaStrip.namespaceURI, "image");
      image.setAttribute("preserveAspectRatio", "none");
      frame.classList.add("preview-image");
      image.classList.add("is-placeholder");
      frame.dataset.tooltip = item.image.name;
      frame.setAttribute("data-tooltip-above", "");
      if (!animateImages) image.classList.add("no-page-transition");
      imageElements.set(image, item.image);
      // The transformed image can extend well beyond its clipped viewport.
      const bounds = document.createElementNS(mediaStrip.namespaceURI, "rect");
      bounds.setAttribute("width", "100%");
      bounds.setAttribute("height", "100%");
      bounds.setAttribute("fill", "transparent");
      bounds.setAttribute("data-tooltip-anchor", "");
      frame.append(image, bounds);
      fragment.append(frame);
      if (imageObserver) imageObserver.observe(image);
      else loadDisplayImage(image);
    }
    mediaStrip.insertBefore(fragment, mediaStrip.children[start] ?? null);
    updateImageInteractions(start);
  }

  return { clearStrip, renderImages, positionImages, positionItem, updateImageInteractions };
}
