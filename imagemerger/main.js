import { listen, onLeave } from "../shared/lifecycle.js";
import { setupControlHints } from "../shared/control-hints.js";
import { setupGlass } from "./glass.js";
import { createEditHistory } from "../shared/edit-history.js";
import { isTyping, setupFileShortcuts } from "../shared/keyboard-shortcuts.js";
import { zoomStep } from "../shared/range-steps.js";
import { setupUploadPulse } from "../shared/upload-pulse.js";
import { setupImageSave } from "../shared/image-export.js";
import { createImageStrip } from "./image-strip.js";
import { setupImageEditor } from "./image-editor.js";
import { fullCrop } from "./image-crop.js";
import { setupPlacementControls } from "./placement-controls.js";
import { createViewport, isZoomClose, MIN_END_MARGIN } from "./viewport.js";
import { setupReadingControls } from "./reading-controls.js";
import { setupImageCopy } from "../shared/image-copy.js";
import { decodeFiles, getImageFiles } from "./image-files.js";
import { createMergedExport } from "./export.js";
import { receiveImage, sendImage } from "../shared/image-transfer.js";
import {
  buildLayout,
  getLayoutOrientation,
  getReadingPageIndices,
  getReadingPageStarts,
  getReadingPages,
  normalizeReadingPage,
  getDirectionAxis,
} from "./layout.js";

export function mount(signal) {
  const dismissHintsWithin = setupControlHints();
  const workspace = document.getElementById("workspace");
  const initialDrop = document.getElementById("initial-drop");
  setupUploadPulse(initialDrop.querySelector(".upload-pulse"));
  const mediaStrip = document.getElementById("media-strip");
  const fileInput = document.getElementById("file-input");
  const tools = document.getElementById("tools");
  const fullscreenBtn = document.getElementById("fullscreen-btn");
  const zoomBtn = document.getElementById("zoom-btn");
  const fitBtn = document.getElementById("fit-btn");
  const orientationBtn = document.getElementById("orientation-btn");
  const orderMenuControl = document.getElementById("order-menu-control");
  const orderMenuBtn = document.getElementById("order-menu-btn");
  const orderMenu = document.getElementById("order-menu");
  const downloadBtn = document.getElementById("download-btn");
  const copyBtn = document.getElementById("copy-btn");
  const sendBtn = document.getElementById("send-to-editor-btn");
  const downloadLabel = downloadBtn.querySelector(".download-label");
  const newFileBtn = document.getElementById("new-file-btn");
  const status = document.getElementById("status");
  const navigator = document.getElementById("navigator");
  const navigatorSlider = navigator.querySelector("[data-lg-slider]");
  const navigatorBeforeValue = document.getElementById("navigator-before-value");
  const navigatorAfterValue = document.getElementById("navigator-after-value");
  let glass;

  const EDGE_SCROLL_ZONE = 72;
  const EDGE_SCROLL_MAX_SPEED = 14;
  const HEADER_REVEAL_ZONE = 96;
  const NAVIGATOR_REVEAL_ZONE = 96;
  const NAVIGATOR_MAX_WIDTH = 640;
  const NAVIGATOR_MAX_STEP_WIDTH = 48;
  const MOBILE_UI_TIMEOUT = 4000;
  const ZOOM_KEY_FACTOR = 1.1;
  const ZOOM_DRAG_SENSITIVITY = 0.01;
  const ZOOM_SNAP_RATIO = 0.035;
  const PAN_MOMENTUM_FRICTION = 0.9;
  const PAN_MOMENTUM_MIN_SPEED = 0.02;
  const SWIPE_PROJECTION_TIME = 120;
  const finePointerQuery = window.matchMedia("(hover: hover) and (pointer: fine)");
  const fileNameCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  const ORDER_ACTIONS = Object.freeze({
    name: sortImagesByName,
    modified: sortImagesByLastModified,
    reverse: reverseImageOrder,
  });

  const state = {
    images: [],
    crops: new WeakMap(),
    referenceImage: null,
    orientation: "horizontal",
    zoom: 1,
    defaultZoom: true,
    translateX: 0,
    translateY: 0,
    fitted: false,
    dragDirection: null,
    layout: null,
    pan: null,
    suppressPanMenu: false,
    beforeFullscreen: null,
    fullscreenAutoFit: false,
    pendingDirection: "initial",
    pendingInsertIndex: null,
    replaceIndex: null,
    reorder: null,
    autoScroll: null,
    insertHover: null,
    suppressImageClick: false,
    fullscreenCursorTimer: null,
    readingMode: false,
    readingPageCount: 2,
    readingFirstPageCount: 2,
    readingDirection: "left",
    readingPage: 0,
    readingFocusIndex: 0,
    beforeReading: null,
    readingControl: null,
    pointerX: null,
    pointerY: null,
    navigatorControl: null,
    mobileUiTimer: null,
    mobileUiGesture: null,
    zoomControl: null,
    touchPoints: new Map(),
    pinch: null,
    panMomentum: null,
  };

  const { clearStrip, renderImages, positionImages, positionItem, updateImageInteractions } = createImageStrip(workspace, mediaStrip, state);
  const viewport = createViewport(state);
  const {
    centerContent,
    clampTranslation,
    clampZoom,
    getDefaultZoom,
    getDisplayedItemRect,
    getFitZoom,
    getReadingFitZoom,
    getScrollMetrics,
    getScrollProgress,
    getZoomPercentage,
    setScrollProgress,
    updatePreservedZoomModes,
  } = viewport;
  const {
    getDropTarget,
    getInsertionIndex,
    getStripTarget,
    clearDropTarget,
    hideInsertButton,
    showDropTarget,
    updateAddControls,
    updateInsertButton,
    updateTouchInsertButtons,
    usesTouchInsertion,
  } = setupPlacementControls({ state, initialDrop, viewport, openFilePicker });

  const editor = setupImageEditor({
    state, workspace, mediaStrip, updateAutoScroll, stopAutoScroll, captureState,
    getResizeDistance: viewport.getResizeDistance,
    dismiss: dismissHintsWithin,
    stopMotion: stopPanMomentum,
    remove: removeImage,
    duplicate: duplicateImage,
    replace: index => openFilePicker("replace", index),
    selectionChanged(selected) {
      orientationBtn.dataset.keys = selected ? "Shift+R" : "R";
      fitBtn.dataset.keys = selected ? "Shift+V" : "V";
      zoomBtn.dataset.keys = selected ? "Control+= / Control+− / Control+0" : "Z / X / 0";
      updateNavigator();
    },
    edit(image, crop, key, merge, anchor) {
      const index = state.images.indexOf(image);
      const item = state.layout.items[index];
      const before = item.crop ?? fullCrop(image);
      const after = crop ?? image;
      if (!crop && !item.crop) return;
      if (crop && Object.keys(crop).every(k => Math.abs(crop[k] - before[k]) < 1e-8)) return;
      if (crop) state.crops.set(image, crop);
      else state.crops.delete(image);
      if (Math.abs(before.width / before.height - after.width / after.height) > 1e-9) {
        const horizontal = state.orientation === "horizontal";
        const axis = horizontal ? "width" : "height";
        const translate = horizontal ? "translateX" : "translateY";
        const fixed = anchor?.position ?? state[translate] + state.layout[axis] * state.zoom / 2;
        state.layout = buildLayout(state);
        const fraction = anchor ? Number(anchor.end) : 0.5;
        state[translate] = fixed - state.layout[axis] * state.zoom * fraction;
        clampTranslation({ centerCrossAxis: false });
        updatePreservedZoomModes(state.fitted, state.defaultZoom);
        applyTransform();
        updateControls();
      } else {
        item.crop = crop;
        positionItem(index);
      }
      history.record(`image-${index}-${key}`, merge);
    },
  });

  function announce(message) {
    status.textContent = message;
  }

  function resetToDefaultView() {
    if (!state.layout) return;
    stopPanMomentum();
    state.zoom = getDefaultZoom();
    state.fitted = false;
    state.defaultZoom = true;
    centerContent();
    applyTransform();
    updateControls();
  }

  function getNavigatorData() {
    if (!state.layout || document.fullscreenElement) return null;
    if (state.readingMode) {
      const starts = getReadingPageStarts(state);
      if (starts.length < 2) return null;
      const position = starts.indexOf(state.readingPage);
      const maximum = starts.length - 1;
      return {
        maximum,
        position,
        progress:
          state.readingDirection === "left" ? 1 - position / maximum : position / maximum,
        widthBasis: 32 + (starts.length - 1) * NAVIGATOR_MAX_STEP_WIDTH,
        valueText: `Page ${position + 1} of ${starts.length}`,
      };
    }
    const metrics = getScrollMetrics();
    if (!metrics || metrics.distance <= 0) return null;
    const progress = getScrollProgress();
    return {
      maximum: 100,
      position: Math.round(progress * 100),
      progress,
      widthBasis: 48 + Math.sqrt(metrics.distance) * 10,
      valueText: `${Math.round(progress * 100)}%`,
    };
  }

  function scheduleMobileUiHide() {
    clearTimeout(state.mobileUiTimer);
    document.body.classList.add("is-mobile-ui-revealed");
    state.mobileUiTimer = setTimeout(() => {
      state.mobileUiTimer = null;
      document.body.classList.remove("is-mobile-ui-revealed");
    }, MOBILE_UI_TIMEOUT);
  }

  function hideMobileUi() {
    clearTimeout(state.mobileUiTimer);
    state.mobileUiTimer = null;
    document.body.classList.remove("is-mobile-ui-revealed");
  }

  function updateUiVisibility() {
    const fitZoom = state.layout ? getFitZoom() : 1;
    const desktopAutoHide =
      Boolean(state.layout) &&
      !document.fullscreenElement &&
      !state.readingControl &&
      finePointerQuery.matches &&
      (state.zoom >= fitZoom || isZoomClose(state.zoom, fitZoom));
    const pointerInRevealZone =
      state.pointerY !== null &&
      (state.pointerY <= HEADER_REVEAL_ZONE || state.pointerY >= window.innerHeight - NAVIGATOR_REVEAL_ZONE);
    document.body.classList.toggle("is-ui-auto-hidden", desktopAutoHide);
    document.body.classList.toggle("is-ui-revealed", desktopAutoHide && pointerInRevealZone);

    const mobileAutoHide =
      usesTouchInsertion() &&
      Boolean(state.layout) &&
      !document.fullscreenElement &&
      !state.readingControl &&
      (state.readingMode || state.fitted);
    const wasMobileAutoHidden = document.body.classList.contains("is-mobile-ui-auto-hidden");
    document.body.classList.toggle("is-mobile-ui-auto-hidden", mobileAutoHide);
    if (mobileAutoHide && !wasMobileAutoHidden) scheduleMobileUiHide();
    if (!mobileAutoHide) {
      clearTimeout(state.mobileUiTimer);
      state.mobileUiTimer = null;
      document.body.classList.remove("is-mobile-ui-revealed");
    }
  }

  function updateNavigator() {
    const data = getNavigatorData();
    navigator.hidden = !data;
    if (!data) {
      updateUiVisibility();
      return;
    }

    const sideMargin = usesTouchInsertion() ? 40 : 64;
    const availableWidth = Math.max(1, Math.min(NAVIGATOR_MAX_WIDTH, window.innerWidth - sideMargin));
    const width = Math.min(availableWidth, Math.max(72, data.widthBasis));
    navigator.style.setProperty("--navigator-width", `${width}px`);
    navigatorSlider.style.setProperty("--lg-slider-fraction", String(data.progress));
    if (state.readingMode) {
      const before = state.readingDirection === "left" ? data.maximum - data.position : data.position;
      navigator.style.setProperty("--navigator-digits", `${String(data.maximum).length}ch`);
      navigatorBeforeValue.textContent = String(before);
      navigatorAfterValue.textContent = String(data.maximum - before);
    }
    navigator.setAttribute("aria-valuemax", String(data.maximum));
    navigator.setAttribute("aria-valuenow", String(data.position));
    navigator.setAttribute("aria-valuetext", data.valueText);
    navigator.setAttribute("aria-label", state.readingMode ? "Reading page" : "Scroll position");
    const keys = state.orientation === "horizontal"
      ? (editor.selected ? "← →" : "A D ← →")
      : (editor.selected ? "↑ ↓" : "W S ↑ ↓");
    if (navigator.dataset.keys !== keys) navigator.dataset.keys = keys;

    updateUiVisibility();
  }

  function setNavigatorProgress(value) {
    const progress = Math.max(0, Math.min(1, value));
    if (state.readingMode) {
      const pages = getReadingPages(state);
      const position = Math.round(
        (state.readingDirection === "left" ? 1 - progress : progress) * (pages.length - 1),
      );
      const page = pages[position];
      if (page.start === state.readingPage) return;
      state.readingPage = page.start;
      state.readingFocusIndex = page.focusIndex;
      renderLayout({ animateImages: false });
      resetReadingView();
      return;
    }
    setScrollProgress(progress, { centerCrossAxis: false });
    applyTransform();
  }

  function applyTransform() {
    dismissHintsWithin(mediaStrip);
    if (!state.layout) return;
    positionImages();
    workspace.dataset.orientation = getLayoutOrientation(state);
    editor.position();
    workspace.dataset.zoom = state.zoom.toFixed(4);
    workspace.dataset.translateX = state.translateX.toFixed(2);
    workspace.dataset.translateY = state.translateY.toFixed(2);
    updateAddControls();
    if (usesTouchInsertion()) updateTouchInsertButtons();
    else if (state.insertHover) updateInsertButton(state.insertHover.clientX, state.insertHover.clientY);
    if (state.autoScroll?.mode === "external") {
      showDropTarget(getDropTarget(state.autoScroll.clientX, state.autoScroll.clientY));
    }
    if (state.reorder?.active) updateReorderTarget(state.reorder.clientX, state.reorder.clientY);
    updateNavigator();
    if (state.pan || state.reorder?.touchScrolling || state.navigatorControl) history.record("pan", true);
    else if (state.zoomControl || state.pinch) history.record("zoom", true);
    else if (state.readingControl) history.record("spread", true);
  }

  function getEdgeScrollDelta({ clientX, clientY, edge }) {
    const metrics = getScrollMetrics();
    if (!metrics) return 0;
    const coordinate = metrics.axis === "x" ? clientX : clientY;
    const viewportSize = metrics.axis === "x" ? window.innerWidth : window.innerHeight;
    let delta = 0;
    if (coordinate < EDGE_SCROLL_ZONE) {
      delta = EDGE_SCROLL_MAX_SPEED * (1 - Math.max(0, coordinate) / EDGE_SCROLL_ZONE);
    } else if (coordinate > viewportSize - EDGE_SCROLL_ZONE) {
      delta = -EDGE_SCROLL_MAX_SPEED * (1 - Math.max(0, viewportSize - coordinate) / EDGE_SCROLL_ZONE);
    }
    // Extending the crop creates additional scroll range, even at the end of the strip.
    if (edge) return delta * edge < 0 ? delta : 0;
    const current = metrics.axis === "x" ? state.translateX : state.translateY;
    if ((delta > 0 && current >= metrics.start) || (delta < 0 && current <= metrics.end)) return 0;
    return delta;
  }

  function stopAutoScroll(mode) {
    if (!state.autoScroll || (mode && state.autoScroll.mode !== mode)) return;
    if (state.autoScroll.frame) cancelAnimationFrame(state.autoScroll.frame);
    state.autoScroll = null;
  }

  function runAutoScroll() {
    const autoScroll = state.autoScroll;
    if (!autoScroll) return;
    autoScroll.frame = null;
    const delta = getEdgeScrollDelta(autoScroll);
    if (!delta) return;
    if (autoScroll.mode === "resize") {
      if (!editor.extendResize(Math.abs(delta))) return stopAutoScroll("resize");
    } else {
      if (getLayoutOrientation(state) === "horizontal") state.translateX += delta;
      else state.translateY += delta;
      clampTranslation();
      applyTransform();
    }
    if (state.autoScroll === autoScroll) autoScroll.frame = requestAnimationFrame(runAutoScroll);
  }

  function updateAutoScroll(mode, clientX, clientY, edge = 0) {
    if (state.autoScroll?.mode !== mode) stopAutoScroll();
    if (!state.autoScroll) state.autoScroll = { mode, edge, frame: null };
    state.autoScroll.clientX = clientX;
    state.autoScroll.clientY = clientY;
    if (!state.autoScroll.frame && getEdgeScrollDelta(state.autoScroll)) {
      state.autoScroll.frame = requestAnimationFrame(runAutoScroll);
    }
  }

  function updateControls() {
    const hasImages = state.images.length > 0;
    tools.hidden = !hasImages;
    initialDrop.hidden = hasImages;
    initialDrop.inert = hasImages;
    workspace.classList.toggle("has-images", state.readingMode ? hasImages : state.images.length > 1);
    mediaStrip.classList.toggle("is-visible", hasImages);
    const zoomPercentage = getZoomPercentage();
    zoomBtn.textContent = state.fitted ? "Fit" : String(zoomPercentage);
    zoomBtn.setAttribute("aria-label", state.fitted ? "Zoom fit to screen" : `Zoom ${zoomPercentage}%`);
    zoomBtn.dataset.tooltip = (state.fitted ? "Fit to screen" : `Zoom ${zoomPercentage}%`) + " · Shift for 5%";
    fitBtn.dataset.fitted = String(state.fitted);
    fitBtn.setAttribute("aria-label", state.fitted ? "Reset zoom" : "Fit to screen");
    fitBtn.dataset.tooltip = state.fitted ? "Reset zoom" : "Fit to screen";
    const readingMinimum = state.readingMode && isZoomClose(state.zoom, getReadingFitZoom());
    fitBtn.disabled = readingMinimum;
    orientationBtn.dataset.orientation = state.orientation;
    const nextDirection = state.orientation === "horizontal" ? "vertically" : "horizontally";
    orientationBtn.setAttribute("aria-label", `Arrange ${nextDirection}`);
    orientationBtn.dataset.tooltip = `Arrange ${nextDirection}`;
    workspace.dataset.imageCount = String(state.images.length);
    fullscreenBtn.disabled = usesTouchInsertion();
    if (usesTouchInsertion()) updateTouchInsertButtons();
    else if (state.images.length < 2 || state.readingMode) hideInsertButton();
    updateReadingControls();
    updateAddControls();
    updateNavigator();
  }

  function setCursorHidden(hidden) {
    if (document.body.classList.contains("is-cursor-hidden") === hidden) return;
    document.body.classList.toggle("is-cursor-hidden", hidden);
    if (hidden) dismissHintsWithin(mediaStrip);
  }

  function rebuildStrip(animateImages) {
    stopPanMomentum();
    state.layout = buildLayout(state);
    clearStrip();
    if (state.layout) renderImages({ animateImages });
  }

  function renderLayout({ animateImages = true } = {}) {
    rebuildStrip(animateImages);
    if (state.layout) applyTransform();
    updateControls();
  }

  function resetReadingView() {
    if (!state.readingMode || !state.layout) return;
    state.zoom = getReadingFitZoom();
    state.fitted = true;
    state.defaultZoom = false;
    centerContent({ fullViewport: true });
    applyTransform();
    updateControls();
  }

  function setReadingMode(enabled, direction = "left") {
    if (!state.images.length) return;
    if (enabled === state.readingMode) {
      if (enabled && state.readingDirection !== direction) {
        state.readingDirection = direction;
        refreshReadingLayout({ preserveZoom: true });
        announce(`Reading ${direction}.`);
        history.record("reading-mode");
      }
      return;
    }
    stopAutoScroll();
    cancelPan();
    state.reorder = null;
    clearReorderVisuals();
    hideInsertButton();
    if (enabled) {
      state.beforeReading = {
        zoom: state.zoom,
        fitted: state.fitted,
        defaultZoom: state.defaultZoom,
        progress: getScrollProgress(),
      };
      state.readingMode = true;
      state.readingDirection = direction;
      const firstPage = getReadingPages(state)[0];
      state.readingPage = firstPage.start;
      state.readingFocusIndex = firstPage.focusIndex;
      renderLayout();
      resetReadingView();
      announce(`Reading mode enabled. Reading ${direction}.`);
      history.record("reading-mode");
      return;
    }

    const previousView = state.beforeReading;
    state.readingMode = false;
    clearTimeout(state.fullscreenCursorTimer);
    state.fullscreenCursorTimer = null;
    setCursorHidden(false);
    state.beforeReading = null;
    renderLayout();
    if (previousView) {
      state.zoom = previousView.zoom;
      state.fitted = previousView.fitted;
      state.defaultZoom = previousView.defaultZoom;
      setScrollProgress(previousView.progress);
    } else {
      state.zoom = getDefaultZoom();
      state.fitted = false;
      state.defaultZoom = true;
      centerContent();
    }
    applyTransform();
    updateControls();
    announce("Reading mode disabled.");
    history.record("reading-mode");
  }

  function moveReadingPage(delta) {
    if (!state.readingMode) return;
    const pages = getReadingPages(state);
    const position = pages.findIndex(({ start }) => start === state.readingPage);
    const nextPosition = Math.max(0, Math.min(pages.length - 1, position + delta));
    if (position < 0 || nextPosition === position) return;
    state.readingPage = pages[nextPosition].start;
    state.readingFocusIndex = pages[nextPosition].focusIndex;
    renderLayout({ animateImages: false });
    resetReadingView();
    const imageNumbers = getReadingPageIndices(state).map((index) => index + 1);
    history.record("navigate", true);
    announce(`Page ${imageNumbers.join("–")} of ${state.images.length}.`);
  }

  function refreshReadingLayout({ preserveZoom = false } = {}) {
    if (!state.readingMode) return;
    const wasFitted = isZoomClose(state.zoom, getReadingFitZoom());
    normalizeReadingPage(state);
    renderLayout();
    if (!preserveZoom || wasFitted) {
      resetReadingView();
      return;
    }
    const minimumZoom = getReadingFitZoom();
    state.zoom = Math.max(state.zoom, minimumZoom);
    state.fitted = isZoomClose(state.zoom, minimumZoom);
    state.defaultZoom = false;
    centerContent({ fullViewport: true });
    applyTransform();
    updateControls();
  }

  function clearImages() {
    editor.clear();
    cancelPan();
    clearStrip();
    state.images = [];
    state.referenceImage = null;
    state.layout = null;
    state.orientation = "horizontal";
    state.zoom = 1;
    state.fitted = false;
    state.defaultZoom = true;
    state.fullscreenAutoFit = false;
    state.pendingDirection = "initial";
    state.pendingInsertIndex = null;
    state.replaceIndex = null;
    state.reorder = null;
    state.readingMode = false;
    state.readingPageCount = 2;
    state.readingFirstPageCount = 2;
    state.readingDirection = "left";
    state.readingPage = 0;
    state.readingFocusIndex = 0;
    state.beforeReading = null;
    state.readingControl = null;
    clearTimeout(state.mobileUiTimer);
    state.mobileUiTimer = null;
    state.mobileUiGesture = null;
    state.touchPoints.clear();
    state.pinch = null;
    stopPanMomentum();
    stopAutoScroll();
    state.suppressImageClick = false;
    mediaStrip.classList.remove("is-reordering");
    mediaStrip.removeAttribute("transform");
    document.body.classList.remove(
      "is-reading",
      "is-ui-auto-hidden",
      "is-ui-revealed",
      "is-mobile-ui-auto-hidden",
      "is-mobile-ui-revealed",
      "is-cursor-hidden",
    );
    hideInsertButton();
    clearDropTarget();
    updateControls();
  }

  async function addFiles(fileList, direction = "initial", insertIndex = null) {
    const files = getImageFiles(fileList);
    if (!files.length) {
      announce("Choose one or more image files.");
      return;
    }

    const decoded = await decodeForEdit(files);
    if (!decoded) return;
    if (!decoded.length) {
      announce("The selected images could not be opened.");
      return;
    }

    const hadImages = state.images.length > 0;
    const appendingAtEnd = !Number.isInteger(insertIndex) && (direction === "right" || direction === "bottom");
    const anchorImage = state.images[0] || null;
    const anchorItem = state.layout?.items.find((item) => item.image === anchorImage);
    const previousView = hadImages
      ? {
          zoom: state.zoom,
          fitted: state.fitted,
          defaultZoom: state.defaultZoom,
          fullscreenAutoFit: state.fullscreenAutoFit,
          progress: getScrollProgress(),
          keepEndVisible: appendingAtEnd && getScrollProgress() >= 0.999,
          anchorImage,
          anchorLeft: anchorItem ? state.translateX + anchorItem.x * state.zoom : null,
          anchorTop: anchorItem ? state.translateY + anchorItem.y * state.zoom : null,
        }
      : null;

    if (!hadImages) {
      state.images.push(...decoded);
      state.referenceImage = decoded[0];
      state.orientation = getDirectionAxis(direction) || "horizontal";
    } else {
      if (state.images.length === 1 && !Number.isInteger(insertIndex)) {
        state.orientation = getDirectionAxis(direction) || state.orientation;
      }
      if (Number.isInteger(insertIndex)) {
        const safeIndex = Math.max(1, Math.min(state.images.length - 1, insertIndex));
        state.images.splice(safeIndex, 0, ...decoded);
      } else if (direction === "left" || direction === "top") state.images.unshift(...decoded);
      else state.images.push(...decoded);
    }

    renderLayout();
    if (!previousView) {
      resetToDefaultView();
    } else {
      state.zoom = previousView.zoom;
      state.fullscreenAutoFit = previousView.fullscreenAutoFit;
      const nextAnchorItem = state.layout.items.find((item) => item.image === previousView.anchorImage);
      if (previousView.keepEndVisible) {
        setScrollProgress(1);
      } else if (nextAnchorItem && previousView.anchorLeft !== null && previousView.anchorTop !== null) {
        state.translateX = previousView.anchorLeft - nextAnchorItem.x * state.zoom;
        state.translateY = previousView.anchorTop - nextAnchorItem.y * state.zoom;
      } else {
        setScrollProgress(previousView.progress);
      }
      clampTranslation({ centerCrossAxis: false });
      updatePreservedZoomModes(previousView.fitted, previousView.defaultZoom);
      applyTransform();
      updateControls();
    }
    recordFiles();
    announce(`${decoded.length} image${decoded.length === 1 ? "" : "s"} added.`);
  }

  function renderAnchoredChange(previous, nextIndex) {
    // A new reference image changes the strip's units. Preserve its on-screen cross size.
    const cross = state.orientation === "horizontal" ? "height" : "width";
    const size = state.layout[cross] * state.zoom;
    const anchor = previous && getDisplayedItemRect(previous);
    rebuildStrip(false);
    state.zoom = clampZoom(size / state.layout[cross]);
    const next = state.layout.items[nextIndex];
    if (state.images.length === 1 || !anchor || !next) {
      centerContent();
    } else {
      state.translateX = anchor.left - next.x * state.zoom;
      state.translateY = anchor.top - next.y * state.zoom;
      clampTranslation();
    }
    updatePreservedZoomModes(state.fitted, state.defaultZoom);
    applyTransform();
    updateControls();
  }

  async function replaceImages(index, fileList) {
    const files = getImageFiles(fileList);
    if (!files.length || !state.images[index]) {
      announce("Choose one or more image files.");
      return;
    }

    const original = state.images[index];
    const replacements = await decodeForEdit(files);
    if (!replacements) return;
    index = state.images.indexOf(original);
    if (index < 0) {
      for (const image of replacements) URL.revokeObjectURL(image.url);
      return;
    }
    if (!replacements.length) {
      announce("The selected images could not be opened.");
      return;
    }

    const [removed] = state.images.splice(index, 1, ...replacements);
    const selected = editor.selected === removed;
    if (state.referenceImage === removed) state.referenceImage = replacements[0];
    renderAnchoredChange(state.layout.items[index], index);
    if (selected) editor.select(replacements[0]);
    recordFiles();
    announce(
      `${replacements.length} image${replacements.length === 1 ? "" : "s"} placed from position ${index + 1}.`,
    );
  }

  function duplicateImage(index) {
    const original = state.images[index];
    if (!original || state.readingMode || document.fullscreenElement) return;

    // Share the file, but let history release each preview URL independently.
    const copy = { ...original, url: URL.createObjectURL(original.file) };
    const crop = state.crops.get(original);
    if (crop) state.crops.set(copy, { ...crop });
    const next = index + 1;
    state.images.splice(next, 0, copy);
    state.layout = buildLayout(state);
    renderImages({ start: next, count: 1 });

    // Reveal the copy without scrolling farther than one image.
    const { left, right, top, bottom } = getDisplayedItemRect(state.layout.items[next]);
    if (state.orientation === "horizontal") {
      state.translateX -= Math.min(right - left, Math.max(0, right + MIN_END_MARGIN - innerWidth));
    } else {
      state.translateY -= Math.min(bottom - top, Math.max(0, bottom + MIN_END_MARGIN - innerHeight));
    }
    clampTranslation({ centerCrossAxis: false });
    updatePreservedZoomModes(state.fitted, state.defaultZoom);
    applyTransform();
    updateControls();
    editor.select(copy);
    recordFiles();
    announce(`Image duplicated at position ${next + 1}.`);
  }

  function removeImage(index) {
    if (document.fullscreenElement || state.readingMode || !state.images[index]) return;
    const anchor = state.layout.items[index + 1] ?? state.layout.items[index - 1];
    const [removed] = state.images.splice(index, 1);
    if (state.referenceImage === removed) state.referenceImage = state.images[0] || null;

    if (!state.images.length) {
      clearImages();
      recordFiles();
      announce("Image removed.");
      return;
    }

    renderAnchoredChange(anchor, Math.min(index, state.images.length - 1));
    recordFiles();
    announce(`Image ${index + 1} removed.`);
  }

  function getReorderInsertionIndex(fromIndex, targetIndex, placeAfter) {
    let insertionIndex = targetIndex + (placeAfter ? 1 : 0);
    if (fromIndex < insertionIndex) insertionIndex -= 1;
    return insertionIndex;
  }

  function reorderImage(fromIndex, targetIndex, placeAfter) {
    if (
      document.fullscreenElement ||
      state.images.length < 2 ||
      !state.images[fromIndex] ||
      !state.images[targetIndex]
    ) {
      return;
    }

    const insertionIndex = getReorderInsertionIndex(fromIndex, targetIndex, placeAfter);
    const translateX = state.translateX;
    const translateY = state.translateY;
    const [moved] = state.images.splice(fromIndex, 1);
    state.images.splice(insertionIndex, 0, moved);

    if (insertionIndex === fromIndex) return;
    renderLayout();
    state.translateX = translateX;
    state.translateY = translateY;
    clampTranslation();
    applyTransform();
    updateControls();
    recordFiles();
    announce(`Image moved to position ${insertionIndex + 1}.`);
  }

  function reorderImages(reorder, message) {
    if (!state.layout || state.images.length < 2 || document.fullscreenElement) return;
    if (state.readingMode) {
      const focusedImage = state.images[state.readingFocusIndex];
      reorder();
      state.readingFocusIndex = state.images.indexOf(focusedImage);
      normalizeReadingPage(state);
      renderLayout();
      resetReadingView();
      recordFiles();
      announce(`${message}.`);
      return;
    }
    const horizontal = state.orientation === "horizontal";
    const viewportCenter = horizontal ? window.innerWidth / 2 : window.innerHeight / 2;
    const anchorItem = state.layout.items.reduce((nearest, item) => {
      const rect = getDisplayedItemRect(item);
      const center = horizontal ? (rect.left + rect.right) / 2 : (rect.top + rect.bottom) / 2;
      if (!nearest || Math.abs(center - viewportCenter) < nearest.distance) {
        return { item, distance: Math.abs(center - viewportCenter) };
      }
      return nearest;
    }, null).item;
    const anchorLeft = state.translateX + anchorItem.x * state.zoom;
    const anchorTop = state.translateY + anchorItem.y * state.zoom;
    const anchorImage = anchorItem.image;

    reorder();
    renderLayout();
    const reorderedAnchorItem = state.layout.items.find((item) => item.image === anchorImage);
    state.translateX = anchorLeft - reorderedAnchorItem.x * state.zoom;
    state.translateY = anchorTop - reorderedAnchorItem.y * state.zoom;
    clampTranslation({ centerCrossAxis: false });
    applyTransform();
    updateControls();
    recordFiles();
    announce(`${message}.`);
  }

  function sortImagesByName() {
    reorderImages(
      () => state.images.sort((left, right) => fileNameCollator.compare(left.name, right.name)),
      "Images sorted by name",
    );
  }

  function sortImagesByLastModified() {
    reorderImages(
      () => state.images.sort((left, right) => right.file.lastModified - left.file.lastModified),
      "Images sorted by last modified date, newest first",
    );
  }

  function reverseImageOrder() {
    reorderImages(() => state.images.reverse(), "Image order reversed");
  }

  function closeOrderMenu() {
    orderMenu.inert = true;
    orderMenuControl.classList.remove("is-open");
    orderMenuBtn.setAttribute("aria-expanded", "false");
  }

  function toggleOrderMenu() {
    const isOpen = orderMenuControl.classList.toggle("is-open");
    orderMenu.inert = !isOpen;
    orderMenuBtn.setAttribute("aria-expanded", String(isOpen));
  }

  async function replaceAllImages(fileList) {
    const files = getImageFiles(fileList);
    if (!files.length) return;

    const decoded = await decodeForEdit(files);
    if (!decoded) return;
    if (!decoded.length) {
      announce("The selected images could not be opened.");
      return;
    }

    const previousView = state.readingMode ? state.beforeReading : null;
    const progress = previousView?.progress ?? getScrollProgress();
    const orientation = state.orientation;
    const zoom = previousView?.zoom ?? state.zoom;
    const fitted = previousView?.fitted ?? state.fitted;
    const defaultZoom = previousView?.defaultZoom ?? state.defaultZoom;

    state.images = decoded;
    state.referenceImage = decoded[0];
    state.readingMode = false;
    state.readingPageCount = 2;
    state.readingFirstPageCount = 2;
    state.readingDirection = "left";
    state.readingPage = 0;
    state.readingFocusIndex = 0;
    state.beforeReading = null;
    state.orientation = orientation;
    state.zoom = zoom;
    state.fitted = fitted;
    state.defaultZoom = defaultZoom;
    renderLayout();
    updatePreservedZoomModes(fitted, defaultZoom);
    setScrollProgress(progress);
    applyTransform();
    updateControls();
    recordFiles();
    announce(`${decoded.length} image${decoded.length === 1 ? "" : "s"} opened.`);
  }

  function fitToScreen() {
    if (!state.layout) return;
    stopPanMomentum();
    if (state.readingMode) {
      resetReadingView();
      return;
    }
    const progress = getScrollProgress();
    if (state.fitted) {
      state.zoom = getDefaultZoom();
      state.fitted = false;
      state.defaultZoom = true;
    } else {
      state.zoom = getFitZoom();
      state.fitted = true;
      state.defaultZoom = false;
    }
    setScrollProgress(progress);
    applyTransform();
    updateControls();
  }

  function fitFullscreenCrossAxis(progress = getScrollProgress()) {
    if (!state.layout) return;
    state.zoom = getFitZoom();
    state.defaultZoom = false;
    state.fullscreenAutoFit = true;
    if (state.readingMode) centerContent({ fullViewport: true });
    else setScrollProgress(progress);
    applyTransform();
  }

  function setZoomAt(nextZoom, focus = null) {
    if (!state.layout) return;
    stopPanMomentum();
    const progress = getScrollProgress();
    const fitZoom = getFitZoom();
    const currentZoom = state.zoom;
    const contentX = focus?.contentX ?? (focus ? (focus.clientX - state.translateX) / currentZoom : 0);
    const contentY = focus?.contentY ?? (focus ? (focus.clientY - state.translateY) / currentZoom : 0);
    let zoom = clampZoom(nextZoom, fitZoom);
    const atFit = isZoomClose(currentZoom, fitZoom);
    const reachesFit = isZoomClose(zoom, fitZoom);
    const crossesFit = (currentZoom < fitZoom && zoom > fitZoom) || (currentZoom > fitZoom && zoom < fitZoom);
    if (!atFit && (reachesFit || crossesFit)) zoom = fitZoom;
    state.zoom = zoom;
    state.fitted = isZoomClose(zoom, fitZoom);
    state.defaultZoom = false;
    state.fullscreenAutoFit = false;
    if (focus) {
      state.translateX = focus.clientX - contentX * zoom;
      state.translateY = focus.clientY - contentY * zoom;
      clampTranslation({ centerCrossAxis: !state.readingMode });
    } else if (state.readingMode) centerContent({ fullViewport: true });
    else setScrollProgress(progress);
    applyTransform();
    updateControls();
  }

  function hasDraggedFiles(event) {
    return Array.from(event.dataTransfer?.types || []).includes("Files");
  }

  setupImageCopy({
    status: document.getElementById("image-copy-status"),
    copyButton: copyBtn,
    canCopy: () => Boolean(state.layout) && !downloadBtn.disabled,
    createBlob: async () => (await createMergedExport(state)).blob,
  });

  const saveImage = setupImageSave(downloadBtn);
  async function downloadMergedImage() {
    if (!state.layout || downloadBtn.disabled) return;
    const label = downloadLabel.textContent;
    const accessibleLabel = downloadBtn.getAttribute("aria-label");
    downloadBtn.disabled = true;
    sendBtn.disabled = true;
    copyBtn.disabled = true;
    downloadLabel.textContent = "Preparing...";
    downloadBtn.setAttribute("aria-label", "Preparing image");
    try {
      const { blob, canvas, outputScale } = await createMergedExport(state);
      const result = await saveImage(blob, `merged-${state.images.length}-images-${canvas.width}x${canvas.height}.png`);
      if (!result) return;
      const action = result === "shared" ? "Shared" : "Downloaded";
      announce(
        outputScale < 1
          ? `${action} at ${canvas.width} × ${canvas.height}. The result was scaled to browser limits.`
          : `${action} ${canvas.width} × ${canvas.height} PNG.`,
      );
    } catch (error) {
      console.error(error);
      announce("The merged image could not be saved.");
    } finally {
      downloadBtn.disabled = false;
      sendBtn.disabled = false;
      copyBtn.disabled = false;
      downloadLabel.textContent = label;
      downloadBtn.setAttribute("aria-label", accessibleLabel);
    }
  }

  function openFilePicker(direction, replaceIndex = null, insertIndex = null) {
    if (state.readingMode && direction !== "new") return;
    state.pendingDirection = direction;
    state.pendingInsertIndex = insertIndex;
    state.replaceIndex = replaceIndex;
    fileInput.value = "";
    fileInput.click();
  }

  newFileBtn.addEventListener("click", () => {
    openFilePicker("new");
  });
  setupFileShortcuts(() => openFilePicker(state.images.length ? "new" : "initial"), downloadBtn);
  fileInput.addEventListener("change", async () => {
    if (fileInput.files?.length) {
      if (state.pendingDirection === "new") await replaceAllImages(fileInput.files);
      else if (state.replaceIndex === null)
        await addFiles(fileInput.files, state.pendingDirection, state.pendingInsertIndex);
      else await replaceImages(state.replaceIndex, fileInput.files);
    }
    state.pendingDirection = "initial";
    state.pendingInsertIndex = null;
    state.replaceIndex = null;
    fileInput.value = "";
  });

  listen(window, "paste", async (event) => {
    const files = Array.from(event.clipboardData?.items || [])
      .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
      .map((item) => item.getAsFile())
      .filter(Boolean);
    if (!files.length) return;
    event.preventDefault();
    if (state.readingMode) {
      announce("Exit reading mode before adding images.");
      return;
    }
    const horizontal = state.orientation === "horizontal";
    let direction = !state.images.length ? "initial" : horizontal ? "right" : "bottom";
    let insertIndex = null;
    const coordinate = horizontal ? state.pointerX : state.pointerY;
    if (state.images.length && Number.isFinite(coordinate)) {
      const pointerInsertIndex = getInsertionIndex(state.pointerX, state.pointerY);
      if (pointerInsertIndex <= 0) direction = horizontal ? "left" : "top";
      else if (pointerInsertIndex >= state.images.length) direction = horizontal ? "right" : "bottom";
      else {
        direction = "insert";
        insertIndex = pointerInsertIndex;
      }
    }
    await addFiles(files, direction, insertIndex);
  });

  zoomBtn.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !state.layout) return;
    event.preventDefault();
    state.zoomControl = {
      pointerId: event.pointerId,
      snapshot: captureState(),
      startX: event.clientX,
      startZoom: state.zoom,
    };
    zoomBtn.setPointerCapture(event.pointerId);
    document.body.classList.add("is-adjusting-zoom");
  });
  zoomBtn.addEventListener("pointermove", (event) => {
    const control = state.zoomControl;
    if (!control || control.pointerId !== event.pointerId) return;
    event.preventDefault();
    let nextZoom = control.startZoom * Math.exp((event.clientX - control.startX) * ZOOM_DRAG_SENSITIVITY);
    const fitZoom = getFitZoom();
    if (Math.abs(Math.log(nextZoom / fitZoom)) <= ZOOM_SNAP_RATIO) nextZoom = fitZoom;
    setZoomAt(nextZoom);
  });
  const endZoomAdjustment = (event) => {
    if (!state.zoomControl || state.zoomControl.pointerId !== event.pointerId) return;
    state.zoomControl = null;
    if (zoomBtn.hasPointerCapture(event.pointerId)) zoomBtn.releasePointerCapture(event.pointerId);
    document.body.classList.remove("is-adjusting-zoom");
  };
  zoomBtn.addEventListener("pointerup", endZoomAdjustment);
  zoomBtn.addEventListener("pointercancel", endZoomAdjustment);
  zoomBtn.addEventListener("lostpointercapture", endZoomAdjustment);
  zoomBtn.addEventListener("dblclick", (event) => {
    event.preventDefault();
    resetToDefaultView();
  });

  fitBtn.addEventListener("click", fitToScreen);
  orderMenuBtn.addEventListener("click", toggleOrderMenu);
  orderMenu.addEventListener("click", (event) => {
    const option = event.target.closest("[data-order-action]");
    if (!option) return;
    closeOrderMenu();
    ORDER_ACTIONS[option.dataset.orderAction]?.();
  });
  listen(document, "click", (event) => {
    if (!orderMenuControl.contains(event.target)) closeOrderMenu();
  });
  listen(document, "keydown", event => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    const menu = document.querySelector(".popup-menu:not([inert])");
    if (!menu) return;
    event.preventDefault();
    const current = menu.contains(document.activeElement) ? document.activeElement : null;
    const options = [...menu.querySelectorAll("button")];
    const index = options.indexOf(current);
    const next = event.key === "ArrowDown"
      ? options[index + 1] ?? options[0]
      : options[index - 1] ?? options.at(-1);
    next.focus({ preventScroll: true });
  });
  function handleEscapeKey(event) {
    if (event.key !== "Escape" && event.key !== "Esc" && event.code !== "Escape") return;
    if (event.repeat) return;
    if (cancelDrag()) {
      history.discardPending();
    } else if (!orderMenu.inert) {
      closeOrderMenu();
      orderMenuBtn.focus({ preventScroll: true });
    } else if (event.type !== "keydown" || !editor.escape()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  listen(window, "keydown", handleEscapeKey, true);
  listen(window, "keyup", handleEscapeKey, true);

  function handleZoomShortcut(event) {
    if (event.defaultPrevented || isTyping(event) || !event.ctrlKey || event.altKey || event.metaKey) return;
    let action = null;
    if (event.code === "Equal" || event.code === "NumpadAdd") action = "in";
    else if (event.code === "Minus" || event.code === "NumpadSubtract") action = "out";
    else if (event.key === "0" || event.code === "Numpad0") action = "reset";
    if (!action) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!state.layout) return;
    if (action === "reset") resetToDefaultView();
    else setZoomAt(state.zoom * (action === "in" ? ZOOM_KEY_FACTOR : 1 / ZOOM_KEY_FACTOR));
    history.record("zoom", true);
  }
  listen(window, "keydown", handleZoomShortcut, true);

  const { updateReadingControls, adjustReadingCount, endReadingAdjustment } = setupReadingControls({
    state,
    captureState,
    setReadingMode,
    refreshReadingLayout,
    updateUiVisibility,
    announce,
  });

  orientationBtn.addEventListener("click", () => {
    if (state.readingMode) {
      state.orientation = state.orientation === "horizontal" ? "vertical" : "horizontal";
      refreshReadingLayout();
      announce(`Page movement set to ${state.orientation}.`);
      return;
    }
    const wasFitted = state.fitted;
    const wasDefaultZoom = state.defaultZoom;
    const zoomRatio = state.zoom / getDefaultZoom();
    const progress = getScrollProgress();
    state.orientation = state.orientation === "horizontal" ? "vertical" : "horizontal";
    renderLayout();
    if (document.fullscreenElement) {
      state.zoom = getFitZoom();
      state.defaultZoom = false;
      state.fullscreenAutoFit = true;
      setScrollProgress(progress);
    } else {
      if (wasFitted) {
        state.zoom = getFitZoom();
        state.fitted = true;
        state.defaultZoom = false;
      } else if (wasDefaultZoom) {
        state.zoom = getDefaultZoom();
        state.fitted = false;
        state.defaultZoom = true;
      } else {
        state.zoom = clampZoom(getDefaultZoom() * zoomRatio);
        state.fitted = false;
        state.defaultZoom = false;
      }
      setScrollProgress(progress);
    }
    applyTransform();
    updateControls();
  });

  fullscreenBtn.addEventListener("click", async () => {
    if (!state.layout || usesTouchInsertion()) return;
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    state.beforeFullscreen = {
      zoom: state.zoom,
      fitted: state.fitted,
      defaultZoom: state.defaultZoom,
      scrollProgress: getScrollProgress(),
    };
    try {
      await document.documentElement.requestFullscreen();
    } catch (error) {
      state.beforeFullscreen = null;
      console.error(error);
      announce("Fullscreen mode is not available.");
    }
  });

  listen(document, "fullscreenchange", () => {
    const fullscreen = Boolean(document.fullscreenElement);
    if (fullscreen) editor.clear();
    fullscreenBtn.setAttribute("aria-label", fullscreen ? "Exit fullscreen" : "Open fullscreen");
    document.body.classList.toggle("is-fullscreen", fullscreen);
    updateImageInteractions();
    if (!fullscreen) {
      clearTimeout(state.fullscreenCursorTimer);
      state.fullscreenCursorTimer = null;
      setCursorHidden(false);
    }
    if (fullscreen) {
      const progress = state.beforeFullscreen?.scrollProgress ?? getScrollProgress();
      requestAnimationFrame(() => fitFullscreenCrossAxis(progress));
    } else if (state.beforeFullscreen) {
      const previousView = state.beforeFullscreen;
      state.zoom = previousView.zoom;
      state.fitted = previousView.fitted;
      state.defaultZoom = previousView.defaultZoom;
      state.beforeFullscreen = null;
      state.fullscreenAutoFit = false;
      if (state.readingMode) centerContent({ fullViewport: true });
      else setScrollProgress(previousView.scrollProgress);
      applyTransform();
      updateControls();
    }
  });

  downloadBtn.addEventListener("click", downloadMergedImage);
  sendBtn.addEventListener("click", () => {
    if (!state.layout || downloadBtn.disabled) return;
    const link = document.getElementById("image-editor-link");
    sendImage(link, "merger", `merged-${state.images.length}-images.png`,
      async () => (await createMergedExport(state)).blob);
  });

  listen(window,
    "wheel",
    (event) => {
      if (state.pan?.freePan) {
        event.preventDefault();
        return;
      }
      if (!state.layout || !event.composedPath().includes(workspace)) return;
      if (editor.wheel(event)) {
        event.stopImmediatePropagation();
        return;
      }
      if (event.ctrlKey) {
        event.preventDefault();
        const factor = Math.exp(-event.deltaY * 0.0015);
        setZoomAt(state.zoom * factor);
        return;
      }
      if (state.readingMode) {
        event.preventDefault();
        state.translateX -= event.deltaX;
        state.translateY -= event.deltaY;
        clampTranslation();
        applyTransform();
        return;
      }
      if (!getScrollMetrics().distance) return;
      event.preventDefault();
      if (state.orientation === "horizontal") {
        const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
        state.translateX -= delta;
      } else {
        state.translateY -= event.deltaY;
      }
      clampTranslation({ centerCrossAxis: false });
      applyTransform();
    },
    { passive: false },
  );

  workspace.addEventListener("pointermove", (event) => {
    if (editor.selected || state.reorder?.active || state.autoScroll?.mode === "external") return;
    updateInsertButton(event.clientX, event.clientY);
  });

  function getPinchGeometry(pointerIds) {
    const [first, second] = pointerIds.map((pointerId) => state.touchPoints.get(pointerId));
    if (!first || !second) return null;
    return {
      clientX: (first.x + second.x) / 2,
      clientY: (first.y + second.y) / 2,
      distance: Math.max(1, Math.hypot(second.x - first.x, second.y - first.y)),
    };
  }

  function cancelPan() {
    if (!state.pan) return;
    const pointerId = state.pan.pointerId;
    state.pan = null;
    workspace.classList.remove("is-panning");
    if (workspace.hasPointerCapture(pointerId)) workspace.releasePointerCapture(pointerId);
  }

  function stopPanMomentum() {
    if (!state.panMomentum) return;
    cancelAnimationFrame(state.panMomentum.frame);
    state.panMomentum = null;
  }

  function startPanMomentum(velocityX, velocityY) {
    stopPanMomentum();
    if (Math.hypot(velocityX, velocityY) < PAN_MOMENTUM_MIN_SPEED) return;
    const momentum = {
      velocityX,
      velocityY,
      lastTime: performance.now(),
      frame: null,
    };
    state.panMomentum = momentum;
    const step = (time) => {
      if (state.panMomentum !== momentum) return;
      const elapsed = Math.min(32, Math.max(1, time - momentum.lastTime));
      momentum.lastTime = time;
      const previousX = state.translateX;
      const previousY = state.translateY;
      state.translateX += momentum.velocityX * elapsed;
      state.translateY += momentum.velocityY * elapsed;
      clampTranslation({ centerCrossAxis: !state.readingMode });
      applyTransform();
      history.amend("pan");
      const decay = Math.pow(PAN_MOMENTUM_FRICTION, elapsed / (1000 / 60));
      momentum.velocityX *= decay;
      momentum.velocityY *= decay;
      const stopped = isZoomClose(previousX, state.translateX) && isZoomClose(previousY, state.translateY);
      if (stopped || Math.hypot(momentum.velocityX, momentum.velocityY) < PAN_MOMENTUM_MIN_SPEED) {
        state.panMomentum = null;
        return;
      }
      momentum.frame = requestAnimationFrame(step);
    };
    momentum.frame = requestAnimationFrame(step);
  }

  listen(window,
    "pointerdown",
    (event) => {
      if (event.pointerType !== "touch" || !workspace.contains(event.target)) return;
      stopPanMomentum();
      state.touchPoints.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (state.touchPoints.size !== 2 || !state.layout) return;
      cancelImageReorder();
      cancelPan();
      const pointerIds = Array.from(state.touchPoints.keys());
      const geometry = getPinchGeometry(pointerIds);
      if (!geometry) return;
      state.pinch = {
        snapshot: editor.dragSnapshot ?? captureState(),
        editImage: editor.startPinch(geometry),
        pointerIds,
        startDistance: geometry.distance,
        startZoom: state.zoom,
        contentX: (geometry.clientX - state.translateX) / state.zoom,
        contentY: (geometry.clientY - state.translateY) / state.zoom,
      };
    },
    true,
  );

  listen(window,
    "pointermove",
    (event) => {
      if (!state.touchPoints.has(event.pointerId)) return;
      state.touchPoints.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const pinch = state.pinch;
      if (!pinch || !pinch.pointerIds.includes(event.pointerId)) return;
      const geometry = getPinchGeometry(pinch.pointerIds);
      if (!geometry) return;
      event.preventDefault();
      if (pinch.editImage) return pinch.editImage(geometry);
      setZoomAt(state.pinch.startZoom * (geometry.distance / pinch.startDistance), {
        clientX: geometry.clientX,
        clientY: geometry.clientY,
        contentX: pinch.contentX,
        contentY: pinch.contentY,
      });
    },
    { capture: true, passive: false },
  );

  const endTouchPointer = (event) => {
    if (!state.touchPoints.delete(event.pointerId)) return;
    if (state.pinch?.pointerIds.includes(event.pointerId)) state.pinch = null;
  };
  listen(window, "pointerup", endTouchPointer, true);
  listen(window, "pointercancel", endTouchPointer, true);

  workspace.addEventListener("pointerdown", (event) => {
    if (!state.layout || state.pinch || state.pan) return;
    if (event.target.closest(".add-btn, #insert-btn, .touch-insert-btn, #image-editor")) return;
    const freePan = event.pointerType === "mouse" && event.button === 2;
    if (freePan) {
      event.preventDefault();
      stopPanMomentum();
      clearTimeout(state.fullscreenCursorTimer);
      setCursorHidden(false);
    } else {
      if (event.button !== 0 || (!state.readingMode && !getScrollMetrics().distance)) return;
      if (event.target.closest("#media-strip") && !document.fullscreenElement && !state.readingMode) return;
    }
    const readingMinimum = state.readingMode ? getReadingFitZoom() : 0;
    state.pan = {
      pointerId: event.pointerId,
      snapshot: captureState(),
      freePan,
      x: event.clientX,
      y: event.clientY,
      translateX: state.translateX,
      translateY: state.translateY,
      reading: state.readingMode,
      pointerType: event.pointerType,
      canPan: state.readingMode && state.zoom > readingMinimum && !isZoomClose(state.zoom, readingMinimum),
      moved: false,
      lastX: event.clientX,
      lastY: event.clientY,
      lastTime: event.timeStamp,
      velocityX: 0,
      velocityY: 0,
    };
    workspace.setPointerCapture(event.pointerId);
    if (freePan || !state.readingMode) workspace.classList.add("is-panning");
  });

  workspace.addEventListener("pointermove", (event) => {
    if (!state.pan || state.pan.pointerId !== event.pointerId) return;
    if (state.pan.freePan) {
      if (!(event.buttons & 2)) {
        cancelPan();
        return;
      }
      if (event.clientX !== state.pan.x || event.clientY !== state.pan.y) state.suppressPanMenu = true;
      state.translateX = state.pan.translateX + event.clientX - state.pan.x;
      state.translateY = state.pan.translateY + event.clientY - state.pan.y;
      if (state.readingMode) clampTranslation();
      applyTransform();
      return;
    }
    const distance = Math.hypot(event.clientX - state.pan.x, event.clientY - state.pan.y);
    if (distance >= 6) state.pan.moved = true;
    const elapsed = Math.max(1, event.timeStamp - state.pan.lastTime);
    state.pan.velocityX = (event.clientX - state.pan.lastX) / elapsed;
    state.pan.velocityY = (event.clientY - state.pan.lastY) / elapsed;
    state.pan.lastX = event.clientX;
    state.pan.lastY = event.clientY;
    state.pan.lastTime = event.timeStamp;
    if (state.pan.reading && !state.pan.canPan) {
      event.preventDefault();
      return;
    }
    if (state.pan.reading) {
      if (state.pan.moved) workspace.classList.add("is-panning");
      state.translateX = state.pan.translateX + event.clientX - state.pan.x;
      state.translateY = state.pan.translateY + event.clientY - state.pan.y;
    } else if (state.orientation === "horizontal") {
      state.translateX = state.pan.translateX + event.clientX - state.pan.x;
    } else {
      state.translateY = state.pan.translateY + event.clientY - state.pan.y;
    }
    clampTranslation({ centerCrossAxis: false });
    applyTransform();
  });

  function endPan(event) {
    if (!state.pan || state.pan.pointerId !== event.pointerId) return;
    const pan = state.pan;
    cancelPan();
    if (event.type !== "pointerup" || pan.freePan) return;

    const releaseIsFresh = event.timeStamp - pan.lastTime < 80;
    const velocityX = releaseIsFresh ? pan.velocityX : 0;
    const velocityY = releaseIsFresh ? pan.velocityY : 0;
    if (!pan.reading) {
      if (pan.pointerType === "touch" && pan.moved) startPanMomentum(velocityX, velocityY);
      return;
    }

    const deltaX = event.clientX - pan.x;
    const deltaY = event.clientY - pan.y;
    if (!pan.canPan && pan.moved) {
      const mainDelta =
        state.orientation === "horizontal"
          ? deltaX + velocityX * SWIPE_PROJECTION_TIME
          : deltaY + velocityY * SWIPE_PROJECTION_TIME;
      const crossDelta =
        state.orientation === "horizontal"
          ? deltaY + velocityY * SWIPE_PROJECTION_TIME
          : deltaX + velocityX * SWIPE_PROJECTION_TIME;
      if (Math.abs(mainDelta) >= 48 && Math.abs(mainDelta) > Math.abs(crossDelta) * 1.2) {
        const forward =
          state.orientation === "horizontal"
            ? state.readingDirection === "left"
              ? mainDelta > 0
              : mainDelta < 0
            : mainDelta < 0;
        moveReadingPage(forward ? 1 : -1);
      }
      return;
    }
    if (pan.moved) {
      if (pan.pointerType === "touch") startPanMomentum(velocityX, velocityY);
      return;
    }
    if (pan.pointerType === "touch") return;
    if (state.orientation === "horizontal") {
      const forward =
        state.readingDirection === "left"
          ? event.clientX < window.innerWidth / 2
          : event.clientX > window.innerWidth / 2;
      moveReadingPage(forward ? 1 : -1);
    } else {
      moveReadingPage(event.clientY < window.innerHeight / 2 ? -1 : 1);
    }
  }

  workspace.addEventListener("pointerup", endPan);
  workspace.addEventListener("pointercancel", endPan);
  workspace.addEventListener("lostpointercapture", (event) => {
    if (event.target === workspace) endPan(event);
  });
  listen(window, "blur", cancelPan);
  // Some platforms open the menu on press, others after pointer capture ends.
  listen(window, "contextmenu", (event) => {
    if (event.button === 2 && (state.pan?.freePan || state.suppressPanMenu)) event.preventDefault();
    state.suppressPanMenu = false;
  });

  function clearReorderVisuals() {
    mediaStrip.classList.remove("is-reordering");
    for (const image of mediaStrip.children) {
      image.classList.remove("is-drag-source");
    }
    clearDropTarget();
  }

  function restoreReorderStart(reorder) {
    state.translateX = reorder.translateX;
    state.translateY = reorder.translateY;
    clampTranslation();
    applyTransform();
  }

  function cancelImageReorder() {
    const reorder = state.reorder;
    if (!reorder) return false;
    state.reorder = null;
    stopAutoScroll("reorder");
    if (mediaStrip.hasPointerCapture(reorder.pointerId)) mediaStrip.releasePointerCapture(reorder.pointerId);
    clearReorderVisuals();
    restoreReorderStart(reorder);
    hideInsertButton();
    state.suppressImageClick = true;
    const releaseClickSuppression = (event) => {
      if (event.pointerId !== reorder.pointerId) return;
      window.removeEventListener("pointerup", releaseClickSuppression, true);
      window.removeEventListener("pointercancel", releaseClickSuppression, true);
      setTimeout(() => {
        state.suppressImageClick = false;
      });
    };
    listen(window, "pointerup", releaseClickSuppression, true);
    listen(window, "pointercancel", releaseClickSuppression, true);
    return true;
  }

  function updateReorderTarget(clientX, clientY) {
    const images = mediaStrip.children;
    if (!state.reorder || !images.length) return;
    const index = getInsertionIndex(clientX, clientY);
    const placeAfter = index === images.length;
    const target = images[placeAfter ? index - 1 : index];

    state.reorder.targetIndex = Number(target.dataset.index);
    state.reorder.placeAfter = placeAfter;
    if (
      getReorderInsertionIndex(state.reorder.fromIndex, state.reorder.targetIndex, placeAfter) ===
      state.reorder.fromIndex
    ) {
      clearDropTarget();
    } else {
      showDropTarget(getStripTarget(index));
    }
  }

  mediaStrip.addEventListener("click", (event) => {
    const image = event.target.closest(".preview-image[data-index]");
    if (!image || state.suppressImageClick || document.fullscreenElement || state.readingMode) return;
    hideInsertButton();
    editor.select(state.images[Number(image.dataset.index)]);
  });

  mediaStrip.addEventListener("pointerdown", (event) => {
    const image = event.target.closest(".preview-image[data-index]");
    if (
      state.pinch ||
      !image ||
      event.button !== 0 ||
      !state.images.length ||
      document.fullscreenElement ||
      state.readingMode
    ) {
      return;
    }
    const touch = event.pointerType === "touch";
    if (!touch) event.preventDefault();
    const reorder = {
      pointerId: event.pointerId,
      fromIndex: Number(image.dataset.index),
      startX: event.clientX,
      startY: event.clientY,
      targetIndex: Number(image.dataset.index),
      placeAfter: false,
      active: false,
      source: image,
      touch,
      touchScrolling: false,
      translateX: state.translateX,
      translateY: state.translateY,
      lastX: event.clientX,
      lastY: event.clientY,
      lastTime: event.timeStamp,
      velocityX: 0,
      velocityY: 0,
    };
    state.reorder = reorder;
    if (touch) mediaStrip.setPointerCapture(event.pointerId);
  });

  mediaStrip.addEventListener("pointermove", (event) => {
    if (!state.reorder || state.reorder.pointerId !== event.pointerId) return;
    const distance = Math.hypot(event.clientX - state.reorder.startX, event.clientY - state.reorder.startY);
    if (state.reorder.touch && !state.reorder.active) {
      if (!state.reorder.touchScrolling && distance < 6) return;
      if (!state.reorder.touchScrolling) {
        const mainDelta =
          state.orientation === "horizontal"
            ? event.clientX - state.reorder.startX
            : event.clientY - state.reorder.startY;
        const crossDelta =
          state.orientation === "horizontal"
            ? state.reorder.startY - event.clientY
            : state.reorder.startX - event.clientX;
        if (Math.abs(crossDelta) >= Math.abs(mainDelta)) {
          state.reorder.active = true;
          hideInsertButton();
          state.reorder.source.classList.add("is-drag-source");
          mediaStrip.classList.add("is-reordering");
        } else {
          state.reorder.touchScrolling = true;
        }
      }
      if (state.reorder.touchScrolling) {
        event.preventDefault();
        const elapsed = Math.max(1, event.timeStamp - state.reorder.lastTime);
        state.reorder.velocityX = (event.clientX - state.reorder.lastX) / elapsed;
        state.reorder.velocityY = (event.clientY - state.reorder.lastY) / elapsed;
        state.reorder.lastX = event.clientX;
        state.reorder.lastY = event.clientY;
        state.reorder.lastTime = event.timeStamp;
        if (state.orientation === "horizontal") {
          state.translateX = state.reorder.translateX + event.clientX - state.reorder.startX;
        } else {
          state.translateY = state.reorder.translateY + event.clientY - state.reorder.startY;
        }
        clampTranslation();
        applyTransform();
        return;
      }
    }
    if (!state.reorder.active) {
      if (distance < 6) return;
      state.reorder.active = true;
      hideInsertButton();
      state.reorder.source.classList.add("is-drag-source");
      mediaStrip.classList.add("is-reordering");
      mediaStrip.setPointerCapture(event.pointerId);
    }
    event.preventDefault();
    state.reorder.clientX = event.clientX;
    state.reorder.clientY = event.clientY;
    updateAutoScroll("reorder", event.clientX, event.clientY);
    updateReorderTarget(event.clientX, event.clientY);
  });

  function endImageReorder(event, commit) {
    if (!state.reorder || state.reorder.pointerId !== event.pointerId) return;
    const reorder = state.reorder;
    state.reorder = null;
    stopAutoScroll("reorder");
    if (mediaStrip.hasPointerCapture(event.pointerId)) mediaStrip.releasePointerCapture(event.pointerId);
    clearReorderVisuals();
    if (!commit) {
      restoreReorderStart(reorder);
      return;
    }
    if (reorder.touchScrolling) {
      event.preventDefault();
      state.suppressImageClick = true;
      setTimeout(() => {
        state.suppressImageClick = false;
      });
      if (event.timeStamp - reorder.lastTime < 80) {
        startPanMomentum(
          state.orientation === "horizontal" ? reorder.velocityX : 0,
          state.orientation === "vertical" ? reorder.velocityY : 0,
        );
      }
      return;
    }
    if (!reorder.active) {
      if (reorder.touch) editor.select(state.images[reorder.fromIndex]);
      return;
    }
    event.preventDefault();
    state.suppressImageClick = true;
    setTimeout(() => {
      state.suppressImageClick = false;
    });
    reorderImage(reorder.fromIndex, reorder.targetIndex, reorder.placeAfter);
  }

  mediaStrip.addEventListener("pointerup", (event) => endImageReorder(event, true));
  listen(window, "pointercancel", (event) => endImageReorder(event, false), true);
  mediaStrip.addEventListener("lostpointercapture", (event) => {
    if (state.reorder?.pointerId === event.pointerId) cancelImageReorder();
  });

  listen(document, "dragstart", (event) => event.preventDefault());

  listen(window, "dragover", (event) => {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    if (state.readingMode) {
      event.dataTransfer.dropEffect = "none";
      return;
    }
    event.dataTransfer.dropEffect = "copy";
    updateAutoScroll("external", event.clientX, event.clientY);
    showDropTarget(getDropTarget(event.clientX, event.clientY));
  });

  listen(window, "drop", async (event) => {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    endExternalDrag();
    if (state.readingMode) {
      announce("Exit reading mode before adding images.");
      return;
    }
    const { direction, insertIndex } = getDropTarget(event.clientX, event.clientY);
    await addFiles(event.dataTransfer.files, direction, insertIndex);
  });

  listen(window, "dragleave", (event) => {
    if (!event.relatedTarget) endExternalDrag();
  });

  function endExternalDrag() {
    if (state.autoScroll?.mode !== "external") return;
    stopAutoScroll("external");
    clearDropTarget();
  }

  listen(window, "dragend", endExternalDrag);

  const shortcutButtons = {
    f: fullscreenBtn,
    r: orientationBtn,
    v: fitBtn,
  };
  listen(window, "keydown", (event) => {
    if (!state.layout || event.defaultPrevented || event.altKey || isTyping(event)) return;
    const key = event.key.toLowerCase();
    if (editor.shortcut(event, key)) {
      event.preventDefault();
      return;
    }
    if (event.ctrlKey || event.metaKey) return;
    if (editor.selected && event.shiftKey && (key === "r" || key === "v")) {
      event.preventDefault();
      if (!event.repeat) shortcutButtons[key].click();
      return;
    }
    if (key === "m" && !event.shiftKey && !document.fullscreenElement) {
      event.preventDefault();
      if (!event.repeat) {
        orderMenuBtn.click();
        if (!orderMenu.inert) orderMenu.querySelector("button").focus();
      }
      return;
    }
    if (key === "b") {
      event.preventDefault();
      if (event.repeat || state.readingControl) return;
      const direction = event.shiftKey ? "right" : "left";
      setReadingMode(!state.readingMode || state.readingDirection !== direction, direction);
      return;
    }
    if (state.readingMode && (key === "o" || key === "p")) {
      event.preventDefault();
      if (!state.readingControl && adjustReadingCount(key === "o" ? "horizontal" : "vertical", event.shiftKey ? -1 : 1)) {
        history.record(key === "o" ? "first-spread" : "pages-per-spread", true);
      }
      return;
    }
    if (key === "z" || key === "x") {
      event.preventDefault();
      const step = getDefaultZoom() * zoomStep(event.shiftKey) / 100;
      setZoomAt(state.zoom + (key === "z" ? step : -step));
      history.record("zoom", true);
      return;
    }
    if (!event.shiftKey && (key === "0" || Object.hasOwn(shortcutButtons, key))) {
      event.preventDefault();
      if (event.repeat) return;
      if (key === "0") {
        resetToDefaultView();
        history.record("reset-view");
      } else shortcutButtons[key].click();
      return;
    }
    if (state.readingMode) {
      let pageDelta = 0;
      if (state.orientation === "horizontal") {
        const left = event.key === "ArrowLeft" || key === "a";
        const right = event.key === "ArrowRight" || key === "d";
        if (left) pageDelta = state.readingDirection === "left" ? 1 : -1;
        else if (right) pageDelta = state.readingDirection === "right" ? 1 : -1;
      } else {
        if (event.key === "ArrowDown" || key === "s") pageDelta = 1;
        else if (event.key === "ArrowUp" || key === "w") pageDelta = -1;
      }
      if (!pageDelta) return;
      event.preventDefault();
      moveReadingPage(pageDelta);
      return;
    }
    if (!getScrollMetrics().distance) return;
    let delta = 0;
    if (state.orientation === "horizontal") {
      if (event.key === "ArrowLeft" || key === "a") delta = 80;
      else if (event.key === "ArrowRight" || key === "d") delta = -80;
      if (!delta) return;
      state.translateX += delta;
    } else {
      if (event.key === "ArrowUp" || key === "w") delta = 80;
      else if (event.key === "ArrowDown" || key === "s") delta = -80;
      if (!delta) return;
      state.translateY += delta;
    }
    event.preventDefault();
    clampTranslation({ centerCrossAxis: false });
    applyTransform();
    history.record("navigate", true);
  });

  workspace.addEventListener("pointermove", (event) => {
    const immersive = Boolean(document.fullscreenElement) || state.readingMode;
    if (immersive) {
      clearTimeout(state.fullscreenCursorTimer);
      state.fullscreenCursorTimer = null;
      setCursorHidden(false);
    }
    if (!immersive || !event.target.closest("#media-strip .preview-image")) return;
    state.fullscreenCursorTimer = setTimeout(() => {
      if (document.fullscreenElement || state.readingMode) setCursorHidden(true);
    }, 2500);
  });

  workspace.addEventListener("pointerleave", () => {
    if (!state.dragDirection) hideInsertButton();
    clearTimeout(state.fullscreenCursorTimer);
    state.fullscreenCursorTimer = null;
    setCursorHidden(false);
  });

  listen(window, "pointermove", (event) => {
    state.pointerX = event.clientX;
    state.pointerY = event.clientY;
    if (document.body.classList.contains("is-ui-auto-hidden")) {
      document.body.classList.toggle(
        "is-ui-revealed",
        event.clientY <= HEADER_REVEAL_ZONE || event.clientY >= window.innerHeight - NAVIGATOR_REVEAL_ZONE,
      );
    }
  });

  listen(document,
    "pointerdown",
    (event) => {
      state.suppressPanMenu = false;
      if (event.target.closest(".app-header, #navigator")) scheduleMobileUiHide();
    },
    true,
  );

  listen(window,
    "pointerdown",
    (event) => {
      if (event.pointerType !== "touch" || event.target.closest("#reading-mode-btn, #image-editor") || editor.selected) return;
      state.mobileUiGesture = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        triggered: false,
      };
    },
    true,
  );

  listen(window,
    "pointermove",
    (event) => {
      const gesture = state.mobileUiGesture;
      if (
        !gesture ||
        gesture.pointerId !== event.pointerId ||
        gesture.triggered ||
        !document.body.classList.contains("is-mobile-ui-auto-hidden")
      ) {
        return;
      }
      const deltaX = event.clientX - gesture.x;
      const deltaY = event.clientY - gesture.y;
      if (Math.abs(deltaY) >= 48 && Math.abs(deltaY) > Math.abs(deltaX) * 1.2) {
        gesture.triggered = true;
        if (deltaY < 0) hideMobileUi();
        else scheduleMobileUiHide();
      }
    },
    true,
  );

  const endMobileUiGesture = (event) => {
    const gesture = state.mobileUiGesture;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    state.mobileUiGesture = null;
    if (
      event.type === "pointerup" &&
      state.readingMode &&
      !event.target.closest(".app-header, #navigator") &&
      Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < 6
    ) {
      if (document.body.classList.contains("is-mobile-ui-revealed")) hideMobileUi();
      else scheduleMobileUiHide();
    }
  };
  listen(window, "pointerup", endMobileUiGesture, true);
  listen(window, "pointercancel", endMobileUiGesture, true);

  navigator.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || state.navigatorControl || !glass) return;
    event.preventDefault();
    stopPanMomentum();
    navigator.focus({ preventScroll: true });
    state.navigatorControl = { pointerId: event.pointerId, snapshot: captureState() };
    navigator.setPointerCapture(event.pointerId);
    glass.slider.press(event.clientX);
    scheduleMobileUiHide();
  });

  navigator.addEventListener("pointermove", (event) => {
    if (state.navigatorControl?.pointerId !== event.pointerId) return;
    glass.slider.drag(event.clientX);
    scheduleMobileUiHide();
  });

  const endNavigatorDrag = (event) => {
    if (state.navigatorControl?.pointerId !== event.pointerId) return;
    glass.slider.release(event.type === "pointerup");
    state.navigatorControl = null;
    if (navigator.hasPointerCapture(event.pointerId)) navigator.releasePointerCapture(event.pointerId);
  };
  navigator.addEventListener("pointerup", endNavigatorDrag);
  navigator.addEventListener("pointercancel", endNavigatorDrag);
  navigator.addEventListener("lostpointercapture", endNavigatorDrag);

  navigator.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const data = getNavigatorData();
    if (!data) return;
    let progress = data.progress;
    if (event.key === "Home") progress = 0;
    else if (event.key === "End") progress = 1;
    else {
      const step = state.readingMode ? 1 / data.maximum : 0.05;
      progress += event.key === "ArrowLeft" ? -step : step;
    }
    setNavigatorProgress(progress);
    history.record("navigate", true);
    scheduleMobileUiHide();
  });

  listen(window, "resize", () => {
    if (!state.layout) {
      updateAddControls();
      return;
    }
    if (state.readingMode) {
      const wasFitted = state.fitted;
      const minimumZoom = getReadingFitZoom();
      state.zoom = wasFitted ? minimumZoom : Math.max(state.zoom, minimumZoom);
      state.fitted = isZoomClose(state.zoom, minimumZoom);
      centerContent({ fullViewport: true });
      applyTransform();
      updateControls();
    } else if (document.fullscreenElement && state.fullscreenAutoFit) fitFullscreenCrossAxis();
    else if (state.fitted) {
      state.fitted = false;
      fitToScreen();
    } else if (state.defaultZoom) {
      resetToDefaultView();
    } else {
      centerContent();
      applyTransform();
    }
  });

  let documentImages = [];
  let loadVersion = 0;
  onLeave(() => {
    loadVersion++;
    stopPanMomentum();
    stopAutoScroll();
    clearTimeout(state.mobileUiTimer);
    clearTimeout(state.fullscreenCursorTimer);
    if (document.fullscreenElement === document.documentElement) document.exitFullscreen().catch(() => {});
  });
  async function decodeForEdit(files) {
    const version = loadVersion;
    const images = await decodeFiles(files, signal);
    if (version === loadVersion) return images;
    for (const image of images) URL.revokeObjectURL(image.url);
    return null;
  }

  function recordFiles() {
    documentImages = [...state.images];
    history.record("files");
  }

  const viewFields = [
    "orientation", "zoom", "translateX", "translateY", "fitted", "defaultZoom", "fullscreenAutoFit",
    "readingMode", "readingDirection", "readingPageCount", "readingFirstPageCount",
    "readingPage", "readingFocusIndex", "beforeReading",
  ];

  function captureState() {
    return {
      assets: documentImages,
      settings: {
        referenceIndex: documentImages.indexOf(state.referenceImage),
        crops: documentImages.map(image => state.crops.get(image)),
        view: documentImages.length ? Object.fromEntries(viewFields.map(key => [key, state[key]])) : null,
      },
    };
  }

  function cancelDrag() {
    if (cancelImageReorder()) return true;
    const control = state.pinch ?? state.pan ?? state.navigatorControl ?? state.zoomControl ?? state.readingControl;
    const snapshot = control?.snapshot ?? editor.dragSnapshot;
    if (!snapshot) return false;
    if (snapshot.assets !== documentImages) return false;
    restoreState(snapshot);
    return true;
  }

  function restoreState({ assets, settings }) {
    editor.cancelDrag();
    stopPanMomentum();
    cancelPan();
    stopAutoScroll();
    clearReorderVisuals();
    if (state.zoomControl) endZoomAdjustment(state.zoomControl);
    if (state.navigatorControl) endNavigatorDrag(state.navigatorControl);
    if (state.readingControl) endReadingAdjustment(state.readingControl);
    state.mobileUiGesture = null;
    if (state.reorder && mediaStrip.hasPointerCapture(state.reorder.pointerId)) {
      mediaStrip.releasePointerCapture(state.reorder.pointerId);
    }
    state.reorder = state.pinch = null;
    state.touchPoints.clear();
    hideInsertButton();
    if (!assets.length) {
      documentImages = assets;
      clearImages();
      return;
    }
    const layoutChanged = documentImages !== assets ||
      ["orientation", "readingMode", "readingDirection", "readingPage", "readingPageCount", "readingFirstPageCount"]
        .some(key => state[key] !== settings.view[key]);
    if (documentImages !== assets) state.images = [...assets];
    const cropsChanged = assets.some((image, i) => state.crops.get(image) !== settings.crops[i]);
    if (cropsChanged) {
      assets.forEach((image, i) => {
        if (settings.crops[i]) state.crops.set(image, settings.crops[i]);
        else state.crops.delete(image);
      });
    }
    documentImages = assets;
    state.referenceImage = assets[settings.referenceIndex] ?? assets[0];
    Object.assign(state, settings.view);
    if (layoutChanged) renderLayout({ animateImages: false });
    else {
      if (cropsChanged) state.layout = buildLayout(state);
      applyTransform();
      updateControls();
    }
  }

  const history = createEditHistory({
    capture: captureState,
    bytes: image => image.file.size,
    release: image => URL.revokeObjectURL(image.url),
    restore(snapshot) {
      loadVersion++;
      restoreState(snapshot);
    },
  });

  // Store completed view gestures. File mutations commit themselves after decoding.
  listen(window, "wheel", event => {
    if (event.defaultPrevented && state.layout) history.record(event.ctrlKey ? "zoom" : "pan", true);
  }, { passive: true });
  listen(window, "click", event => {
    if (event.target.closest("#fit-btn, #orientation-btn")) history.record("view");
  });
  listen(window, "dblclick", event => {
    if (event.target.closest("#zoom-btn")) history.record("zoom");
  });
  updateControls();
  setupGlass(setNavigatorProgress).then(result => { glass = result; });
  receiveImage("editor", file => {
    if (!state.images.length) addFiles([file]);
  });
}
